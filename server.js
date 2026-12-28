import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import QRCode from "qrcode";

import { demandForecasts } from "./lib/aiEngine.js";
import { safeCsvCell, toCsv } from "./lib/csv.js";
import { datasetStatus, importDataset, validateDataset } from "./lib/datasetImport.js";
import { clearResponseCache, generateResponse, loadEnv } from "./lib/groqCopilot.js";
import {
  cancelPurchaseOrder,
  catalog,
  confirmAction,
  daysUntil,
  deletePurchaseOrder,
  detectAnomalies,
  productIntel,
  recommendationCenter,
  rfmPortfolio,
  runSimulation,
  supplierOverall,
  utilization,
} from "./lib/logic.js";
import { createProduct, deleteProduct, updateProduct } from "./lib/productManagement.js";
import {
  createBaseStore,
  createWorkspace,
  nowIsoSeconds,
  recalcWarehouseUsedCapacity,
  shortId,
  verifyPassword,
} from "./lib/store.js";

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.dirname(__filename);
const STATIC_DIR = path.join(ROOT, "static");

loadEnv(ROOT);

const app = express();
const baseStore = createBaseStore();
const sessions = new Map(); // token -> user
const workspaces = new Map(); // token -> workspace store

const ROLE_OPERATIONS = new Set(["ADMIN", "WAREHOUSE_MANAGER", "OPERATOR", "OPERATIONS"]);
const ROLE_PROCUREMENT = new Set(["ADMIN", "PROCUREMENT_MANAGER", "PROCUREMENT"]);
const ROLE_ADMIN = new Set(["ADMIN"]);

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
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Workspace-Token");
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

function requireAuth(req, res, next) {
  try {
    const token = getRequestToken(req);
    const user = sessions.get(token);
    if (!user) return res.status(401).json({ detail: "Please sign in again." });
    req.authToken = token;
    req.authUser = user;
    req.store = workspaces.get(token) || baseStore;
    next();
  } catch (err) {
    return res.status(err.status || 403).json({ detail: err.message });
  }
}

function requireRole(user, allowed) {
  if (!allowed.has(user.role)) {
    throw Object.assign(new Error("Your role is not allowed to perform this action."), { status: 403 });
  }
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
  const festivals = Array.from(store.festivals.values()).sort((a, b) => a.start_date.localeCompare(b.start_date));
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

function moveStock(store, body, user, kind) {
  const productId = body.product_id;
  const warehouseId = body.warehouse_id;
  const inv = store.inventory.get(`${productId}::${warehouseId}`);
  if (!inv) return { status: 400, data: { detail: "Inventory record not found." } };
  if (typeof body.quantity === "boolean") {
    return { status: 400, data: { detail: "Quantity must be a positive whole number." } };
  }
  const rawQty = Number(body.quantity || 0);
  if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty > 1_000_000) {
    return { status: 400, data: { detail: "Quantity must be a positive whole number within bounds." } };
  }
  const qty = Math.trunc(rawQty);
  if (qty <= 0) return { status: 400, data: { detail: "Quantity must be greater than 0." } };

  const old = inv.current_stock;
  const avail = old - inv.reserved_stock - inv.damaged_stock;
  if ((kind === "STOCK_OUT" || kind === "TRANSFER") && qty > avail) {
    return { status: 400, data: { detail: "Available stock is lower than the requested quantity." } };
  }

  const now = nowIsoSeconds();
  let updated = old;
  let destId = null;

  if (kind === "STOCK_IN") {
    updated = old + qty;
    inv.current_stock = updated;
    inv.last_updated = now;
  } else if (kind === "STOCK_OUT") {
    updated = old - qty;
    inv.current_stock = updated;
    inv.last_updated = now;
  } else {
    destId = body.to_warehouse_id;
    if (destId === warehouseId) {
      return { status: 400, data: { detail: "Choose a different destination warehouse." } };
    }
    const dest = store.inventory.get(`${productId}::${destId}`);
    if (!dest) {
      return { status: 400, data: { detail: "That product is not stocked in the destination warehouse." } };
    }
    updated = old - qty;
    inv.current_stock = updated;
    inv.last_updated = now;
    dest.current_stock += qty;
    dest.last_updated = now;
  }

  store.inventory_transactions.push({
    transaction_id: shortId("TX", 8),
    product_id: productId,
    warehouse_id: warehouseId,
    to_warehouse_id: destId,
    transaction_type: kind,
    quantity: qty,
    reference_id: body.reference || null,
    performed_by: user.full_name,
    timestamp: now,
    reason: body.reason || "Manual",
  });
  store.audit_logs.push({
    audit_id: shortId("AUD", 8),
    user_id: user.user_id,
    action: kind,
    entity_type: "inventory",
    entity_id: productId,
    old_value: String(old),
    new_value: String(updated),
    timestamp: now,
  });
  recalcWarehouseUsedCapacity(store, destId ? [warehouseId, destId] : [warehouseId]);
  clearResponseCache();
  return { status: 200, data: { ok: true, message: `${kind.replace("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())} recorded.` } };
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

// Public auth + onboarding routes
app.post("/api/auth/login", (req, res) => {
  const username = String(req.body?.username || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const user = baseStore.users.get(username);
  if (!user || !verifyPassword(password, user.password)) {
    return res.status(400).json({ detail: "Those credentials were not recognised." });
  }
  const token = crypto.randomUUID().replace(/-/g, "");
  sessions.set(token, user);
  res.json({
    token,
    user: {
      user_id: user.user_id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      email: user.email,
    },
  });
});

app.get("/api/dataset/sample.csv", (_req, res) => {
  const samplePath = path.join(ROOT, "dataset", "dataset.csv");
  if (!fs.existsSync(samplePath)) {
    return res.status(404).json({ detail: "The working sample CSV is missing from dataset/dataset.csv." });
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.sendFile(samplePath);
});

// Authenticated routes
app.post("/api/auth/logout", requireAuth, (req, res) => {
  workspaces.delete(req.authToken);
  sessions.delete(req.authToken);
  res.json({ ok: true });
});

app.get("/api/dataset/status", requireAuth, (req, res) => {
  const ws = workspaces.get(req.authToken);
  res.json(ws ? datasetStatus(ws) : { loaded: false, imported_at: null, products: 0 });
});

app.post("/api/workspace/reset", requireAuth, (req, res) => {
  try {
    requireRole(req.authUser, ROLE_ADMIN);
    workspaces.delete(req.authToken);
    res.json({ ok: true, message: "In-memory workspace cleared." });
  } catch (err) {
    res.status(err.status || 403).json({ detail: err.message });
  }
});

app.post("/api/dataset/validate", requireAuth, (req, res) => {
  try {
    const report = validateDataset(req.body?.csv_text ?? "");
    res.status(report.valid ? 200 : 400).json({ ok: report.valid, report });
  } catch (err) {
    res.status(400).json({ detail: err.message });
  }
});

app.post("/api/dataset/import", requireAuth, (req, res) => {
  try {
    requireRole(req.authUser, new Set([...ROLE_OPERATIONS, ...ROLE_PROCUREMENT]));
    const ws = createWorkspace();
    const result = importDataset(ws, req.body?.csv_text ?? "", req.authUser);
    workspaces.set(req.authToken, ws);
    clearResponseCache();
    res.json({ ok: true, dataset: result, message: "Dataset imported successfully." });
  } catch (err) {
    res.status(err.status || 400).json({ detail: err.message });
  }
});

app.get("/api/dashboard", requireAuth, (req, res) => {
  res.json(buildDashboard(req.store, String(req.query.warehouse || "ALL")));
});

app.get("/api/inventory", requireAuth, (req, res) => {
  let items = catalog(req.store);
  const warehouse = String(req.query.warehouse || "ALL");
  const risk = String(req.query.risk || "ALL");
  const q = String(req.query.q || "").toLowerCase();
  if (warehouse !== "ALL") items = items.filter((p) => p.warehouse_id === warehouse);
  if (risk !== "ALL") items = items.filter((p) => p.stockout.level === risk);
  if (q) items = items.filter((p) => p.product_name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q));
  res.json({ items });
});

app.get("/api/products", requireAuth, (req, res) => {
  let items = catalog(req.store);
  const q = String(req.query.q || "").toLowerCase();
  if (q) {
    items = items.filter(
      (p) =>
        p.product_name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }
  res.json({ items });
});

app.post("/api/products", requireAuth, (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    const product = createProduct(req.store, req.body || {}, req.authUser);
    res.json({ ok: true, product, message: "Product added to the catalogue." });
  } catch (err) {
    res.status(err.status || 400).json({ detail: err.message });
  }
});

app.get("/api/products/:id", requireAuth, (req, res) => {
  const pid = req.params.id;
  const item = productIntel(req.store, pid);
  if (!item) return res.status(404).json({ detail: "Product not found." });
  const history = req.store.inventory_transactions
    .filter((t) => t.product_id === pid)
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .map((t) => {
      const w = req.store.warehouses.get(t.warehouse_id);
      return { ...t, warehouse_name: w ? w.warehouse_name : t.warehouse_id };
    });
  res.json({ product: item, history });
});

app.put("/api/products/:id", requireAuth, (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    const product = updateProduct(req.store, req.params.id, req.body || {}, req.authUser);
    if (!product) return res.status(404).json({ detail: "Product not found." });
    res.json({ ok: true, product, message: "Product updated." });
  } catch (err) {
    res.status(err.status || 400).json({ detail: err.message });
  }
});

app.delete("/api/products/:id", requireAuth, (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    const deleted = deleteProduct(req.store, req.params.id, req.authUser);
    if (!deleted) return res.status(404).json({ detail: "Product not found." });
    res.json({ ok: true, message: "Product deleted." });
  } catch (err) {
    res.status(err.status || 403).json({ detail: err.message });
  }
});

app.post("/api/inventory/stock-in", requireAuth, (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    const r = moveStock(req.store, req.body || {}, req.authUser, "STOCK_IN");
    res.status(r.status).json(r.data);
  } catch (err) {
    res.status(err.status || 403).json({ detail: err.message });
  }
});

app.post("/api/inventory/stock-out", requireAuth, (req, res) => {
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    const r = moveStock(req.store, req.body || {}, req.authUser, "STOCK_OUT");
    res.status(r.status).json(r.data);
  } catch (err) {
    res.status(err.status || 403).json({ detail: err.message });
  }
});

app.post("/api/inventory/transfer", requireAuth, (req, res) => {
  if (!req.body?.to_warehouse_id) {
    return res.status(400).json({ detail: "Choose a destination warehouse." });
  }
  try {
    requireRole(req.authUser, ROLE_OPERATIONS);
    const r = moveStock(req.store, req.body || {}, req.authUser, "TRANSFER");
    res.status(r.status).json(r.data);
  } catch (err) {
    res.status(err.status || 403).json({ detail: err.message });
  }
});

app.get("/api/warehouses", requireAuth, (req, res) => {
  const whs = Array.from(req.store.warehouses.values());
  const zones = Array.from(req.store.warehouse_zones.values());
  const items = catalog(req.store);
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
});

app.get("/api/assets", requireAuth, async (req, res) => {
  const list = Array.from(req.store.assets.values()).sort((a, b) => a.asset_name.localeCompare(b.asset_name));
  const out = [];
  for (const a of list) {
    const w = req.store.warehouses.get(a.warehouse_id);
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
});

app.get("/api/suppliers", requireAuth, (req, res) => {
  const items = Array.from(req.store.suppliers.values())
    .map((s) => ({ ...s, overall: supplierOverall(s) }))
    .sort((a, b) => b.overall - a.overall);
  res.json({ items });
});

app.get("/api/purchase-orders", requireAuth, (req, res) => {
  const byPo = new Map();
  for (const i of req.store.purchase_order_items) {
    const p = req.store.products.get(i.product_id);
    const enriched = { ...i, product_name: p ? p.product_name : i.product_id, sku: p ? p.sku : "" };
    if (!byPo.has(i.po_id)) byPo.set(i.po_id, []);
    byPo.get(i.po_id).push(enriched);
  }
  const items = Array.from(req.store.purchase_orders.values())
    .sort((a, b) => String(b.order_date).localeCompare(String(a.order_date)))
    .map((po) => {
      const s = req.store.suppliers.get(po.supplier_id);
      const w = req.store.warehouses.get(po.warehouse_id);
      return {
        ...po,
        supplier_name: s ? s.supplier_name : po.supplier_id,
        warehouse_name: w ? w.warehouse_name : po.warehouse_id,
        items: byPo.get(po.po_id) || [],
      };
    });
  res.json({ items });
});

app.delete("/api/purchase-orders/:id", requireAuth, (req, res) => {
  try {
    requireRole(req.authUser, ROLE_PROCUREMENT);
    const deleted = deletePurchaseOrder(req.store, req.params.id, req.authUser);
    if (!deleted) return res.status(404).json({ detail: "Purchase order not found." });
    res.json({ ok: true, message: "Purchase order deleted." });
  } catch (err) {
    res.status(err.status || 403).json({ detail: err.message });
  }
});

app.get("/api/forecast", requireAuth, (req, res) => {
  res.json(demandForecasts(req.store));
});

app.get("/api/festivals", requireAuth, (req, res) => {
  const items = Array.from(req.store.festivals.values())
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .map((f) => ({ ...f, days: daysUntil(f.start_date) }));
  res.json({ items });
});

app.get("/api/festivals/:id", requireAuth, (req, res) => {
  const fid = req.params.id;
  const fest = req.store.festivals.get(fid);
  if (!fest) return res.status(404).json({ detail: "Festival not found." });
  const items = catalog(req.store);
  const byId = new Map(items.map((x) => [x.product_id, x]));
  const table = [];
  for (const d of req.store.festival_demand.values()) {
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
});

app.get("/api/risks", requireAuth, (req, res) => {
  const items = catalog(req.store);
  const buckets = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  for (const p of items) buckets[p.stockout.level] = (buckets[p.stockout.level] || 0) + 1;
  res.json({
    summary: buckets,
    stockouts: items.filter((p) => p.stockout.level === "HIGH" || p.stockout.level === "CRITICAL"),
    overstocks: items.filter((p) => p.overstock.level !== "LOW"),
    anomalies: detectAnomalies(req.store),
    items,
  });
});

app.get("/api/analytics/rfm-portfolio", requireAuth, (req, res) => {
  res.json(rfmPortfolio(req.store));
});

app.get("/api/intelligence/recommendations", requireAuth, (req, res) => {
  res.json(recommendationCenter(req.store));
});

app.post("/api/simulation/run", requireAuth, (req, res) => {
  try {
    res.json(runSimulation(req.store, req.body || {}));
  } catch (err) {
    res.status(400).json({ detail: err.message });
  }
});

app.post("/api/ai/chat", requireAuth, async (req, res) => {
  const result = await generateResponse(req.store, req.body?.message || "", req.body?.history, req.authToken);
  res.status(Number(result.http_status || 200)).json(result);
});

app.post("/api/ai/action/confirm", requireAuth, (req, res) => {
  const action = req.body?.action || {};
  const actionType = action && typeof action === "object" ? action.type : null;
  try {
    let result;
    if (actionType === "CANCEL_PURCHASE_ORDER") {
      requireRole(req.authUser, ROLE_PROCUREMENT);
      result = cancelPurchaseOrder(req.store, action.po_id, req.authUser.full_name, req.authUser.user_id);
    } else if (actionType === "PURCHASE_REQUEST") {
      requireRole(req.authUser, ROLE_PROCUREMENT);
      result = confirmAction(req.store, action, req.authUser.full_name, req.authUser.user_id);
    } else if (actionType === "STOCK_IN") {
      requireRole(req.authUser, ROLE_OPERATIONS);
      result = confirmAction(req.store, action, req.authUser.full_name, req.authUser.user_id);
    } else {
      return res.status(400).json({ detail: "Unsupported action type." });
    }
    if (!result.ok) return res.status(400).json({ detail: result.message || "Action failed." });
    clearResponseCache();
    res.json(result);
  } catch (err) {
    res.status(err.status || 403).json({ detail: err.message });
  }
});

app.get("/api/reports", requireAuth, (req, res) => {
  const items = catalog(req.store);
  const recs = recommendationCenter(req.store);
  res.json({
    reports: [
      { id: "inventory", name: "Inventory Report", rows: items.length },
      { id: "warehouse", name: "Warehouse Report", rows: req.store.warehouses.size },
      { id: "supplier", name: "Supplier Report", rows: req.store.suppliers.size },
      { id: "procurement", name: "Procurement Report", rows: req.store.purchase_orders.size },
      { id: "forecast", name: "Forecast Report", rows: items.length },
      { id: "festival", name: "Festival Report", rows: req.store.festivals.size },
      { id: "risk", name: "Risk Report", rows: items.filter((p) => p.stockout.probability >= 35).length },
      { id: "ai", name: "AI Recommendation Report", rows: (recs.reorders || []).length + (recs.routes || []).length },
    ],
  });
});

app.get("/api/reports/:name.csv", requireAuth, (req, res) => {
  const items = catalog(req.store);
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
});

app.get("/api/audit", requireAuth, (req, res) => {
  const userById = new Map(Array.from(baseStore.users.values()).map((u) => [u.user_id, u]));
  const items = req.store.audit_logs
    .slice()
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .map((a) => ({ ...a, full_name: userById.get(a.user_id)?.full_name || null }));
  res.json({ items });
});

app.get("/api/users", requireAuth, (_req, res) => {
  const items = Array.from(baseStore.users.values()).map((u) => ({
    user_id: u.user_id,
    username: u.username,
    full_name: u.full_name,
    role: u.role,
    email: u.email,
  }));
  res.json({ items });
});

app.get("/api/search", requireAuth, (req, res) => {
  const q = String(req.query.q || "").toLowerCase();
  const products = Array.from(req.store.products.values())
    .filter((p) => p.product_name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
    .map((p) => ({ product_id: p.product_id, sku: p.sku, product_name: p.product_name }));
  const warehouses = Array.from(req.store.warehouses.values())
    .filter((w) => w.warehouse_name.toLowerCase().includes(q))
    .map((w) => ({ warehouse_id: w.warehouse_id, warehouse_name: w.warehouse_name }));
  const suppliers = Array.from(req.store.suppliers.values())
    .filter((s) => s.supplier_name.toLowerCase().includes(q))
    .map((s) => ({ supplier_id: s.supplier_id, supplier_name: s.supplier_name }));
  const assets = Array.from(req.store.assets.values())
    .filter((a) => a.asset_name.toLowerCase().includes(q))
    .map((a) => ({ asset_id: a.asset_id, asset_name: a.asset_name }));
  const purchase_orders = Array.from(req.store.purchase_orders.values())
    .filter((po) => po.po_id.toLowerCase().includes(q))
    .map((po) => ({ po_id: po.po_id, status: po.status }));
  res.json({ products, warehouses, suppliers, assets, purchase_orders });
});

// Unknown API routes -> JSON 404
app.use("/api", (_req, res) => {
  res.status(404).json({ detail: "Not found." });
});

// Static assets & SPA fallback
app.use(express.static(STATIC_DIR, { etag: true, maxAge: 0 }));

app.use((_req, res) => {
  res.sendFile(path.join(STATIC_DIR, "index.html"));
});

app.use((err, _req, res, _next) => {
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

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
