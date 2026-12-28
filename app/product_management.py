from datetime import datetime
from math import isfinite
from uuid import uuid4

from app.logic import product_intel


EDITABLE_ROLES = {"ADMIN", "WAREHOUSE_MANAGER", "PROCUREMENT_MANAGER", "OPERATOR", "OPERATIONS"}


def require_product_manager(user: dict | None) -> None:
    if not user:
        raise PermissionError("Please sign in again.")
    if user.get("role") not in EDITABLE_ROLES:
        raise PermissionError("Your role cannot manage products.")


def _clean_text(value: object, label: str, required: bool = True) -> str:
    text = str(value or "").strip()
    if required and not text:
        raise ValueError(f"{label} is required.")
    return text


def _number(value: object, label: str, minimum: float = 0) -> float:
    if isinstance(value, bool):
        raise ValueError(f"{label} must be a number.")
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ValueError(f"{label} must be a number.") from None
    if not isfinite(number) or number > 1_000_000_000:
        raise ValueError(f"{label} must be a finite bounded number.")
    if number < minimum:
        raise ValueError(f"{label} must be at least {minimum}.")
    return number


def _sku(name: str) -> str:
    letters = "".join(char for char in name.upper() if char.isalnum())[:6] or "PRODUCT"
    return f"{letters}-{uuid4().hex[:5].upper()}"


def _payload(data: dict) -> dict:
    name = _clean_text(data.get("product_name"), "Product name")
    price = _number(data.get("selling_price"), "Price", 0)
    quantity = int(_number(data.get("quantity"), "Quantity", 0))
    if float(data.get("quantity") or 0) != quantity:
        raise ValueError("Quantity must be a whole number.")
    return {
        "product_name": name,
        "product_description": _clean_text(data.get("product_description"), "Description", False),
        "category": _clean_text(data.get("category"), "Category"),
        "selling_price": price,
        "quantity": quantity,
        "image_url": _clean_text(data.get("image_url"), "Image URL", False),
    }


def create_product(conn, data: dict, user: dict) -> dict:
    require_product_manager(user)
    item = _payload(data)
    product_id = f"P-{uuid4().hex[:10].upper()}"
    now = datetime.now().replace(microsecond=0).isoformat()
    sku = _sku(item["product_name"])
    warehouse = conn.execute("SELECT warehouse_id FROM warehouses ORDER BY warehouse_name LIMIT 1").fetchone()
    supplier = conn.execute("SELECT supplier_id FROM suppliers ORDER BY supplier_name LIMIT 1").fetchone()
    if not warehouse or not supplier:
        raise ValueError("Create at least one warehouse and supplier before adding a product.")
    warehouse_id = warehouse["warehouse_id"]
    supplier_id = supplier["supplier_id"]
    conn.execute(
        """INSERT INTO products (
            product_id, sku, product_name, product_description, category, subcategory,
            brand, unit, unit_cost, selling_price, reorder_point, safety_stock,
            lead_time_days, shelf_life_days, minimum_order_quantity, maximum_stock,
            supplier_id, warehouse_id, status, image_url
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            product_id, sku, item["product_name"], item["product_description"], item["category"],
            "General", "Manual entry", "unit", round(item["selling_price"] * 0.6, 2),
            item["selling_price"], max(1, int(item["quantity"] * 0.2)), max(0, int(item["quantity"] * 0.1)),
            7, None, 1, max(1, item["quantity"] * 3), supplier_id, warehouse_id, "ACTIVE", item["image_url"],
        ),
    )
    conn.execute(
        "INSERT INTO inventory VALUES (?,?,?,?,?,?,?,?)",
        (f"INV-{uuid4().hex[:10]}", product_id, warehouse_id, item["quantity"], 0, 0, 0, now),
    )
    conn.execute(
        "UPDATE warehouses SET used_capacity=(SELECT COALESCE(SUM(current_stock),0) FROM inventory WHERE warehouse_id=warehouses.warehouse_id) WHERE warehouse_id=?",
        (warehouse_id,),
    )
    conn.execute(
        "INSERT INTO forecasts VALUES (?,?,?,?,?,?)", (product_id, 0, 0, 0, 70, 30)
    )
    conn.execute(
        "INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)",
        (f"AUD-{uuid4().hex[:10]}", user["user_id"], "CREATE_PRODUCT", "product", product_id, None, item["product_name"], now),
    )
    conn.commit()
    return product_intel(conn, product_id)


def update_product(conn, product_id: str, data: dict, user: dict) -> dict | None:
    require_product_manager(user)
    if not conn.execute("SELECT 1 FROM products WHERE product_id=?", (product_id,)).fetchone():
        return None
    item = _payload(data)
    now = datetime.now().replace(microsecond=0).isoformat()
    conn.execute(
        """UPDATE products SET product_name=?, product_description=?, category=?,
           selling_price=?, unit_cost=?, image_url=?, reorder_point=?, safety_stock=?, maximum_stock=?
           WHERE product_id=?""",
        (
            item["product_name"], item["product_description"], item["category"], item["selling_price"],
            round(item["selling_price"] * 0.6, 2), item["image_url"], max(1, int(item["quantity"] * 0.2)),
            max(0, int(item["quantity"] * 0.1)), max(1, item["quantity"] * 3), product_id,
        ),
    )
    conn.execute(
        "UPDATE inventory SET current_stock=?, last_updated=? WHERE product_id=? AND warehouse_id=(SELECT warehouse_id FROM products WHERE product_id=?)",
        (item["quantity"], now, product_id, product_id),
    )
    conn.execute(
        "UPDATE warehouses SET used_capacity=(SELECT COALESCE(SUM(current_stock),0) FROM inventory WHERE warehouse_id=warehouses.warehouse_id) WHERE warehouse_id=(SELECT warehouse_id FROM products WHERE product_id=?)",
        (product_id,),
    )
    conn.execute(
        "INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)",
        (f"AUD-{uuid4().hex[:10]}", user["user_id"], "UPDATE_PRODUCT", "product", product_id, None, item["product_name"], now),
    )
    conn.commit()
    return product_intel(conn, product_id)


def delete_product(conn, product_id: str, user: dict) -> bool:
    require_product_manager(user)
    existing = conn.execute("SELECT product_name FROM products WHERE product_id=?", (product_id,)).fetchone()
    if not existing:
        return False
    now = datetime.now().replace(microsecond=0).isoformat()
    conn.execute("DELETE FROM inventory_transactions WHERE product_id=?", (product_id,))
    conn.execute("DELETE FROM festival_demand WHERE product_id=?", (product_id,))
    conn.execute("DELETE FROM purchase_order_items WHERE product_id=?", (product_id,))
    conn.execute("DELETE FROM forecasts WHERE product_id=?", (product_id,))
    conn.execute("DELETE FROM inventory WHERE product_id=?", (product_id,))
    conn.execute("DELETE FROM products WHERE product_id=?", (product_id,))
    conn.execute(
        "UPDATE warehouses SET used_capacity=(SELECT COALESCE(SUM(current_stock),0) FROM inventory WHERE warehouse_id=warehouses.warehouse_id)"
    )
    conn.execute(
        "INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)",
        (f"AUD-{uuid4().hex[:10]}", user["user_id"], "DELETE_PRODUCT", "product", product_id, existing["product_name"], None, now),
    )
    conn.commit()
    return True
