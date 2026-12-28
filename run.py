"""IntellStock server — standard library only (works on Python 3.14 without extra wheels)."""

from __future__ import annotations

import json
import hashlib
import hmac
import csv
import io
from math import isfinite
import os
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse
from uuid import uuid4
import qrcode

PROJECT_ROOT = Path(__file__).resolve().parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from app.db import connect, connect_memory
from app.logic import (
    cancel_purchase_order,
    catalog,
    confirm_action,
    days_until,
    delete_purchase_order,
    detect_anomalies,
    product_intel,
    recommendation_center,
    rfm_portfolio,
    run_simulation,
    supplier_overall,
    utilization,
)
from app.db import rows
from app.dataset_import import dataset_status, import_dataset, validate_dataset
from app.groq_copilot import clear_response_cache, generate_response, load_env
from app.ai_engine import demand_forecasts
from app.product_management import create_product, delete_product, update_product
from app.seed import initialize_application
from datetime import datetime

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
SESSIONS: dict[str, dict] = {}
WORKSPACES: dict[str, object] = {}
DEFAULT_ALLOWED_ORIGINS = {"http://127.0.0.1:8000", "http://localhost:8000"}


class InvalidJSONError(ValueError):
    pass


class RequestLimitError(ValueError):
    """A request exceeded a server-side safety limit."""

    status = 413


MAX_REQUEST_BYTES = 10 * 1024 * 1024
ROLE_OPERATIONS = {"ADMIN", "WAREHOUSE_MANAGER", "OPERATOR", "OPERATIONS"}
ROLE_PROCUREMENT = {"ADMIN", "PROCUREMENT_MANAGER", "PROCUREMENT"}
ROLE_ADMIN = {"ADMIN"}


def _request_token(body: dict) -> str:
    header_token = str(body.get("_workspace_token") or "").strip()
    body_token = str(body.get("token") or "").strip()
    if header_token and body_token and header_token != body_token:
        raise PermissionError("Workspace token mismatch.")
    return header_token or body_token


def _require_authenticated(body: dict) -> tuple[str, dict] | None:
    token = _request_token(body)
    user = SESSIONS.get(token)
    if not user:
        return None
    return token, user


def _require_role(user: dict, allowed: set[str]) -> None:
    if user.get("role") not in allowed:
        raise PermissionError("Your role is not allowed to perform this action.")


def allowed_origins() -> set[str]:
    configured = os.getenv("CORS_ALLOWED_ORIGINS", "")
    return DEFAULT_ALLOWED_ORIGINS | {origin.strip() for origin in configured.split(",") if origin.strip()}


def json_bytes(data, code=200):
    body = json.dumps(data, default=str, separators=(",", ":")).encode("utf-8")
    return code, "application/json; charset=utf-8", body


def read_json(handler) -> dict:
    try:
        length = int(handler.headers.get("Content-Length") or 0)
    except (TypeError, ValueError):
        raise InvalidJSONError("Content-Length must be a valid integer.") from None
    if length < 0:
        raise InvalidJSONError("Content-Length cannot be negative.")
    if length > MAX_REQUEST_BYTES:
        raise RequestLimitError("Request body exceeds the 10 MB limit.")
    if not length:
        return {}
    raw = handler.rfile.read(length)
    if not raw:
        return {}
    try:
        value = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise InvalidJSONError("Invalid JSON request") from exc
    if not isinstance(value, dict):
        raise InvalidJSONError("JSON request body must be an object.")
    return value


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, rounds, salt, digest = stored.split("$")
        if scheme != "pbkdf2_sha256":
            return False
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(rounds)).hex()
        return hmac.compare_digest(candidate, digest)
    except (TypeError, ValueError):
        return False


def qr_svg(text: str) -> str:
    code = qrcode.QRCode(box_size=4, border=2)
    code.add_data(text)
    code.make(fit=True)
    matrix = code.get_matrix()
    size = len(matrix)
    modules = "".join(
        f'<rect x="{x}" y="{y}" width="1" height="1"/>'
        for y, row in enumerate(matrix)
        for x, dark in enumerate(row)
        if dark
    )
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><g fill="black">{modules}</g></svg>'


def dashboard(conn, warehouse="ALL"):
    items = catalog(conn)
    if not items:
        return {
            "loaded": False,
            "message": "No Dataset Imported. Upload a valid dataset to begin inventory analysis and AI forecasting.",
            "kpis": {
                "inventory_value": None,
                "inventory_value_trend": 0,
                "skus": 0,
                "stockout_count": 0,
                "stockout_trend": 0,
                "utilization": None,
                "utilization_trend": 0,
                "pending_value": None,
                "pending_orders": 0,
                "health_avg": None,
            },
            "forecast": [],
            "festival": {
                "festival_id": "",
                "festival_name": "No festival data in uploaded dataset",
                "start_date": "",
                "region": "",
                "days": 0,
            },
            "stockouts": [],
            "overstocks": [],
            "health_mix": {
                "HEALTHY": 0,
                "WATCH": 0,
                "HIGH": 0,
                "CRITICAL": 0,
            },
            "recommendation": None,
            "transactions": [],
            "notifications": [],
            "warehouses": [],
            "affected_products": 0,
            "at_risk": 0,
            "demand_lift": 0,
            "estimated_revenue": None,
        }

    if warehouse != "ALL":
        items = [p for p in items if p["warehouse_id"] == warehouse]
    warehouses = [dict(r) for r in conn.execute("SELECT * FROM warehouses")]
    pos = rows(conn.execute("SELECT * FROM purchase_orders"))
    pending = [p for p in pos if p["status"] in ("PENDING", "APPROVED", "ORDERED", "IN_TRANSIT")]
    festivals = [dict(r) for r in conn.execute("SELECT * FROM festivals ORDER BY start_date")]
    future = [f for f in festivals if days_until(f["start_date"]) >= 0]
    upcoming = next((f for f in future if f["festival_id"] == "F-DIW"), None)
    if not upcoming and (future or festivals):
        rank = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}
        upcoming = sorted(future or festivals, key=lambda f: rank.get(f["festival_importance"], 9))[0]
    # Dashboard chart uses the same movement-backed forecast as /api/forecast.
    points = demand_forecasts(conn)["points"]
    tx = rows(
        conn.execute(
            """SELECT t.*, p.product_name, p.sku, w.warehouse_name
               FROM inventory_transactions t
               JOIN products p ON p.product_id=t.product_id
               JOIN warehouses w ON w.warehouse_id=t.warehouse_id
               ORDER BY timestamp DESC LIMIT 8"""
        )
    )
    notes = rows(conn.execute("SELECT * FROM notifications ORDER BY created_at DESC"))
    stockout = [p for p in items if p["stockout"]["level"] in ("HIGH", "CRITICAL")]
    overstock = [p for p in items if p["overstock"]["level"] == "HIGH"]
    value = sum(p["inventory_value"] for p in items)
    util = sum(utilization(w) for w in warehouses) / max(1, len(warehouses))
    healthy = sum(1 for p in items if p["health"]["status"] == "HEALTHY")
    rec = sorted(items, key=lambda p: (-p["stockout"]["probability"], -p["recommended_qty"]))[0] if items else None
    return {
        "loaded": True,
        "kpis": {
            "inventory_value": value,
            "inventory_value_trend": 0,
            "skus": len(items),
            "stockout_count": len(stockout),
            "stockout_trend": 0,
            "utilization": round(util, 1),
            "utilization_trend": 0,
            "pending_value": sum(p["total_value"] for p in pending),
            "pending_orders": len(pending),
            "health_avg": round(sum(p["health"]["score"] for p in items) / max(1, len(items))),
        },
        "forecast": points,
        "festival": {**upcoming, "days": days_until(upcoming["start_date"])} if upcoming else {
            "festival_id": "",
            "festival_name": "No festival data in uploaded dataset",
            "start_date": "",
            "region": "",
            "days": 0,
        },
        "stockouts": stockout[:8],
        "overstocks": overstock,
        "health_mix": {
            "HEALTHY": healthy,
            "WATCH": sum(1 for p in items if p["health"]["status"] == "WATCH"),
            "HIGH": sum(1 for p in items if p["health"]["status"] == "HIGH"),
            "CRITICAL": sum(1 for p in items if p["health"]["status"] == "CRITICAL"),
        },
        "recommendation": rec,
        "transactions": tx,
        "notifications": notes,
        "warehouses": warehouses,
        "affected_products": len(items),
        "at_risk": len(stockout),
        "demand_lift": round((float(upcoming["expected_demand_multiplier"]) - 1) * 100, 1) if upcoming else 0,
        "estimated_revenue": sum((p.get("predicted_demand") or 0) * p["selling_price"] for p in items),
    }


def move_stock(conn, body, kind):
    inv = conn.execute(
        "SELECT * FROM inventory WHERE product_id=? AND warehouse_id=?",
        (body.get("product_id"), body.get("warehouse_id")),
    ).fetchone()
    if not inv:
        return json_bytes({"detail": "Inventory record not found."}, 400)
    now = datetime.now().replace(microsecond=0).isoformat()
    if isinstance(body.get("quantity"), bool):
        return json_bytes({"detail": "Quantity must be a positive whole number."}, 400)
    try:
        raw_qty = float(body.get("quantity") or 0)
    except (TypeError, ValueError):
        return json_bytes({"detail": "Quantity must be a positive whole number."}, 400)
    if not isfinite(raw_qty) or not raw_qty.is_integer() or raw_qty > 1_000_000:
        return json_bytes({"detail": "Quantity must be a positive whole number within bounds."}, 400)
    qty = int(raw_qty)
    if qty <= 0:
        return json_bytes({"detail": "Quantity must be greater than 0."}, 400)
    old = inv["current_stock"]
    avail = old - inv["reserved_stock"] - inv["damaged_stock"]
    if kind in ("STOCK_OUT", "TRANSFER") and qty > avail:
        return json_bytes({"detail": "Available stock is lower than the requested quantity."}, 400)
    new = old
    if kind == "STOCK_IN":
        new = old + qty
        conn.execute("UPDATE inventory SET current_stock=?, last_updated=? WHERE inventory_id=?", (new, now, inv["inventory_id"]))
    elif kind == "STOCK_OUT":
        new = old - qty
        conn.execute("UPDATE inventory SET current_stock=?, last_updated=? WHERE inventory_id=?", (new, now, inv["inventory_id"]))
    else:
        dest_id = body.get("to_warehouse_id")
        if dest_id == body.get("warehouse_id"):
            return json_bytes({"detail": "Choose a different destination warehouse."}, 400)
        dest = conn.execute(
            "SELECT * FROM inventory WHERE product_id=? AND warehouse_id=?",
            (body.get("product_id"), dest_id),
        ).fetchone()
        if not dest:
            return json_bytes({"detail": "That product is not stocked in the destination warehouse."}, 400)
        new = old - qty
        conn.execute("UPDATE inventory SET current_stock=?, last_updated=? WHERE inventory_id=?", (new, now, inv["inventory_id"]))
        conn.execute(
            "UPDATE inventory SET current_stock=?, last_updated=? WHERE inventory_id=?",
            (dest["current_stock"] + qty, now, dest["inventory_id"]),
        )
    tx_id = f"TX-{uuid4().hex[:8]}"
    conn.execute(
        "INSERT INTO inventory_transactions VALUES (?,?,?,?,?,?,?,?,?,?)",
        (tx_id, body.get("product_id"), body.get("warehouse_id"), body.get("to_warehouse_id"), kind, qty, body.get("reference"), body["_actor_name"], now, body.get("reason") or "Manual"),
    )
    conn.execute(
        "INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)",
        (f"AUD-{uuid4().hex[:8]}", body["_actor_id"], kind, "inventory", body.get("product_id"), str(old), str(new), now),
    )
    conn.execute(
        "UPDATE warehouses SET used_capacity=(SELECT COALESCE(SUM(current_stock),0) FROM inventory WHERE warehouse_id=warehouses.warehouse_id) "
        "WHERE warehouse_id IN (?, ?)",
        (body.get("warehouse_id"), body.get("to_warehouse_id") or body.get("warehouse_id")),
    )
    conn.commit()
    clear_response_cache()
    return json_bytes({"ok": True, "message": f"{kind.replace('_', ' ').title()} recorded."})


def dispatch(method: str, path: str, qs: dict, body: dict):
    conn = connect()
    using_workspace = False
    try:
        if method == "POST" and path == "/api/auth/login":
            user = conn.execute(
                "SELECT * FROM users WHERE username=?",
                ((body.get("username") or "").strip().lower(),),
            ).fetchone()
            if not user or not verify_password(body.get("password") or "", user["password"]):
                return json_bytes({"detail": "Those credentials were not recognised."}, 400)
            token = uuid4().hex
            data = dict(user)
            SESSIONS[token] = data
            return json_bytes({"token": token, "user": {k: data[k] for k in ("user_id", "username", "full_name", "role", "email")}})

        if method == "POST" and path == "/api/auth/logout":
            auth = _require_authenticated(body)
            if not auth:
                return json_bytes({"detail": "Please sign in again."}, 401)
            token, _user = auth
            workspace = WORKSPACES.pop(token, None)
            if workspace:
                workspace.close()
            SESSIONS.pop(token, None)
            return json_bytes({"ok": True})

        if method == "GET" and path == "/api/dataset/sample.csv":
            sample_path = ROOT / "dataset" / "dataset.csv"
            if not sample_path.exists():
                return json_bytes({"detail": "The working sample CSV is missing from dataset/dataset.csv."}, 404)
            return 200, "text/csv; charset=utf-8", sample_path.read_bytes()

        if method == "GET" and path == "/api/dataset/status":
            auth = _require_authenticated(body)
            if not auth:
                return json_bytes({"detail": "Please sign in again."}, 401)
            token, _user = auth
            workspace = WORKSPACES.get(token)
            return json_bytes(dataset_status(workspace) if workspace else {"loaded": False, "imported_at": None, "products": 0})

        if method == "POST" and path == "/api/workspace/reset":
            auth = _require_authenticated(body)
            if not auth:
                return json_bytes({"detail": "Please sign in again."}, 401)
            token, user = auth
            try:
                _require_role(user, ROLE_ADMIN)
            except PermissionError as exc:
                return json_bytes({"detail": str(exc)}, 403)
            workspace = WORKSPACES.pop(token, None)
            if workspace:
                workspace.close()
            return json_bytes({"ok": True, "message": "In-memory workspace cleared."})

        # Every private API route is authenticated before touching workspace
        # data.  The sample CSV above is intentionally public for onboarding.
        auth = _require_authenticated(body)
        if not auth:
            return json_bytes({"detail": "Please sign in again."}, 401)
        token, user = auth

        if method == "POST" and path == "/api/dataset/validate":
            csv_text = body.get("csv_text", "")
            try:
                report = validate_dataset(csv_text)
            except ValueError as exc:
                return json_bytes({"detail": str(exc)}, 400)
            return json_bytes({"ok": report["valid"], "report": report}, 200 if report["valid"] else 400)

        if method == "POST" and path == "/api/dataset/import":
            try:
                _require_role(user, ROLE_OPERATIONS | ROLE_PROCUREMENT)
                previous = WORKSPACES.pop(token, None)
                if previous:
                    previous.close()
                workspace = connect_memory()
                result = import_dataset(workspace, body.get("csv_text", ""), user)
                WORKSPACES[token] = workspace
                clear_response_cache()
            except PermissionError as exc:
                return json_bytes({"detail": str(exc)}, 403)
            except ValueError as exc:
                return json_bytes({"detail": str(exc)}, 400)
            except Exception:
                if "workspace" in locals():
                    workspace.close()
                raise
            return json_bytes({"ok": True, "dataset": result, "message": "Dataset imported successfully."})

        # Workspace APIs use only this request's in-memory browser session.
        workspace = WORKSPACES.get(token)
        if workspace:
            conn.close()
            conn = workspace
            using_workspace = True

        if path == "/api/dashboard":
            return json_bytes(dashboard(conn, (qs.get("warehouse") or ["ALL"])[0]))

        if path == "/api/inventory" and method == "GET":
            items = catalog(conn)
            warehouse = (qs.get("warehouse") or ["ALL"])[0]
            risk = (qs.get("risk") or ["ALL"])[0]
            q = (qs.get("q") or [""])[0].lower()
            if warehouse != "ALL":
                items = [p for p in items if p["warehouse_id"] == warehouse]
            if risk != "ALL":
                items = [p for p in items if p["stockout"]["level"] == risk]
            if q:
                items = [p for p in items if q in p["product_name"].lower() or q in p["sku"].lower()]
            return json_bytes({"items": items})

        if path == "/api/products" and method == "GET":
            items = catalog(conn)
            q = (qs.get("q") or [""])[0].lower()
            if q:
                items = [p for p in items if q in p["product_name"].lower() or q in p["sku"].lower() or q in p["category"].lower()]
            return json_bytes({"items": items})

        if path == "/api/products" and method == "POST":
            try:
                _require_role(user, ROLE_OPERATIONS)
                product = create_product(conn, body, user)
            except PermissionError as exc:
                return json_bytes({"detail": str(exc)}, 403)
            except ValueError as exc:
                return json_bytes({"detail": str(exc)}, 400)
            return json_bytes({"ok": True, "product": product, "message": "Product added to the catalogue."})

        if path.startswith("/api/products/") and method == "GET":
            pid = unquote(path.split("/")[-1])
            item = product_intel(conn, pid)
            if not item:
                return json_bytes({"detail": "Product not found."}, 404)
            history = rows(
                conn.execute(
                    """SELECT t.*, w.warehouse_name FROM inventory_transactions t
                       JOIN warehouses w ON w.warehouse_id=t.warehouse_id
                       WHERE t.product_id=? ORDER BY timestamp DESC""",
                    (pid,),
                )
            )
            return json_bytes({"product": item, "history": history})

        if path.startswith("/api/products/") and method == "PUT":
            product_id = unquote(path.split("/")[-1])
            try:
                _require_role(user, ROLE_OPERATIONS)
                product = update_product(conn, product_id, body, user)
            except PermissionError as exc:
                return json_bytes({"detail": str(exc)}, 403)
            except ValueError as exc:
                return json_bytes({"detail": str(exc)}, 400)
            if not product:
                return json_bytes({"detail": "Product not found."}, 404)
            return json_bytes({"ok": True, "product": product, "message": "Product updated."})

        if path.startswith("/api/products/") and method == "DELETE":
            product_id = unquote(path.split("/")[-1])
            try:
                _require_role(user, ROLE_OPERATIONS)
                deleted = delete_product(conn, product_id, user)
            except PermissionError as exc:
                return json_bytes({"detail": str(exc)}, 403)
            if not deleted:
                return json_bytes({"detail": "Product not found."}, 404)
            return json_bytes({"ok": True, "message": "Product deleted."})

        if method == "POST" and path == "/api/inventory/stock-in":
            try:
                _require_role(user, ROLE_OPERATIONS)
            except PermissionError as exc:
                return json_bytes({"detail": str(exc)}, 403)
            body.update(_actor_id=user["user_id"], _actor_name=user["full_name"])
            return move_stock(conn, body, "STOCK_IN")
        if method == "POST" and path == "/api/inventory/stock-out":
            try:
                _require_role(user, ROLE_OPERATIONS)
            except PermissionError as exc:
                return json_bytes({"detail": str(exc)}, 403)
            body.update(_actor_id=user["user_id"], _actor_name=user["full_name"])
            return move_stock(conn, body, "STOCK_OUT")
        if method == "POST" and path == "/api/inventory/transfer":
            if not body.get("to_warehouse_id"):
                return json_bytes({"detail": "Choose a destination warehouse."}, 400)
            try:
                _require_role(user, ROLE_OPERATIONS)
            except PermissionError as exc:
                return json_bytes({"detail": str(exc)}, 403)
            body.update(_actor_id=user["user_id"], _actor_name=user["full_name"])
            return move_stock(conn, body, "TRANSFER")

        if path == "/api/warehouses":
            whs = [dict(r) for r in conn.execute("SELECT * FROM warehouses")]
            zones = rows(conn.execute("SELECT * FROM warehouse_zones"))
            items = catalog(conn)
            out = []
            for w in whs:
                stock = [p for p in items if p["warehouse_id"] == w["warehouse_id"]]
                out.append(
                    {
                        **w,
                        "utilization": utilization(w),
                        "sku_count": len(stock),
                        "inventory_value": sum(p["inventory_value"] for p in stock),
                        "risk": "CRITICAL" if utilization(w) >= 92 else "HIGH" if utilization(w) >= 84 else "MEDIUM" if utilization(w) >= 70 else "LOW",
                        "zones": [z for z in zones if z["warehouse_id"] == w["warehouse_id"]],
                    }
                )
            return json_bytes({"items": out})

        if path == "/api/assets":
            data = rows(
                conn.execute(
                    """SELECT a.*, w.warehouse_name FROM assets a
                       JOIN warehouses w ON w.warehouse_id=a.warehouse_id ORDER BY asset_name"""
                )
            )
            for asset in data:
                asset["tracking_payload"] = (
                    f"IntellStock Asset Tracking\n"
                    f"Tracking ID: {asset['asset_id']}\n"
                    f"Asset: {asset['asset_name']}\n"
                    f"Warehouse: {asset['warehouse_name']}\n"
                    f"Location: {asset.get('location') or 'Not specified'}"
                )
                asset["tracking_qr_svg"] = qr_svg(asset["tracking_payload"])
            return json_bytes({"items": data})

        if path == "/api/suppliers":
            data = [dict(r) for r in conn.execute("SELECT * FROM suppliers")]
            for s in data:
                s["overall"] = supplier_overall(s)
            return json_bytes({"items": sorted(data, key=lambda x: -x["overall"])})

        if path == "/api/purchase-orders":
            pos = rows(
                conn.execute(
                    """SELECT po.*, s.supplier_name, w.warehouse_name FROM purchase_orders po
                       JOIN suppliers s ON s.supplier_id=po.supplier_id
                       JOIN warehouses w ON w.warehouse_id=po.warehouse_id ORDER BY order_date DESC"""
                )
            )
            items = rows(
                conn.execute(
                    """SELECT i.*, p.product_name, p.sku FROM purchase_order_items i
                       JOIN products p ON p.product_id=i.product_id"""
                )
            )
            by = {}
            for i in items:
                by.setdefault(i["po_id"], []).append(i)
            for p in pos:
                p["items"] = by.get(p["po_id"], [])
            return json_bytes({"items": pos})

        if path.startswith("/api/purchase-orders/") and method == "DELETE":
            po_id = unquote(path.split("/")[-1])
            try:
                _require_role(user, ROLE_PROCUREMENT)
                deleted = delete_purchase_order(conn, po_id, user)
            except PermissionError as exc:
                return json_bytes({"detail": str(exc)}, 403)
            if not deleted:
                return json_bytes({"detail": "Purchase order not found."}, 404)
            return json_bytes({"ok": True, "message": "Purchase order deleted."})

        if path == "/api/forecast":
            return json_bytes(demand_forecasts(conn))

        if path == "/api/festivals":
            fests = [dict(r) for r in conn.execute("SELECT * FROM festivals ORDER BY start_date")]
            for f in fests:
                f["days"] = days_until(f["start_date"])
            return json_bytes({"items": fests})

        if path.startswith("/api/festivals/") and method == "GET":
            fid = path.split("/")[-1]
            fest = conn.execute("SELECT * FROM festivals WHERE festival_id=?", (fid,)).fetchone()
            if not fest:
                return json_bytes({"detail": "Festival not found."}, 404)
            demand = rows(
                conn.execute(
                    """SELECT d.*, p.product_name, p.sku, p.unit_cost FROM festival_demand d
                       JOIN products p ON p.product_id=d.product_id WHERE d.festival_id=?""",
                    (fid,),
                )
            )
            items = catalog(conn)
            table = []
            for d in demand:
                p = next((x for x in items if x["product_id"] == d["product_id"]), None)
                if not p:
                    continue
                table.append(
                    {
                        **d,
                        "current_stock": p["current_stock"],
                        "predicted": p["predicted_demand"],
                        "risk": p["stockout"]["level"],
                        "probability": p["stockout"]["probability"],
                        "recommended": p["recommended_qty"],
                    }
                )
            return json_bytes(
                {
                    "festival": {**dict(fest), "days": days_until(fest["start_date"])},
                    "products": table,
                    "demand_lift": round((float(fest["expected_demand_multiplier"]) - 1) * 100),
                    "affected": len(table),
                    "at_risk": sum(1 for product in table if product["risk"] in ("HIGH", "CRITICAL")),
                    "estimated_revenue": round(sum(product["festival_demand"] * product["unit_cost"] for product in table)),
                }
            )

        if path == "/api/risks":
            items = catalog(conn)
            buckets = {"CRITICAL": 0, "HIGH": 0, "MEDIUM": 0, "LOW": 0}
            for p in items:
                buckets[p["stockout"]["level"]] += 1
            return json_bytes(
                {
                    "summary": buckets,
                    "stockouts": [p for p in items if p["stockout"]["level"] in ("HIGH", "CRITICAL")],
                    "overstocks": [p for p in items if p["overstock"]["level"] != "LOW"],
                    "anomalies": detect_anomalies(conn),
                    "items": items,
                }
            )

        if path == "/api/analytics/rfm-portfolio":
            return json_bytes(rfm_portfolio(conn))

        if path == "/api/intelligence/recommendations":
            return json_bytes(recommendation_center(conn))

        if method == "POST" and path == "/api/simulation/run":
            try:
                return json_bytes(run_simulation(conn, body))
            except ValueError as exc:
                return json_bytes({"detail": str(exc)}, 400)

        if method == "POST" and path == "/api/ai/chat":
            result = generate_response(conn, body.get("message") or "", body.get("history"), cache_scope=token)
            return json_bytes(result, int(result.get("http_status", 200)))

        if method == "POST" and path == "/api/ai/action/confirm":
            action = body.get("action") or {}
            action_type = action.get("type") if isinstance(action, dict) else None
            try:
                if action_type == "CANCEL_PURCHASE_ORDER":
                    _require_role(user, ROLE_PROCUREMENT)
                    result = cancel_purchase_order(conn, action.get("po_id"), user["full_name"], user["user_id"])
                elif action_type == "PURCHASE_REQUEST":
                    _require_role(user, ROLE_PROCUREMENT)
                    result = confirm_action(conn, action, user["full_name"], user["user_id"])
                elif action_type == "STOCK_IN":
                    _require_role(user, ROLE_OPERATIONS)
                    result = confirm_action(conn, action, user["full_name"], user["user_id"])
                else:
                    return json_bytes({"detail": "Unsupported action type."}, 400)
            except PermissionError as exc:
                return json_bytes({"detail": str(exc)}, 403)
            if not result.get("ok"):
                return json_bytes({"detail": result.get("message", "Action failed.")}, 400)
            clear_response_cache()
            return json_bytes(result)

        if path == "/api/reports":
            items = catalog(conn)
            return json_bytes(
                {
                    "reports": [
                        {"id": "inventory", "name": "Inventory Report", "rows": len(items)},
                        {"id": "warehouse", "name": "Warehouse Report", "rows": conn.execute("SELECT COUNT(*) FROM warehouses").fetchone()[0]},
                        {"id": "supplier", "name": "Supplier Report", "rows": conn.execute("SELECT COUNT(*) FROM suppliers").fetchone()[0]},
                        {"id": "procurement", "name": "Procurement Report", "rows": conn.execute("SELECT COUNT(*) FROM purchase_orders").fetchone()[0]},
                        {"id": "forecast", "name": "Forecast Report", "rows": len(items)},
                        {"id": "festival", "name": "Festival Report", "rows": conn.execute("SELECT COUNT(*) FROM festivals").fetchone()[0]},
                        {"id": "risk", "name": "Risk Report", "rows": len([p for p in items if p["stockout"]["probability"] >= 35])},
                        {"id": "ai", "name": "AI Recommendation Report", "rows": len(recommendation_center(conn).get("recommendations", []))},
                    ]
                }
            )

        if path.startswith("/api/reports/") and path.endswith(".csv"):
            items = catalog(conn)
            def safe_cell(value):
                text = "" if value is None else str(value)
                return "'" + text if text[:1] in ("=", "+", "-", "@") else text
            output = io.StringIO(newline="")
            writer = csv.writer(output, lineterminator="\r\n")
            writer.writerow(["sku", "product", "warehouse", "stock", "forecast", "risk", "recommended"])
            for p in items:
                writer.writerow([safe_cell(p["sku"]), safe_cell(p["product_name"]), safe_cell(p["warehouse_name"]),
                                 p["current_stock"], p["predicted_demand"], safe_cell(p["stockout"]["level"]), p["recommended_qty"]])
            return 200, "text/csv; charset=utf-8", output.getvalue().encode("utf-8")

        if path == "/api/audit":
            data = rows(conn.execute("SELECT a.*, u.full_name FROM audit_logs a LEFT JOIN users u ON u.user_id=a.user_id ORDER BY timestamp DESC"))
            return json_bytes({"items": data})

        if path == "/api/users":
            data = rows(conn.execute("SELECT user_id, username, full_name, role, email FROM users"))
            return json_bytes({"items": data})

        if path == "/api/search":
            q = (qs.get("q") or [""])[0]
            ql = f"%{q}%"
            products = rows(conn.execute("SELECT product_id, sku, product_name FROM products WHERE product_name LIKE ? OR sku LIKE ?", (ql, ql)))
            warehouses = rows(conn.execute("SELECT warehouse_id, warehouse_name FROM warehouses WHERE warehouse_name LIKE ?", (ql,)))
            suppliers = rows(conn.execute("SELECT supplier_id, supplier_name FROM suppliers WHERE supplier_name LIKE ?", (ql,)))
            assets = rows(conn.execute("SELECT asset_id, asset_name FROM assets WHERE asset_name LIKE ?", (ql,)))
            pos = rows(conn.execute("SELECT po_id, status FROM purchase_orders WHERE po_id LIKE ?", (ql,)))
            return json_bytes({"products": products, "warehouses": warehouses, "suppliers": suppliers, "assets": assets, "purchase_orders": pos})

        return json_bytes({"detail": "Not found."}, 404)
    finally:
        if not using_workspace:
            conn.close()


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        self._handle("GET")

    def do_POST(self):
        self._handle("POST")

    def do_PUT(self):
        self._handle("PUT")

    def do_DELETE(self):
        self._handle("DELETE")

    def do_OPTIONS(self):
        self.send_response(204)
        self._security_headers()
        self._cors_headers()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Workspace-Token")
        self.end_headers()

    def log_message(self, fmt, *args):
        return

    def _cors_headers(self):
        origin = self.headers.get("Origin")
        if origin in allowed_origins():
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")

    def _security_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data:; connect-src 'self'; "
            "object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
        )

    def _handle(self, method):
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)
        if path.startswith("/api/"):
            try:
                body = read_json(self) if method in ("POST", "PUT", "DELETE") else {}
                body["_workspace_token"] = self.headers.get("X-Workspace-Token", "")
                code, ctype, payload = dispatch(method, path, qs, body)
            except InvalidJSONError as exc:
                code, ctype, payload = json_bytes({"error": str(exc)}, 400)
            except RequestLimitError as exc:
                code, ctype, payload = json_bytes({"error": str(exc)}, 413)
            except PermissionError as exc:
                code, ctype, payload = json_bytes({"detail": str(exc)}, 403)
            except Exception as exc:
                print(f"API error: {type(exc).__name__}: {exc}", file=sys.stderr)
                code, ctype, payload = json_bytes({"error": "Internal server error", "message": "An unexpected error occurred"}, 500)
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(payload)))
            if ctype.startswith("text/csv"):
                self.send_header("Content-Disposition", 'attachment; filename="inventory-report.csv"')
            self.send_header("Cache-Control", "no-store")
            self._security_headers()
            self._cors_headers()
            self.end_headers()
            self.wfile.write(payload)
            return
        static_root = STATIC.resolve()
        file_path = (static_root / path.lstrip("/")).resolve()
        if path in ("/", "") or not file_path.is_relative_to(static_root) or not file_path.exists() or file_path.is_dir():
            file_path = STATIC / "index.html"
        if not file_path.exists():
            self.send_error(404)
            return
        data = file_path.read_bytes()
        stat = file_path.stat()
        etag = f'"{stat.st_mtime_ns:x}-{stat.st_size:x}"'
        if self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.end_headers()
            return
        ctype = "text/html; charset=utf-8"
        if file_path.suffix == ".css":
            ctype = "text/css; charset=utf-8"
        elif file_path.suffix == ".js":
            ctype = "application/javascript; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("ETag", etag)
        self.send_header("Cache-Control", "no-cache")
        self._security_headers()
        self.end_headers()
        self.wfile.write(data)


def main():
    load_env()
    initialize_application()
    host, port = "127.0.0.1", 8000
    httpd = ThreadingHTTPServer((host, port), Handler)
    print(f"IntellStock running at http://{host}:{port}", flush=True)
    print("Demo login is available for local bootstrap.", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
