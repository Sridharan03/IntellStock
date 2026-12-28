from datetime import date, datetime
from math import isfinite
from uuid import uuid4

from app.db import rows
from app.ai_engine import demand_forecast_model, isolation_forest_anomalies


def available(inv: dict) -> int:
    return max(0, inv["current_stock"] - inv["reserved_stock"] - inv["damaged_stock"])


def utilization(wh: dict) -> float:
    if not wh["total_capacity"]:
        return 0
    return round(wh["used_capacity"] / wh["total_capacity"] * 100, 1)


def inventory_health(stock: int, forecast: int, reorder: int, days_cover: float, stockout_p: int) -> dict:
    score = 100
    if stockout_p >= 80:
        score -= 35
    elif stockout_p >= 55:
        score -= 20
    elif stockout_p >= 35:
        score -= 10
    if forecast and stock > forecast * 2.2:
        score -= 25
    if days_cover < 7:
        score -= 15
    if stock < reorder:
        score -= 10
    score = max(8, min(98, score))
    if score >= 80:
        status = "HEALTHY"
    elif score >= 60:
        status = "WATCH"
    elif score >= 40:
        status = "HIGH"
    else:
        status = "CRITICAL"
    return {"score": score, "status": status}


def stockout_probability(stock: int, daily: float, lead: int, incoming: int, festival_mult: float = 1.0) -> dict:
    demand = max(0.5, daily * festival_mult)
    days = stock / demand if demand else 99
    risk = 0
    if days <= lead:
        risk = 70 + int(min(25, (lead - days) * 6))
    elif days <= lead + 4:
        risk = 40 + int((lead + 4 - days) * 7)
    elif days <= 21:
        risk = 18 + int(21 - days)
    else:
        risk = 8
    if incoming > demand * lead:
        risk = max(8, risk - 18)
    risk = int(min(97, max(5, risk)))
    level = "LOW"
    if risk >= 80:
        level = "CRITICAL"
    elif risk >= 60:
        level = "HIGH"
    elif risk >= 35:
        level = "MEDIUM"
    return {
        "probability": risk,
        "days_remaining": round(days, 1),
        "level": level,
        "daily_demand": round(demand, 1),
    }


def overstock(stock: int, forecast: int) -> dict:
    if forecast <= 0:
        return {"level": "LOW", "coverage": 0}
    coverage = stock / forecast
    if coverage >= 2.8:
        level = "HIGH"
    elif coverage >= 1.8:
        level = "MEDIUM"
    else:
        level = "LOW"
    return {"level": level, "coverage": round(coverage, 2)}


def reorder_qty(forecast: int, safety: int, available_qty: int, incoming: int, moq: int) -> int:
    qty = forecast + safety - available_qty - incoming
    qty = max(0, qty)
    if qty and qty < moq:
        qty = moq
    return qty


def supplier_overall(s: dict) -> int:
    cost_score = max(0, 100 - s["unit_cost_index"])
    lead_score = max(0, 100 - s["average_lead_time"] * 6)
    return round(
        s["reliability_score"] * 0.28
        + s["quality_score"] * 0.22
        + s["on_time_delivery_rate"] * 0.22
        + lead_score * 0.16
        + cost_score * 0.12
    )


def days_until(d: str) -> int:
    target = date.fromisoformat(d[:10])
    return (target - date.today()).days


def product_intel(conn, product_id: str, warehouse_id: str | None = None) -> dict | None:
    q = """
        SELECT p.*, i.*, w.warehouse_name, s.supplier_name, s.reliability_score,
               s.quality_score, s.average_lead_time, s.on_time_delivery_rate,
               COALESCE(f.predicted_demand, ROUND(COALESCE(t.quantity, 0) * 30.0 / NULLIF(t.days, 0)), 0) AS predicted_demand,
               COALESCE(f.lower_bound, ROUND(COALESCE(t.quantity, 0) * 25.5 / NULLIF(t.days, 0)), 0) AS lower_bound,
               COALESCE(f.upper_bound, ROUND(COALESCE(t.quantity, 0) * 34.5 / NULLIF(t.days, 0)), 0) AS upper_bound,
               COALESCE(f.confidence_score, 70) AS confidence_score
        FROM products p
        JOIN inventory i ON i.product_id = p.product_id
        JOIN warehouses w ON w.warehouse_id = i.warehouse_id
        JOIN suppliers s ON s.supplier_id = p.supplier_id
        LEFT JOIN forecasts f ON f.product_id = p.product_id
        LEFT JOIN (
            SELECT product_id, SUM(ABS(quantity)) AS quantity,
                   COUNT(DISTINCT SUBSTR(timestamp, 1, 10)) AS days
            FROM inventory_transactions
            WHERE transaction_type='STOCK_OUT'
            GROUP BY product_id
        ) t ON t.product_id = p.product_id
        WHERE p.product_id = ?
    """
    args = [product_id]
    if warehouse_id:
        q += " AND i.warehouse_id = ?"
        args.append(warehouse_id)
    else:
        q += " AND i.warehouse_id = p.warehouse_id"
    row = conn.execute(q, args).fetchone()
    if not row:
        return None
    p = dict(row)
    avail = available(p)
    forecast = p.get("predicted_demand") or 0
    daily = max(1.0, forecast / 30)
    festival = conn.execute(
        """SELECT COALESCE(d.demand_multiplier, f.expected_demand_multiplier) AS multiplier
           FROM festivals f LEFT JOIN festival_demand d
             ON d.festival_id=f.festival_id AND d.product_id=?
           WHERE f.start_date >= date('now')
           ORDER BY f.start_date LIMIT 1""",
        (product_id,),
    ).fetchone()
    fest_mult = float(festival["multiplier"]) if festival and festival["multiplier"] else 1.0
    so = stockout_probability(avail, daily, p["lead_time_days"], p["in_transit_stock"], fest_mult)
    ov = overstock(p["current_stock"], forecast)
    rec = reorder_qty(forecast, p["safety_stock"], avail, p["in_transit_stock"], p["minimum_order_quantity"])
    health = inventory_health(p["current_stock"], forecast, p["reorder_point"], so["days_remaining"], so["probability"])
    p.update(
        {
            "available_stock": avail,
            "stockout": so,
            "overstock": ov,
            "recommended_qty": rec,
            "health": health,
            "inventory_value": p["current_stock"] * p["unit_cost"],
            "festival_multiplier": round(fest_mult, 2),
            "festival_lift_percent": round((fest_mult - 1) * 100, 1),
        }
    )
    return p


def catalog(conn) -> list[dict]:
    ids = [r["product_id"] for r in conn.execute("SELECT product_id FROM products ORDER BY product_name")]
    out = []
    for pid in ids:
        item = product_intel(conn, pid)
        if item:
            out.append(item)
    return out


def detect_anomalies(conn) -> list[dict]:
    """Flag movements that substantially exceed a product's forecasted weekly demand."""
    model_anomalies = isolation_forest_anomalies(conn)
    if model_anomalies:
        return model_anomalies
    movements = rows(
        conn.execute(
            """SELECT t.*, p.product_name, p.sku, f.predicted_demand, w.warehouse_name
               FROM inventory_transactions t
               JOIN products p ON p.product_id=t.product_id
               LEFT JOIN forecasts f ON f.product_id=t.product_id
               JOIN warehouses w ON w.warehouse_id=t.warehouse_id
               ORDER BY t.timestamp DESC LIMIT 100"""
        )
    )
    anomalies = []
    for movement in movements:
        expected = max(1, round((movement.get("predicted_demand") or 0) / 7))
        quantity = abs(movement["quantity"])
        score = min(99, round(quantity / expected * 35))
        if quantity >= expected * 2:
            anomalies.append(
                {
                    "transaction_id": movement["transaction_id"],
                    "product": movement["product_name"],
                    "sku": movement["sku"],
                    "warehouse": movement["warehouse_name"],
                    "observed": quantity,
                    "expected": expected,
                    "score": score,
                    "reason": "Movement is materially above the forecast-based weekly baseline.",
                }
            )
    return sorted(anomalies, key=lambda item: -item["score"])[:8]


def warehouse_routes(conn) -> list[dict]:
    """Recommend internal transfers before creating a new purchase order."""
    stock = rows(
        conn.execute(
            """SELECT p.product_id, p.product_name, p.sku, p.safety_stock, p.reorder_point,
                      i.warehouse_id, w.warehouse_name, i.current_stock, i.reserved_stock, i.damaged_stock
               FROM products p
               JOIN inventory i ON i.product_id=p.product_id
               JOIN warehouses w ON w.warehouse_id=i.warehouse_id"""
        )
    )
    by_product: dict[str, list[dict]] = {}
    for item in stock:
        item["available_stock"] = available(item)
        by_product.setdefault(item["product_id"], []).append(item)
    routes = []
    for locations in by_product.values():
        if len(locations) < 2:
            continue
        source = max(locations, key=lambda item: item["available_stock"])
        destination = min(locations, key=lambda item: item["available_stock"])
        surplus = max(0, source["available_stock"] - source["safety_stock"])
        deficit = max(0, destination["reorder_point"] - destination["available_stock"])
        quantity = min(surplus, deficit)
        if quantity:
            routes.append(
                {
                    "product_id": source["product_id"],
                    "product_name": source["product_name"],
                    "sku": source["sku"],
                    "from_warehouse_id": source["warehouse_id"],
                    "from_warehouse": source["warehouse_name"],
                    "to_warehouse_id": destination["warehouse_id"],
                    "to_warehouse": destination["warehouse_name"],
                    "quantity": quantity,
                    "reason": "Use internal surplus to cover a reorder-level shortage before buying externally.",
                }
            )
    return sorted(routes, key=lambda item: -item["quantity"])[:8]


def recommendation_center(conn) -> dict:
    items = catalog(conn)
    upcoming = conn.execute(
        """SELECT * FROM festivals
           WHERE start_date >= date('now')
           ORDER BY start_date ASC, festival_importance ASC
           LIMIT 1"""
    ).fetchone()
    festival_recommendations = []
    if upcoming:
        festival_id = upcoming["festival_id"]
        festival_rows = rows(conn.execute(
            """SELECT d.product_id, d.normal_demand, d.festival_demand,
                      d.demand_multiplier AS festival_demand_multiplier
               FROM festival_demand d
               WHERE d.festival_id=?""",
            (festival_id,),
        ))
        festival_by_product = {row["product_id"]: row for row in festival_rows}
        for item in items:
            demand = festival_by_product.get(item["product_id"])
            if not demand:
                continue
            available = item["available_stock"]
            projected_demand = max(
                int(demand["festival_demand"] or 0),
                int(item.get("predicted_demand") or 0),
            )
            buy_quantity = max(
                0,
                projected_demand + int(item.get("safety_stock") or 0)
                - available - int(item.get("in_transit_stock") or 0),
            )
            if buy_quantity:
                festival_recommendations.append({
                    "product_id": item["product_id"],
                    "product_name": item["product_name"],
                    "sku": item["sku"],
                    "warehouse_name": item["warehouse_name"],
                    "supplier_name": item.get("supplier_name"),
                    "quantity": max(buy_quantity, int(item.get("minimum_order_quantity") or 1)),
                    "projected_demand": projected_demand,
                    "available_stock": available,
                    "festival_name": upcoming["festival_name"],
                    "festival_date": upcoming["start_date"],
                    "days_until_festival": days_until(upcoming["start_date"]),
                    "risk": item["stockout"]["level"],
                    "reason": (
                        f"{upcoming['festival_name']} demand is projected at "
                        f"{projected_demand:,} units; current available stock is "
                        f"{available:,} units."
                    ),
                })
        festival_recommendations.sort(
            key=lambda item: (item["days_until_festival"], -item["quantity"])
        )
    critical = sorted(
        [item for item in items if item["stockout"]["level"] in ("HIGH", "CRITICAL")],
        key=lambda item: -item["stockout"]["probability"],
    )
    anomalies = detect_anomalies(conn)
    routes = warehouse_routes(conn)
    reorder = [
        {
            "product_id": item["product_id"],
            "product_name": item["product_name"],
            "sku": item["sku"],
            "quantity": item["recommended_qty"],
            "risk": item["stockout"]["level"],
            "confidence": item.get("confidence_score", 70),
            "reason": f"{item['stockout']['days_remaining']} days of cover against a {item['lead_time_days']}-day lead time.",
        }
        for item in critical
        if item["recommended_qty"]
    ]
    warehouses = [dict(row) for row in conn.execute("SELECT * FROM warehouses")]
    return {
        "generated_at": datetime.now().replace(microsecond=0).isoformat(),
        "demand_model": demand_forecast_model(conn),
        "forecast": sorted(items, key=lambda item: -item.get("predicted_demand", 0))[:8],
        "anomalies": anomalies,
        "reorders": reorder[:8],
        "festival": {
            "name": upcoming["festival_name"] if upcoming else None,
            "date": upcoming["start_date"] if upcoming else None,
            "days_until": days_until(upcoming["start_date"]) if upcoming else None,
            "recommendations": festival_recommendations[:12],
        },
        "routes": routes,
        "warehouse_pressure": sorted(
            [{"warehouse_name": wh["warehouse_name"], "utilization": utilization(wh)} for wh in warehouses],
            key=lambda item: -item["utilization"],
        ),
        "summary": {
            "critical_risks": len(critical),
            "reorders": len(reorder),
            "anomalies": len(anomalies),
            "transfer_routes": len(routes),
        },
    }


def rfm_portfolio(conn) -> dict:
    """Segment products with K-Means using recency, movement frequency and value."""
    items = catalog(conn)
    transactions = rows(conn.execute("SELECT product_id, quantity, timestamp FROM inventory_transactions WHERE transaction_type='STOCK_OUT'"))
    activity: dict[str, dict] = {}
    valid_timestamps = []
    for transaction in transactions:
        try:
            timestamp = datetime.fromisoformat(transaction["timestamp"])
            quantity = abs(float(transaction["quantity"]))
        except (TypeError, ValueError):
            continue
        if not isfinite(quantity):
            continue
        entry = activity.setdefault(transaction["product_id"], {"frequency": 0, "last_seen": None, "quantity": 0.0})
        entry["frequency"] += 1
        entry["quantity"] += quantity
        entry["last_seen"] = max(entry["last_seen"], timestamp) if entry["last_seen"] else timestamp
        valid_timestamps.append(timestamp)

    if not valid_timestamps:
        return {"points": [], "clusters": [], "method": "Product-level RFM", "status_message": "No valid STOCK_OUT movements are available for product-level RFM analysis."}
    now = max(valid_timestamps)

    points = []
    for item in items:
        movement = activity.get(item["product_id"], {})
        last_seen = movement.get("last_seen")
        recency = min(365, max(0, (now - last_seen).days)) if last_seen else 365
        frequency = movement.get("frequency", 0)
        monetary = round(movement.get("quantity", 0) * item["selling_price"], 2)
        points.append(
            {
                "product_id": item["product_id"],
                "product_name": item["product_name"],
                "sku": item["sku"],
                "recency": recency,
                "frequency": frequency,
                "monetary": monetary,
                "expected_demand": item.get("predicted_demand", 0),
                "available_stock": item["available_stock"],
                "risk_probability": item["stockout"]["probability"],
                "health_score": item["health"]["score"],
                "warehouse_name": item.get("warehouse_name", "Unknown warehouse"),
            }
        )

    points = [point for point in points if point["frequency"] > 0 and isfinite(point["monetary"])]
    if not points:
        return {"points": [], "clusters": [], "method": "Product-level RFM", "status_message": "No products have valid movement history for RFM analysis."}

    features = [[point["recency"], point["frequency"], point["monetary"]] for point in points]
    has_distinct_features = len({tuple(feature) for feature in features}) >= min(3, len(points))
    try:
        if not has_distinct_features:
            return {"points": [], "clusters": [], "method": "Disabled", "status_message": "RFM segmentation unavailable."}
        from sklearn.cluster import KMeans
        from sklearn.preprocessing import StandardScaler

        labels = KMeans(n_clusters=min(3, len(points)), n_init=20, random_state=42).fit_predict(StandardScaler().fit_transform(features))
        method = "K-Means on RFM metrics"
    except Exception:
        # Dependency-free K-Means fallback keeps clustering available in the
        # standard-library installation used by the desktop demo.
        cluster_count = min(3, len(points))
        columns = list(zip(*features))
        means = [sum(column) / len(column) for column in columns]
        scales = [max(max(column) - min(column), 1) for column in columns]
        normalized = [[(value - means[index]) / scales[index] for index, value in enumerate(feature)] for feature in features]
        centroids = [normalized[round(index * (len(normalized) - 1) / max(cluster_count - 1, 1))][:] for index in range(cluster_count)]
        labels = [0] * len(normalized)
        for _ in range(50):
            updated_labels = [min(range(cluster_count), key=lambda cluster: sum((value - centroids[cluster][axis]) ** 2 for axis, value in enumerate(point))) for point in normalized]
            if updated_labels == labels:
                break
            labels = updated_labels
            for cluster in range(cluster_count):
                members = [point for point, label in zip(normalized, labels) if label == cluster]
                if members:
                    centroids[cluster] = [sum(point[axis] for point in members) / len(members) for axis in range(3)]
        method = "Built-in K-Means on RFM metrics"

    cluster_health: dict[int, list[int]] = {}
    for point, label in zip(points, labels):
        point["cluster_id"] = int(label)
        cluster_health.setdefault(int(label), []).append(point["health_score"])
    ordered = sorted(cluster_health, key=lambda label: sum(cluster_health[label]) / len(cluster_health[label]))
    names = {label: name for label, name in zip(ordered, ("RISK", "NORMAL", "GOOD"))}
    for point in points:
        point["segment"] = names[point["cluster_id"]]
    clusters = []
    for label in ordered:
        members = [point for point in points if point["cluster_id"] == label]
        clusters.append(
            {
                "segment": names[label],
                "count": len(members),
                "avg_recency": round(sum(point["recency"] for point in members) / len(members), 1),
                "avg_frequency": round(sum(point["frequency"] for point in members) / len(members), 1),
                "avg_monetary": round(sum(point["monetary"] for point in members) / len(members), 0),
                "avg_risk": round(sum(point["risk_probability"] for point in members) / len(members), 1),
            }
        )
    return {"points": points, "clusters": clusters, "method": method}


def run_simulation(conn, payload: dict) -> dict:
    fest_count = conn.execute("SELECT COUNT(*) FROM festivals").fetchone()[0]
    items = catalog(conn)
    festival_id = str(payload.get("festival_id") or "").strip()
    if festival_id and not conn.execute("SELECT 1 FROM festivals WHERE festival_id=?", (festival_id,)).fetchone():
        raise ValueError("Unknown festival.")
    if fest_count == 0 or not items:
        return {
            "available": False,
            "status_message": "Festival demand simulation unavailable due to insufficient dataset information.",
        }

    def bounded_number(key, default, low, high, integer=False):
        if isinstance(payload.get(key), bool):
            raise ValueError(f"{key} must be a finite number.")
        try:
            value = float(payload.get(key, default))
        except (TypeError, ValueError):
            raise ValueError(f"{key} must be a finite number.") from None
        if not isfinite(value) or value < low or value > high or (integer and not value.is_integer()):
            bound = f"{low} to {high}"
            raise ValueError(f"{key} must be between {bound}.")
        return int(value) if integer else value

    demand_pct = bounded_number("demand_change", 30, -100, 500)
    delay = bounded_number("supplier_delay", 4, 0, 365, integer=True)
    promo = bounded_number("promotion", 0, -100, 100)
    cap = bounded_number("capacity", 85, 0, 100)
    if not festival_id:
        raise ValueError("festival_id is required.")
    fest = conn.execute("SELECT * FROM festivals WHERE festival_id=?", (festival_id,)).fetchone()
    if not fest:
        raise ValueError("Unknown festival.")
    mappings = {
        row["product_id"]: row for row in rows(conn.execute(
            "SELECT product_id, demand_multiplier FROM festival_demand WHERE festival_id=?", (festival_id,)
        ))
    }
    affected = [p for p in items if p["product_id"] in mappings]
    if not affected:
        affected = [p for p in items if p["category"] in ("Festival Decoration", "Food", "Home")]
    base_risk = sum(p["stockout"]["probability"] for p in affected) / max(1, len(affected))
    lift = 1 + demand_pct / 100 + promo / 200
    new_risks = []
    extra_units = 0
    extra_cost = 0.0
    lost = 0.0
    for p in affected:
        festival_multiplier = float(mappings.get(p["product_id"], {}).get("demand_multiplier") or fest["expected_demand_multiplier"] or 1)
        daily = p["stockout"]["daily_demand"] * lift * festival_multiplier
        so = stockout_probability(
            p["available_stock"],
            daily,
            p["lead_time_days"] + delay,
            p["in_transit_stock"],
            1.0,
        )
        new_risks.append(so["probability"])
        gap = max(0, int(p["predicted_demand"] * lift + p["safety_stock"] - p["available_stock"] - p["in_transit_stock"]))
        extra_units += gap
        extra_cost += gap * p["unit_cost"]
        if so["probability"] >= 80:
            lost += so["probability"] / 100 * p["selling_price"] * daily * 6
    scenario_risk = sum(new_risks) / max(1, len(new_risks))
    baseline_daily_demand = sum(p["stockout"]["daily_demand"] for p in affected)
    prediction = []
    for day in range(1, 15):
        daily_pattern = 1 + ((day % 7) - 3) * 0.018
        baseline = baseline_daily_demand * daily_pattern
        scenario = baseline * lift * (1 + max(0, delay - 2) * 0.008)
        prediction.append(
            {
                "day": day,
                "baseline": round(baseline),
                "scenario": round(scenario),
            }
        )
    warehouses = [dict(row) for row in conn.execute("SELECT total_capacity, used_capacity FROM warehouses")]
    total_capacity = sum(max(0, int(w["total_capacity"])) for w in warehouses)
    used_capacity = sum(max(0, int(w["used_capacity"])) for w in warehouses)
    before_utilization = round(used_capacity / total_capacity * 100, 1) if total_capacity else 0
    capacity_units = max(0, int(total_capacity * cap / 100) - used_capacity) if total_capacity else 0
    requested_extra_units = extra_units
    extra_units = min(extra_units, capacity_units)
    if requested_extra_units:
        extra_cost *= extra_units / requested_extra_units
    after_utilization = round((used_capacity + extra_units) / total_capacity * 100, 1) if total_capacity else 0
    return {
        "available": True,
        "festival": dict(fest) if fest else None,
        "inputs": {
            "demand_change": demand_pct,
            "supplier_delay": delay,
            "promotion": promo,
            "capacity": cap,
        },
        "stockout_risk_before": round(base_risk, 1),
        "stockout_risk_after": round(scenario_risk, 1),
        "additional_stock": extra_units,
        "procurement_cost": round(extra_cost, 0),
        "warehouse_utilization_before": before_utilization,
        "warehouse_utilization_after": after_utilization,
        "potential_lost_revenue": round(lost, 0),
        "prediction": prediction,
        "recommended_action": "Increase stock before the festival and pull orders forward by at least the added supplier delay.",
    }


def confirm_action(conn, action: dict, user_name: str, user_id: str) -> dict:
    now = datetime.now().replace(microsecond=0).isoformat()
    if not isinstance(action, dict):
        return {"ok": False, "message": "Action must be an object."}
    action_type = action.get("type")
    if action_type not in {"STOCK_IN", "PURCHASE_REQUEST"}:
        return {"ok": False, "message": "Unsupported action type."}
    product_id = str(action.get("product_id") or "").strip()
    warehouse_id = str(action.get("warehouse_id") or "").strip()
    if not product_id or not warehouse_id:
        return {"ok": False, "message": "Product and warehouse are required."}
    product = conn.execute("SELECT * FROM products WHERE product_id=?", (product_id,)).fetchone()
    inv = conn.execute(
        "SELECT * FROM inventory WHERE product_id=? AND warehouse_id=?", (product_id, warehouse_id)
    ).fetchone()
    if not product or not inv:
        return {"ok": False, "message": "Product or warehouse does not belong to this workspace."}
    if isinstance(action.get("quantity"), bool):
        return {"ok": False, "message": "Quantity must be a positive whole number."}
    try:
        quantity = float(action.get("quantity"))
    except (TypeError, ValueError):
        return {"ok": False, "message": "Quantity must be a positive whole number."}
    if not isfinite(quantity) or not quantity.is_integer() or quantity <= 0 or quantity > 1_000_000:
        return {"ok": False, "message": "Quantity must be a positive whole number within bounds."}
    quantity = int(quantity)
    if action_type == "STOCK_IN":
        old = inv["current_stock"]
        new = old + quantity
        conn.execute(
            "UPDATE inventory SET current_stock=?, last_updated=? WHERE inventory_id=?",
            (new, now, inv["inventory_id"]),
        )
        tx_id = f"TX-{uuid4().hex[:10].upper()}"
        conn.execute(
            "INSERT INTO inventory_transactions VALUES (?,?,?,?,?,?,?,?,?,?)",
            (
                tx_id,
                product_id,
                warehouse_id,
                None,
                "STOCK_IN",
                quantity,
                "COPILOT",
                user_name,
                now,
                "Confirmed via IntellStock Copilot",
            ),
        )
        conn.execute(
            "INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)",
            (f"AUD-{uuid4().hex[:10]}", user_id, "STOCK_IN", "inventory", product_id, str(old), str(new), now),
        )
        conn.execute(
            "UPDATE warehouses SET used_capacity=(SELECT COALESCE(SUM(current_stock),0) FROM inventory WHERE warehouse_id=?) WHERE warehouse_id=?",
            (warehouse_id, warehouse_id),
        )
        conn.commit()
        return {"ok": True, "message": f"Stock-in recorded. {product['product_name']} is now {new:,} units."}

    if action_type == "PURCHASE_REQUEST":
        if product["warehouse_id"] != warehouse_id or product["supplier_id"] != str(action.get("supplier_id") or ""):
            return {"ok": False, "message": "Supplier and warehouse do not match the selected product."}
        total = round(quantity * float(product["unit_cost"]), 2)
        po_id = f"PR-{datetime.now().strftime('%Y%m%d%H%M%S')}-{uuid4().hex[:4].upper()}"
        conn.execute(
            "INSERT INTO purchase_orders VALUES (?,?,?,?,?,?,?,?,?,?)",
            (
                po_id,
                product["supplier_id"],
                product["warehouse_id"],
                "PENDING",
                now[:10],
                None,
                None,
                total,
                user_name,
                action.get("reason", "Copilot"),
            ),
        )
        conn.execute(
            "INSERT INTO purchase_order_items (po_id, product_id, quantity, unit_cost) VALUES (?,?,?,?)",
            (po_id,             product_id, quantity, float(product["unit_cost"])),
        )
        conn.execute(
            "INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)",
            (f"AUD-{datetime.now().strftime('%H%M%S')}", user_id, "CREATE_PURCHASE_REQUEST", "purchase_order", po_id, None, po_id, now),
        )
        conn.commit()
        return {"ok": True, "message": f"Purchase request created: {po_id}", "po_id": po_id}

    return {"ok": False, "message": "Unknown action"}


def delete_purchase_order(conn, po_id: str, user: dict | None) -> bool:
    if not user:
        raise PermissionError("Please sign in again.")
    if user.get("role") not in {"ADMIN", "PROCUREMENT_MANAGER", "PROCUREMENT"}:
        raise PermissionError("Your role cannot manage procurement orders.")
    existing = conn.execute("SELECT po_id, status FROM purchase_orders WHERE po_id=?", (po_id,)).fetchone()
    if not existing:
        return False
    now = datetime.now().replace(microsecond=0).isoformat()
    conn.execute("DELETE FROM purchase_order_items WHERE po_id=?", (po_id,))
    conn.execute("DELETE FROM purchase_orders WHERE po_id=?", (po_id,))
    conn.execute(
        "INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)",
        (f"AUD-{uuid4().hex[:10]}", user["user_id"], "DELETE_PURCHASE_ORDER", "purchase_order", po_id, existing["status"], None, now),
    )
    conn.commit()
    return True


def cancel_purchase_order(conn, po_id: str, user_name: str, user_id: str) -> dict:
    if not isinstance(po_id, str) or not po_id.strip() or len(po_id) > 100:
        return {"ok": False, "message": "A valid purchase order is required."}
    order = conn.execute("SELECT status FROM purchase_orders WHERE po_id=?", (po_id,)).fetchone()
    if not order:
        return {"ok": False, "message": "Purchase order not found."}
    if order["status"] == "RECEIVED":
        return {"ok": False, "message": "Received purchase orders cannot be cancelled."}
    now = datetime.now().replace(microsecond=0).isoformat()
    conn.execute("UPDATE purchase_orders SET status=?, notes=? WHERE po_id=?", ("CANCELLED", "Cancelled via IntellStock Copilot.", po_id))
    conn.execute(
        "INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)",
        (f"AUD-{uuid4().hex[:10]}", user_id, "CANCEL_PURCHASE_ORDER", "purchase_order", po_id, order["status"], "CANCELLED", now),
    )
    conn.commit()
    return {"ok": True, "message": f"Purchase order {po_id} cancelled.", "po_id": po_id}
