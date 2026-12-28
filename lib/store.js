import crypto from "node:crypto";

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const digest = crypto.pbkdf2Sync(String(password), salt, 200000, 32, "sha256");
  return `pbkdf2_sha256$200000$${salt.toString("hex")}$${digest.toString("hex")}`;
}

export function verifyPassword(password, stored) {
  try {
    const parts = String(stored || "").split("$");
    if (parts.length !== 4) return false;
    const [scheme, roundsStr, saltHex, digestHex] = parts;
    if (scheme !== "pbkdf2_sha256") return false;
    const rounds = Number.parseInt(roundsStr, 10);
    if (!Number.isFinite(rounds) || rounds <= 0) return false;
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(digestHex, "hex");
    const candidate = crypto.pbkdf2Sync(String(password || ""), salt, rounds, expected.length, "sha256");
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export function createWorkspace() {
  return {
    users: new Map(),
    warehouses: new Map(),
    warehouse_zones: new Map(),
    suppliers: new Map(),
    products: new Map(),
    inventory: new Map(),
    inventory_transactions: [],
    assets: new Map(),
    festivals: new Map(),
    festival_demand: new Map(), // key: `${festival_id}::${product_id}::${year}`
    purchase_orders: new Map(),
    purchase_order_items: [],
    forecasts: new Map(),
    notifications: [],
    audit_logs: [],
    demand_points: [],
    app_settings: new Map(),
  };
}

export function clearBusinessData(store) {
  store.inventory_transactions = [];
  store.purchase_order_items = [];
  store.purchase_orders.clear();
  store.festival_demand.clear();
  store.forecasts.clear();
  store.inventory.clear();
  store.products.clear();
  store.assets.clear();
  store.warehouse_zones.clear();
  store.warehouses.clear();
  store.suppliers.clear();
  store.festivals.clear();
  store.demand_points = [];
  store.notifications = [];
  store.audit_logs = [];
}

export function nowIsoSeconds() {
  return new Date().toISOString().slice(0, 19);
}

export function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

export function shortId(prefix, len = 8) {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, len)}`;
}

export function recalcWarehouseUsedCapacity(store, warehouseIds = null) {
  const targets = warehouseIds
    ? new Set(Array.isArray(warehouseIds) ? warehouseIds : [warehouseIds])
    : null;
  const totals = new Map();
  for (const inv of store.inventory.values()) {
    totals.set(inv.warehouse_id, (totals.get(inv.warehouse_id) || 0) + (inv.current_stock || 0));
  }
  for (const [wid, wh] of store.warehouses.entries()) {
    if (targets && !targets.has(wid)) continue;
    wh.used_capacity = totals.get(wid) || 0;
  }
}

export function createBaseStore() {
  const store = createWorkspace();
  const demoUsers = [
    { user_id: "U-001", username: "alex", password: hashPassword("intellstock123"), full_name: "Alex Mehta", role: "WAREHOUSE_MANAGER", email: "alex@intellstock.ai" },
    { user_id: "U-002", username: "admin", password: hashPassword("123"), full_name: "IntellStock Administrator", role: "ADMIN", email: "admin@intellstock.ai" },
    { user_id: "U-003", username: "ravi", password: hashPassword("proc123"), full_name: "Ravi Iyer", role: "PROCUREMENT_MANAGER", email: "ravi@intellstock.ai" },
    { user_id: "U-004", username: "neha", password: hashPassword("ops123"), full_name: "Neha Kapoor", role: "OPERATOR", email: "neha@intellstock.ai" },
    { user_id: "U-005", username: "viewer", password: hashPassword("view123"), full_name: "Arun Das", role: "VIEWER", email: "arun@intellstock.ai" },
  ];
  for (const u of demoUsers) {
    store.users.set(u.username, u);
  }
  return store;
}
