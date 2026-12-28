"""CSV dataset import and validation for IntellStock."""

import csv
import io
from math import isfinite
import re
from datetime import datetime, timedelta
from uuid import uuid4

REQUIRED_COLUMNS = {"sku", "product_name", "category", "selling_price", "current_stock", "warehouse_name", "supplier_name"}
MAX_DATASET_BYTES = 10 * 1024 * 1024
MAX_DATASET_ROWS = 10_000
MAX_EXPANDED_TRANSACTIONS = 100_000
MAX_NUMERIC_VALUE = 1_000_000_000

HEADER_ALIASES = {
    "sku": "sku",
    "sku_code": "sku",
    "product_code": "sku",
    "item_code": "sku",
    "item_sku": "sku",
    "product_name": "product_name",
    "product": "product_name",
    "item_name": "product_name",
    "item": "product_name",
    "name": "product_name",
    "category": "category",
    "product_category": "category",
    "selling_price": "selling_price",
    "price": "selling_price",
    "unit_price": "selling_price",
    "sale_price": "selling_price",
    "mrp": "selling_price",
    "current_stock": "current_stock",
    "stock": "current_stock",
    "qty": "current_stock",
    "quantity": "current_stock",
    "on_hand": "current_stock",
    "on_hand_qty": "current_stock",
    "warehouse_name": "warehouse_name",
    "warehouse": "warehouse_name",
    "facility": "warehouse_name",
    "supplier_name": "supplier_name",
    "supplier": "supplier_name",
    "vendor": "supplier_name",
    "vendor_name": "supplier_name",
}


def _canon_header(name: str) -> str:
    key = str(name or "").strip().lstrip("\ufeff").lower()
    key = re.sub(r"[\s\-/]+", "_", key)
    key = re.sub(r"[^a-z0-9_]", "", key)
    key = re.sub(r"_+", "_", key).strip("_")
    return HEADER_ALIASES.get(key, key)


def parse_csv_rows(csv_text: str) -> tuple[set[str], list[dict]]:
    """Parse CSV text into canonical column names and row dicts."""
    if not isinstance(csv_text, str):
        raise ValueError("Dataset must be CSV text.")
    if len(csv_text.encode("utf-8")) > MAX_DATASET_BYTES:
        raise ValueError("Dataset exceeds the 10 MB limit.")
    reader = csv.DictReader(io.StringIO(csv_text.lstrip("\ufeff")))
    mapping: dict[str, str] = {}
    used: set[str] = set()
    for name in reader.fieldnames or []:
        canon = _canon_header(name)
        if not canon or canon in used:
            continue
        mapping[name] = canon
        used.add(canon)
    rows = []
    for raw in reader:
        row = {}
        for key, value in raw.items():
            if key is None:
                continue
            canon = mapping.get(key) or _canon_header(key)
            if not canon:
                continue
            row[canon] = value if value is not None else ""
        if not any(str(value).strip() for value in row.values()):
            continue
        if len(rows) >= MAX_DATASET_ROWS:
            raise ValueError(f"Dataset cannot contain more than {MAX_DATASET_ROWS} rows.")
        rows.append(row)
    return used, rows

OPTIONAL_PRODUCT_COLUMNS = {
    "product_id", "product_description", "subcategory", "brand", "unit", "unit_cost",
    "reorder_point", "safety_stock", "lead_time_days", "shelf_life_days",
    "minimum_order_quantity", "maximum_stock", "product_status", "image_url"
}

OPTIONAL_INVENTORY_COLUMNS = {"inventory_id", "reserved_stock", "damaged_stock", "in_transit_stock", "last_updated"}

OPTIONAL_WAREHOUSE_COLUMNS = {
    "warehouse_id", "warehouse_location", "total_capacity", "used_capacity",
    "warehouse_manager", "number_of_zones", "warehouse_status"
}

OPTIONAL_ZONE_COLUMNS = {
    "zone_id", "zone_name", "zone_utilization", "zone_inventory_value", "zone_risk", "zone_top_product"
}

OPTIONAL_SUPPLIER_COLUMNS = {
    "supplier_id", "supplier_contact", "supplier_location", "reliability_score",
    "quality_score", "average_lead_time", "on_time_delivery_rate",
    "supplier_minimum_order_quantity", "payment_terms", "unit_cost_index", "supplier_status"
}

OPTIONAL_FORECAST_COLUMNS = {
    "predicted_demand", "lower_bound", "upper_bound", "confidence_score", "forecast_horizon_days"
}

OPTIONAL_FESTIVAL_COLUMNS = {
    "festival_id", "festival_name", "start_date", "end_date", "region", "festival_category",
    "historical_demand_multiplier", "expected_demand_multiplier", "festival_importance",
    "normal_demand", "festival_demand", "festival_demand_multiplier",
    "festival_start_date", "festival_end_date", "festival_region", "festival_date"
}

OPTIONAL_ASSET_COLUMNS = {
    "asset_id", "asset_name", "asset_type", "asset_location", "asset_purchase_date",
    "asset_value", "asset_status", "asset_maintenance_date", "asset_next_maintenance_date"
}

# One row still represents one SKU.  These aggregate movement fields preserve
# that simple CSV shape while providing the history required for RFM clustering.
OPTIONAL_TRANSACTION_COLUMNS = {
    "transaction_count", "last_transaction_date", "transaction_quantity"
}

# Operational roles allowed to import datasets.
DATASET_IMPORT_ROLES = {"ADMIN", "WAREHOUSE_MANAGER", "PROCUREMENT_MANAGER", "OPERATOR", "OPERATIONS", "PROCUREMENT"}


def dataset_status(conn) -> dict:
    imported_at = conn.execute("SELECT setting_value FROM app_settings WHERE setting_key='dataset_imported_at'").fetchone()
    product_count = conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]
    return {"loaded": bool(imported_at and product_count), "imported_at": imported_at[0] if imported_at else None, "products": product_count}


def _text(row: dict, key: str, default: str = "") -> str:
    return str(row.get(key, default) or "").strip()


def _number(row: dict, key: str, row_number: int, default: float = 0) -> float:
    value = _text(row, key)
    if not value:
        return default
    cleaned = re.sub(r"(?i)\b(rs|inr|usd)\b", "", value)
    cleaned = re.sub(r"[₹$€£,\s]", "", cleaned)
    try:
        number = float(cleaned)
    except ValueError:
        raise ValueError(f"Row {row_number}: {key} must be a number.") from None
    if not isfinite(number):
        raise ValueError(f"Row {row_number}: {key} must be finite.")
    if number < 0:
        raise ValueError(f"Row {row_number}: {key} cannot be negative.")
    if number > MAX_NUMERIC_VALUE:
        raise ValueError(f"Row {row_number}: {key} is too large.")
    return number


def _iso_date(value: str, row_number: int, column: str) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    if re.match(r"^\d{4}-\d{2}-\d{2}", text):
        try:
            return datetime.strptime(text[:10], "%Y-%m-%d").date().isoformat()
        except ValueError:
            raise ValueError(f"Row {row_number}: {column} must be a valid date.") from None
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d", "%d.%m.%Y"):
        try:
            return datetime.strptime(text[:10], fmt).date().isoformat()
        except ValueError:
            continue
    raise ValueError(f"Row {row_number}: {column} must be a date like YYYY-MM-DD (got '{text}').")


def _identifier(prefix: str, value: str, fallback: int) -> str:
    clean = re.sub(r"[^A-Z0-9_-]+", "-", value.upper()).strip("-")
    return f"{prefix}-{clean[:40] or fallback}"


def _clear_business_data(conn) -> None:
    for table in (
        "inventory_transactions", "purchase_order_items", "purchase_orders", "festival_demand",
        "forecasts", "inventory", "products", "assets", "warehouse_zones", "warehouses",
        "suppliers", "festivals", "demand_points", "notifications", "audit_logs",
    ):
        conn.execute(f"DELETE FROM {table}")


def validate_dataset(csv_text: str) -> dict:
    """Validate CSV structure, check required/optional columns, missing values, and analyze impact."""
    if not isinstance(csv_text, str) or not csv_text.strip():
        return {
            "valid": False,
            "total_rows": 0,
            "valid_rows": 0,
            "error_count": 1,
            "errors": ["Dataset file is empty."],
            "missing_required_columns": list(REQUIRED_COLUMNS),
            "missing_optional_columns": [],
            "missing_domain_data": {},
            "summary": "### Dataset Validation Error\nFile is empty or invalid.",
        }

    try:
        columns, rows = parse_csv_rows(csv_text)
    except ValueError as exc:
        return {
            "valid": False, "total_rows": 0, "valid_rows": 0, "error_count": 1,
            "errors": [str(exc)], "missing_required_columns": sorted(REQUIRED_COLUMNS),
            "missing_optional_columns": [], "missing_domain_data": {},
            "summary": f"### Dataset Validation Error\n{exc}",
        }
    missing_required = sorted(REQUIRED_COLUMNS - columns)
    
    all_known_columns = (
        REQUIRED_COLUMNS | OPTIONAL_PRODUCT_COLUMNS | OPTIONAL_INVENTORY_COLUMNS |
        OPTIONAL_WAREHOUSE_COLUMNS | OPTIONAL_ZONE_COLUMNS | OPTIONAL_SUPPLIER_COLUMNS |
        OPTIONAL_FORECAST_COLUMNS | OPTIONAL_FESTIVAL_COLUMNS | OPTIONAL_ASSET_COLUMNS
        | OPTIONAL_TRANSACTION_COLUMNS
    )
    missing_optional = sorted(all_known_columns - columns - REQUIRED_COLUMNS)

    total_rows = len(rows)
    errors = []
    seen_skus = set()
    seen_ids: dict[str, set[str]] = {key: set() for key in ("product_id", "asset_id")}
    integer_columns = {
        "current_stock", "reserved_stock", "damaged_stock", "in_transit_stock",
        "reorder_point", "safety_stock", "lead_time_days", "shelf_life_days",
        "minimum_order_quantity", "maximum_stock", "number_of_zones",
        "transaction_count", "transaction_quantity", "predicted_demand",
        "lower_bound", "upper_bound", "confidence_score", "forecast_horizon_days",
    }

    if missing_required:
        errors.append(f"Missing required columns: {', '.join(missing_required)}")

    valid_rows_count = 0
    expanded_transactions = 0
    for row_number, row in enumerate(rows, start=2):
        row_errors = []
        sku = _text(row, "sku")
        product_name = _text(row, "product_name")
        category = _text(row, "category")
        warehouse_name = _text(row, "warehouse_name")
        supplier_name = _text(row, "supplier_name")

        if not all((sku, product_name, category, warehouse_name, supplier_name)):
            row_errors.append(f"Row {row_number}: required text fields (sku, product_name, category, warehouse_name, supplier_name) cannot be empty.")
        if sku in seen_skus:
            row_errors.append(f"Row {row_number}: duplicate SKU '{sku}'.")
        else:
            seen_skus.add(sku)
        for identifier in seen_ids:
            value = _text(row, identifier)
            if value and value in seen_ids[identifier]:
                row_errors.append(f"Row {row_number}: duplicate {identifier} '{value}'.")
            elif value:
                seen_ids[identifier].add(value)

        try:
            curr = _number(row, "current_stock", row_number)
            res = _number(row, "reserved_stock", row_number)
            dam = _number(row, "damaged_stock", row_number)
            if res + dam > curr:
                row_errors.append(f"Row {row_number}: reserved_stock ({res}) plus damaged_stock ({dam}) exceeds current_stock ({curr}).")
        except ValueError as exc:
            row_errors.append(str(exc))
        for numeric_column in integer_columns:
            if _text(row, numeric_column):
                try:
                    if not _number(row, numeric_column, row_number).is_integer():
                        row_errors.append(f"Row {row_number}: {numeric_column} must be a whole number.")
                except ValueError as exc:
                    row_errors.append(str(exc))

        for date_col in ("start_date", "end_date", "festival_start_date", "festival_end_date", "festival_date", "asset_purchase_date", "asset_maintenance_date", "asset_next_maintenance_date", "last_transaction_date"):
            d_val = _text(row, date_col)
            if d_val:
                try:
                    _iso_date(d_val[:10] if len(d_val) >= 10 else d_val, row_number, date_col)
                except ValueError as exc:
                    row_errors.append(str(exc))
        try:
            transaction_count = _number(row, "transaction_count", row_number, 0)
            if transaction_count > 365:
                row_errors.append(f"Row {row_number}: transaction_count cannot exceed 365.")
            expanded_transactions += int(transaction_count)
            if expanded_transactions > MAX_EXPANDED_TRANSACTIONS:
                row_errors.append(f"Expanded transaction history exceeds {MAX_EXPANDED_TRANSACTIONS} rows.")
        except ValueError as exc:
            row_errors.append(str(exc))

        if row_errors:
            if len(errors) < 25:
                errors.extend(row_errors)
        else:
            valid_rows_count += 1

    # Domain impact analysis
    domain_impacts = {}
    
    # 1. Historical daily sales series
    if "historical_demand" not in columns and "day_offset" not in columns:
        domain_impacts["Historical Daily Demand Series"] = (
            "MISSING from CSV. Impact: Machine Learning demand forecasting (XGBoost / Gradient Boosting) "
            "cannot fit non-linear time-series curves without past daily sales observations. Engine will fall back to dataset forecast averages."
        )

    # 2. Transaction Logs
    if "transaction_id" not in columns and "transaction_type" not in columns:
        domain_impacts["Inventory Movement Logs"] = (
            "MISSING from CSV. Impact: Isolation Forest anomaly detection cannot flag unusual movement spikes "
            "or stock-out anomalies until live transactions (stock-in, stock-out, transfers) are recorded."
        )

    # 3. Festival Calendar & Multipliers
    fest_present = any(col in columns for col in ("festival_name", "festival_id", "start_date", "festival_start_date", "festival_date"))
    if not fest_present:
        domain_impacts["Custom Festival Calendar & Multipliers"] = (
            "MISSING from CSV. Impact: Festival impact simulations will rely on baseline category heuristics "
            "rather than custom festival dates and demand multiplier histories."
        )

    # 4. Warehouse Machinery & Zones
    zone_present = any(col in columns for col in ("number_of_zones", "zone_id", "zone_name"))
    if not zone_present:
        domain_impacts["Warehouse Zone Specifications"] = (
            "MISSING from CSV. Impact: Warehouse capacity tracking will evaluate total capacity at the warehouse level "
            "rather than granular zone-by-zone pick floor utilization."
        )

    # 5. Supplier Quality & Lead Time Metrics
    missing_sup_metrics = [col for col in ("reliability_score", "quality_score", "on_time_delivery_rate", "average_lead_time") if col not in columns]
    if missing_sup_metrics:
        domain_impacts["Supplier Performance Metrics"] = (
            f"MISSING columns ({', '.join(missing_sup_metrics)}). Impact: Supplier overall evaluation score "
            "will use default industry baseline scores (70%) for vendor ranking."
        )

    valid = len(errors) == 0 and total_rows > 0

    # Build detailed summary markdown report
    summary_lines = [
        "### Dataset Pre-Import Validation & Impact Analysis Report\n",
        f"- **Validation Status**: {'PASSED' if valid else 'FAILED'}",
        f"- **Total Rows Analyzed**: {total_rows}",
        f"- **Valid Rows**: {valid_rows_count}",
        f"- **Error Count**: {len(errors)}\n",
    ]

    if missing_required:
        summary_lines.append("#### Missing Required Columns")
        for col in missing_required:
            summary_lines.append(f"- ❌ `{col}` (Required for basic inventory operations)")
        summary_lines.append("")

    if domain_impacts:
        summary_lines.append("#### Missing Data Elements & Analytical Impact Report")
        for domain, impact in domain_impacts.items():
            summary_lines.append(f"- ⚠️ **{domain}**: {impact}")
        summary_lines.append("")

    if errors:
        summary_lines.append("#### Data Quality Errors (First 15)")
        for err in errors[:15]:
            summary_lines.append(f"- ❌ {err}")

    summary_report = "\n".join(summary_lines)

    return {
        "valid": valid,
        "total_rows": total_rows,
        "valid_rows": valid_rows_count,
        "error_count": len(errors),
        "errors": errors[:25],
        "missing_required_columns": missing_required,
        "missing_optional_columns": missing_optional,
        "missing_domain_data": domain_impacts,
        "summary": summary_report,
    }


def import_dataset(conn, csv_text: str, user: dict) -> dict:
    if not user or user.get("role") not in DATASET_IMPORT_ROLES:
        raise PermissionError("Your role has read-only access and cannot import datasets.")

    validation = validate_dataset(csv_text)
    if not validation["valid"]:
        raise ValueError(f"Dataset validation failed: {'; '.join(validation['errors'][:3])}")

    _columns, rows = parse_csv_rows(csv_text)

    timestamp = datetime.now().replace(microsecond=0).isoformat()
    warehouses: dict[str, tuple] = {}
    warehouse_zones: dict[str, tuple] = {}
    suppliers: dict[str, tuple] = {}
    products: list[tuple] = []
    inventory: list[tuple] = []
    forecasts: list[tuple] = []
    festivals: dict[str, tuple] = {}
    festival_demand: list[tuple] = []
    assets: dict[str, tuple] = {}
    transactions: list[tuple] = []
    seen_skus: set[str] = set()
    expanded_transactions = 0
    warehouse_stock: dict[str, int] = {}

    for row_number, row in enumerate(rows, start=2):
        sku = _text(row, "sku")
        product_name = _text(row, "product_name")
        category = _text(row, "category")
        warehouse_name = _text(row, "warehouse_name")
        supplier_name = _text(row, "supplier_name")
        seen_skus.add(sku)

        product_id = _text(row, "product_id") or _identifier("P", sku, row_number)
        warehouse_id = _text(row, "warehouse_id") or _identifier("WH", warehouse_name, len(warehouses) + 1)
        supplier_id = _text(row, "supplier_id") or _identifier("SUP", supplier_name, len(suppliers) + 1)
        current_stock = int(_number(row, "current_stock", row_number))
        reserved_stock = int(_number(row, "reserved_stock", row_number))
        damaged_stock = int(_number(row, "damaged_stock", row_number))
        warehouse_stock[warehouse_id] = warehouse_stock.get(warehouse_id, 0) + current_stock

        if warehouse_id not in warehouses:
            warehouses[warehouse_id] = (
                warehouse_id, warehouse_name, _text(row, "warehouse_location", "Not specified"),
                int(_number(row, "total_capacity", row_number, max(current_stock, 1))),
                int(_number(row, "used_capacity", row_number, current_stock)),
                _text(row, "warehouse_manager", "Unassigned"), int(_number(row, "number_of_zones", row_number, 0)),
                _text(row, "warehouse_status", "ACTIVE"),
            )
        if supplier_id not in suppliers:
            suppliers[supplier_id] = (
                supplier_id, supplier_name, _text(row, "supplier_contact"), _text(row, "supplier_location"),
                int(_number(row, "reliability_score", row_number, 70)), int(_number(row, "quality_score", row_number, 70)),
                int(_number(row, "average_lead_time", row_number, 7)), int(_number(row, "on_time_delivery_rate", row_number, 70)),
                int(_number(row, "supplier_minimum_order_quantity", row_number, 1)), _text(row, "payment_terms"),
                int(_number(row, "unit_cost_index", row_number, 50)), _text(row, "supplier_status", "ACTIVE"),
            )

        products.append((
            product_id, sku, product_name, _text(row, "product_description"), category, _text(row, "subcategory"),
            _text(row, "brand"), _text(row, "unit", "unit"), _number(row, "unit_cost", row_number),
            _number(row, "selling_price", row_number), int(_number(row, "reorder_point", row_number)),
            int(_number(row, "safety_stock", row_number)), int(_number(row, "lead_time_days", row_number, 7)),
            int(_number(row, "shelf_life_days", row_number)) or None, int(_number(row, "minimum_order_quantity", row_number, 1)),
            int(_number(row, "maximum_stock", row_number, max(current_stock, 1))), supplier_id, warehouse_id,
            _text(row, "product_status", "ACTIVE"), _text(row, "image_url"),
        ))
        inventory.append((
            f"INV-{uuid4().hex[:10]}", product_id, warehouse_id, current_stock, reserved_stock, damaged_stock,
            int(_number(row, "in_transit_stock", row_number)), _text(row, "last_updated", timestamp),
        ))
        tracked_asset_id = f"TRACK-{product_id}"
        if tracked_asset_id not in assets:
            tracked_asset_date = _text(row, "last_updated", timestamp)[:10]
            assets[tracked_asset_id] = (
                tracked_asset_id, product_name, "Tracked Product", warehouse_id,
                _text(row, "warehouse_location", "Warehouse stock"),
                tracked_asset_date, _number(row, "unit_cost", row_number) * current_stock,
                _text(row, "product_status", "ACTIVE"), tracked_asset_date, None,
            )

        # Expand the aggregate movement measures into dated transactions so the
        # RFM portfolio can cluster by recency, frequency, and monetary value.
        transaction_count = int(_number(row, "transaction_count", row_number, 0))
        if transaction_count > 365:
            raise ValueError(f"Row {row_number}: transaction_count cannot exceed 365.")
        expanded_transactions += transaction_count
        if expanded_transactions > MAX_EXPANDED_TRANSACTIONS:
            raise ValueError(f"Expanded transaction history exceeds {MAX_EXPANDED_TRANSACTIONS} rows.")
        transaction_quantity = int(_number(row, "transaction_quantity", row_number, 0))
        last_transaction_raw = _text(row, "last_transaction_date")
        last_transaction = None
        if last_transaction_raw:
            try:
                last_transaction = datetime.fromisoformat(last_transaction_raw)
            except ValueError:
                last_transaction = datetime.fromisoformat(_iso_date(last_transaction_raw, row_number, "last_transaction_date"))
        if transaction_count and last_transaction is None:
            last_transaction = datetime.now().replace(microsecond=0)
        if transaction_count:
            quantity_per_transaction = max(1, round(transaction_quantity / transaction_count))
            for index in range(transaction_count):
                occurred_at = last_transaction - timedelta(days=(transaction_count - 1 - index) * 7)
                transactions.append((
                    f"HIST-{product_id}-{index + 1}", product_id, warehouse_id, None,
                    "STOCK_OUT", quantity_per_transaction, "DATASET_HISTORY", "Dataset import",
                    occurred_at.isoformat(), "Historical demand for RFM clustering",
                ))
        predicted = int(_number(row, "predicted_demand", row_number))
        forecasts.append((
            product_id, predicted, int(_number(row, "lower_bound", row_number, predicted)),
            int(_number(row, "upper_bound", row_number, predicted)), int(_number(row, "confidence_score", row_number, 70)),
            int(_number(row, "forecast_horizon_days", row_number, 30)),
        ))

        # Festival & Event parsing
        fest_name = _text(row, "festival_name")
        fest_id = _text(row, "festival_id") or (_identifier("F", fest_name, len(festivals) + 1) if fest_name else "")
        start_raw = _text(row, "start_date") or _text(row, "festival_start_date") or _text(row, "festival_date")
        end_raw = _text(row, "end_date") or _text(row, "festival_end_date") or start_raw
        start_date = _iso_date(start_raw, row_number, "start_date") if start_raw else ""
        end_date = _iso_date(end_raw, row_number, "end_date") if end_raw else start_date
        fest_region = _text(row, "region") or _text(row, "festival_region", "Pan-India")
        fest_cat = _text(row, "festival_category") or category
        hist_mult = _number(row, "historical_demand_multiplier", row_number, 1.6)
        exp_mult = _number(row, "expected_demand_multiplier", row_number, 1.35)
        fest_importance = _text(row, "festival_importance", "HIGH").upper()
        if fest_importance not in ("CRITICAL", "HIGH", "MEDIUM", "LOW"):
            fest_importance = "HIGH"

        if fest_id and start_date:
            if fest_id not in festivals:
                festivals[fest_id] = (
                    fest_id, fest_name or fest_id, start_date, end_date, fest_region,
                    fest_cat, hist_mult, exp_mult, fest_importance,
                )
            
            # Product festival demand mapping
            normal_dem = int(_number(row, "normal_demand", row_number, predicted))
            fest_dem = int(_number(row, "festival_demand", row_number, round(normal_dem * exp_mult)))
            dem_mult = _number(row, "festival_demand_multiplier", row_number, round(fest_dem / max(1, normal_dem), 2))
            festival_demand.append((fest_id, product_id, 2026, normal_dem, fest_dem, dem_mult))

        # Warehouse zone parsing
        zone_id = _text(row, "zone_id")
        zone_name = _text(row, "zone_name")
        if zone_id and zone_name and zone_id not in warehouse_zones:
            warehouse_zones[zone_id] = (
                zone_id, warehouse_id, zone_name,
                int(_number(row, "zone_utilization", row_number, 75)),
                _number(row, "zone_inventory_value", row_number, current_stock * _number(row, "unit_cost", row_number)),
                _text(row, "zone_risk", "LOW"),
                _text(row, "zone_top_product", product_name),
            )

        # Asset parsing
        asset_id = _text(row, "asset_id")
        asset_name = _text(row, "asset_name")
        if asset_id and asset_name and asset_id not in assets:
            assets[asset_id] = (
                asset_id, asset_name, _text(row, "asset_type", "Equipment"),
                warehouse_id, _text(row, "asset_location", "Zone A"),
                _text(row, "asset_purchase_date", "2024-01-01"),
                _number(row, "asset_value", row_number, 50000.0),
                _text(row, "asset_status", "ACTIVE"),
                _text(row, "asset_maintenance_date", "2026-08-01"),
                _text(row, "asset_next_maintenance_date", "2026-11-01"),
            )

    # Capacity is derived from inventory rather than trusting a stale CSV
    # aggregate. This keeps utilization consistent after imports and mutations.
    for warehouse_id, warehouse in list(warehouses.items()):
        values = list(warehouse)
        values[4] = warehouse_stock.get(warehouse_id, 0)
        warehouses[warehouse_id] = tuple(values)

    # Store only observed movement history. Future values are calculated by the
    # forecast service from these imported transactions, never fabricated here.
    daily_demand: dict[str, int] = {}
    for transaction in transactions:
        day = transaction[8][:10]
        daily_demand[day] = daily_demand.get(day, 0) + abs(int(transaction[5]))
    history_days = sorted(daily_demand)
    demand_points = [
        (index - len(history_days) + 1, daily_demand[day], None, None, None)
        for index, day in enumerate(history_days)
    ]

    # Strictly process data from the CSV file.
    with conn:
        _clear_business_data(conn)
        conn.executemany("INSERT INTO warehouses VALUES (?,?,?,?,?,?,?,?)", warehouses.values())
        if warehouse_zones:
            conn.executemany("INSERT INTO warehouse_zones VALUES (?,?,?,?,?,?,?)", warehouse_zones.values())
        conn.executemany("INSERT INTO suppliers VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", suppliers.values())
        conn.executemany("""INSERT INTO products (
            product_id, sku, product_name, product_description, category, subcategory, brand, unit, unit_cost,
            selling_price, reorder_point, safety_stock, lead_time_days, shelf_life_days, minimum_order_quantity,
            maximum_stock, supplier_id, warehouse_id, status, image_url
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", products)
        conn.executemany("INSERT INTO inventory VALUES (?,?,?,?,?,?,?,?)", inventory)
        if transactions:
            conn.executemany("INSERT INTO inventory_transactions VALUES (?,?,?,?,?,?,?,?,?,?)", transactions)
        conn.executemany("INSERT INTO forecasts VALUES (?,?,?,?,?,?)", forecasts)
        conn.executemany("INSERT INTO demand_points (day_offset, historical, forecast, lower_bound, upper_bound) VALUES (?,?,?,?,?)", demand_points)
        if festivals:
            conn.executemany("INSERT INTO festivals VALUES (?,?,?,?,?,?,?,?,?)", festivals.values())
        if festival_demand:
            conn.executemany("INSERT OR REPLACE INTO festival_demand VALUES (?,?,?,?,?,?)", festival_demand)
        if assets:
            conn.executemany("INSERT INTO assets VALUES (?,?,?,?,?,?,?,?,?,?)", assets.values())
        conn.execute("INSERT OR REPLACE INTO app_settings VALUES (?, ?)", ("dataset_imported_at", timestamp))
        conn.execute("INSERT INTO audit_logs VALUES (?,?,?,?,?,?,?,?)", (f"AUD-{uuid4().hex[:8]}", user["user_id"], "IMPORT_DATASET", "dataset", "csv", None, f"{len(products)} products, {len(festivals)} festivals", timestamp))

    return {
        "loaded": True,
        "imported_at": timestamp,
        "products": len(products),
        "warehouses": len(warehouses),
        "suppliers": len(suppliers),
        "festivals": len(festivals),
        "zones": len(warehouse_zones),
        "validation_report": validation,
    }
