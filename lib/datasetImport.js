import { parseCsv } from "./csv.js";
import { clearBusinessData, nowIsoSeconds, shortId } from "./store.js";

const REQUIRED_COLUMNS = new Set([
  "sku", "product_name", "category", "selling_price", "current_stock", "warehouse_name", "supplier_name",
]);
const MAX_DATASET_BYTES = 10 * 1024 * 1024;
const MAX_DATASET_ROWS = 10_000;
const MAX_EXPANDED_TRANSACTIONS = 100_000;
const MAX_NUMERIC_VALUE = 1_000_000_000;

const HEADER_ALIASES = {
  sku: "sku",
  sku_code: "sku",
  product_code: "sku",
  item_code: "sku",
  item_sku: "sku",
  product_name: "product_name",
  product: "product_name",
  item_name: "product_name",
  item: "product_name",
  name: "product_name",
  category: "category",
  product_category: "category",
  selling_price: "selling_price",
  price: "selling_price",
  unit_price: "selling_price",
  sale_price: "selling_price",
  mrp: "selling_price",
  current_stock: "current_stock",
  stock: "current_stock",
  qty: "current_stock",
  quantity: "current_stock",
  on_hand: "current_stock",
  on_hand_qty: "current_stock",
  warehouse_name: "warehouse_name",
  warehouse: "warehouse_name",
  facility: "warehouse_name",
  supplier_name: "supplier_name",
  supplier: "supplier_name",
  vendor: "supplier_name",
  vendor_name: "supplier_name",
};

const ALL_OPTIONAL_COLUMNS = [
  "product_id", "product_description", "subcategory", "brand", "unit", "unit_cost",
  "reorder_point", "safety_stock", "lead_time_days", "shelf_life_days",
  "minimum_order_quantity", "maximum_stock", "product_status", "image_url",
  "inventory_id", "reserved_stock", "damaged_stock", "in_transit_stock", "last_updated",
  "warehouse_id", "warehouse_location", "total_capacity", "used_capacity",
  "warehouse_manager", "number_of_zones", "warehouse_status",
  "zone_id", "zone_name", "zone_utilization", "zone_inventory_value", "zone_risk", "zone_top_product",
  "supplier_id", "supplier_contact", "supplier_location", "reliability_score",
  "quality_score", "average_lead_time", "on_time_delivery_rate",
  "supplier_minimum_order_quantity", "payment_terms", "unit_cost_index", "supplier_status",
  "predicted_demand", "lower_bound", "upper_bound", "confidence_score", "forecast_horizon_days",
  "festival_id", "festival_name", "start_date", "end_date", "region", "festival_category",
  "historical_demand_multiplier", "expected_demand_multiplier", "festival_importance",
  "normal_demand", "festival_demand", "festival_demand_multiplier",
  "festival_start_date", "festival_end_date", "festival_region", "festival_date",
  "asset_id", "asset_name", "asset_type", "asset_location", "asset_purchase_date",
  "asset_value", "asset_status", "asset_maintenance_date", "asset_next_maintenance_date",
  "transaction_count", "last_transaction_date", "transaction_quantity",
];

const DATASET_IMPORT_ROLES = new Set([
  "ADMIN", "WAREHOUSE_MANAGER", "PROCUREMENT_MANAGER", "OPERATOR", "OPERATIONS", "PROCUREMENT",
]);

function canonHeader(name) {
  let key = String(name || "").trim().replace(/^\uFEFF/, "").toLowerCase();
  key = key.replace(/[\s\-/]+/g, "_").replace(/[^a-z0-9_]/g, "").replace(/_+/g, "_").replace(/^_|_$/g, "");
  return HEADER_ALIASES[key] || key;
}

export function parseCsvRows(csvText) {
  if (typeof csvText !== "string") throw new Error("Dataset must be CSV text.");
  if (Buffer.byteLength(csvText, "utf8") > MAX_DATASET_BYTES) {
    throw new Error("Dataset exceeds the 10 MB limit.");
  }
  const matrix = parseCsv(csvText);
  if (matrix.length === 0) return { columns: new Set(), rows: [] };
  const rawHeaders = matrix[0];
  const mapping = [];
  const used = new Set();
  for (let i = 0; i < rawHeaders.length; i++) {
    const canon = canonHeader(rawHeaders[i]);
    if (!canon || used.has(canon)) {
      mapping.push(null);
      continue;
    }
    mapping.push(canon);
    used.add(canon);
  }
  const rows = [];
  for (let r = 1; r < matrix.length; r++) {
    const raw = matrix[r];
    const row = {};
    let hasValue = false;
    for (let c = 0; c < mapping.length; c++) {
      const key = mapping[c];
      if (!key) continue;
      const val = raw[c] ?? "";
      row[key] = val;
      if (String(val).trim()) hasValue = true;
    }
    if (!hasValue) continue;
    if (rows.length >= MAX_DATASET_ROWS) {
      throw new Error(`Dataset cannot contain more than ${MAX_DATASET_ROWS} rows.`);
    }
    rows.push(row);
  }
  return { columns: used, rows };
}

export function datasetStatus(store) {
  if (!store) return { loaded: false, imported_at: null, products: 0 };
  const importedAt = store.app_settings.get("dataset_imported_at") || null;
  const products = store.products.size;
  return { loaded: Boolean(importedAt && products), imported_at: importedAt, products };
}

function getText(row, key, def = "") {
  return String(row[key] ?? def ?? "").trim();
}

function getNumber(row, key, rowNumber, def = 0) {
  const val = getText(row, key);
  if (!val) return def;
  const cleaned = val.replace(/\b(rs|inr|usd)\b/gi, "").replace(/[₹$€£,\s]/g, "");
  const num = Number(cleaned);
  if (Number.isNaN(num) || cleaned === "") throw new Error(`Row ${rowNumber}: ${key} must be a number.`);
  if (!Number.isFinite(num)) throw new Error(`Row ${rowNumber}: ${key} must be finite.`);
  if (num < 0) throw new Error(`Row ${rowNumber}: ${key} cannot be negative.`);
  if (num > MAX_NUMERIC_VALUE) throw new Error(`Row ${rowNumber}: ${key} is too large.`);
  return num;
}

function isValidYmd(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseIsoDate(value, rowNumber, column) {
  const text = String(value || "").trim();
  if (!text) return "";
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!isValidYmd(y, mo, d)) throw new Error(`Row ${rowNumber}: ${column} must be a valid date.`);
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  m = text.match(/^(\d{2})[/\-.](\d{2})[/\-.](\d{4})$/);
  if (m) {
    const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (isValidYmd(y, mo, d)) return `${m[3]}-${m[2]}-${m[1]}`;
  }
  m = text.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (isValidYmd(y, mo, d)) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  throw new Error(`Row ${rowNumber}: ${column} must be a date like YYYY-MM-DD (got '${text}').`);
}

function makeIdentifier(prefix, value, fallback) {
  const clean = String(value || "").toUpperCase().replace(/[^A-Z0-9_-]+/g, "-").replace(/^-|-$/g, "");
  return `${prefix}-${clean.slice(0, 40) || fallback}`;
}

export function validateDataset(csvText) {
  if (typeof csvText !== "string" || !csvText.trim()) {
    return {
      valid: false,
      total_rows: 0,
      valid_rows: 0,
      error_count: 1,
      errors: ["Dataset file is empty."],
      missing_required_columns: Array.from(REQUIRED_COLUMNS),
      missing_optional_columns: [],
      missing_domain_data: {},
      summary: "### Dataset Validation Error\nFile is empty or invalid.",
    };
  }

  let parsed;
  try {
    parsed = parseCsvRows(csvText);
  } catch (err) {
    return {
      valid: false,
      total_rows: 0,
      valid_rows: 0,
      error_count: 1,
      errors: [err.message],
      missing_required_columns: Array.from(REQUIRED_COLUMNS).sort(),
      missing_optional_columns: [],
      missing_domain_data: {},
      summary: `### Dataset Validation Error\n${err.message}`,
    };
  }

  const { columns, rows } = parsed;
  const missingRequired = Array.from(REQUIRED_COLUMNS).filter((c) => !columns.has(c)).sort();
  const missingOptional = ALL_OPTIONAL_COLUMNS.filter((c) => !columns.has(c) && !REQUIRED_COLUMNS.has(c)).sort();

  const integerColumns = [
    "current_stock", "reserved_stock", "damaged_stock", "in_transit_stock",
    "reorder_point", "safety_stock", "lead_time_days", "shelf_life_days",
    "minimum_order_quantity", "maximum_stock", "number_of_zones",
    "transaction_count", "transaction_quantity", "predicted_demand",
    "lower_bound", "upper_bound", "confidence_score", "forecast_horizon_days",
  ];
  const dateColumns = [
    "start_date", "end_date", "festival_start_date", "festival_end_date", "festival_date",
    "asset_purchase_date", "asset_maintenance_date", "asset_next_maintenance_date", "last_transaction_date",
  ];

  const errors = [];
  if (missingRequired.length) {
    errors.push(`Missing required columns: ${missingRequired.join(", ")}`);
  }

  const seenSkus = new Set();
  const seenIds = { product_id: new Set(), asset_id: new Set() };
  let validRowsCount = 0;
  let expandedTx = 0;

  rows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const rowErrors = [];
    const sku = getText(row, "sku");
    const productName = getText(row, "product_name");
    const category = getText(row, "category");
    const warehouseName = getText(row, "warehouse_name");
    const supplierName = getText(row, "supplier_name");

    if (!sku || !productName || !category || !warehouseName || !supplierName) {
      rowErrors.push(`Row ${rowNumber}: required text fields (sku, product_name, category, warehouse_name, supplier_name) cannot be empty.`);
    }
    if (seenSkus.has(sku)) {
      rowErrors.push(`Row ${rowNumber}: duplicate SKU '${sku}'.`);
    } else {
      seenSkus.add(sku);
    }
    for (const idCol of ["product_id", "asset_id"]) {
      const val = getText(row, idCol);
      if (val && seenIds[idCol].has(val)) {
        rowErrors.push(`Row ${rowNumber}: duplicate ${idCol} '${val}'.`);
      } else if (val) {
        seenIds[idCol].add(val);
      }
    }

    try {
      const curr = getNumber(row, "current_stock", rowNumber);
      const res = getNumber(row, "reserved_stock", rowNumber);
      const dam = getNumber(row, "damaged_stock", rowNumber);
      if (res + dam > curr) {
        rowErrors.push(`Row ${rowNumber}: reserved_stock (${res}) plus damaged_stock (${dam}) exceeds current_stock (${curr}).`);
      }
    } catch (err) {
      rowErrors.push(err.message);
    }

    for (const col of integerColumns) {
      if (getText(row, col)) {
        try {
          if (!Number.isInteger(getNumber(row, col, rowNumber))) {
            rowErrors.push(`Row ${rowNumber}: ${col} must be a whole number.`);
          }
        } catch (err) {
          rowErrors.push(err.message);
        }
      }
    }

    for (const col of dateColumns) {
      const dVal = getText(row, col);
      if (dVal) {
        try {
          parseIsoDate(dVal.length >= 10 ? dVal.slice(0, 10) : dVal, rowNumber, col);
        } catch (err) {
          rowErrors.push(err.message);
        }
      }
    }

    try {
      const txCount = getNumber(row, "transaction_count", rowNumber, 0);
      if (txCount > 365) rowErrors.push(`Row ${rowNumber}: transaction_count cannot exceed 365.`);
      expandedTx += Math.trunc(txCount);
      if (expandedTx > MAX_EXPANDED_TRANSACTIONS) {
        rowErrors.push(`Expanded transaction history exceeds ${MAX_EXPANDED_TRANSACTIONS} rows.`);
      }
    } catch (err) {
      rowErrors.push(err.message);
    }

    if (rowErrors.length) {
      if (errors.length < 25) errors.push(...rowErrors);
    } else {
      validRowsCount++;
    }
  });

  const domainImpacts = {};
  if (!columns.has("historical_demand") && !columns.has("day_offset")) {
    domainImpacts["Historical Daily Demand Series"] =
      "MISSING from CSV. Impact: Machine Learning demand forecasting cannot fit non-linear time-series curves without past daily sales observations. Engine will fall back to dataset forecast averages.";
  }
  if (!columns.has("transaction_id") && !columns.has("transaction_type")) {
    domainImpacts["Inventory Movement Logs"] =
      "MISSING from CSV. Impact: Anomaly detection cannot flag unusual movement spikes until live transactions are recorded.";
  }
  if (!["festival_name", "festival_id", "start_date", "festival_start_date", "festival_date"].some((c) => columns.has(c))) {
    domainImpacts["Custom Festival Calendar & Multipliers"] =
      "MISSING from CSV. Impact: Festival impact simulations will rely on baseline category heuristics rather than custom festival dates and demand multiplier histories.";
  }
  if (!["number_of_zones", "zone_id", "zone_name"].some((c) => columns.has(c))) {
    domainImpacts["Warehouse Zone Specifications"] =
      "MISSING from CSV. Impact: Warehouse capacity tracking will evaluate total capacity at the warehouse level rather than granular zone-by-zone pick floor utilization.";
  }
  const missingSup = ["reliability_score", "quality_score", "on_time_delivery_rate", "average_lead_time"].filter((c) => !columns.has(c));
  if (missingSup.length) {
    domainImpacts["Supplier Performance Metrics"] =
      `MISSING columns (${missingSup.join(", ")}). Impact: Supplier overall evaluation score will use default industry baseline scores (70%) for vendor ranking.`;
  }

  const valid = errors.length === 0 && rows.length > 0;
  const summaryLines = [
    "### Dataset Pre-Import Validation & Impact Analysis Report\n",
    `- **Validation Status**: ${valid ? "PASSED" : "FAILED"}`,
    `- **Total Rows Analyzed**: ${rows.length}`,
    `- **Valid Rows**: ${validRowsCount}`,
    `- **Error Count**: ${errors.length}\n`,
  ];
  if (missingRequired.length) {
    summaryLines.push("#### Missing Required Columns");
    for (const col of missingRequired) summaryLines.push(`- ❌ \`${col}\` (Required for basic inventory operations)`);
    summaryLines.push("");
  }
  if (Object.keys(domainImpacts).length) {
    summaryLines.push("#### Missing Data Elements & Analytical Impact Report");
    for (const [domain, impact] of Object.entries(domainImpacts)) {
      summaryLines.push(`- ⚠️ **${domain}**: ${impact}`);
    }
    summaryLines.push("");
  }
  if (errors.length) {
    summaryLines.push("#### Data Quality Errors (First 15)");
    for (const err of errors.slice(0, 15)) summaryLines.push(`- ❌ ${err}`);
  }

  return {
    valid,
    total_rows: rows.length,
    valid_rows: validRowsCount,
    error_count: errors.length,
    errors: errors.slice(0, 25),
    missing_required_columns: missingRequired,
    missing_optional_columns: missingOptional,
    missing_domain_data: domainImpacts,
    summary: summaryLines.join("\n"),
  };
}

export function importDataset(store, csvText, user) {
  if (!user || !DATASET_IMPORT_ROLES.has(user.role)) {
    throw Object.assign(new Error("Your role has read-only access and cannot import datasets."), { status: 403 });
  }
  const validation = validateDataset(csvText);
  if (!validation.valid) {
    throw new Error(`Dataset validation failed: ${validation.errors.slice(0, 3).join("; ")}`);
  }

  const { rows } = parseCsvRows(csvText);
  const timestamp = nowIsoSeconds();
  clearBusinessData(store);

  const warehouseStock = new Map();
  let expandedTx = 0;

  rows.forEach((row, idx) => {
    const rowNumber = idx + 2;
    const sku = getText(row, "sku");
    const productName = getText(row, "product_name");
    const category = getText(row, "category");
    const warehouseName = getText(row, "warehouse_name");
    const supplierName = getText(row, "supplier_name");

    const productId = getText(row, "product_id") || makeIdentifier("P", sku, rowNumber);
    const warehouseId = getText(row, "warehouse_id") || makeIdentifier("WH", warehouseName, store.warehouses.size + 1);
    const supplierId = getText(row, "supplier_id") || makeIdentifier("SUP", supplierName, store.suppliers.size + 1);
    const currentStock = Math.trunc(getNumber(row, "current_stock", rowNumber));
    const reservedStock = Math.trunc(getNumber(row, "reserved_stock", rowNumber));
    const damagedStock = Math.trunc(getNumber(row, "damaged_stock", rowNumber));
    const unitCost = getNumber(row, "unit_cost", rowNumber);
    const sellingPrice = getNumber(row, "selling_price", rowNumber);

    warehouseStock.set(warehouseId, (warehouseStock.get(warehouseId) || 0) + currentStock);

    if (!store.warehouses.has(warehouseId)) {
      store.warehouses.set(warehouseId, {
        warehouse_id: warehouseId,
        warehouse_name: warehouseName,
        location: getText(row, "warehouse_location", "Not specified"),
        total_capacity: Math.trunc(getNumber(row, "total_capacity", rowNumber, Math.max(currentStock, 1))),
        used_capacity: Math.trunc(getNumber(row, "used_capacity", rowNumber, currentStock)),
        manager: getText(row, "warehouse_manager", "Unassigned"),
        number_of_zones: Math.trunc(getNumber(row, "number_of_zones", rowNumber, 0)),
        status: getText(row, "warehouse_status", "ACTIVE"),
      });
    }

    if (!store.suppliers.has(supplierId)) {
      store.suppliers.set(supplierId, {
        supplier_id: supplierId,
        supplier_name: supplierName,
        contact: getText(row, "supplier_contact"),
        location: getText(row, "supplier_location"),
        reliability_score: Math.trunc(getNumber(row, "reliability_score", rowNumber, 70)),
        quality_score: Math.trunc(getNumber(row, "quality_score", rowNumber, 70)),
        average_lead_time: Math.trunc(getNumber(row, "average_lead_time", rowNumber, 7)),
        on_time_delivery_rate: Math.trunc(getNumber(row, "on_time_delivery_rate", rowNumber, 70)),
        minimum_order_quantity: Math.trunc(getNumber(row, "supplier_minimum_order_quantity", rowNumber, 1)),
        payment_terms: getText(row, "payment_terms"),
        unit_cost_index: Math.trunc(getNumber(row, "unit_cost_index", rowNumber, 50)),
        status: getText(row, "supplier_status", "ACTIVE"),
      });
    }

    store.products.set(productId, {
      product_id: productId,
      sku,
      product_name: productName,
      product_description: getText(row, "product_description"),
      category,
      subcategory: getText(row, "subcategory"),
      brand: getText(row, "brand"),
      unit: getText(row, "unit", "unit"),
      unit_cost: unitCost,
      selling_price: sellingPrice,
      reorder_point: Math.trunc(getNumber(row, "reorder_point", rowNumber)),
      safety_stock: Math.trunc(getNumber(row, "safety_stock", rowNumber)),
      lead_time_days: Math.trunc(getNumber(row, "lead_time_days", rowNumber, 7)),
      shelf_life_days: Math.trunc(getNumber(row, "shelf_life_days", rowNumber)) || null,
      minimum_order_quantity: Math.trunc(getNumber(row, "minimum_order_quantity", rowNumber, 1)),
      maximum_stock: Math.trunc(getNumber(row, "maximum_stock", rowNumber, Math.max(currentStock, 1))),
      supplier_id: supplierId,
      warehouse_id: warehouseId,
      status: getText(row, "product_status", "ACTIVE"),
      image_url: getText(row, "image_url"),
    });

    const lastUpdated = getText(row, "last_updated", timestamp);
    store.inventory.set(`${productId}::${warehouseId}`, {
      inventory_id: shortId("INV", 10),
      product_id: productId,
      warehouse_id: warehouseId,
      current_stock: currentStock,
      reserved_stock: reservedStock,
      damaged_stock: damagedStock,
      in_transit_stock: Math.trunc(getNumber(row, "in_transit_stock", rowNumber)),
      last_updated: lastUpdated,
    });

    const trackedId = `TRACK-${productId}`;
    if (!store.assets.has(trackedId)) {
      const trackedDate = lastUpdated.slice(0, 10);
      store.assets.set(trackedId, {
        asset_id: trackedId,
        asset_name: productName,
        asset_type: "Tracked Product",
        warehouse_id: warehouseId,
        location: getText(row, "warehouse_location", "Warehouse stock"),
        purchase_date: trackedDate,
        value: unitCost * currentStock,
        status: getText(row, "product_status", "ACTIVE"),
        maintenance_date: trackedDate,
        next_maintenance_date: null,
      });
    }

    const txCount = Math.trunc(getNumber(row, "transaction_count", rowNumber, 0));
    expandedTx += txCount;
    if (txCount > 365) throw new Error(`Row ${rowNumber}: transaction_count cannot exceed 365.`);
    if (expandedTx > MAX_EXPANDED_TRANSACTIONS) {
      throw new Error(`Expanded transaction history exceeds ${MAX_EXPANDED_TRANSACTIONS} rows.`);
    }
    const txQty = Math.trunc(getNumber(row, "transaction_quantity", rowNumber, 0));
    const lastTxRaw = getText(row, "last_transaction_date");
    let lastTxMs = Date.now();
    if (lastTxRaw) {
      const parsedMs = Date.parse(lastTxRaw);
      lastTxMs = Number.isNaN(parsedMs) ? Date.parse(parseIsoDate(lastTxRaw, rowNumber, "last_transaction_date")) : parsedMs;
    }
    if (txCount > 0) {
      const qtyPerTx = Math.max(1, Math.round(txQty / txCount));
      for (let i = 0; i < txCount; i++) {
        const occurredAt = new Date(lastTxMs - (txCount - 1 - i) * 7 * 86400000).toISOString().slice(0, 19);
        store.inventory_transactions.push({
          transaction_id: `HIST-${productId}-${i + 1}`,
          product_id: productId,
          warehouse_id: warehouseId,
          to_warehouse_id: null,
          transaction_type: "STOCK_OUT",
          quantity: qtyPerTx,
          reference_id: "DATASET_HISTORY",
          performed_by: "Dataset import",
          timestamp: occurredAt,
          reason: "Historical demand for RFM clustering",
        });
      }
    }

    const predicted = Math.trunc(getNumber(row, "predicted_demand", rowNumber));
    store.forecasts.set(productId, {
      product_id: productId,
      predicted_demand: predicted,
      lower_bound: Math.trunc(getNumber(row, "lower_bound", rowNumber, predicted)),
      upper_bound: Math.trunc(getNumber(row, "upper_bound", rowNumber, predicted)),
      confidence_score: Math.trunc(getNumber(row, "confidence_score", rowNumber, 70)),
      forecast_horizon_days: Math.trunc(getNumber(row, "forecast_horizon_days", rowNumber, 30)),
    });

    const festName = getText(row, "festival_name");
    const festId = getText(row, "festival_id") || (festName ? makeIdentifier("F", festName, store.festivals.size + 1) : "");
    const startRaw = getText(row, "start_date") || getText(row, "festival_start_date") || getText(row, "festival_date");
    const endRaw = getText(row, "end_date") || getText(row, "festival_end_date") || startRaw;
    const startDate = startRaw ? parseIsoDate(startRaw, rowNumber, "start_date") : "";
    const endDate = endRaw ? parseIsoDate(endRaw, rowNumber, "end_date") : startDate;
    const festRegion = getText(row, "region") || getText(row, "festival_region", "Pan-India");
    const festCat = getText(row, "festival_category") || category;
    const histMult = getNumber(row, "historical_demand_multiplier", rowNumber, 1.6);
    const expMult = getNumber(row, "expected_demand_multiplier", rowNumber, 1.35);
    let festImportance = getText(row, "festival_importance", "HIGH").toUpperCase();
    if (!["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(festImportance)) festImportance = "HIGH";

    if (festId && startDate) {
      if (!store.festivals.has(festId)) {
        store.festivals.set(festId, {
          festival_id: festId,
          festival_name: festName || festId,
          start_date: startDate,
          end_date: endDate,
          region: festRegion,
          category: festCat,
          historical_demand_multiplier: histMult,
          expected_demand_multiplier: expMult,
          festival_importance: festImportance,
        });
      }
      const normalDem = Math.trunc(getNumber(row, "normal_demand", rowNumber, predicted));
      const festDem = Math.trunc(getNumber(row, "festival_demand", rowNumber, Math.round(normalDem * expMult)));
      const demMult = getNumber(row, "festival_demand_multiplier", rowNumber, Math.round((festDem / Math.max(1, normalDem)) * 100) / 100);
      store.festival_demand.set(`${festId}::${productId}::2026`, {
        festival_id: festId,
        product_id: productId,
        year: 2026,
        normal_demand: normalDem,
        festival_demand: festDem,
        demand_multiplier: demMult,
      });
    }

    const zoneId = getText(row, "zone_id");
    const zoneName = getText(row, "zone_name");
    if (zoneId && zoneName && !store.warehouse_zones.has(zoneId)) {
      store.warehouse_zones.set(zoneId, {
        zone_id: zoneId,
        warehouse_id: warehouseId,
        zone_name: zoneName,
        utilization: Math.trunc(getNumber(row, "zone_utilization", rowNumber, 75)),
        inventory_value: getNumber(row, "zone_inventory_value", rowNumber, currentStock * unitCost),
        risk: getText(row, "zone_risk", "LOW"),
        top_product: getText(row, "zone_top_product", productName),
      });
    }

    const assetId = getText(row, "asset_id");
    const assetName = getText(row, "asset_name");
    if (assetId && assetName && !store.assets.has(assetId)) {
      store.assets.set(assetId, {
        asset_id: assetId,
        asset_name: assetName,
        asset_type: getText(row, "asset_type", "Equipment"),
        warehouse_id: warehouseId,
        location: getText(row, "asset_location", "Zone A"),
        purchase_date: getText(row, "asset_purchase_date", "2024-01-01"),
        value: getNumber(row, "asset_value", rowNumber, 50000),
        status: getText(row, "asset_status", "ACTIVE"),
        maintenance_date: getText(row, "asset_maintenance_date", "2026-08-01"),
        next_maintenance_date: getText(row, "asset_next_maintenance_date", "2026-11-01"),
      });
    }
  });

  // Derive warehouse capacity from imported inventory
  for (const [wid, wh] of store.warehouses.entries()) {
    wh.used_capacity = warehouseStock.get(wid) || 0;
  }

  // Observed demand points
  const dailyDemand = new Map();
  for (const tx of store.inventory_transactions) {
    const day = String(tx.timestamp || "").slice(0, 10);
    if (!day) continue;
    dailyDemand.set(day, (dailyDemand.get(day) || 0) + Math.abs(Math.trunc(tx.quantity)));
  }
  const historyDays = Array.from(dailyDemand.keys()).sort();
  store.demand_points = historyDays.map((day, idx) => ({
    id: idx + 1,
    day_offset: idx - historyDays.length + 1,
    historical: dailyDemand.get(day),
    forecast: null,
    lower_bound: null,
    upper_bound: null,
  }));

  store.app_settings.set("dataset_imported_at", timestamp);
  store.audit_logs.push({
    audit_id: shortId("AUD", 8),
    user_id: user.user_id,
    action: "IMPORT_DATASET",
    entity_type: "dataset",
    entity_id: "csv",
    old_value: null,
    new_value: `${store.products.size} products, ${store.festivals.size} festivals`,
    timestamp,
  });

  return {
    loaded: true,
    imported_at: timestamp,
    products: store.products.size,
    warehouses: store.warehouses.size,
    suppliers: store.suppliers.size,
    festivals: store.festivals.size,
    zones: store.warehouse_zones.size,
    validation_report: validation,
  };
}
