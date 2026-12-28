import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).resolve().parent.parent / "warex.db"


def reset_application_data(conn: sqlite3.Connection) -> None:
    """Clear application state without modifying the database schema.

    This function is for backend startup only. Request handlers, browser
    refreshes, navigation, and ML workflows must never call it.
    """
    tables = (
        "purchase_order_items", "purchase_orders", "festival_demand",
        "inventory_transactions", "inventory", "forecasts", "products",
        "warehouse_zones", "warehouses", "suppliers", "assets", "festivals",
        "notifications", "audit_logs", "demand_points", "app_settings", "users",
    )
    with conn:
        for table in tables:
            conn.execute(f"DELETE FROM {table}")


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, check_same_thread=False, timeout=5)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 5000")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    return conn


def connect_memory() -> sqlite3.Connection:
    """Create an isolated, non-persistent workspace for one browser session."""
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    init_schema(conn)
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            user_id TEXT PRIMARY KEY,
            username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            full_name TEXT NOT NULL,
            role TEXT NOT NULL,
            email TEXT
        );

        CREATE TABLE IF NOT EXISTS warehouses (
            warehouse_id TEXT PRIMARY KEY,
            warehouse_name TEXT NOT NULL,
            location TEXT NOT NULL,
            total_capacity INTEGER NOT NULL,
            used_capacity INTEGER NOT NULL,
            manager TEXT NOT NULL,
            number_of_zones INTEGER NOT NULL,
            status TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS warehouse_zones (
            zone_id TEXT PRIMARY KEY,
            warehouse_id TEXT NOT NULL,
            zone_name TEXT NOT NULL,
            utilization INTEGER NOT NULL,
            inventory_value REAL NOT NULL,
            risk TEXT NOT NULL,
            top_product TEXT,
            FOREIGN KEY (warehouse_id) REFERENCES warehouses(warehouse_id)
        );

        CREATE TABLE IF NOT EXISTS suppliers (
            supplier_id TEXT PRIMARY KEY,
            supplier_name TEXT NOT NULL,
            contact TEXT,
            location TEXT,
            reliability_score INTEGER NOT NULL,
            quality_score INTEGER NOT NULL,
            average_lead_time INTEGER NOT NULL,
            on_time_delivery_rate INTEGER NOT NULL,
            minimum_order_quantity INTEGER NOT NULL,
            payment_terms TEXT,
            unit_cost_index INTEGER NOT NULL,
            status TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS products (
            product_id TEXT PRIMARY KEY,
            sku TEXT UNIQUE NOT NULL,
            product_name TEXT NOT NULL,
            product_description TEXT NOT NULL DEFAULT '',
            category TEXT NOT NULL,
            subcategory TEXT,
            brand TEXT,
            unit TEXT NOT NULL,
            unit_cost REAL NOT NULL,
            selling_price REAL NOT NULL,
            reorder_point INTEGER NOT NULL,
            safety_stock INTEGER NOT NULL,
            lead_time_days INTEGER NOT NULL,
            shelf_life_days INTEGER,
            minimum_order_quantity INTEGER NOT NULL,
            maximum_stock INTEGER NOT NULL,
            supplier_id TEXT NOT NULL,
            warehouse_id TEXT NOT NULL,
            status TEXT NOT NULL,
            image_url TEXT NOT NULL DEFAULT '',
            FOREIGN KEY (supplier_id) REFERENCES suppliers(supplier_id),
            FOREIGN KEY (warehouse_id) REFERENCES warehouses(warehouse_id)
        );

        CREATE TABLE IF NOT EXISTS inventory (
            inventory_id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            warehouse_id TEXT NOT NULL,
            current_stock INTEGER NOT NULL,
            reserved_stock INTEGER NOT NULL,
            damaged_stock INTEGER NOT NULL,
            in_transit_stock INTEGER NOT NULL,
            last_updated TEXT NOT NULL,
            FOREIGN KEY (product_id) REFERENCES products(product_id),
            FOREIGN KEY (warehouse_id) REFERENCES warehouses(warehouse_id)
        );

        CREATE TABLE IF NOT EXISTS inventory_transactions (
            transaction_id TEXT PRIMARY KEY,
            product_id TEXT NOT NULL,
            warehouse_id TEXT NOT NULL,
            to_warehouse_id TEXT,
            transaction_type TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            reference_id TEXT,
            performed_by TEXT NOT NULL,
            timestamp TEXT NOT NULL,
            reason TEXT
        );

        CREATE TABLE IF NOT EXISTS assets (
            asset_id TEXT PRIMARY KEY,
            asset_name TEXT NOT NULL,
            asset_type TEXT NOT NULL,
            warehouse_id TEXT NOT NULL,
            location TEXT,
            purchase_date TEXT,
            value REAL NOT NULL,
            status TEXT NOT NULL,
            maintenance_date TEXT,
            next_maintenance_date TEXT
        );

        CREATE TABLE IF NOT EXISTS festivals (
            festival_id TEXT PRIMARY KEY,
            festival_name TEXT NOT NULL,
            start_date TEXT NOT NULL,
            end_date TEXT NOT NULL,
            region TEXT NOT NULL,
            category TEXT NOT NULL,
            historical_demand_multiplier REAL NOT NULL,
            expected_demand_multiplier REAL NOT NULL,
            festival_importance TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS festival_demand (
            festival_id TEXT NOT NULL,
            product_id TEXT NOT NULL,
            year INTEGER NOT NULL,
            normal_demand INTEGER NOT NULL,
            festival_demand INTEGER NOT NULL,
            demand_multiplier REAL NOT NULL,
            PRIMARY KEY (festival_id, product_id, year)
        );

        CREATE TABLE IF NOT EXISTS purchase_orders (
            po_id TEXT PRIMARY KEY,
            supplier_id TEXT NOT NULL,
            warehouse_id TEXT NOT NULL,
            status TEXT NOT NULL,
            order_date TEXT NOT NULL,
            expected_delivery_date TEXT,
            actual_delivery_date TEXT,
            total_value REAL NOT NULL,
            created_by TEXT NOT NULL,
            notes TEXT
        );

        CREATE TABLE IF NOT EXISTS purchase_order_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            po_id TEXT NOT NULL,
            product_id TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            unit_cost REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS forecasts (
            product_id TEXT PRIMARY KEY,
            predicted_demand INTEGER NOT NULL,
            lower_bound INTEGER NOT NULL,
            upper_bound INTEGER NOT NULL,
            confidence_score INTEGER NOT NULL,
            forecast_horizon_days INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notifications (
            notification_id TEXT PRIMARY KEY,
            severity TEXT NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            created_at TEXT NOT NULL,
            is_read INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
            audit_id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            action TEXT NOT NULL,
            entity_type TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            old_value TEXT,
            new_value TEXT,
            timestamp TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS demand_points (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            day_offset INTEGER NOT NULL,
            historical INTEGER,
            forecast INTEGER,
            lower_bound INTEGER,
            upper_bound INTEGER
        );

        CREATE TABLE IF NOT EXISTS app_settings (
            setting_key TEXT PRIMARY KEY,
            setting_value TEXT NOT NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_product_warehouse
            ON inventory (product_id, warehouse_id);
        CREATE INDEX IF NOT EXISTS idx_inventory_warehouse
            ON inventory (warehouse_id);
        CREATE INDEX IF NOT EXISTS idx_inventory_transactions_product_timestamp
            ON inventory_transactions (product_id, timestamp DESC);
        CREATE INDEX IF NOT EXISTS idx_inventory_transactions_warehouse_timestamp
            ON inventory_transactions (warehouse_id, timestamp DESC);
        CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier
            ON purchase_orders (supplier_id);
        CREATE INDEX IF NOT EXISTS idx_purchase_orders_warehouse
            ON purchase_orders (warehouse_id);
        CREATE INDEX IF NOT EXISTS idx_purchase_order_items_order
            ON purchase_order_items (po_id);
        CREATE INDEX IF NOT EXISTS idx_purchase_order_items_product
            ON purchase_order_items (product_id);
        CREATE INDEX IF NOT EXISTS idx_festival_demand_product
            ON festival_demand (product_id);
        """
    )
    # Existing demo databases predate these two product-management fields.
    product_columns = {row["name"] for row in conn.execute("PRAGMA table_info(products)")}
    if "product_description" not in product_columns:
        conn.execute("ALTER TABLE products ADD COLUMN product_description TEXT NOT NULL DEFAULT ''")
    if "image_url" not in product_columns:
        conn.execute("ALTER TABLE products ADD COLUMN image_url TEXT NOT NULL DEFAULT ''")
    conn.commit()


def rows(cursor_rows) -> list[dict]:
    return [dict(r) for r in cursor_rows]
