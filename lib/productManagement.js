import { nowIsoSeconds, recalcWarehouseUsedCapacity, shortId } from "./store.js";
import { productIntel } from "./logic.js";

const EDITABLE_ROLES = new Set(["ADMIN", "WAREHOUSE_MANAGER", "PROCUREMENT_MANAGER", "OPERATOR", "OPERATIONS"]);

export function requireProductManager(user) {
  if (!user) throw Object.assign(new Error("Please sign in again."), { status: 401 });
  if (!EDITABLE_ROLES.has(user.role)) {
    throw Object.assign(new Error("Your role cannot manage products."), { status: 403 });
  }
}

function cleanText(value, label, required = true) {
  const text = String(value ?? "").trim();
  if (required && !text) throw new Error(`${label} is required.`);
  return text;
}

function validateNumber(value, label, minimum = 0) {
  if (typeof value === "boolean") throw new Error(`${label} must be a number.`);
  const number = Number(value);
  if (!Number.isFinite(number) || number > 1_000_000_000) {
    throw new Error(`${label} must be a finite bounded number.`);
  }
  if (number < minimum) throw new Error(`${label} must be at least ${minimum}.`);
  return number;
}

function generateSku(name) {
  const letters = String(name || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6) || "PRODUCT";
  return `${letters}-${shortId("", 5).slice(1).toUpperCase()}`;
}

function parsePayload(data) {
  const name = cleanText(data.product_name, "Product name");
  const price = validateNumber(data.selling_price, "Price", 0);
  const rawQty = validateNumber(data.quantity, "Quantity", 0);
  const quantity = Math.trunc(rawQty);
  if (rawQty !== quantity) throw new Error("Quantity must be a whole number.");
  return {
    product_name: name,
    product_description: cleanText(data.product_description, "Description", false),
    category: cleanText(data.category, "Category"),
    selling_price: price,
    quantity,
    image_url: cleanText(data.image_url, "Image URL", false),
  };
}

export function createProduct(store, data, user) {
  requireProductManager(user);
  const item = parsePayload(data);
  const product_id = shortId("P", 10).toUpperCase();
  const now = nowIsoSeconds();
  const sku = generateSku(item.product_name);

  const warehouses = Array.from(store.warehouses.values()).sort((a, b) =>
    a.warehouse_name.localeCompare(b.warehouse_name)
  );
  const suppliers = Array.from(store.suppliers.values()).sort((a, b) =>
    a.supplier_name.localeCompare(b.supplier_name)
  );
  if (!warehouses.length || !suppliers.length) {
    throw new Error("Create at least one warehouse and supplier before adding a product.");
  }

  const warehouse_id = warehouses[0].warehouse_id;
  const supplier_id = suppliers[0].supplier_id;

  store.products.set(product_id, {
    product_id,
    sku,
    product_name: item.product_name,
    product_description: item.product_description,
    category: item.category,
    subcategory: "General",
    brand: "Manual entry",
    unit: "unit",
    unit_cost: Math.round(item.selling_price * 0.6 * 100) / 100,
    selling_price: item.selling_price,
    reorder_point: Math.max(1, Math.floor(item.quantity * 0.2)),
    safety_stock: Math.max(0, Math.floor(item.quantity * 0.1)),
    lead_time_days: 7,
    shelf_life_days: null,
    minimum_order_quantity: 1,
    maximum_stock: Math.max(1, item.quantity * 3),
    supplier_id,
    warehouse_id,
    status: "ACTIVE",
    image_url: item.image_url,
  });

  const invKey = `${product_id}::${warehouse_id}`;
  store.inventory.set(invKey, {
    inventory_id: shortId("INV", 10),
    product_id,
    warehouse_id,
    current_stock: item.quantity,
    reserved_stock: 0,
    damaged_stock: 0,
    in_transit_stock: 0,
    last_updated: now,
  });

  recalcWarehouseUsedCapacity(store, warehouse_id);

  store.forecasts.set(product_id, {
    product_id,
    predicted_demand: 0,
    lower_bound: 0,
    upper_bound: 0,
    confidence_score: 70,
    forecast_horizon_days: 30,
  });

  store.audit_logs.push({
    audit_id: shortId("AUD", 10),
    user_id: user.user_id,
    action: "CREATE_PRODUCT",
    entity_type: "product",
    entity_id: product_id,
    old_value: null,
    new_value: item.product_name,
    timestamp: now,
  });

  return productIntel(store, product_id);
}

export function updateProduct(store, productId, data, user) {
  requireProductManager(user);
  const existing = store.products.get(productId);
  if (!existing) return null;
  const item = parsePayload(data);
  const now = nowIsoSeconds();

  existing.product_name = item.product_name;
  existing.product_description = item.product_description;
  existing.category = item.category;
  existing.selling_price = item.selling_price;
  existing.unit_cost = Math.round(item.selling_price * 0.6 * 100) / 100;
  existing.image_url = item.image_url;
  existing.reorder_point = Math.max(1, Math.floor(item.quantity * 0.2));
  existing.safety_stock = Math.max(0, Math.floor(item.quantity * 0.1));
  existing.maximum_stock = Math.max(1, item.quantity * 3);

  const inv = store.inventory.get(`${productId}::${existing.warehouse_id}`);
  if (inv) {
    inv.current_stock = item.quantity;
    inv.last_updated = now;
  }

  recalcWarehouseUsedCapacity(store, existing.warehouse_id);

  store.audit_logs.push({
    audit_id: shortId("AUD", 10),
    user_id: user.user_id,
    action: "UPDATE_PRODUCT",
    entity_type: "product",
    entity_id: productId,
    old_value: null,
    new_value: item.product_name,
    timestamp: now,
  });

  return productIntel(store, productId);
}

export function deleteProduct(store, productId, user) {
  requireProductManager(user);
  const existing = store.products.get(productId);
  if (!existing) return false;
  const now = nowIsoSeconds();

  store.inventory_transactions = store.inventory_transactions.filter((t) => t.product_id !== productId);
  for (const [k, fd] of store.festival_demand.entries()) {
    if (fd.product_id === productId) store.festival_demand.delete(k);
  }
  store.purchase_order_items = store.purchase_order_items.filter((i) => i.product_id !== productId);
  store.forecasts.delete(productId);
  for (const [k, inv] of store.inventory.entries()) {
    if (inv.product_id === productId) store.inventory.delete(k);
  }
  store.products.delete(productId);
  recalcWarehouseUsedCapacity(store);

  store.audit_logs.push({
    audit_id: shortId("AUD", 10),
    user_id: user.user_id,
    action: "DELETE_PRODUCT",
    entity_type: "product",
    entity_id: productId,
    old_value: existing.product_name,
    new_value: null,
    timestamp: now,
  });

  return true;
}
