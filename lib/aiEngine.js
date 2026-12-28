function parseIsoDateKey(ts) {
  const m = String(ts || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function addDaysUtc(isoDate, days) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function dailyDemand(store, productId = null) {
  const totals = new Map();
  for (const tx of store.inventory_transactions) {
    if (tx.transaction_type !== "STOCK_OUT") continue;
    if (productId && tx.product_id !== productId) continue;
    const day = parseIsoDateKey(tx.timestamp);
    const qty = Math.abs(Number(tx.quantity));
    if (!day || !Number.isFinite(qty)) continue;
    totals.set(day, (totals.get(day) || 0) + qty);
  }
  if (totals.size === 0) return [];
  const days = Array.from(totals.keys()).sort();
  const first = days[0];
  const last = days[days.length - 1];
  const result = [];
  let cursor = first;
  while (cursor <= last) {
    result.push([cursor, totals.get(cursor) || 0]);
    cursor = addDaysUtc(cursor, 1);
  }
  return result;
}

function fitTimeSeries(series, horizon = 30) {
  const values = series.map(([, v]) => v).filter((v) => Number.isFinite(v) && v >= 0);
  if (values.length < 14) {
    return { available: false, status_message: "At least 14 calendar days of valid sales history are required." };
  }
  const split = Math.max(10, Math.floor(values.length * 0.8));
  if (values.length - split < 2) {
    return { available: false, status_message: "Insufficient held-out history for forecast validation." };
  }

  function weekly(history, index) {
    const comparable = [];
    for (let prior = index - 7; prior >= 0; prior -= 7) {
      if (prior < history.length) comparable.push(history[prior]);
      if (comparable.length >= 4) break;
    }
    if (comparable.length > 0) {
      return comparable.reduce((a, b) => a + b, 0) / comparable.length;
    }
    const recent = history.slice(Math.max(0, index - 7), index);
    return recent.length > 0 ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
  }

  const testPredictions = [];
  for (let i = split; i < values.length; i++) {
    testPredictions.push(Math.max(0, weekly(values, i)));
  }

  const future = [];
  const projectedHistory = values.slice();
  for (let i = values.length; i < values.length + horizon; i++) {
    const pred = Math.max(0, weekly(projectedHistory, i));
    future.push(pred);
    projectedHistory.push(pred);
  }

  const actual = values.slice(split);
  const mae = testPredictions.reduce((acc, p, idx) => acc + Math.abs(p - actual[idx]), 0) / actual.length;
  const mse = testPredictions.reduce((acc, p, idx) => acc + (p - actual[idx]) ** 2, 0) / actual.length;
  const rmse = Math.sqrt(mse);
  const avgActual = actual.reduce((a, b) => a + b, 0) / actual.length;
  const confidence = Math.max(0, Math.min(99, Math.round(100 - (mae / Math.max(1, avgActual)) * 100)));

  return {
    available: true,
    model: "Seasonal weekly baseline",
    future,
    mae: Math.round(mae * 100) / 100,
    rmse: Math.round(rmse * 100) / 100,
    confidence,
  };
}

export function getStockoutStats(store) {
  const stats = new Map();
  for (const tx of store.inventory_transactions) {
    if (tx.transaction_type !== "STOCK_OUT") continue;
    const day = String(tx.timestamp || "").slice(0, 10);
    let entry = stats.get(tx.product_id);
    if (!entry) {
      entry = { quantity: 0, days: new Set() };
      stats.set(tx.product_id, entry);
    }
    entry.quantity += Math.abs(Number(tx.quantity) || 0);
    if (day) entry.days.add(day);
  }
  return stats;
}

export function demandForecasts(store) {
  const aggregate = dailyDemand(store);
  const aggregateModel = fitTimeSeries(aggregate);
  const points = aggregate.map(([, val], idx) => ({
    day_offset: idx - aggregate.length + 1,
    historical: Math.round(val),
    forecast: null,
    lower_bound: null,
    upper_bound: null,
  }));

  if (aggregateModel.available) {
    const spread = Math.max(1, aggregateModel.rmse);
    aggregateModel.future.forEach((prediction, idx) => {
      points.push({
        day_offset: idx + 1,
        historical: null,
        forecast: Math.round(prediction),
        lower_bound: Math.round(Math.max(0, prediction - spread)),
        upper_bound: Math.round(prediction + spread),
      });
    });
  }

  const stockoutStats = getStockoutStats(store);
  const sortedProducts = Array.from(store.products.values()).sort((a, b) =>
    a.product_name.localeCompare(b.product_name)
  );

  const products = sortedProducts.map((p) => {
    const wh = store.warehouses.get(p.warehouse_id);
    const f = store.forecasts.get(p.product_id);
    const t = stockoutStats.get(p.product_id);
    const dayCount = t ? t.days.size : 0;
    const txQty = t ? t.quantity : 0;
    const datasetDemand = f ? f.predicted_demand : dayCount > 0 ? Math.round((txQty * 30) / dayCount) : 0;
    const lowerBound = f ? f.lower_bound : dayCount > 0 ? Math.round((txQty * 25.5) / dayCount) : 0;
    const upperBound = f ? f.upper_bound : dayCount > 0 ? Math.round((txQty * 34.5) / dayCount) : 0;

    return {
      product_id: p.product_id,
      product_name: p.product_name,
      selling_price: p.selling_price,
      warehouse_id: p.warehouse_id,
      warehouse_name: wh ? wh.warehouse_name : "Unknown",
      dataset_demand: datasetDemand,
      predicted_demand: datasetDemand || 0,
      lower_bound: lowerBound,
      upper_bound: upperBound,
      confidence_score: f ? f.confidence_score : 70,
      forecast_horizon_days: f ? f.forecast_horizon_days : 30,
      model: "Dataset forecast",
      mae: null,
      rmse: null,
      status_message: null,
    };
  });

  const prices = products.map((p) => Number(p.selling_price) || 0).filter((v) => v > 0);
  let productRevenue = {
    predicted_demand: products.reduce((s, p) => s + (Number(p.predicted_demand) || 0) * (Number(p.selling_price) || 0), 0),
    lower_bound: products.reduce((s, p) => s + (Number(p.lower_bound) || 0) * (Number(p.selling_price) || 0), 0),
    upper_bound: products.reduce((s, p) => s + (Number(p.upper_bound) || 0) * (Number(p.selling_price) || 0), 0),
  };

  if (!productRevenue.predicted_demand && aggregateModel.future && prices.length > 0) {
    const avgPrice = prices.reduce((a, b) => a + b, 0) / prices.length;
    const futureDemand = aggregateModel.future.reduce((a, b) => a + b, 0);
    const spread = Math.max(0, Number(aggregateModel.rmse) || 0) * aggregateModel.future.length;
    productRevenue = {
      predicted_demand: futureDemand * avgPrice,
      lower_bound: Math.max(0, futureDemand - spread) * avgPrice,
      upper_bound: (futureDemand + spread) * avgPrice,
    };
  }

  const uplifted = productRevenue.predicted_demand * 1.2;
  return {
    points,
    products,
    model: aggregateModel.model || "Disabled",
    mae: aggregateModel.mae ?? null,
    rmse: aggregateModel.rmse ?? null,
    status_message: aggregateModel.status_message ?? null,
    revenue: {
      predicted_demand: Math.round(uplifted * 100) / 100,
      lower_bound: Math.round(uplifted * 1.1 * 100) / 100,
      upper_bound: Math.round(uplifted * 1.3 * 100) / 100,
      uplift_percent: 20,
    },
  };
}

export function demandForecastModel(store) {
  const forecast = demandForecasts(store);
  const nextPoint = forecast.points.find((pt) => pt.forecast !== null);
  return {
    model: forecast.model,
    next_demand: nextPoint ? nextPoint.forecast : null,
    trend_pct: null,
    confidence: 0,
    status_message: forecast.status_message,
  };
}
