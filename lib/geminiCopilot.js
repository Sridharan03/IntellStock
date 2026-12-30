import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import { buildRetrievalContext } from "./contextBuilder.js";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(MODULE_DIR, "..");

const DEFAULT_MODEL = "gemini-helium";
const QUOTA_FALLBACK_MODEL = "gemini-3.5-flash-lite";
const MAX_CACHE_ENTRIES = 256;
const CACHE_TTL_MS = 300 * 1000;
const MAX_TRANSIENT_RETRIES = 2;
const MAX_INLINE_RETRY_WAIT_MS = 12_000;
const MAX_CONCURRENT_REQUESTS = 3;
const MIN_REQUEST_SPACING_MS = 800;
const REQUEST_TIMEOUT_MS = 60_000;
const MAX_MESSAGE_LENGTH = 4000;

const DEPRECATED_MODEL_PATTERNS = [
  /^gemini-1\.5-/i,
  /^gemini-2\.0-/i,
  /^gemini-pro$/i,
  /^lyria-realtime-exp$/i,
];

const PLACEHOLDER_KEY_VALUES = new Set([
  "your_gemini_api_key_here",
  "your_gemini_api_key",
  "your_api_key_here",
  "your_api_key",
  "changeme",
  "placeholder",
  "replace_me",
  "none",
  "null",
  "undefined",
]);

const LEGACY_ERROR_PREFIXES = [
  "⚠️ Gemini API key is not configured",
  "⚠️ Invalid Gemini API key",
  "⚠️ Gemini API access was denied",
  "⏳ Gemini rate limit or quota reached",
  "⏳ Gemini daily quota",
  "⏳ Gemini per-minute",
  "⏱️ Gemini request timed out",
  "🌐 Unable to reach Gemini API",
  "🌐 INTELL-BOT is temporarily unavailable",
];

const responseCache = new Map();
const inFlightRequests = new Map();
let activeRequests = 0;
let lastDispatchAt = 0;
let envMtimeMs = null;
let cachedClient = null;
let cachedClientKey = null;
// Tracks active daily-quota cooldowns keyed by `<keyFingerprint>:<model>`
const quotaCooldowns = new Map();

function cleanApiKey(raw) {
  let key = String(raw ?? "").trim();
  if (
    (key.startsWith('"') && key.endsWith('"') && key.length >= 2) ||
    (key.startsWith("'") && key.endsWith("'") && key.length >= 2)
  ) {
    key = key.slice(1, -1).trim();
  }
  return key;
}

function isPlaceholderKey(key) {
  if (!key) return true;
  const lower = key.toLowerCase();
  if (PLACEHOLDER_KEY_VALUES.has(lower)) return true;
  if (/^your[_-].*key/i.test(lower)) return true;
  return false;
}

function keyFingerprint(apiKey) {
  return crypto.createHash("sha256").update(String(apiKey || "")).digest("hex").slice(0, 12);
}

export function resolveModel(rawModel = process.env.GEMINI_MODEL) {
  const candidate = String(rawModel ?? "").trim();
  if (!candidate) return DEFAULT_MODEL;
  if (DEPRECATED_MODEL_PATTERNS.some((re) => re.test(candidate))) {
    return DEFAULT_MODEL;
  }
  return candidate;
}

function generationConfigForModel(model) {
  // "minimal" is supported on gemini-helium and gemini-3.5-flash-lite and cuts latency ~2.5x;
  // other Gemini 4 models require "low" or higher.
  const supportsMinimal = /^gemini-(helium|3\.5-flash-lite)/i.test(model);
  return { thinking_level: supportsMinimal ? "minimal" : "low" };
}

function safeShortMessage(raw, maxLen = 220) {
  const single = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!single) return "Unknown error";
  return single.length > maxLen ? `${single.slice(0, maxLen - 1)}…` : single;
}

function sanitizeLogText(raw, maxLen = 240) {
  // Redact any accidental key-like tokens or URLs with query params before logging
  return safeShortMessage(
    String(raw ?? "")
      .replace(/AIza[0-9A-Za-z\-_]{10,}/g, "[REDACTED_KEY]")
      .replace(/([?&]key=)[^&\s]+/gi, "$1[REDACTED]"),
    maxLen
  );
}

export function formatRetryWait(seconds) {
  const s = Math.max(0, Math.ceil(Number(seconds) || 0));
  if (!s) return "a few moments";
  if (s < 60) return `${s} second${s === 1 ? "" : "s"}`;
  const mins = Math.floor(s / 60);
  const remSec = s % 60;
  if (mins < 60) {
    if (remSec === 0) return `${mins} minute${mins === 1 ? "" : "s"}`;
    return `${mins} min ${remSec}s`;
  }
  const hrs = Math.floor(mins / 60);
  const remMin = mins % 60;
  if (remMin === 0) return `about ${hrs} hour${hrs === 1 ? "" : "s"}`;
  return `about ${hrs} hour${hrs === 1 ? "" : "s"} ${remMin} minute${remMin === 1 ? "" : "s"}`;
}

export function parseRetryAfterSeconds(err) {
  // 1. Standard Retry-After header (seconds or HTTP-date)
  try {
    const rawHeader =
      typeof err?.headers?.get === "function"
        ? err.headers.get("retry-after")
        : err?.headers?.["retry-after"] ?? err?.headers?.["Retry-After"];
    if (rawHeader !== undefined && rawHeader !== null && String(rawHeader).trim() !== "") {
      const asNum = Number(String(rawHeader).trim());
      if (Number.isFinite(asNum) && asNum > 0) return Math.ceil(asNum);
      const asDate = Date.parse(String(rawHeader).trim());
      if (Number.isFinite(asDate)) {
        const diffSec = Math.ceil((asDate - Date.now()) / 1000);
        if (diffSec > 0) return diffSec;
      }
    }
  } catch {
    // ignore header parsing errors
  }

  // 2. Google RPC RetryInfo detail (e.g., "42.5s")
  try {
    const details = err?.error?.details;
    if (Array.isArray(details)) {
      const retryInfo = details.find((d) => String(d?.["@type"] || "").includes("RetryInfo"));
      const delayStr = String(retryInfo?.retryDelay || "").trim();
      const match = delayStr.match(/^(\d+(?:\.\d+)?)s$/i);
      if (match) {
        const sec = Math.ceil(Number(match[1]));
        if (Number.isFinite(sec) && sec > 0) return sec;
      }
    }
  } catch {
    // ignore details parsing errors
  }

  // 3. Human-readable duration in API error message (e.g., "Please retry in 2h29m20s" or "42.5s")
  const msg = String(err?.message || err?.error?.message || "");
  const hmsMatch = msg.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?/i);
  if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
    const total =
      (Number(hmsMatch[1]) || 0) * 3600 +
      (Number(hmsMatch[2]) || 0) * 60 +
      (Number(hmsMatch[3]) || 0);
    if (total > 0) return Math.ceil(total);
  }
  const secMatch = msg.match(/retry in\s+(\d+(?:\.\d+)?)\s*seconds?/i);
  if (secMatch) {
    const sec = Math.ceil(Number(secMatch[1]));
    if (sec > 0) return sec;
  }

  return null;
}

function extractQuotaMetadata(err) {
  const parts = [];
  if (err?.message) parts.push(String(err.message));
  if (err?.error?.message) parts.push(String(err.error.message));
  if (err?.error?.status) parts.push(String(err.error.status));
  const quotaIds = [];
  try {
    const details = err?.error?.details;
    if (Array.isArray(details)) {
      for (const d of details) {
        if (Array.isArray(d?.violations)) {
          for (const v of d.violations) {
            if (v?.quotaId) quotaIds.push(String(v.quotaId));
            if (v?.quotaMetric) parts.push(String(v.quotaMetric));
            if (v?.description) parts.push(String(v.description));
          }
        }
      }
    }
  } catch {
    // ignore malformed details
  }
  return { text: parts.join(" "), quotaIds };
}

export function loadEnv(rootDir = PROJECT_ROOT) {
  const envFile = path.join(rootDir, ".env");
  try {
    const stat = fs.statSync(envFile);
    if (envMtimeMs === stat.mtimeMs) return;
    const lines = fs.readFileSync(envFile, "utf8").split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const idx = line.indexOf("=");
      const key = line.slice(0, idx).trim().replace(/^export\s+/, "").trim();
      const value = cleanApiKey(line.slice(idx + 1));
      if (!key) continue;
      if (key === "GEMINI_API_KEY" && isPlaceholderKey(value) && !isPlaceholderKey(cleanApiKey(process.env[key]))) {
        continue;
      }
      if (value || !process.env[key]) {
        process.env[key] = value;
      }
    }
    envMtimeMs = stat.mtimeMs;
  } catch {
    // .env is optional in managed environments
  }
}

function getGeminiClient(apiKey) {
  if (cachedClient && cachedClientKey === apiKey) {
    return cachedClient;
  }
  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
  cachedClientKey = apiKey;
  return cachedClient;
}

export function clearResponseCache() {
  responseCache.clear();
}

export function resetQuotaCooldown() {
  quotaCooldowns.clear();
}

function getModelCandidates(primaryModel) {
  const candidates = [primaryModel];
  if (!process.env.GEMINI_MODEL && primaryModel !== QUOTA_FALLBACK_MODEL) {
    candidates.push(QUOTA_FALLBACK_MODEL);
  } else if (primaryModel === DEFAULT_MODEL && QUOTA_FALLBACK_MODEL !== primaryModel) {
    candidates.push(QUOTA_FALLBACK_MODEL);
  }
  return candidates;
}

function getActiveCooldownSeconds(cooldownKey) {
  const untilMs = quotaCooldowns.get(cooldownKey);
  if (!untilMs) return 0;
  const remainingSec = Math.ceil((untilMs - Date.now()) / 1000);
  if (remainingSec > 0) return remainingSec;
  quotaCooldowns.delete(cooldownKey);
  return 0;
}

function makeError(reply, errorCode, retryable, httpStatus, extra = {}) {
  return {
    reply,
    provider: "gemini",
    cached: false,
    error: true,
    retryable,
    error_code: errorCode,
    http_status: httpStatus,
    ...extra,
  };
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  const out = [];
  for (const item of history.slice(-12)) {
    if (!item || typeof item !== "object") continue;
    if (item.error === true) continue;
    const role = item.role;
    const content = String(item.text || item.content || "").trim();
    if (!content) continue;
    if (role !== "user" && LEGACY_ERROR_PREFIXES.some((prefix) => content.startsWith(prefix))) {
      continue;
    }
    if (role === "user" || role === "bot" || role === "assistant") {
      out.push({
        role: role === "user" ? "user" : "assistant",
        content: content.slice(0, 800),
      });
    }
  }
  return out;
}

function buildConversationInput(history, currentMessage) {
  const cleanHistory = sanitizeHistory(history).slice(-6);
  const prompt = String(currentMessage || "").slice(0, MAX_MESSAGE_LENGTH);
  if (!cleanHistory.length) return prompt;
  const last = cleanHistory[cleanHistory.length - 1];
  if (last.role === "user" && last.content.trim() === prompt.trim()) {
    cleanHistory.pop();
  }
  if (!cleanHistory.length) return prompt;
  const lines = cleanHistory.map((item) => `${item.role === "user" ? "User" : "Assistant"}: ${item.content}`);
  return `Recent conversation context:\n${lines.join("\n")}\n\nCurrent question:\n${prompt}`;
}

function extractInteractionText(interaction) {
  if (typeof interaction?.output_text === "string" && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  if (Array.isArray(interaction?.steps)) {
    const chunks = [];
    for (let i = interaction.steps.length - 1; i >= 0; i--) {
      const step = interaction.steps[i];
      if (!step) continue;
      if (step.type === "model_output") {
        if (typeof step.text === "string" && step.text.trim()) {
          chunks.unshift(step.text.trim());
        } else if (Array.isArray(step.content)) {
          const text = step.content
            .filter((c) => c && c.type === "text" && typeof c.text === "string")
            .map((c) => c.text)
            .join("");
          if (text.trim()) chunks.unshift(text.trim());
        }
      } else if (chunks.length > 0) {
        break;
      }
    }
    if (chunks.length) return chunks.join("\n").trim();
  }
  return "";
}

export function detectPendingAction(store, text) {
  const raw = String(text || "").trim();
  const lower = raw.toLowerCase();
  if (!lower) return null;

  const isInfoQuestion = /^(what|which|who|when|where|why|how|show|list|compare|summarize|summarise|give me)\b/.test(lower);

  const cancelIntent = /\b(cancel\s+(the\s+)?(order|purchase\s+order|purchase\s+request|po|pr))\b/.test(lower);
  if (cancelIntent) {
    const candidateToken = raw
      .split(/\s+/)
      .map((w) => w.replace(/^[.,:;()[\]"']+|[.,:;()[\]"']+$/g, ""))
      .find((w) => /^(PO|PR)-/i.test(w));
    if (candidateToken) {
      const targetUpper = candidateToken.toUpperCase();
      for (const [id, po] of store.purchase_orders.entries()) {
        if (String(id).toUpperCase() === targetUpper) {
          if (po?.status === "CANCELLED" || po?.status === "RECEIVED") {
            return null;
          }
          return {
            type: "CANCEL_PURCHASE_ORDER",
            po_id: id,
            reason: "Cancellation requested by the user through Copilot.",
          };
        }
      }
    }
    return null;
  }

  const explicitPurchasePhrase =
    /\b(create|make|raise|draft|submit|generate|place)\s+(a\s+|an\s+|the\s+)?(purchase\s+request|purchase\s+order|po|pr|order)\b/.test(lower) ||
    /\bpurchase\s+request\b/.test(lower);
  const directBuyPhrase = !isInfoQuestion && /^(buy|order|restock|procure)\b/.test(lower);

  if (explicitPurchasePhrase || (directBuyPhrase && !/\breorder\b/.test(lower))) {
    const allWithInv = Array.from(store.products.values())
      .map((p) => ({ p, inv: store.inventory.get(`${p.product_id}::${p.warehouse_id}`) }))
      .filter((x) => x.inv);

    if (!allWithInv.length) return null;

    const mentioned = allWithInv
      .filter(({ p }) => {
        const sku = String(p.sku || "").trim().toLowerCase();
        const name = String(p.product_name || "").trim().toLowerCase();
        return (sku && lower.includes(sku)) || (name && name.length >= 3 && lower.includes(name));
      })
      .sort((a, b) => String(b.p.product_name || "").length - String(a.p.product_name || "").length);

    let chosen = mentioned[0] || null;
    if (!chosen) {
      allWithInv.sort((a, b) => {
        const ga = (Number(a.inv.current_stock) || 0) - (Number(a.inv.reserved_stock) || 0) - (Number(a.inv.damaged_stock) || 0) - (Number(a.p.reorder_point) || 0);
        const gb = (Number(b.inv.current_stock) || 0) - (Number(b.inv.reserved_stock) || 0) - (Number(b.inv.damaged_stock) || 0) - (Number(b.p.reorder_point) || 0);
        return ga - gb;
      });
      chosen = allWithInv[0];
    }

    const { p, inv } = chosen;
    const avail = Math.max(0, (Number(inv.current_stock) || 0) - (Number(inv.reserved_stock) || 0) - (Number(inv.damaged_stock) || 0));
    const quantity = Math.max(
      Number(p.minimum_order_quantity) || 1,
      (Number(p.reorder_point) || 0) + (Number(p.safety_stock) || 0) - avail - (Number(inv.in_transit_stock) || 0)
    );
    const unitCost = Number(p.unit_cost) || 0;
    return {
      type: "PURCHASE_REQUEST",
      product_id: p.product_id,
      product_name: p.product_name,
      supplier_id: p.supplier_id,
      warehouse_id: p.warehouse_id,
      quantity,
      unit_cost: unitCost,
      estimated_cost: Math.round(quantity * unitCost * 100) / 100,
      reason: "Purchase request recommended by Copilot from current stock and reorder thresholds.",
    };
  }

  return null;
}

export function classifyGeminiError(err, model = DEFAULT_MODEL) {
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  const { text: metaText, quotaIds } = extractQuotaMetadata(err);
  const rawMsg = String(err?.message || metaText || err || "Unknown Gemini API error");
  const msg = safeShortMessage(rawMsg);
  const lower = `${rawMsg} ${metaText} ${quotaIds.join(" ")}`.toLowerCase();

  if (
    status === 401 ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("invalid api key")
  ) {
    return makeError(
      "⚠️ Invalid Gemini API key. Please check or update GEMINI_API_KEY in Settings > Secrets and try again.",
      "invalid_key",
      false,
      502,
      { model }
    );
  }
  if (status === 403 || lower.includes("permission_denied")) {
    return makeError(
      "⚠️ Gemini API access was denied. Please check your GEMINI_API_KEY permissions in Settings > Secrets.",
      "forbidden",
      false,
      502,
      { model }
    );
  }
  if (status === 429 || lower.includes("resource_exhausted") || lower.includes("rate limit") || lower.includes("quota")) {
    const retryAfterSec = parseRetryAfterSeconds(err);
    const waitText = formatRetryWait(retryAfterSec);

    const isDaily =
      /requests?\s+per\s+day|per\s*day|daily\s+quota|\brpd\b|perday/i.test(lower);
    const isTpm =
      !isDaily && /tokens?\s+per\s+minute|token\s+quota|\btpm\b|inputtokens|tokensperminute/i.test(lower);
    const isRpm =
      !isDaily && !isTpm && /requests?\s+per\s+minute|\brpm\b|requestsperminute/i.test(lower);

    if (isDaily) {
      return makeError(
        `⏳ Gemini daily quota reached for **${model}** (Free Tier daily request limit). You can retry in ${waitText}, or select a billing-enabled API key in **Settings > Secrets** to continue immediately.`,
        "quota_daily",
        true,
        429,
        {
          model,
          quota_type: "daily",
          retry_after_seconds: retryAfterSec,
          can_auto_retry: false,
        }
      );
    }

    if (isTpm) {
      return makeError(
        `⏳ Gemini per-minute token limit reached for **${model}**. Please wait ${waitText} and click **Try again**, or select a billing-enabled API key in **Settings > Secrets**.`,
        "rate_limit_tpm",
        true,
        429,
        {
          model,
          quota_type: "tpm",
          retry_after_seconds: retryAfterSec,
          can_auto_retry: true,
        }
      );
    }

    if (isRpm) {
      return makeError(
        `⏳ Gemini per-minute request limit reached for **${model}**. Please wait ${waitText} and click **Try again**, or select a billing-enabled API key in **Settings > Secrets**.`,
        "rate_limit_rpm",
        true,
        429,
        {
          model,
          quota_type: "rpm",
          retry_after_seconds: retryAfterSec,
          can_auto_retry: true,
        }
      );
    }

    return makeError(
      `⏳ Gemini rate limit or quota reached for **${model}**. Please wait ${waitText} and click **Try again**, or select a billing-enabled API key in **Settings > Secrets**.`,
      "rate_limited",
      true,
      429,
      {
        model,
        quota_type: "unknown",
        retry_after_seconds: retryAfterSec,
        can_auto_retry: true,
      }
    );
  }
  if (status === 404 || lower.includes("not_found")) {
    return makeError(
      `⚠️ The configured Gemini model (**${model}**) was not found. Verify GEMINI_MODEL is set to a supported model such as gemini-helium.`,
      "model_not_found",
      false,
      502,
      { model }
    );
  }
  if (err?.name === "AbortError" || err?.code === "TIMEOUT" || lower.includes("timeout") || lower.includes("timed out")) {
    return makeError("⏱️ Gemini request timed out. Please try again in a moment.", "timeout", true, 504, { model });
  }
  if (status >= 500) {
    return makeError("⚠️ Gemini is temporarily unavailable. Please try again shortly.", `http_${status}`, true, 502, {
      model,
      can_auto_retry: true,
    });
  }
  if (status >= 400) {
    return makeError(`⚠️ Gemini rejected this request: ${msg}`, `http_${status}`, false, 502, { model });
  }
  return makeError("🌐 Unable to reach Gemini API right now. Please check your connection and try again.", "network", true, 502, {
    model,
    can_auto_retry: true,
  });
}

function logGeminiErrorSafe(info) {
  console.warn("[GEMINI]", JSON.stringify(info));
}

function withTimeout(promise, ms) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Gemini request timed out after ${Math.round(ms / 1000)}s`);
      err.name = "AbortError";
      err.code = "TIMEOUT";
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function applySpacingThrottle() {
  const now = Date.now();
  const waitMs = Math.max(0, lastDispatchAt + MIN_REQUEST_SPACING_MS - now);
  lastDispatchAt = now + waitMs;
  if (waitMs > 0) {
    await new Promise((r) => setTimeout(r, waitMs));
  }
}

export async function generateResponse(store, message, history = [], cacheScope = "default") {
  loadEnv();
  const model = resolveModel(process.env.GEMINI_MODEL);
  const apiKey = cleanApiKey(process.env.GEMINI_API_KEY);
  if (isPlaceholderKey(apiKey)) {
    return makeError(
      "⚠️ Gemini API key is not configured. Please add or select GEMINI_API_KEY in Settings > Secrets.",
      "missing_key",
      false,
      503,
      { model }
    );
  }

  if (typeof message !== "string" && message !== undefined && message !== null) {
    return makeError("Please enter a valid text question for IntellStock Copilot.", "invalid_request", false, 400, { model });
  }
  const text = String(message ?? "").trim();
  if (!text) {
    return makeError("Please enter a question or query for IntellStock Copilot.", "invalid_request", false, 400, { model });
  }
  if (text.length > MAX_MESSAGE_LENGTH) {
    return makeError(`Please keep your question under ${MAX_MESSAGE_LENGTH} characters.`, "invalid_request", false, 400, { model });
  }

  if (!store || !store.products || store.products.size === 0) {
    return makeError(
      "Upload and process a dataset first. Copilot can then answer questions using your shared warehouse database.",
      "dataset_required",
      false,
      409,
      { model }
    );
  }

  // Determine available real Gemini models (skipping any currently on daily-quota cooldown)
  const fp = keyFingerprint(apiKey);
  const allCandidates = getModelCandidates(model);
  const activeCandidates = allCandidates.filter((m) => getActiveCooldownSeconds(`${fp}:${m}`) === 0);

  if (!activeCandidates.length) {
    const minWait = Math.min(...allCandidates.map((m) => getActiveCooldownSeconds(`${fp}:${m}`) || 60));
    return makeError(
      `⏳ Gemini daily quota reached for **${allCandidates.join("** and **")}** (Free Tier daily request limit). You can retry in ${formatRetryWait(minWait)}, or select a billing-enabled API key in **Settings > Secrets** to continue immediately.`,
      "quota_daily",
      true,
      429,
      {
        model,
        quota_type: "daily",
        retry_after_seconds: minWait,
        can_auto_retry: false,
      }
    );
  }

  const effectiveModel = activeCandidates[0];
  const cleanHistory = sanitizeHistory(history);
  const effectiveHistory =
    cleanHistory.length &&
    cleanHistory[cleanHistory.length - 1].role === "user" &&
    cleanHistory[cleanHistory.length - 1].content.trim() === text
      ? cleanHistory.slice(0, -1)
      : cleanHistory;

  const dsStamp = store.app_settings?.get("dataset_imported_at") || "no_dataset";
  const canUseCache = effectiveHistory.length === 0;
  const cacheKey = crypto
    .createHash("sha256")
    .update(`${cacheScope}:${text.toLowerCase()}:${dsStamp}:${effectiveModel}`)
    .digest("hex");

  const nowMs = Date.now();
  if (canUseCache) {
    const cached = responseCache.get(cacheKey);
    if (cached && nowMs - cached.ts < CACHE_TTL_MS) {
      const pendingAction = detectPendingAction(store, text);
      return {
        ...cached.data,
        ...(pendingAction ? { pending_action: pendingAction } : {}),
        cached: true,
      };
    }
    if (cached) responseCache.delete(cacheKey);
  }

  const historyHash = crypto.createHash("sha256").update(JSON.stringify(effectiveHistory)).digest("hex").slice(0, 12);
  const inFlightKey = `${cacheKey}:${historyHash}`;
  if (inFlightRequests.has(inFlightKey)) {
    return inFlightRequests.get(inFlightKey);
  }

  if (activeRequests >= MAX_CONCURRENT_REQUESTS) {
    return makeError(
      "⏳ INTELL-BOT is currently handling several requests. Please wait a few seconds and click **Try again**.",
      "busy",
      true,
      429,
      {
        model: effectiveModel,
        quota_type: "concurrency",
        retry_after_seconds: 5,
        can_auto_retry: true,
      }
    );
  }

  const execute = async () => {
    activeRequests += 1;
    try {
      const contextStr = buildRetrievalContext(store, text).slice(0, 16000);
      const systemInstruction = [
        "You are IntellStock's AI Warehouse Copilot, an enterprise inventory intelligence assistant.",
        "",
        "Your task is to answer user questions with high precision using ONLY the provided Workspace Database Context below.",
        "",
        "STRICT GUIDELINES:",
        "1. Base every statement, number, stock level, supplier metric, forecast, and recommendation strictly on the supplied Database Context.",
        "2. Do NOT invent or hallucinate products, stock quantities, forecasts, warehouse locations, supplier names, or other warehouse facts.",
        "3. If the required information is missing from the context, explicitly say that the uploaded dataset does not contain sufficient information to answer the question.",
        "4. Always reply in GitHub-flavored markdown that a chat UI can render.",
        "5. Use ## or ### headings for sections when appropriate.",
        "6. Use markdown tables with a header row and a |---|---| separator for SKUs, stock, suppliers, and comparisons.",
        "7. Use numbered lists (1. 2. 3.) for recommended actions.",
        "8. Use bullet lists starting with '- ' for takeaways.",
        "9. Use **bold** for product names, quantities, and currency amounts.",
        "10. Do not wrap the whole answer in a code fence.",
        "11. Always format currency amounts in Indian Rupees (₹) when present.",
        "12. Keep answers concise, structured, and directly actionable.",
        "",
        "--- WORKSPACE DATABASE CONTEXT ---",
        contextStr,
        "-----------------------------------",
      ].join("\n");

      const ai = getGeminiClient(apiKey);
      const input = buildConversationInput(effectiveHistory, text);

      let interaction = null;
      let lastClassified = null;
      let usedModel = effectiveModel;

      for (let cIdx = 0; cIdx < activeCandidates.length; cIdx++) {
        const candidateModel = activeCandidates[cIdx];
        const hasFallbackNext = cIdx < activeCandidates.length - 1;
        const generationConfig = generationConfigForModel(candidateModel);
        usedModel = candidateModel;

        let switchToFallback = false;
        for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
          await applySpacingThrottle();
          try {
            interaction = await withTimeout(
              ai.interactions.create(
                {
                  model: candidateModel,
                  input,
                  system_instruction: systemInstruction,
                  generation_config: generationConfig,
                  store: false,
                },
                { maxRetries: 0 }
              ),
              REQUEST_TIMEOUT_MS
            );
            lastClassified = null;
            break;
          } catch (err) {
            const classified = classifyGeminiError(err, candidateModel);
            lastClassified = classified;
            const { quotaIds } = extractQuotaMetadata(err);

            if (classified.error_code === "quota_daily") {
              const cooldownSec = Math.max(60, Number(classified.retry_after_seconds) || 3600);
              quotaCooldowns.set(`${fp}:${candidateModel}`, Date.now() + cooldownSec * 1000);
              if (hasFallbackNext) {
                console.info(
                  `[GEMINI] ${candidateModel} hit daily quota (${cooldownSec}s cooldown); switching to ${activeCandidates[cIdx + 1]}.`
                );
                switchToFallback = true;
                break;
              }
            }

            logGeminiErrorSafe({
              model: candidateModel,
              attempt: attempt + 1,
              status: Number(err?.status || err?.statusCode || 0) || undefined,
              error_code: classified.error_code,
              quota_type: classified.quota_type,
              quota_ids: quotaIds.length ? quotaIds : undefined,
              retry_after_seconds: classified.retry_after_seconds ?? undefined,
              detail: sanitizeLogText(err?.message || err),
            });

            if (classified.error_code === "quota_daily") {
              return classified;
            }

            const apiRetryMs =
              classified.retry_after_seconds && classified.retry_after_seconds > 0
                ? classified.retry_after_seconds * 1000
                : null;
            const shouldRetry =
              classified.can_auto_retry === true &&
              attempt < MAX_TRANSIENT_RETRIES &&
              (apiRetryMs === null || apiRetryMs <= MAX_INLINE_RETRY_WAIT_MS);

            if (!shouldRetry) {
              return classified;
            }

            const jitterMs = Math.floor(100 + Math.random() * 400);
            const backoffMs =
              apiRetryMs !== null
                ? apiRetryMs + jitterMs
                : Math.min(10_000, 1000 * 2 ** attempt) + jitterMs;
            await new Promise((r) => setTimeout(r, backoffMs));
          }
        }

        if (interaction) break;
        if (!switchToFallback) {
          return lastClassified || makeError("Unable to reach Gemini API right now.", "network", true, 502, { model: usedModel });
        }
      }

      if (!interaction) {
        return lastClassified || makeError("Unable to reach Gemini API right now.", "network", true, 502, { model: usedModel });
      }

      const replyText = extractInteractionText(interaction);
      if (!replyText) {
        return makeError("⚠️ Gemini returned no visible answer. Please try again.", "empty_response", true, 502, { model: usedModel });
      }

      quotaCooldowns.delete(`${fp}:${usedModel}`);

      const result = {
        reply: replyText,
        provider: "gemini",
        model: usedModel,
        cached: false,
        error: false,
      };

      if (canUseCache) {
        const finalCacheKey = crypto
          .createHash("sha256")
          .update(`${cacheScope}:${text.toLowerCase()}:${dsStamp}:${usedModel}`)
          .digest("hex");
        if (responseCache.size >= MAX_CACHE_ENTRIES) {
          responseCache.delete(responseCache.keys().next().value);
        }
        responseCache.set(finalCacheKey, { data: result, ts: Date.now() });
      }

      const pendingAction = detectPendingAction(store, text);
      if (pendingAction) {
        return { ...result, pending_action: pendingAction };
      }
      return result;
    } finally {
      activeRequests = Math.max(0, activeRequests - 1);
      inFlightRequests.delete(inFlightKey);
    }
  };

  const promise = execute();
  inFlightRequests.set(inFlightKey, promise);
  return promise;
}
