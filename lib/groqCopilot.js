import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { buildRetrievalContext } from "./contextBuilder.js";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-oss-20b";
const REQUEST_TIMEOUT_MS = 30000;
const MAX_CACHE_ENTRIES = 256;
const CACHE_TTL_MS = 300 * 1000;

const responseCache = new Map();
let envMtimeMs = null;

export function loadEnv(rootDir = process.cwd()) {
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
      const value = line.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
      if (key) process.env[key] = value;
    }
    envMtimeMs = stat.mtimeMs;
  } catch {
    // .env is optional in container environments
  }
}

export function clearResponseCache() {
  responseCache.clear();
}

function makeError(reply, errorCode, retryable, httpStatus) {
  return {
    reply,
    provider: "groq",
    cached: false,
    error: true,
    retryable,
    error_code: errorCode,
    http_status: httpStatus,
  };
}

export async function generateResponse(store, message, history = [], cacheScope = "default") {
  loadEnv();
  const apiKey = String(process.env.GROQ_API_KEY || "").trim();
  if (!apiKey || apiKey === "your_groq_api_key_here") {
    return makeError(
      "⚠️ Groq API key is not configured. Add GROQ_API_KEY to the backend environment and restart the server.",
      "missing_key",
      false,
      503
    );
  }

  const text = String(message || "").trim();
  if (!text) {
    return makeError("Please enter a question or query for IntellStock Copilot.", "invalid_request", false, 400);
  }

  if (store.products.size === 0) {
    return makeError(
      "Upload and process a dataset first. Copilot can then answer questions using your current in-memory warehouse workspace.",
      "dataset_required",
      false,
      409
    );
  }

  const dsStamp = store.app_settings.get("dataset_imported_at") || "no_dataset";
  const model = String(process.env.GROQ_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const cacheKey = crypto
    .createHash("sha256")
    .update(`${cacheScope}:${text.toLowerCase()}:${dsStamp}:${model}`)
    .digest("hex");

  const nowMs = Date.now();
  const cached = responseCache.get(cacheKey);
  if (cached && nowMs - cached.ts < CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }
  if (cached) responseCache.delete(cacheKey);

  const contextStr = buildRetrievalContext(store, text).slice(0, 16000);
  const systemPrompt = [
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
    "",
    "--- WORKSPACE DATABASE CONTEXT ---",
    contextStr,
    "-----------------------------------",
  ].join("\n");

  const formattedMessages = [{ role: "system", content: systemPrompt }];
  const recent = Array.isArray(history) ? history.slice(-3) : [];
  for (const item of recent) {
    if (!item || typeof item !== "object") continue;
    const role = item.role;
    const content = String(item.text || item.content || "").trim();
    if (!content) continue;
    if (role === "user" || role === "bot" || role === "assistant") {
      formattedMessages.push({
        role: role === "user" ? "user" : "assistant",
        content: content.slice(0, 600),
      });
    }
  }
  formattedMessages.push({ role: "user", content: text.slice(0, 1000) });

  let maxCompletionTokens = Number.parseInt(process.env.MAX_TOKENS || "1200", 10);
  let temperature = Number.parseFloat(process.env.TEMPERATURE || "0.2");
  if (!Number.isFinite(maxCompletionTokens)) maxCompletionTokens = 1200;
  if (!Number.isFinite(temperature)) temperature = 0.2;
  maxCompletionTokens = Math.max(100, Math.min(maxCompletionTokens, 4000));
  temperature = Math.max(0, Math.min(temperature, 2));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let resp;
  try {
    resp = await fetch(GROQ_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "User-Agent": "IntellStock-AI/1.0",
      },
      body: JSON.stringify({
        model,
        messages: formattedMessages,
        temperature,
        max_completion_tokens: maxCompletionTokens,
        reasoning_effort: "low",
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") {
      return makeError("⏱️ Groq request timed out. Please try again.", "timeout", true, 504);
    }
    return makeError(`🌐 Unable to reach Groq AI API: ${err.message}`, "network", true, 502);
  } finally {
    clearTimeout(timer);
  }

  if (!resp.ok) {
    let errorDetail = "";
    try {
      const errJson = await resp.json();
      errorDetail = errJson?.error?.message || "";
    } catch {
      errorDetail = await resp.text().catch(() => "");
    }
    if (resp.status === 401) {
      return makeError("⚠️ Invalid Groq API key. Generate a new key and update the backend configuration.", "invalid_key", false, 502);
    }
    if (resp.status === 403) {
      return makeError(`⚠️ Groq denied this request: ${errorDetail}`, "forbidden", false, 502);
    }
    if (resp.status === 429) {
      return makeError("⏳ Groq rate limit reached. Please try again shortly.", "rate_limited", true, 429);
    }
    if (resp.status >= 500) {
      return makeError("⚠️ Groq is temporarily unavailable. Please try again later.", `http_${resp.status}`, true, 502);
    }
    return makeError(`⚠️ Groq rejected this request: ${errorDetail}`, `http_${resp.status}`, false, 502);
  }

  let data;
  try {
    data = await resp.json();
  } catch {
    return makeError("⚠️ Groq returned an invalid response.", "invalid_response", true, 502);
  }

  const choices = data?.choices || [];
  if (!choices.length) {
    return makeError("⚠️ Groq returned no choices.", "empty_response", true, 502);
  }
  const content = choices[0]?.message?.content;
  const replyText = Array.isArray(content)
    ? content.map((p) => (p && typeof p === "object" ? String(p.text || "") : "")).join("").trim()
    : String(content || "").trim();

  if (!replyText) {
    return makeError("⚠️ Groq returned no visible answer. Please try again.", "empty_response", true, 502);
  }

  const result = {
    reply: replyText,
    provider: "groq",
    cached: false,
    error: false,
  };

  const lower = text.toLowerCase();
  if (["purchase request", "create a purchase", "buy", "order"].some((t) => lower.includes(t))) {
    const candidates = Array.from(store.products.values())
      .map((p) => ({ p, inv: store.inventory.get(`${p.product_id}::${p.warehouse_id}`) }))
      .filter((x) => x.inv)
      .sort((a, b) => {
        const ga = a.inv.current_stock - a.inv.reserved_stock - a.inv.damaged_stock - a.p.reorder_point;
        const gb = b.inv.current_stock - b.inv.reserved_stock - b.inv.damaged_stock - b.p.reorder_point;
        return ga - gb;
      });
    if (candidates.length) {
      const { p, inv } = candidates[0];
      const avail = Math.max(0, inv.current_stock - inv.reserved_stock - inv.damaged_stock);
      const quantity = Math.max(
        Number(p.minimum_order_quantity) || 1,
        (Number(p.reorder_point) || 0) + (Number(p.safety_stock) || 0) - avail - (Number(inv.in_transit_stock) || 0)
      );
      result.pending_action = {
        type: "PURCHASE_REQUEST",
        product_id: p.product_id,
        product_name: p.product_name,
        supplier_id: p.supplier_id,
        warehouse_id: p.warehouse_id,
        quantity,
        unit_cost: Number(p.unit_cost) || 0,
        estimated_cost: Math.round(quantity * (Number(p.unit_cost) || 0) * 100) / 100,
        reason: "Purchase request recommended by Copilot from current stock and reorder thresholds.",
      };
    }
  } else if (["cancel order", "cancel purchase", "cancel po"].some((t) => lower.includes(t))) {
    const poId = text
      .split(/\s+/)
      .map((w) => w.replace(/^[.,:;()[\]]+|[.,:;()[\]]+$/g, ""))
      .find((w) => w.toUpperCase().startsWith("PO-") || w.toUpperCase().startsWith("PR-"));
    if (poId && store.purchase_orders.has(poId)) {
      result.pending_action = {
        type: "CANCEL_PURCHASE_ORDER",
        po_id: poId,
        reason: "Cancellation requested by the user through Copilot.",
      };
    }
  }

  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    responseCache.delete(responseCache.keys().next().value);
  }
  responseCache.set(cacheKey, { data: result, ts: nowMs });
  return result;
}
