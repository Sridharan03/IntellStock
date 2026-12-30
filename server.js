import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import QRCode from "qrcode";

import { demandForecasts } from "./lib/aiEngine.js";
import { safeCsvCell, toCsv } from "./lib/csv.js";
import { validateDataset } from "./lib/datasetImport.js";
import { clearResponseCache, generateResponse, loadEnv } from "./lib/geminiCopilot.js";
import {
  catalog,
  daysUntil,
  detectAnomalies,
  productIntel,
  recommendationCenter,
  rfmPortfolio,
  runSimulation,
  supplierOverall,
  utilization,
} from "./lib/logic.js";
import { verifyPassword } from "./lib/store.js";
import { pool } from "./src/db/index.ts";
import {
  cancelPurchaseOrderDb,
  checkDbHealth,
  confirmCopilotActionDb,
  createProductDb,
  createSession,
  deleteProductDb,
  deletePurchaseOrderDb,
  findUserByUsername,
  getDatasetStatusDb,
  getProductHistoryDb,
  getSessionUser,
  importDatasetDb,
  listAuditLogsDb,
  listGoodsReceiptsDb,
  listImportHistoryDb,
  listRoles,
  listUsers,
  loadWorkspaceSnapshot,
  moveStockDb,
  receivePurchaseOrderDb,
  resetWorkspaceDb,
  revokeSession,
  updateProductDb,
  updateSupplierDb,
  upsertFirebaseUser,
} from "./src/db/repository.ts";
import { adminAuth } from "./src/lib/firebase-admin.ts";

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.dirname(__filename);
const STATIC_DIR = path.join(ROOT, "static");

loadEnv(ROOT);

const app = express();

const ROLE_OPERATIONS = new Set(["ADMIN", "WAREHOUSE_MANAGER", "OPERATOR", "OPERATIONS"]);
const ROLE_PROCUREMENT = new Set(["ADMIN", "PROCUREMENT_MANAGER", "PROCUREMENT"]);
const ROLE_IMPORT = new Set([...ROLE_OPERATIONS, ...ROLE_PROCUREMENT]);
const ROLE_ADMIN = new Set(["ADMIN"]);

// Lightweight sliding-window rate limiter (transient anti-abuse guard, not business data)
const rateBuckets = new Map();
function rateLimit(keyPrefix, maxRequests, windowMs) {
  return (req, res, next) => {
    const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown")
      .split(",")[0]
      .trim();
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const bucket = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (bucket.length >= maxRequests) {
      return res.status(429).json({ detail: "Too many requests. Please wait a moment and try again." });
    }
    bucket.push(now);
    rateBuckets.set(key, bucket);
    if (rateBuckets.size > 5000) {
      for (const [k, arr] of rateBuckets.entries()) {
        if (!arr.some((ts) => now - ts < windowMs)) rateBuckets.delete(k);
      }
    }
    next();
  };
}

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (req.path.startsWith("/api/")) {
    res.setHeader("Cache-Control", "no-store");
  }
  const configured = String(process.env.CORS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const appOrigin = String(process.env.APP_URL || "").trim().replace(/\/+$/, "");
  const allowed = new Set(["http://127.0.0.1:3000", "http://localhost:3000", ...(appOrigin ? [appOrigin] : []), ...configured]);
  const origin = req.headers.origin;
  if (origin && allowed.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Workspace-Token");
    return res.status(204).end();
  }
  next();
});

app.use(express.json({ limit: "10mb" }));

app.use((err, _req, res, next) => {
  if (err && err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body exceeds the 10 MB limit." });
  }
  if (err && err instanceof SyntaxError && "body" in err) {
    return res.status(400).json({ error: "Invalid JSON request" });
  }
  next(err);
});

function getRequestToken(req) {
  const headerToken = String(req.headers["x-workspace-token"] || "").trim();
  const bodyToken = req.body && typeof req.body === "object" ? String(req.body.token || "").trim() : "";
  if (headerToken && bodyToken && headerToken !== bodyToken) {
    throw Object.assign(new Error("Workspace token mismatch."), { status: 403 });
  }
  return headerToken || bodyToken;
}

async function requireAuth(req, res, next) {
  try {
    // Path 1: Firebase ID Token via Authorization: Bearer <idToken>
    const authHeader = String(req.headers.authorization || "");
    if (authHeader.startsWith("Bearer ")) {
      const idToken = authHeader.slice("Bearer ".length).trim();
      if (!idToken) return res.status(401).json({ detail: "Please sign in again." });
      try {
        const decoded = await adminAuth.verifyIdToken(idToken);
        const user = await upsertFirebaseUser(decoded.uid, decoded.email || "", decoded.name);
        req.authToken = decoded.uid;
        req.authUser = user;
        req.authMethod = "firebase";
        return next();
      } catch (err) {
        console.error("[AUTH] Firebase token verification failed:", err?.message || err);
        return res.status(401).json({ detail: "Please sign in again." });
      }
    }

    // Path 2: Persistent PostgreSQL session token via X-Workspace-Token
    const token = getRequestToken(req);
    if (!token) return res.status(401).json({ detail: "Please sign in again." });
    const user = await getSessionUser(token);
    if (!user) return res.status(401).json({ detail: "Please sign in again." });
    req.authToken = token;
    req.authUser = user;
    req.authMethod = "session";
    next();
  } catch (err) {
    return res.status(err.status || 500).json({ detail: err.status ? err.message : "Authentication failed." });
  }
}

function requireRole(user, allowed) {
  if (!allowed.has(user.role)) {
    throw Object.assign(new Error("Your role is not allowed to perform this action."), { status: 403 });
  }
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function getIdParam(req, res, label = "ID") {
  const value = String(req.params?.id || "").trim();
  if (!value) {
    res.status(400).json({ detail: `A valid ${label} is required.` });
    return null;
  }
  return value;
}

function handleRouteError(res, err, fallback = "Database operation failed. Please try again later.") {
  if (res.headersSent) {
    console.error("[API ERROR after headers sent]", err);
    return;
  }
  const rawStatus = Number(err?.status);
  const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
  if (status >= 500) {
    console.error("[API ERROR]", err);
    return res.status(500).json({ detail: fallback });
  }
  return res.status(status).json({ detail: err.message });
}

function buildDashboard(store, warehouse = "ALL") {
  let items = catalog(store);
  if (!items.length) {
    return {
      loaded: false,
      message: "No Dataset Imported. Upload a valid dataset to begin inventory analysis and AI forecasting.",
      kpis: {
        inventory_value: null,
        inventory_value_trend: 0,
        skus: 0,
        stockout_count: 0,
        stockout_trend: 0,
        utilization: null,
        utilization_trend: 0,
        pending_value: null,
        pending_orders: 0,
        health_avg: null,
      },
      forecast: [],
      festival: {
        festival_id: "",
        festival_name: "No festival data in uploaded dataset",
        start_date: "",
        region: "",
        days: 0,
      },
      stockouts: [],
      overstocks: [],
      health_mix: { HEALTHY: 0, WATCH: 0, HIGH: 0, CRITICAL: 0 },
      recommendation: null,
      transactions: [],
      notifications: [],
      warehouses: [],
      affected_products: 0,
      at_risk: 0,
      demand_lift: 0,
      estimated_revenue: null,
    };
  }

  if (warehouse !== "ALL") {
    items = items.filter((p) => p.warehouse_id === warehouse);
  }
  const warehouses = Array.from(store.warehouses.values());
  const pos = Array.from(store.purchase_orders.values());
  const pending = pos.filter((p) => ["PENDING", "APPROVED", "ORDERED", "IN_TRANSIT"].includes(p.status));
  const festivals = Array.from(store.festivals.values()).sort((a, b) =>
    String(a.start_date || "").localeCompare(String(b.start_date || ""))
  );
  const future = festivals.filter((f) => daysUntil(f.start_date) >= 0);
  let upcoming = future.find((f) => f.festival_id === "F-DIW") || null;
  if (!upcoming && (future.length || festivals.length)) {
    const rank = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
    upcoming = (future.length ? future : festivals).slice().sort((a, b) => (rank[a.festival_importance] ?? 9) - (rank[b.festival_importance] ?? 9))[0];
  }

  const points = demandForecasts(store).points;
  const tx = store.inventory_transactions
    .slice()
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .slice(0, 8)
    .map((t) => {
      const p = store.products.get(t.product_id);
      const w = store.warehouses.get(t.warehouse_id);
      return {
        ...t,
        product_name: p ? p.product_name : t.product_id,
        sku: p ? p.sku : "",
        warehouse_name: w ? w.warehouse_name : t.warehouse_id,
      };
    });

  const notes = store.notifications.slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const stockout = items.filter((p) => p.stockout.level === "HIGH" || p.stockout.level === "CRITICAL");
  const overstock = items.filter((p) => p.overstock.level === "HIGH");
  const value = items.reduce((s, p) => s + p.inventory_value, 0);
  const util = warehouses.reduce((s, w) => s + utilization(w), 0) / Math.max(1, warehouses.length);
  const healthy = items.filter((p) => p.health.status === "HEALTHY").length;
  const rec = items.slice().sort((a, b) => b.stockout.probability - a.stockout.probability || b.recommended_qty - a.recommended_qty)[0] || null;

  return {
    loaded: true,
    kpis: {
      inventory_value: value,
      inventory_value_trend: 0,
      skus: items.length,
      stockout_count: stockout.length,
      stockout_trend: 0,
      utilization: Math.round(util * 10) / 10,
      utilization_trend: 0,
      pending_value: pending.reduce((s, p) => s + p.total_value, 0),
      pending_orders: pending.length,
      health_avg: Math.round(items.reduce((s, p) => s + p.health.score, 0) / Math.max(1, items.length)),
    },
    forecast: points,
    festival: upcoming
      ? { ...upcoming, days: daysUntil(upcoming.start_date) }
      : { festival_id: "", festival_name: "No festival data in uploaded dataset", start_date: "", region: "", days: 0 },
    stockouts: stockout.slice(0, 8),
    overstocks: overstock,
    health_mix: {
      HEALTHY: healthy,
      WATCH: items.filter((p) => p.health.status === "WATCH").length,
      HIGH: items.filter((p) => p.health.status === "HIGH").length,
      CRITICAL: items.filter((p) => p.health.status === "CRITICAL").length,
    },
    recommendation: rec,
    transactions: tx,
    notifications: notes,
    warehouses,
    affected_products: items.length,
    at_risk: stockout.length,
    demand_lift: upcoming ? Math.round((Number(upcoming.expected_demand_multiplier) - 1) * 1000) / 10 : 0,
    estimated_revenue: items.reduce((s, p) => s + (p.predicted_demand || 0) * p.selling_price, 0),
  };
}

// Health check with live DB connectivity verification (lazy — never called on startup)
app.get("/api/health", async (_req, res) => {
  const dbHealth = await checkDbHealth();
  if (!dbHealth.ok) {
    return res.status(503).json({ status: "degraded", database: "unavailable" });
  }
  return res.json({ status: "ok", database: "connected" });
});

// Admin-only DB health indicator
app.get("/api/admin/db-status", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_ADMIN);
    const dbHealth = await checkDbHealth();
    res.json({ engine: "PostgreSQL", status: dbHealth.ok ? "connected" : "unavailable" });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// Public auth + sample dataset routes
app.post("/api/auth/login", rateLimit("login", 20, 60_000), async (req, res) => {
  try {
    if (!isPlainObject(req.body) || typeof req.body.username !== "string" || typeof req.body.password !== "string") {
      return res.status(400).json({ detail: "Username and password are required." });
    }
    const username = req.body.username.trim().toLowerCase();
    const password = req.body.password;
    if (!username || !password || username.length > 128 || password.length > 1024) {
      return res.status(400).json({ detail: "Those credentials were not recognised." });
    }
    const user = await findUserByUsername(username);
    if (!user || !user.isActive || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      return res.status(400).json({ detail: "Those credentials were not recognised." });
    }
    const { token, expiresAt } = await createSession(user.userId, "password");
    res.json({
      token,
      expires_at: expiresAt,
      user: {
        user_id: user.userId,
        username: user.username,
        full_name: user.fullName,
        role: user.role,
        email: user.email,
      },
    });
  } catch (err) {
    handleRouteError(res, err, "Unable to sign in right now. Please try again.");
  }
});

app.post("/api/auth/firebase-login", rateLimit("firebase-login", 20, 60_000), async (req, res) => {
  try {
    const idToken = isPlainObject(req.body) && typeof req.body.id_token === "string" ? req.body.id_token.trim() : "";
    if (!idToken || idToken.length > 8192) return res.status(400).json({ detail: "Missing authentication token." });
    const decoded = await adminAuth.verifyIdToken(idToken);
    const user = await upsertFirebaseUser(decoded.uid, decoded.email || "", decoded.name);
    const { token, expiresAt } = await createSession(user.user_id, "firebase");
    res.json({ token, expires_at: expiresAt, user });
  } catch (err) {
    console.error("[AUTH] Firebase login failed:", err?.message || err);
    return res.status(401).json({ detail: "Google sign-in could not be verified." });
  }
});

app.get("/api/dataset/sample.csv", (_req, res) => {
  const samplePath = path.join(ROOT, "dataset", "dataset.csv");
  if (!fs.existsSync(samplePath)) {
    return res.status(404).json({ detail: "The working sample CSV is missing from dataset/dataset.csv." });
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.sendFile(samplePath, (err) => {
    if (err && !res.headersSent) {
      console.error("[STATIC] Failed to send sample CSV:", err?.message || err);
      res.status(500).json({ detail: "Unable to read the sample CSV file." });
    }
  });
});

// Authenticated routes (all backed by shared PostgreSQL workspace)
app.post("/api/auth/logout", requireAuth, async (req, res) => {
  try {
    if (req.authMethod === "session") {
      await revokeSession(req.authToken);
    }
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/dataset/status", requireAuth, async (_req, res) => {
  try {
    res.json(await getDatasetStatusDb());
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/dataset/history", requireAuth, async (_req, res) => {
  try {
    res.json({ items: await listImportHistoryDb() });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post("/api/workspace/reset", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_ADMIN);
    await resetWorkspaceDb(req.authUser);
    clearResponseCache();
    res.json({ ok: true, message: "Shared database business data cleared." });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post("/api/dataset/validate", requireAuth, (req, res) => {
  try {
    const csvText = typeof req.body?.csv_text === "string" ? req.body.csv_text : "";
    if (!csvText.trim()) {
      return res.status(400).json({ ok: false, detail: "CSV content is required." });
    }
    const report = validateDataset(csvText);
    res.status(report.valid ? 200 : 400).json({ ok: report.valid, report });
  } catch (err) {
    res.status(400).json({ detail: err.message });
  }
});

app.post("/api/dataset/import", requireAuth, rateLimit("import", 15, 60_000), async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_IMPORT);
    const csvText = typeof req.body?.csv_text === "string" ? req.body.csv_text : "";
    if (!csvText.trim()) {
      return res.status(400).json({ detail: "CSV content is required." });
    }
    const result = await importDatasetDb(csvText, req.authUser, {
      fileName: req.body?.file_name || "dataset.csv",
      importMode: req.body?.import_mode || "upsert",
    });
    clearResponseCache();
    res.json({
      ok: true,
      dataset: result,
      message: `Dataset imported to PostgreSQL (${result.inserted_rows} added, ${result.updated_rows} updated, ${result.skipped_rows} skipped).`,
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/dashboard", requireAuth, async (req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    res.json(buildDashboard(store, String(req.query.warehouse || "ALL")));
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/inventory", requireAuth, async (req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    let items = catalog(store);
    const warehouse = String(req.query.warehouse || "ALL");
    const risk = String(req.query.risk || "ALL");
    const q = String(req.query.q || "").toLowerCase();
    if (warehouse !== "ALL") items = items.filter((p) => p.warehouse_id === warehouse);
    if (risk !== "ALL") items = items.filter((p) => p.stockout.level === risk);
    if (q) {
      items = items.filter(
        (p) => String(p.product_name || "").toLowerCase().includes(q) || String(p.sku || "").toLowerCase().includes(q)
      );
    }
    res.json({ items });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/products", requireAuth, async (req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    let items = catalog(store);
    const q = String(req.query.q || "").toLowerCase();
    if (q) {
      items = items.filter(
        (p) =>
          String(p.product_name || "").toLowerCase().includes(q) ||
          String(p.sku || "").toLowerCase().includes(q) ||
          String(p.category || "").toLowerCase().includes(q)
      );
    }
    res.json({ items });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post("/api/products", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    if (!isPlainObject(req.body)) return res.status(400).json({ detail: "A valid product object is required." });
    const product = await createProductDb(req.body, req.authUser);
    clearResponseCache();
    res.json({ ok: true, product, message: "Product saved permanently to the catalogue." });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/products/:id", requireAuth, async (req, res) => {
  try {
    const pid = getIdParam(req, res, "product ID");
    if (!pid) return;
    const [store, history] = await Promise.all([loadWorkspaceSnapshot(), getProductHistoryDb(pid)]);
    const item = productIntel(store, pid);
    if (!item) return res.status(404).json({ detail: "Product not found." });
    res.json({ product: item, history });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.put("/api/products/:id", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    const pid = getIdParam(req, res, "product ID");
    if (!pid) return;
    if (!isPlainObject(req.body)) return res.status(400).json({ detail: "A valid product object is required." });
    const product = await updateProductDb(pid, req.body, req.authUser);
    if (!product) return res.status(404).json({ detail: "Product not found." });
    clearResponseCache();
    res.json({ ok: true, product, message: "Product updated." });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.delete("/api/products/:id", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    const pid = getIdParam(req, res, "product ID");
    if (!pid) return;
    const archive = String(req.query.archive || "").toLowerCase() === "true";
    const result = await deleteProductDb(pid, req.authUser, archive);
    if (result.status === "not_found") return res.status(404).json({ detail: "Product not found." });
    clearResponseCache();
    res.json({
      ok: true,
      archived: result.status === "archived",
      message: result.status === "archived" ? "Product archived safely." : "Product deleted.",
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post("/api/inventory/stock-in", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    if (!isPlainObject(req.body)) return res.status(400).json({ detail: "A valid request object is required." });
    const r = await moveStockDb(req.body, req.authUser, "STOCK_IN");
    clearResponseCache();
    res.status(r.status).json(r.data);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post("/api/inventory/stock-out", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    if (!isPlainObject(req.body)) return res.status(400).json({ detail: "A valid request object is required." });
    const r = await moveStockDb(req.body, req.authUser, "STOCK_OUT");
    clearResponseCache();
    res.status(r.status).json(r.data);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post("/api/inventory/transfer", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    if (!isPlainObject(req.body)) return res.status(400).json({ detail: "A valid request object is required." });
    if (!req.body.to_warehouse_id) {
      return res.status(400).json({ detail: "Choose a destination warehouse." });
    }
    const r = await moveStockDb(req.body, req.authUser, "TRANSFER");
    clearResponseCache();
    res.status(r.status).json(r.data);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/warehouses", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    const whs = Array.from(store.warehouses.values());
    const zones = Array.from(store.warehouse_zones.values());
    const items = catalog(store);
    const out = whs.map((w) => {
      const stock = items.filter((p) => p.warehouse_id === w.warehouse_id);
      const util = utilization(w);
      return {
        ...w,
        utilization: util,
        sku_count: stock.length,
        inventory_value: stock.reduce((s, p) => s + p.inventory_value, 0),
        risk: util >= 92 ? "CRITICAL" : util >= 84 ? "HIGH" : util >= 70 ? "MEDIUM" : "LOW",
        zones: zones.filter((z) => z.warehouse_id === w.warehouse_id),
      };
    });
    res.json({ items: out });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/assets", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    const list = Array.from(store.assets.values()).sort((a, b) =>
      String(a.asset_name || "").localeCompare(String(b.asset_name || ""))
    );
    const out = [];
    for (const a of list) {
      const w = store.warehouses.get(a.warehouse_id);
      const warehouseName = w ? w.warehouse_name : a.warehouse_id;
      const payload = [
        "IntellStock Asset Tracking",
        `Tracking ID: ${a.asset_id}`,
        `Asset: ${a.asset_name}`,
        `Warehouse: ${warehouseName}`,
        `Location: ${a.location || "Not specified"}`,
      ].join("\n");
      const svg = await QRCode.toString(payload, { type: "svg", margin: 2 });
      out.push({
        ...a,
        warehouse_name: warehouseName,
        tracking_payload: payload,
        tracking_qr_svg: svg,
      });
    }
    res.json({ items: out });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/suppliers", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    const items = Array.from(store.suppliers.values())
      .map((s) => ({ ...s, overall: supplierOverall(s) }))
      .sort((a, b) => b.overall - a.overall);
    res.json({ items });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.put("/api/suppliers/:id", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_PROCUREMENT);
    const sid = getIdParam(req, res, "supplier ID");
    if (!sid) return;
    if (!isPlainObject(req.body)) return res.status(400).json({ detail: "A valid supplier object is required." });
    const updated = await updateSupplierDb(sid, req.body, req.authUser);
    if (!updated) return res.status(404).json({ detail: "Supplier not found." });
    clearResponseCache();
    res.json({ ok: true, supplier: updated, message: "Supplier updated." });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/purchase-orders", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    const byPo = new Map();
    for (const i of store.purchase_order_items) {
      const p = store.products.get(i.product_id);
      const enriched = { ...i, product_name: p ? p.product_name : i.product_id, sku: p ? p.sku : "" };
      if (!byPo.has(i.po_id)) byPo.set(i.po_id, []);
      byPo.get(i.po_id).push(enriched);
    }
    const items = Array.from(store.purchase_orders.values())
      .sort((a, b) => String(b.order_date).localeCompare(String(a.order_date)))
      .map((po) => {
        const s = store.suppliers.get(po.supplier_id);
        const w = store.warehouses.get(po.warehouse_id);
        return {
          ...po,
          supplier_name: s ? s.supplier_name : po.supplier_id,
          warehouse_name: w ? w.warehouse_name : po.warehouse_id,
          items: byPo.get(po.po_id) || [],
        };
      });
    res.json({ items });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post("/api/purchase-orders/:id/receive", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, new Set([...ROLE_PROCUREMENT, ...ROLE_OPERATIONS]));
    const poId = getIdParam(req, res, "purchase order ID");
    if (!poId) return;
    const notes = isPlainObject(req.body) && typeof req.body.notes === "string" ? req.body.notes : "";
    const result = await receivePurchaseOrderDb(poId, req.authUser, notes);
    if (!result) return res.status(404).json({ detail: "Purchase order not found." });
    clearResponseCache();
    res.json(result);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.delete("/api/purchase-orders/:id", requireAuth, async (req, res) => {
  try {
    requireRole(req.authUser, ROLE_PROCUREMENT);
    const poId = getIdParam(req, res, "purchase order ID");
    if (!poId) return;
    const deleted = await deletePurchaseOrderDb(poId, req.authUser);
    if (!deleted) return res.status(404).json({ detail: "Purchase order not found." });
    clearResponseCache();
    res.json({ ok: true, message: "Purchase order deleted." });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/goods-receipts", requireAuth, async (_req, res) => {
  try {
    res.json({ items: await listGoodsReceiptsDb() });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/forecast", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    res.json(demandForecasts(store));
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/festivals", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    const items = Array.from(store.festivals.values())
      .sort((a, b) => String(a.start_date || "").localeCompare(String(b.start_date || "")))
      .map((f) => ({ ...f, days: daysUntil(f.start_date) }));
    res.json({ items });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/festivals/:id", requireAuth, async (req, res) => {
  try {
    const fid = getIdParam(req, res, "festival ID");
    if (!fid) return;
    const store = await loadWorkspaceSnapshot();
    const fest = store.festivals.get(fid);
    if (!fest) return res.status(404).json({ detail: "Festival not found." });
    const items = catalog(store);
    const byId = new Map(items.map((x) => [x.product_id, x]));
    const table = [];
    for (const d of store.festival_demand.values()) {
      if (d.festival_id !== fid) continue;
      const p = byId.get(d.product_id);
      if (!p) continue;
      table.push({
        ...d,
        product_name: p.product_name,
        sku: p.sku,
        unit_cost: p.unit_cost,
        current_stock: p.current_stock,
        predicted: p.predicted_demand,
        risk: p.stockout.level,
        probability: p.stockout.probability,
        recommended: p.recommended_qty,
      });
    }
    res.json({
      festival: { ...fest, days: daysUntil(fest.start_date) },
      products: table,
      demand_lift: Math.round((Number(fest.expected_demand_multiplier) - 1) * 100),
      affected: table.length,
      at_risk: table.filter((p) => p.risk === "HIGH" || p.risk === "CRITICAL").length,
      estimated_revenue: Math.round(table.reduce((s, p) => s + p.festival_demand * p.unit_cost, 0)),
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/risks", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    const items = catalog(store);
    const buckets = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    for (const p of items) buckets[p.stockout.level] = (buckets[p.stockout.level] || 0) + 1;
    res.json({
      summary: buckets,
      stockouts: items.filter((p) => p.stockout.level === "HIGH" || p.stockout.level === "CRITICAL"),
      overstocks: items.filter((p) => p.overstock.level !== "LOW"),
      anomalies: detectAnomalies(store),
      items,
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/analytics/rfm-portfolio", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    res.json(rfmPortfolio(store));
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/intelligence/recommendations", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    res.json(recommendationCenter(store));
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post("/api/simulation/run", requireAuth, async (req, res) => {
  try {
    if (!isPlainObject(req.body)) return res.status(400).json({ detail: "A valid simulation payload is required." });
    const store = await loadWorkspaceSnapshot();
    res.json(runSimulation(store, req.body));
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post("/api/ai/chat", requireAuth, rateLimit("ai-chat", 30, 60_000), async (req, res) => {
  try {
    const rawMessage = req.body?.message;
    if (typeof rawMessage !== "string") {
      return res.status(400).json({
        reply: "Please enter a valid text question for IntellStock Copilot.",
        provider: "gemini",
        cached: false,
        error: true,
        retryable: false,
        error_code: "invalid_request",
        http_status: 400,
      });
    }
    const history = Array.isArray(req.body?.history) ? req.body.history.slice(-20) : [];
    const store = await loadWorkspaceSnapshot();
    const result = await generateResponse(store, rawMessage, history, "shared_workspace");
    const rawStatus = Number(result?.http_status);
    const status = Number.isInteger(rawStatus) && rawStatus >= 200 && rawStatus <= 599 ? rawStatus : 200;
    res.status(status).json(result);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.post("/api/ai/action/confirm", requireAuth, async (req, res) => {
  const action = req.body?.action;
  if (!action || typeof action !== "object" || Array.isArray(action)) {
    return res.status(400).json({ detail: "A valid action object is required." });
  }
  const actionType = action.type;
  try {
    let result;
    if (actionType === "CANCEL_PURCHASE_ORDER") {
      requireRole(req.authUser, ROLE_PROCUREMENT);
      result = await cancelPurchaseOrderDb(action.po_id, req.authUser);
    } else if (actionType === "PURCHASE_REQUEST") {
      requireRole(req.authUser, ROLE_PROCUREMENT);
      result = await confirmCopilotActionDb(action, req.authUser);
    } else if (actionType === "STOCK_IN") {
      requireRole(req.authUser, ROLE_OPERATIONS);
      result = await confirmCopilotActionDb(action, req.authUser);
    } else {
      return res.status(400).json({ detail: "Unsupported action type." });
    }
    if (!result.ok) return res.status(400).json({ detail: result.message || "Action failed." });
    clearResponseCache();
    res.json(result);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/reports", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    const items = catalog(store);
    const recs = recommendationCenter(store);
    res.json({
      reports: [
        { id: "inventory", name: "Inventory Report", rows: items.length },
        { id: "warehouse", name: "Warehouse Report", rows: store.warehouses.size },
        { id: "supplier", name: "Supplier Report", rows: store.suppliers.size },
        { id: "procurement", name: "Procurement Report", rows: store.purchase_orders.size },
        { id: "forecast", name: "Forecast Report", rows: items.length },
        { id: "festival", name: "Festival Report", rows: store.festivals.size },
        { id: "risk", name: "Risk Report", rows: items.filter((p) => p.stockout.probability >= 35).length },
        { id: "ai", name: "AI Recommendation Report", rows: (recs.reorders || []).length + (recs.routes || []).length },
      ],
    });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/reports/:name.csv", requireAuth, async (_req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    const items = catalog(store);
    const csv = toCsv(
      ["sku", "product", "warehouse", "stock", "forecast", "risk", "recommended"],
      items.map((p) => [
        safeCsvCell(p.sku),
        safeCsvCell(p.product_name),
        safeCsvCell(p.warehouse_name),
        p.current_stock,
        p.predicted_demand,
        safeCsvCell(p.stockout.level),
        p.recommended_qty,
      ])
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="inventory-report.csv"');
    res.send(csv);
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/audit", requireAuth, async (_req, res) => {
  try {
    res.json({ items: await listAuditLogsDb(200) });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/users", requireAuth, async (_req, res) => {
  try {
    const [items, roleList] = await Promise.all([listUsers(), listRoles()]);
    res.json({ items, roles: roleList });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/roles", requireAuth, async (_req, res) => {
  try {
    res.json({ items: await listRoles() });
  } catch (err) {
    handleRouteError(res, err);
  }
});

app.get("/api/search", requireAuth, async (req, res) => {
  try {
    const store = await loadWorkspaceSnapshot();
    const q = String(req.query.q || "").trim().toLowerCase();
    const products = Array.from(store.products.values())
      .filter((p) => String(p.product_name || "").toLowerCase().includes(q) || String(p.sku || "").toLowerCase().includes(q))
      .map((p) => ({ product_id: p.product_id, sku: p.sku, product_name: p.product_name }));
    const warehouses = Array.from(store.warehouses.values())
      .filter((w) => String(w.warehouse_name || "").toLowerCase().includes(q))
      .map((w) => ({ warehouse_id: w.warehouse_id, warehouse_name: w.warehouse_name }));
    const suppliers = Array.from(store.suppliers.values())
      .filter((s) => String(s.supplier_name || "").toLowerCase().includes(q))
      .map((s) => ({ supplier_id: s.supplier_id, supplier_name: s.supplier_name }));
    const assets = Array.from(store.assets.values())
      .filter((a) => String(a.asset_name || "").toLowerCase().includes(q))
      .map((a) => ({ asset_id: a.asset_id, asset_name: a.asset_name }));
    const purchase_orders = Array.from(store.purchase_orders.values())
      .filter((po) => String(po.po_id || "").toLowerCase().includes(q))
      .map((po) => ({ po_id: po.po_id, status: po.status }));
    res.json({ products, warehouses, suppliers, assets, purchase_orders });
  } catch (err) {
    handleRouteError(res, err);
  }
});

// Unknown API routes -> JSON 404
app.use("/api", (_req, res) => {
  res.status(404).json({ detail: "Not found." });
});

// Static assets & SPA fallback
app.use(express.static(STATIC_DIR, { etag: true, maxAge: 0 }));

app.use((_req, res) => {
  res.sendFile(path.join(STATIC_DIR, "index.html"), (err) => {
    if (err && !res.headersSent) {
      console.error("[STATIC] Failed to send index.html:", err?.message || err);
      res.status(500).send("Unable to load application.");
    }
  });
});

app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  console.error("API error:", err);
  res.status(500).json({ error: "Internal server error", message: "An unexpected error occurred" });
});

const nginxPort = Number.parseInt(process.env.NGINX_PORT || "", 10);
const defaultAppPort = Number.parseInt(process.env.DEFAULT_APP_PORT || "3000", 10);
const envPort = Number.parseInt(process.env.PORT || "", 10);
const PORT =
  Number.isFinite(envPort) && envPort > 0 && envPort !== nginxPort
    ? envPort
    : Number.isFinite(defaultAppPort) && defaultAppPort > 0
      ? defaultAppPort
      : 3000;

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`IntellStock running at http://localhost:${PORT} (0.0.0.0:${PORT})`);
});

server.on("error", (err) => {
  console.error(`Failed to start IntellStock server on port ${PORT}:`, err);
  process.exit(1);
});

let shuttingDown = false;
async function shutdown(reason, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[SERVER] Shutting down (${reason})...`);
  const timer = setTimeout(() => process.exit(exitCode), 3000);
  timer.unref();
  server.close(async () => {
    try {
      await pool.end();
    } catch (err) {
      console.error("[DB] Error closing PostgreSQL pool:", err?.message || err);
    }
    clearTimeout(timer);
    process.exit(exitCode);
  });
}

process.on("unhandledRejection", (reason) => {
  console.error("[PROCESS] Unhandled promise rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[PROCESS] Uncaught exception:", err);
  void shutdown("uncaughtException", 1);
});

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    void shutdown(signal, 0);
  });
}
