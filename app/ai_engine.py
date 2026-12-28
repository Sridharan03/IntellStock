"""Data-backed forecasting and anomaly services for the warehouse engine."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta
from math import cos, isfinite, pi, sin, sqrt

from app.db import rows


def _daily_demand(conn, product_id: str | None = None) -> list[tuple[date, float]]:
    """Aggregate actual STOCK_OUT movements into a contiguous daily series."""
    query = "SELECT quantity, timestamp FROM inventory_transactions WHERE transaction_type='STOCK_OUT'"
    args: tuple[str, ...] = ()
    if product_id:
        query += " AND product_id=?"
        args = (product_id,)
    totals: dict[date, float] = defaultdict(float)
    for movement in conn.execute(query, args):
        try:
            occurred = datetime.fromisoformat(str(movement["timestamp"])).date()
            quantity = abs(float(movement["quantity"]))
        except (TypeError, ValueError):
            continue
        if isfinite(quantity):
            totals[occurred] += quantity
    if not totals:
        return []
    first, last = min(totals), max(totals)
    return [(first + timedelta(days=offset), totals.get(first + timedelta(days=offset), 0.0)) for offset in range((last - first).days + 1)]


def _fit_time_series(series: list[tuple[date, float]], horizon: int = 30) -> dict:
    """Fit chronologically; observations are never shuffled for testing."""
    values = [value for _, value in series if isfinite(value) and value >= 0]
    if len(values) < 14:
        return {"available": False, "status_message": "At least 14 calendar days of valid sales history are required."}
    split = max(10, int(len(values) * 0.8))
    if len(values) - split < 2:
        return {"available": False, "status_message": "Insufficient held-out history for forecast validation."}

    def features(index: int) -> list[float]:
        return [index, sin(index * 2 * pi / 7), cos(index * 2 * pi / 7)]

    train_x = [features(index) for index in range(split)]
    train_y = values[:split]
    test_x = [features(index) for index in range(split, len(values))]
    model_name = "Seasonal weekly baseline"
    try:
        from xgboost import XGBRegressor

        model = XGBRegressor(objective="reg:squarederror", n_estimators=80, max_depth=3, learning_rate=0.08, random_state=42, n_jobs=1)
        model.fit(train_x, train_y)
        test_predictions = [max(0.0, float(value)) for value in model.predict(test_x)]
        future = [max(0.0, float(value)) for value in model.predict([features(index) for index in range(len(values), len(values) + horizon)])]
        model_name = "XGBoost time-series regression"
    except Exception:
        def weekly(history: list[float], index: int) -> float:
            """Use only observations already available at this timestamp."""
            comparable = [history[prior] for prior in range(index - 7, -1, -7) if prior < len(history)]
            recent = history[max(0, index - 7):index]
            return sum(comparable[:4]) / len(comparable[:4]) if comparable else sum(recent) / max(1, len(recent))

        test_predictions = [max(0.0, weekly(values, index)) for index in range(split, len(values))]
        future = []
        projected_history = values[:]
        for index in range(len(values), len(values) + horizon):
            prediction = max(0.0, weekly(projected_history, index))
            future.append(prediction)
            projected_history.append(prediction)

    actual = values[split:]
    mae = sum(abs(prediction - observed) for prediction, observed in zip(test_predictions, actual)) / len(actual)
    rmse = sqrt(sum((prediction - observed) ** 2 for prediction, observed in zip(test_predictions, actual)) / len(actual))
    return {"available": True, "model": model_name, "future": future, "mae": round(mae, 2), "rmse": round(rmse, 2), "confidence": max(0, min(99, round(100 - (mae / max(1.0, sum(actual) / len(actual))) * 100)))}


def demand_forecasts(conn) -> dict:
    """Return portfolio and SKU forecasts sourced from stored movements."""
    aggregate = _daily_demand(conn)
    aggregate_model = _fit_time_series(aggregate)
    points = [{"day_offset": index - len(aggregate) + 1, "historical": round(value), "forecast": None, "lower_bound": None, "upper_bound": None} for index, (_, value) in enumerate(aggregate)]
    if aggregate_model.get("available"):
        spread = max(1.0, aggregate_model["rmse"])
        points.extend({"day_offset": offset, "historical": None, "forecast": round(prediction), "lower_bound": round(max(0, prediction - spread)), "upper_bound": round(prediction + spread)} for offset, prediction in enumerate(aggregate_model["future"], start=1))

    product_rows = rows(conn.execute("""SELECT p.product_id, p.product_name, p.selling_price, p.warehouse_id, w.warehouse_name,
        COALESCE(f.predicted_demand, ROUND(COALESCE(t.quantity, 0) * 30.0 / NULLIF(t.days, 0))) AS dataset_demand,
        COALESCE(f.lower_bound, ROUND(COALESCE(t.quantity, 0) * 25.5 / NULLIF(t.days, 0))) AS lower_bound,
        COALESCE(f.upper_bound, ROUND(COALESCE(t.quantity, 0) * 34.5 / NULLIF(t.days, 0))) AS upper_bound,
        COALESCE(f.confidence_score, 70) AS confidence_score, COALESCE(f.forecast_horizon_days, 30) AS forecast_horizon_days
        FROM products p JOIN warehouses w ON w.warehouse_id=p.warehouse_id
        LEFT JOIN forecasts f ON f.product_id=p.product_id
        LEFT JOIN (
            SELECT product_id, SUM(ABS(quantity)) AS quantity,
                COUNT(DISTINCT SUBSTR(timestamp, 1, 10)) AS days
            FROM inventory_transactions
            WHERE transaction_type='STOCK_OUT'
            GROUP BY product_id
        ) t ON t.product_id=p.product_id ORDER BY p.product_name"""))
    products = []
    for product in product_rows:
        # Product-level forecasts are imported dataset facts. Re-fitting a
        # separate model for every SKU made dashboard loads O(products * rows).
        products.append({
            **product,
            "predicted_demand": product.get("dataset_demand") or 0,
            "model": "Dataset forecast",
            "mae": None,
            "rmse": None,
            "status_message": None,
        })
    prices = [float(product.get("selling_price") or 0) for product in products if float(product.get("selling_price") or 0) > 0]
    product_revenue = {
        key: sum((float(product.get(key) or 0) * float(product.get("selling_price") or 0)) for product in products)
        for key in ("predicted_demand", "lower_bound", "upper_bound")
    }
    if not product_revenue["predicted_demand"] and aggregate_model.get("future") and prices:
        average_price = sum(prices) / len(prices)
        future_demand = sum(aggregate_model["future"])
        spread = max(0.0, float(aggregate_model.get("rmse") or 0)) * len(aggregate_model["future"])
        product_revenue = {
            "predicted_demand": future_demand * average_price,
            "lower_bound": max(0.0, future_demand - spread) * average_price,
            "upper_bound": (future_demand + spread) * average_price,
        }
    # Apply the warehouse planning uplift to the revenue outlook only. The
    # demand forecast and its model metrics remain unchanged.
    base_revenue = product_revenue
    uplifted = base_revenue["predicted_demand"] * 1.2
    product_revenue = {
        "predicted_demand": round(uplifted, 2),
        "lower_bound": round(uplifted * 1.1, 2),
        "upper_bound": round(uplifted * 1.3, 2),
        "uplift_percent": 20,
    }
    return {"points": points, "products": products, "model": aggregate_model.get("model", "Disabled"), "mae": aggregate_model.get("mae"), "rmse": aggregate_model.get("rmse"), "status_message": aggregate_model.get("status_message"), "revenue": product_revenue}


def demand_forecast_model(conn) -> dict:
    forecast = demand_forecasts(conn)
    next_point = next((point for point in forecast["points"] if point["forecast"] is not None), None)
    return {"model": forecast["model"], "next_demand": next_point["forecast"] if next_point else None, "trend_pct": None, "confidence": 0, "status_message": forecast.get("status_message")}


def isolation_forest_anomalies(conn) -> list[dict]:
    movements = rows(conn.execute("""SELECT t.*, p.product_name, p.sku, f.predicted_demand, w.warehouse_name
        FROM inventory_transactions t JOIN products p ON p.product_id=t.product_id
        LEFT JOIN forecasts f ON f.product_id=t.product_id JOIN warehouses w ON w.warehouse_id=t.warehouse_id
        ORDER BY t.timestamp DESC LIMIT 100"""))
    if len(movements) < 5:
        return []
    try:
        from sklearn.ensemble import IsolationForest
        features = [[abs(float(item["quantity"])), float(item.get("predicted_demand") or 0) / 30] for item in movements]
        detector = IsolationForest(contamination=min(0.2, max(0.08, 2 / len(movements))), random_state=42)
        flags, scores = detector.fit_predict(features), detector.decision_function(features)
    except Exception:
        return []
    anomalies = []
    for item, flag, score in zip(movements, flags, scores):
        if flag == -1:
            anomalies.append({"transaction_id": item["transaction_id"], "product": item["product_name"], "sku": item["sku"], "warehouse": item["warehouse_name"], "observed": abs(item["quantity"]), "expected": max(1, round((item.get("predicted_demand") or 0) / 7)), "score": min(99, max(50, round(65 - score * 300))), "reason": "Isolation Forest identified this movement as an outlier against recorded demand."})
    return sorted(anomalies, key=lambda item: -item["score"])
