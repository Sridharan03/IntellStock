import { daysUntil } from "./logic.js";

function fmt(n) {
  return Number(n || 0).toLocaleString("en-IN");
}

function fmt2(n) {
  return Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function buildRetrievalContext(store, query) {
  const text = String(query || "").trim().toLowerCase();
  const productCount = store.products.size;

  if (productCount === 0) {
    return (
      "SYSTEM WORKSPACE STATUS: No dataset has been imported yet. " +
      "Total products: 0, Total warehouses: 0, Total suppliers: 0. " +
      "Instruct the user to upload a valid CSV dataset to perform inventory analysis."
    );
  }

  const contextBlocks = [];
  const allProducts = Array.from(store.products.values()).map((p) => {
    const inv = store.inventory.get(`${p.product_id}::${p.warehouse_id}`);
    const wh = store.warehouses.get(p.warehouse_id);
    const sup = store.suppliers.get(p.supplier_id);
    const f = store.forecasts.get(p.product_id);
    return {
      ...p,
      current_stock: inv ? inv.current_stock : 0,
      reserved_stock: inv ? inv.reserved_stock : 0,
      damaged_stock: inv ? inv.damaged_stock : 0,
      in_transit_stock: inv ? inv.in_transit_stock : 0,
      warehouse_name: wh ? wh.warehouse_name : "Unknown",
      supplier_name: sup ? sup.supplier_name : "Unknown",
      predicted_demand: f ? f.predicted_demand : 0,
      confidence_score: f ? f.confidence_score : 70,
    };
  });

  const matched = [];
  const matchedIds = new Set();
  for (const p of allProducts) {
    const pName = String(p.product_name || "").toLowerCase();
    const pSku = String(p.sku || "").toLowerCase();
    const pCat = String(p.category || "").toLowerCase();
    if ((pSku && text.includes(pSku)) || (pName && text.includes(pName)) || (pCat && text.includes(pCat) && text.length < 40)) {
      matched.push(p);
      matchedIds.add(p.product_id);
    }
  }

  const ordered = matched.concat(allProducts.filter((p) => !matchedIds.has(p.product_id)));
  const prodLines = ordered.slice(0, 20).map((p) => {
    const curr = p.current_stock || 0;
    const res = p.reserved_stock || 0;
    const dam = p.damaged_stock || 0;
    const avail = curr - res - dam;
    const daily = Math.max(1, Math.round((p.predicted_demand || 300) / 30));
    const lead = p.lead_time_days || 7;
    const daysCover = Math.round((avail / daily) * 10) / 10;
    const reorder = p.reorder_point || 100;
    const risk = avail < reorder * 1.5 ? Math.min(99, Math.max(5, Math.round((1 - avail / Math.max(1, reorder * 1.5)) * 100))) : 10;
    return [
      `- Product: ${p.product_name} (SKU: ${p.sku})`,
      `  Category: ${p.category} | Brand: ${p.brand || "N/A"}`,
      `  Current Stock: ${fmt(curr)} | Available: ${fmt(avail)} (Reserved: ${res}, Damaged: ${dam})`,
      `  Reorder Point: ${fmt(reorder)} | Safety Stock: ${fmt(p.safety_stock || 0)}`,
      `  Unit Cost: ₹${fmt2(p.unit_cost)} | Selling Price: ₹${fmt2(p.selling_price)}`,
      `  Supplier: ${p.supplier_name} | Lead Time: ${lead} days`,
      `  Warehouse: ${p.warehouse_name}`,
      `  30-Day Predicted Demand: ${fmt(p.predicted_demand || 0)} units`,
      `  Days of Stock Cover: ${daysCover} days | Stockout Risk: ${risk}%`,
    ].join("\n");
  });
  contextBlocks.push("### COMPLETE PRODUCT CATALOGUE (MATCHED PRODUCTS FIRST):\n" + prodLines.join("\n"));

  const atRisk = [];
  for (const p of allProducts) {
    const avail = (p.current_stock || 0) - (p.reserved_stock || 0) - (p.damaged_stock || 0);
    const reorder = p.reorder_point || 100;
    if (avail <= reorder * 1.2) {
      const daily = Math.max(1, Math.round((p.predicted_demand || 300) / 30));
      const daysCover = Math.round((avail / daily) * 10) / 10;
      const recQty = Math.max(0, Math.trunc((p.predicted_demand || 0) + (p.safety_stock || 0) - avail));
      const riskPct = Math.min(99, Math.max(25, Math.round((1 - avail / Math.max(1, reorder * 1.5)) * 100)));
      atRisk.push({ riskPct, p, daysCover, recQty });
    }
  }
  atRisk.sort((a, b) => b.riskPct - a.riskPct);
  if (atRisk.length) {
    const riskLines = atRisk.slice(0, 6).map(
      (x) =>
        `- ${x.p.product_name} (${x.p.sku}): Risk ${x.riskPct}%, Cover: ${x.daysCover} days, Stock: ${fmt(x.p.current_stock)}, Rec. Order: ${fmt(x.recQty)} units (Supplier: ${x.p.supplier_name})`
    );
    contextBlocks.push("### ELEVATED STOCKOUT RISK PRODUCTS:\n" + riskLines.join("\n"));
  }

  const whRows = Array.from(store.warehouses.values());
  if (whRows.length) {
    const whLines = whRows.map((w) => {
      const tot = w.total_capacity || 1;
      const used = w.used_capacity || 0;
      const utilPct = Math.round((used / tot) * 1000) / 10;
      return `- ${w.warehouse_name} (${w.location}): ${utilPct}% utilized (${fmt(used)}/${fmt(tot)} units) | Manager: ${w.manager} | Zones: ${w.number_of_zones}`;
    });
    contextBlocks.push("### WAREHOUSE CAPACITY & UTILIZATION:\n" + whLines.join("\n"));
  }

  const supRows = Array.from(store.suppliers.values());
  if (supRows.length) {
    const supLines = supRows.map((s) => {
      const overall = Math.round(
        (s.reliability_score ?? 70) * 0.35 +
          (s.quality_score ?? 70) * 0.3 +
          (s.on_time_delivery_rate ?? 70) * 0.2 +
          Math.max(0, 100 - (s.average_lead_time ?? 7) * 4) * 0.15
      );
      return `- ${s.supplier_name} (${s.location}): Overall Score ${overall}/100 | Reliability: ${s.reliability_score}%, Quality: ${s.quality_score}%, Lead Time: ${s.average_lead_time} days, On-Time: ${s.on_time_delivery_rate}%`;
    });
    contextBlocks.push("### SUPPLIER PERFORMANCE METRICS:\n" + supLines.join("\n"));
  }

  const txRows = store.inventory_transactions
    .slice()
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .slice(0, 5);
  if (txRows.length) {
    const txLines = txRows.map((t) => {
      const p = store.products.get(t.product_id);
      const w = store.warehouses.get(t.warehouse_id);
      return `- [${String(t.timestamp).slice(0, 16)}] ${t.transaction_type} ${t.quantity}x ${p ? p.product_name : t.product_id} at ${w ? w.warehouse_name : t.warehouse_id} by ${t.performed_by} (${t.reason || ""})`;
    });
    contextBlocks.push("### RECENT INVENTORY TRANSACTIONS:\n" + txLines.join("\n"));
  } else {
    contextBlocks.push("### RECENT INVENTORY TRANSACTIONS: No transaction logs recorded yet in current dataset.");
  }

  const poRows = Array.from(store.purchase_orders.values())
    .sort((a, b) => String(b.order_date).localeCompare(String(a.order_date)))
    .slice(0, 5);
  if (poRows.length) {
    const poLines = poRows.map((po) => {
      const s = store.suppliers.get(po.supplier_id);
      const w = store.warehouses.get(po.warehouse_id);
      return `- ${po.po_id}: ${po.status} | Supplier: ${s ? s.supplier_name : po.supplier_id} | Warehouse: ${w ? w.warehouse_name : po.warehouse_id} | Total: ₹${fmt2(po.total_value)} (Ordered: ${po.order_date})`;
    });
    contextBlocks.push("### OPEN PURCHASE ORDERS:\n" + poLines.join("\n"));
  }

  const festRows = Array.from(store.festivals.values()).sort((a, b) => a.start_date.localeCompare(b.start_date));
  if (festRows.length) {
    const festLines = festRows.slice(0, 8).map((f) => {
      const days = daysUntil(f.start_date);
      const timing = days >= 0 ? `${days} days away (${f.start_date})` : `passed on ${f.start_date}`;
      return `- ${f.festival_name} (${f.region}): ${timing} | Category: ${f.category} | Importance: ${f.festival_importance} | Expected Multiplier: ${f.expected_demand_multiplier}x`;
    });

    let matchedFest = festRows.find(
      (f) => text.includes(f.festival_name.toLowerCase()) || text.includes(f.festival_id.toLowerCase())
    );
    if (!matchedFest && text.includes("diwali")) {
      matchedFest = festRows.find((f) => f.festival_id === "F-DIW");
    }
    if (matchedFest) {
      const fdRows = Array.from(store.festival_demand.values())
        .filter((fd) => fd.festival_id === matchedFest.festival_id)
        .sort((a, b) => b.festival_demand - a.festival_demand)
        .slice(0, 8);
      if (fdRows.length) {
        festLines.push(`\nTop Demand Products for ${matchedFest.festival_name}:`);
        for (const d of fdRows) {
          const p = store.products.get(d.product_id);
          if (!p) continue;
          const inv = store.inventory.get(`${p.product_id}::${p.warehouse_id}`);
          const s = store.suppliers.get(p.supplier_id);
          festLines.push(
            `  * ${p.product_name} (${p.sku}): Normal ~${fmt(d.normal_demand)} -> Festival Peak ~${fmt(d.festival_demand)} (Multiplier ${d.demand_multiplier}x, Current Stock: ${fmt(inv ? inv.current_stock : 0)}, Supplier: ${s ? s.supplier_name : ""})`
          );
        }
      }
    }
    contextBlocks.push("### UPCOMING FESTIVAL CALENDAR & DEMAND IMPACT:\n" + festLines.join("\n"));
  }

  const totalValuation = allProducts.reduce((s, p) => s + (p.current_stock || 0) * (p.unit_cost || 0), 0);
  contextBlocks.push(
    [
      "### WORKSPACE INVENTORY SUMMARY:",
      `- Total Active SKUs: ${productCount}`,
      `- Total Inventory Valuation: ₹${fmt2(totalValuation)}`,
      `- Total Active Warehouses: ${store.warehouses.size}`,
      `- Total Suppliers: ${store.suppliers.size}`,
      `- Total Upcoming Festivals Configured: ${store.festivals.size}`,
    ].join("\n")
  );

  return contextBlocks.join("\n\n");
}
