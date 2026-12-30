import { demandForecastModel, getStockoutStats } from "./aiEngine.js";
import { nowIsoSeconds, recalcWarehouseUsedCapacity, shortId, todayIsoDate } from "./store.js";

export function available(inv) {
  return Math.max(0, (inv.current_stock || 0) - (inv.reserved_stock || 0) - (inv.damaged_stock || 0));
}

export function utilization(wh) {
  if (!wh || !wh.total_capacity) return 0;
  return Math.round((wh.used_capacity / wh.total_capacity) * 1000) / 10;
}

export function inventoryHealth(stock, forecast, reorder, daysCover, stockoutP) {
  let score = 100;
  if (stockoutP >= 80) score -= 35;
  else if (stockoutP >= 55) score -= 20;
  else if (stockoutP >= 35) score -= 10;
  if (forecast && stock > forecast * 2.2) score -= 25;
  if (daysCover < 7) score -= 15;
  if (stock < reorder) score -= 10;
  score = Math.max(8, Math.min(98, score));
  let status = "CRITICAL";
  if (score >= 80) status = "HEALTHY";
  else if (score >= 60) status = "WATCH";
  else if (score >= 40) status = "HIGH";
  return { score, status };
}

export function stockoutProbability(stock, daily, lead, incoming, festivalMult = 1.0) {
  const demand = Math.max(0.5, daily * festivalMult);
  const days = demand ? stock / demand : 99;
  let risk = 8;
  if (days <= lead) {
    risk = 70 + Math.trunc(Math.min(25, (lead - days) * 6));
  } else if (days <= lead + 4) {
    risk = 40 + Math.trunc((lead + 4 - days) * 7);
  } else if (days <= 21) {
    risk = 18 + Math.trunc(21 - days);
  }
  if (incoming > demand * lead) {
    risk = Math.max(8, risk - 18);
  }
  risk = Math.trunc(Math.min(97, Math.max(5, risk)));
  let level = "LOW";
  if (risk >= 80) level = "CRITICAL";
  else if (risk >= 60) level = "HIGH";
  else if (risk >= 35) level = "MEDIUM";
  return {
    probability: risk,
    days_remaining: Math.round(days * 10) / 10,
    level,
    daily_demand: Math.round(demand * 10) / 10,
  };
}

export function overstock(stock, forecast) {
  if (forecast <= 0) return { level: "LOW", coverage: 0 };
  const coverage = stock / forecast;
  let level = "LOW";
  if (coverage >= 2.8) level = "HIGH";
  else if (coverage >= 1.8) level = "MEDIUM";
  return { level, coverage: Math.round(coverage * 100) / 100 };
}

export function reorderQty(forecast, safety, availableQty, incoming, moq) {
  let qty = Math.max(0, forecast + safety - availableQty - incoming);
  if (qty && qty < moq) qty = moq;
  return qty;
}

export function supplierOverall(s) {
  const costScore = Math.max(0, 100 - (s.unit_cost_index || 0));
  const leadScore = Math.max(0, 100 - (s.average_lead_time || 0) * 6);
  return Math.round(
    (s.reliability_score || 0) * 0.28 +
      (s.quality_score || 0) * 0.22 +
      (s.on_time_delivery_rate || 0) * 0.22 +
      leadScore * 0.16 +
      costScore * 0.12
  );
}

export function daysUntil(d) {
  const targetStr = String(d || "").slice(0, 10);
  const [ty, tm, td] = targetStr.split("-").map(Number);
  if (!ty || !tm || !td) return 0;
  const target = Date.UTC(ty, tm - 1, td);
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((target - today) / 86400000);
}

function getNextUpcomingFestival(store) {
  const today = todayIsoDate();
  const upcoming = Array.from(store.festivals.values())
    .filter((f) => String(f.start_date || "").slice(0, 10) >= today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date));
  return upcoming[0] || null;
}

export function productIntel(store, productId, warehouseId = null, _cache = null) {
  const product = store.products.get(productId);
  if (!product) return null;
  const targetWid = warehouseId || product.warehouse_id;
  const inv = store.inventory.get(`${productId}::${targetWid}`);
  if (!inv) return null;
  const wh = store.warehouses.get(inv.warehouse_id);
  const sup = store.suppliers.get(product.supplier_id);
  if (!wh || !sup) return null;

  const stockoutStats = _cache ? _cache.stockoutStats : getStockoutStats(store);
  const nextFest = _cache ? _cache.nextFest : getNextUpcomingFestival(store);
  const f = store.forecasts.get(productId);
  const t = stockoutStats.get(productId);
  const dayCount = t ? t.days.size : 0;
  const txQty = t ? t.quantity : 0;

  const predictedDemand = f ? f.predicted_demand : dayCount > 0 ? Math.round((txQty * 30) / dayCount) : 0;
  const lowerBound = f ? f.lower_bound : dayCount > 0 ? Math.round((txQty * 25.5) / dayCount) : 0;
  const upperBound = f ? f.upper_bound : dayCount > 0 ? Math.round((txQty * 34.5) / dayCount) : 0;
  const confidenceScore = f ? f.confidence_score : 70;

  const avail = available(inv);
  const forecast = predictedDemand || 0;
  const daily = Math.max(1.0, forecast / 30);

  let festMult = 1.0;
  if (nextFest) {
    let customMult = null;
    for (const fd of store.festival_demand.values()) {
      if (fd.festival_id === nextFest.festival_id && fd.product_id === productId) {
        customMult = fd.demand_multiplier;
        break;
      }
    }
    const raw = customMult ?? nextFest.expected_demand_multiplier;
    if (raw) festMult = Number(raw);
  }

  const so = stockoutProbability(avail, daily, product.lead_time_days, inv.in_transit_stock, festMult);
  const ov = overstock(inv.current_stock, forecast);
  const rec = reorderQty(forecast, product.safety_stock, avail, inv.in_transit_stock, product.minimum_order_quantity);
  const health = inventoryHealth(inv.current_stock, forecast, product.reorder_point, so.days_remaining, so.probability);

  return {
    ...product,
    ...inv,
    warehouse_name: wh.warehouse_name,
    supplier_name: sup.supplier_name,
    reliability_score: sup.reliability_score,
    quality_score: sup.quality_score,
    average_lead_time: sup.average_lead_time,
    on_time_delivery_rate: sup.on_time_delivery_rate,
    predicted_demand: predictedDemand,
    lower_bound: lowerBound,
    upper_bound: upperBound,
    confidence_score: confidenceScore,
    available_stock: avail,
    stockout: so,
    overstock: ov,
    recommended_qty: rec,
    health,
    inventory_value: inv.current_stock * product.unit_cost,
    festival_multiplier: Math.round(festMult * 100) / 100,
    festival_lift_percent: Math.round((festMult - 1) * 1000) / 10,
  };
}

export function catalog(store) {
  const _cache = {
    stockoutStats: getStockoutStats(store),
    nextFest: getNextUpcomingFestival(store),
  };
  const products = Array.from(store.products.values()).sort((a, b) =>
    a.product_name.localeCompare(b.product_name)
  );
  const out = [];
  for (const p of products) {
    const item = productIntel(store, p.product_id, null, _cache);
    if (item) out.push(item);
  }
  return out;
}

export function detectAnomalies(store) {
  const movements = store.inventory_transactions
    .slice()
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .slice(0, 100);

  const anomalies = [];
  for (const movement of movements) {
    const product = store.products.get(movement.product_id);
    const wh = store.warehouses.get(movement.warehouse_id);
    if (!product || !wh) continue;
    const f = store.forecasts.get(movement.product_id);
    const expected = Math.max(1, Math.round(((f ? f.predicted_demand : 0) || 0) / 7));
    const quantity = Math.abs(Number(movement.quantity) || 0);
    const score = Math.min(99, Math.round((quantity / expected) * 35));
    if (quantity >= expected * 2) {
      anomalies.push({
        transaction_id: movement.transaction_id,
        product: product.product_name,
        sku: product.sku,
        warehouse: wh.warehouse_name,
        observed: quantity,
        expected,
        score,
        reason: "Movement is materially above the forecast-based weekly baseline.",
      });
    }
  }
  return anomalies.sort((a, b) => b.score - a.score).slice(0, 8);
}

export function warehouseRoutes(store) {
  const byProduct = new Map();
  for (const inv of store.inventory.values()) {
    const product = store.products.get(inv.product_id);
    const wh = store.warehouses.get(inv.warehouse_id);
    if (!product || !wh) continue;
    const entry = {
      product_id: product.product_id,
      product_name: product.product_name,
      sku: product.sku,
      safety_stock: product.safety_stock,
      reorder_point: product.reorder_point,
      warehouse_id: inv.warehouse_id,
      warehouse_name: wh.warehouse_name,
      current_stock: inv.current_stock,
      reserved_stock: inv.reserved_stock,
      damaged_stock: inv.damaged_stock,
      available_stock: available(inv),
    };
    if (!byProduct.has(product.product_id)) byProduct.set(product.product_id, []);
    byProduct.get(product.product_id).push(entry);
  }

  const routes = [];
  for (const locations of byProduct.values()) {
    if (locations.length < 2) continue;
    const source = locations.reduce((a, b) => (b.available_stock > a.available_stock ? b : a));
    const dest = locations.reduce((a, b) => (b.available_stock < a.available_stock ? b : a));
    const surplus = Math.max(0, source.available_stock - source.safety_stock);
    const deficit = Math.max(0, dest.reorder_point - dest.available_stock);
    const quantity = Math.min(surplus, deficit);
    if (quantity) {
      routes.push({
        product_id: source.product_id,
        product_name: source.product_name,
        sku: source.sku,
        from_warehouse_id: source.warehouse_id,
        from_warehouse: source.warehouse_name,
        to_warehouse_id: dest.warehouse_id,
        to_warehouse: dest.warehouse_name,
        quantity,
        reason: "Use internal surplus to cover a reorder-level shortage before buying externally.",
      });
    }
  }
  return routes.sort((a, b) => b.quantity - a.quantity).slice(0, 8);
}

export function recommendationCenter(store) {
  const items = catalog(store);
  const upcoming = getNextUpcomingFestival(store);
  const festivalRecommendations = [];

  if (upcoming) {
    const festByProduct = new Map();
    for (const fd of store.festival_demand.values()) {
      if (fd.festival_id === upcoming.festival_id) {
        festByProduct.set(fd.product_id, fd);
      }
    }
    for (const item of items) {
      const demand = festByProduct.get(item.product_id);
      if (!demand) continue;
      const avail = item.available_stock;
      const projectedDemand = Math.max(Number(demand.festival_demand) || 0, Number(item.predicted_demand) || 0);
      const buyQuantity = Math.max(
        0,
        projectedDemand + (Number(item.safety_stock) || 0) - avail - (Number(item.in_transit_stock) || 0)
      );
      if (buyQuantity) {
        festivalRecommendations.push({
          product_id: item.product_id,
          product_name: item.product_name,
          sku: item.sku,
          warehouse_name: item.warehouse_name,
          supplier_name: item.supplier_name,
          quantity: Math.max(buyQuantity, Number(item.minimum_order_quantity) || 1),
          projected_demand: projectedDemand,
          available_stock: avail,
          festival_name: upcoming.festival_name,
          festival_date: upcoming.start_date,
          days_until_festival: daysUntil(upcoming.start_date),
          risk: item.stockout.level,
          reason: `${upcoming.festival_name} demand is projected at ${projectedDemand.toLocaleString("en-IN")} units; current available stock is ${avail.toLocaleString("en-IN")} units.`,
        });
      }
    }
    festivalRecommendations.sort(
      (a, b) => a.days_until_festival - b.days_until_festival || b.quantity - a.quantity
    );
  }

  const critical = items
    .filter((i) => i.stockout.level === "HIGH" || i.stockout.level === "CRITICAL")
    .sort((a, b) => b.stockout.probability - a.stockout.probability);

  const anomalies = detectAnomalies(store);
  const routes = warehouseRoutes(store);
  const reorder = critical
    .filter((i) => i.recommended_qty)
    .map((i) => ({
      product_id: i.product_id,
      product_name: i.product_name,
      sku: i.sku,
      quantity: i.recommended_qty,
      risk: i.stockout.level,
      confidence: i.confidence_score ?? 70,
      reason: `${i.stockout.days_remaining} days of cover against a ${i.lead_time_days}-day lead time.`,
    }));

  const warehouses = Array.from(store.warehouses.values());
  return {
    generated_at: nowIsoSeconds(),
    demand_model: demandForecastModel(store),
    forecast: items.slice().sort((a, b) => (b.predicted_demand || 0) - (a.predicted_demand || 0)).slice(0, 8),
    anomalies,
    reorders: reorder.slice(0, 8),
    festival: {
      name: upcoming ? upcoming.festival_name : null,
      date: upcoming ? upcoming.start_date : null,
      days_until: upcoming ? daysUntil(upcoming.start_date) : null,
      recommendations: festivalRecommendations.slice(0, 12),
    },
    routes,
    warehouse_pressure: warehouses
      .map((wh) => ({ warehouse_name: wh.warehouse_name, utilization: utilization(wh) }))
      .sort((a, b) => b.utilization - a.utilization),
    summary: {
      critical_risks: critical.length,
      reorders: reorder.length,
      anomalies: anomalies.length,
      transfer_routes: routes.length,
    },
  };
}

export function rfmPortfolio(store) {
  const items = catalog(store);
  const activity = new Map();
  let maxTs = null;

  for (const tx of store.inventory_transactions) {
    if (tx.transaction_type !== "STOCK_OUT") continue;
    const ms = Date.parse(tx.timestamp);
    const qty = Math.abs(Number(tx.quantity));
    if (Number.isNaN(ms) || !Number.isFinite(qty)) continue;
    let entry = activity.get(tx.product_id);
    if (!entry) {
      entry = { frequency: 0, lastSeenMs: ms, quantity: 0 };
      activity.set(tx.product_id, entry);
    }
    entry.frequency += 1;
    entry.quantity += qty;
    if (ms > entry.lastSeenMs) entry.lastSeenMs = ms;
    if (maxTs === null || ms > maxTs) maxTs = ms;
  }

  if (maxTs === null) {
    return {
      points: [],
      clusters: [],
      method: "Product-level RFM",
      status_message: "No valid STOCK_OUT movements are available for product-level RFM analysis.",
    };
  }

  const points = items
    .map((item) => {
      const m = activity.get(item.product_id);
      const recency = m ? Math.min(365, Math.max(0, Math.floor((maxTs - m.lastSeenMs) / 86400000))) : 365;
      const frequency = m ? m.frequency : 0;
      const monetary = Math.round((m ? m.quantity : 0) * item.selling_price * 100) / 100;
      return {
        product_id: item.product_id,
        product_name: item.product_name,
        sku: item.sku,
        recency,
        frequency,
        monetary,
        expected_demand: item.predicted_demand || 0,
        available_stock: item.available_stock,
        risk_probability: item.stockout.probability,
        health_score: item.health.score,
        warehouse_name: item.warehouse_name || "Unknown warehouse",
      };
    })
    .filter((pt) => pt.frequency > 0 && Number.isFinite(pt.monetary));

  if (points.length === 0) {
    return {
      points: [],
      clusters: [],
      method: "Product-level RFM",
      status_message: "No products have valid movement history for RFM analysis.",
    };
  }

  const features = points.map((p) => [p.recency, p.frequency, p.monetary]);
  const distinct = new Set(features.map((f) => f.join("|")));
  const clusterCount = Math.min(3, points.length);
  if (distinct.size < clusterCount) {
    return { points: [], clusters: [], method: "Disabled", status_message: "RFM segmentation unavailable." };
  }

  // Built-in K-Means clustering matching the Python fallback
  const means = [0, 1, 2].map((axis) => features.reduce((s, f) => s + f[axis], 0) / features.length);
  const scales = [0, 1, 2].map((axis) => {
    const col = features.map((f) => f[axis]);
    return Math.max(Math.max(...col) - Math.min(...col), 1);
  });
  const normalized = features.map((f) => f.map((v, axis) => (v - means[axis]) / scales[axis]));
  const centroids = Array.from({ length: clusterCount }, (_, i) => {
    const idx = Math.round((i * (normalized.length - 1)) / Math.max(clusterCount - 1, 1));
    return normalized[idx].slice();
  });

  let labels = new Array(normalized.length).fill(0);
  for (let iter = 0; iter < 50; iter++) {
    const updated = normalized.map((pt) => {
      let best = 0;
      let bestDist = Infinity;
      for (let c = 0; c < clusterCount; c++) {
        let d = 0;
        for (let a = 0; a < 3; a++) d += (pt[a] - centroids[c][a]) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      return best;
    });
    const unchanged = updated.every((v, i) => v === labels[i]);
    if (unchanged) break;
    labels = updated;
    for (let c = 0; c < clusterCount; c++) {
      const members = normalized.filter((_, i) => labels[i] === c);
      if (members.length > 0) {
        centroids[c] = [0, 1, 2].map((a) => members.reduce((s, pt) => s + pt[a], 0) / members.length);
      }
    }
  }

  const clusterHealth = new Map();
  points.forEach((pt, idx) => {
    const lbl = labels[idx];
    pt.cluster_id = lbl;
    if (!clusterHealth.has(lbl)) clusterHealth.set(lbl, []);
    clusterHealth.get(lbl).push(pt.health_score);
  });

  const ordered = Array.from(clusterHealth.keys()).sort((a, b) => {
    const ha = clusterHealth.get(a);
    const hb = clusterHealth.get(b);
    return ha.reduce((s, v) => s + v, 0) / ha.length - hb.reduce((s, v) => s + v, 0) / hb.length;
  });

  const segmentNames = ["RISK", "NORMAL", "GOOD"];
  const namesByLabel = new Map();
  ordered.forEach((lbl, i) => namesByLabel.set(lbl, segmentNames[i] || "NORMAL"));

  for (const pt of points) {
    pt.segment = namesByLabel.get(pt.cluster_id);
  }

  const clusters = ordered.map((lbl) => {
    const members = points.filter((p) => p.cluster_id === lbl);
    return {
      segment: namesByLabel.get(lbl),
      count: members.length,
      avg_recency: Math.round((members.reduce((s, p) => s + p.recency, 0) / members.length) * 10) / 10,
      avg_frequency: Math.round((members.reduce((s, p) => s + p.frequency, 0) / members.length) * 10) / 10,
      avg_monetary: Math.round(members.reduce((s, p) => s + p.monetary, 0) / members.length),
      avg_risk: Math.round((members.reduce((s, p) => s + p.risk_probability, 0) / members.length) * 10) / 10,
    };
  });

  return { points, clusters, method: "Built-in K-Means on RFM metrics" };
}

export function runSimulation(store, payload) {
  const badRequest = (msg) => Object.assign(new Error(msg), { status: 400 });
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw badRequest("Simulation payload must be an object.");
  }
  const items = catalog(store);
  const festivalId = String(payload.festival_id || "").trim();
  if (festivalId && !store.festivals.has(festivalId)) {
    throw badRequest("Unknown festival.");
  }
  if (store.festivals.size === 0 || items.length === 0) {
    return {
      available: false,
      status_message: "Festival demand simulation unavailable due to insufficient dataset information.",
    };
  }

  function boundedNumber(key, defaultVal, low, high, integer = false) {
    const raw = payload[key] === undefined ? defaultVal : payload[key];
    if (typeof raw === "boolean") throw badRequest(`${key} must be a finite number.`);
    const value = Number(raw);
    if (!Number.isFinite(value) || value < low || value > high || (integer && !Number.isInteger(value))) {
      throw badRequest(`${key} must be between ${low} to ${high}.`);
    }
    return integer ? Math.trunc(value) : value;
  }

  const demandPct = boundedNumber("demand_change", 30, -100, 500);
  const delay = boundedNumber("supplier_delay", 4, 0, 365, true);
  const promo = boundedNumber("promotion", 0, -100, 100);
  const cap = boundedNumber("capacity", 85, 0, 100);

  if (!festivalId) throw badRequest("festival_id is required.");
  const fest = store.festivals.get(festivalId);
  if (!fest) throw badRequest("Unknown festival.");

  const mappings = new Map();
  for (const fd of store.festival_demand.values()) {
    if (fd.festival_id === festivalId) mappings.set(fd.product_id, fd);
  }

  let affected = items.filter((p) => mappings.has(p.product_id));
  if (affected.length === 0) {
    affected = items.filter((p) => ["Festival Decoration", "Food", "Home"].includes(p.category));
  }

  const baseRisk = affected.reduce((s, p) => s + p.stockout.probability, 0) / Math.max(1, affected.length);
  const lift = 1 + demandPct / 100 + promo / 200;
  const newRisks = [];
  let extraUnits = 0;
  let extraCost = 0;
  let lost = 0;

  for (const p of affected) {
    const m = mappings.get(p.product_id);
    const festMult = Number((m && m.demand_multiplier) || fest.expected_demand_multiplier || 1);
    const daily = p.stockout.daily_demand * lift * festMult;
    const so = stockoutProbability(p.available_stock, daily, p.lead_time_days + delay, p.in_transit_stock, 1.0);
    newRisks.push(so.probability);
    const gap = Math.max(0, Math.trunc(p.predicted_demand * lift + p.safety_stock - p.available_stock - p.in_transit_stock));
    extraUnits += gap;
    extraCost += gap * p.unit_cost;
    if (so.probability >= 80) {
      lost += (so.probability / 100) * p.selling_price * daily * 6;
    }
  }

  const scenarioRisk = newRisks.reduce((s, r) => s + r, 0) / Math.max(1, newRisks.length);
  const baselineDaily = affected.reduce((s, p) => s + p.stockout.daily_demand, 0);
  const prediction = [];
  for (let day = 1; day <= 14; day++) {
    const dailyPattern = 1 + ((day % 7) - 3) * 0.018;
    const baseline = baselineDaily * dailyPattern;
    const scenario = baseline * lift * (1 + Math.max(0, delay - 2) * 0.008);
    prediction.push({ day, baseline: Math.round(baseline), scenario: Math.round(scenario) });
  }

  const warehouses = Array.from(store.warehouses.values());
  const totalCapacity = warehouses.reduce((s, w) => s + Math.max(0, Math.trunc(w.total_capacity)), 0);
  const usedCapacity = warehouses.reduce((s, w) => s + Math.max(0, Math.trunc(w.used_capacity)), 0);
  const beforeUtil = totalCapacity ? Math.round((usedCapacity / totalCapacity) * 1000) / 10 : 0;
  const capacityUnits = totalCapacity ? Math.max(0, Math.trunc((totalCapacity * cap) / 100) - usedCapacity) : 0;
  const requestedExtra = extraUnits;
  extraUnits = Math.min(extraUnits, capacityUnits);
  if (requestedExtra) {
    extraCost *= extraUnits / requestedExtra;
  }
  const afterUtil = totalCapacity ? Math.round(((usedCapacity + extraUnits) / totalCapacity) * 1000) / 10 : 0;

  return {
    available: true,
    festival: fest,
    inputs: { demand_change: demandPct, supplier_delay: delay, promotion: promo, capacity: cap },
    stockout_risk_before: Math.round(baseRisk * 10) / 10,
    stockout_risk_after: Math.round(scenarioRisk * 10) / 10,
    additional_stock: extraUnits,
    procurement_cost: Math.round(extraCost),
    warehouse_utilization_before: beforeUtil,
    warehouse_utilization_after: afterUtil,
    potential_lost_revenue: Math.round(lost),
    prediction,
    recommended_action: "Increase stock before the festival and pull orders forward by at least the added supplier delay.",
  };
}

export function confirmAction(store, action, userName, userId) {
  const now = nowIsoSeconds();
  if (!action || typeof action !== "object") {
    return { ok: false, message: "Action must be an object." };
  }
  const actionType = action.type;
  if (actionType !== "STOCK_IN" && actionType !== "PURCHASE_REQUEST") {
    return { ok: false, message: "Unsupported action type." };
  }
  const productId = String(action.product_id || "").trim();
  const warehouseId = String(action.warehouse_id || "").trim();
  if (!productId || !warehouseId) {
    return { ok: false, message: "Product and warehouse are required." };
  }
  const product = store.products.get(productId);
  const inv = store.inventory.get(`${productId}::${warehouseId}`);
  if (!product || !inv) {
    return { ok: false, message: "Product or warehouse does not belong to this workspace." };
  }
  if (typeof action.quantity === "boolean") {
    return { ok: false, message: "Quantity must be a positive whole number." };
  }
  const rawQty = Number(action.quantity);
  if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty <= 0 || rawQty > 1_000_000) {
    return { ok: false, message: "Quantity must be a positive whole number within bounds." };
  }
  const quantity = Math.trunc(rawQty);

  if (actionType === "STOCK_IN") {
    const oldStock = inv.current_stock;
    const newStock = oldStock + quantity;
    inv.current_stock = newStock;
    inv.last_updated = now;
    store.inventory_transactions.push({
      transaction_id: shortId("TX", 10).toUpperCase(),
      product_id: productId,
      warehouse_id: warehouseId,
      to_warehouse_id: null,
      transaction_type: "STOCK_IN",
      quantity,
      reference_id: "COPILOT",
      performed_by: userName,
      timestamp: now,
      reason: "Confirmed via IntellStock Copilot",
    });
    store.audit_logs.push({
      audit_id: shortId("AUD", 10),
      user_id: userId,
      action: "STOCK_IN",
      entity_type: "inventory",
      entity_id: productId,
      old_value: String(oldStock),
      new_value: String(newStock),
      timestamp: now,
    });
    recalcWarehouseUsedCapacity(store, warehouseId);
    return { ok: true, message: `Stock-in recorded. ${product.product_name} is now ${newStock.toLocaleString("en-IN")} units.` };
  }

  if (actionType === "PURCHASE_REQUEST") {
    if (product.warehouse_id !== warehouseId || product.supplier_id !== String(action.supplier_id || "")) {
      return { ok: false, message: "Supplier and warehouse do not match the selected product." };
    }
    const total = Math.round(quantity * Number(product.unit_cost) * 100) / 100;
    const stamp = now.replace(/[-:T]/g, "");
    const poId = `PR-${stamp}-${shortId("", 4).slice(1).toUpperCase()}`;
    store.purchase_orders.set(poId, {
      po_id: poId,
      supplier_id: product.supplier_id,
      warehouse_id: product.warehouse_id,
      status: "PENDING",
      order_date: now.slice(0, 10),
      expected_delivery_date: null,
      actual_delivery_date: null,
      total_value: total,
      created_by: userName,
      notes: action.reason || "Copilot",
    });
    store.purchase_order_items.push({
      id: store.purchase_order_items.length + 1,
      po_id: poId,
      product_id: productId,
      quantity,
      unit_cost: Number(product.unit_cost),
    });
    store.audit_logs.push({
      audit_id: shortId("AUD", 10),
      user_id: userId,
      action: "CREATE_PURCHASE_REQUEST",
      entity_type: "purchase_order",
      entity_id: poId,
      old_value: null,
      new_value: poId,
      timestamp: now,
    });
    return { ok: true, message: `Purchase request created: ${poId}`, po_id: poId };
  }

  return { ok: false, message: "Unknown action" };
}

export function deletePurchaseOrder(store, poId, user) {
  if (!user) throw Object.assign(new Error("Please sign in again."), { status: 401 });
  if (!["ADMIN", "PROCUREMENT_MANAGER", "PROCUREMENT"].includes(user.role)) {
    throw Object.assign(new Error("Your role cannot manage procurement orders."), { status: 403 });
  }
  const existing = store.purchase_orders.get(poId);
  if (!existing) return false;
  const now = nowIsoSeconds();
  store.purchase_order_items = store.purchase_order_items.filter((i) => i.po_id !== poId);
  store.purchase_orders.delete(poId);
  store.audit_logs.push({
    audit_id: shortId("AUD", 10),
    user_id: user.user_id,
    action: "DELETE_PURCHASE_ORDER",
    entity_type: "purchase_order",
    entity_id: poId,
    old_value: existing.status,
    new_value: null,
    timestamp: now,
  });
  return true;
}

export function cancelPurchaseOrder(store, poId, userName, userId) {
  if (typeof poId !== "string" || !poId.trim() || poId.length > 100) {
    return { ok: false, message: "A valid purchase order is required." };
  }
  const order = store.purchase_orders.get(poId);
  if (!order) return { ok: false, message: "Purchase order not found." };
  if (order.status === "RECEIVED") {
    return { ok: false, message: "Received purchase orders cannot be cancelled." };
  }
  const now = nowIsoSeconds();
  const prevStatus = order.status;
  order.status = "CANCELLED";
  order.notes = "Cancelled via IntellStock Copilot.";
  store.audit_logs.push({
    audit_id: shortId("AUD", 10),
    user_id: userId,
    action: "CANCEL_PURCHASE_ORDER",
    entity_type: "purchase_order",
    entity_id: poId,
    old_value: prevStatus,
    new_value: "CANCELLED",
    timestamp: now,
  });
  return { ok: true, message: `Purchase order ${poId} cancelled.`, po_id: poId };
}
