# IntellStock Comprehensive Enterprise Dataset

This directory contains the master datasets for IntellStock, supporting all warehouse operations, inventory tracking, supplier management, ML forecasting, and Festival Intelligence.

## Files
- `dataset.csv`: Comprehensive CSV dataset containing all 60+ parameters across Products, Inventory, Warehouses, Zones, Suppliers, AI Demand Forecasts, and Upcoming Festivals with demand multipliers.
- `intellstock-demo-data.json`: Complete JSON table export for all relational entities and seed fixtures.

---

## Dataset Parameters Reference (`dataset.csv`)

### 1. Core Product Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `product_id` | Text | Optional | Unique product identifier (e.g., `P-LED`, `P-DIY`) |
| `sku` | Text | **Required** | Stock Keeping Unit code (e.g., `LED-102`, `BAT-009`) |
| `product_name` | Text | **Required** | Display name of the product |
| `product_description` | Text | Optional | Extended product specifications |
| `category` | Text | **Required** | Main product category (e.g., `Festival Decoration`, `Electronics`, `Home`, `Food`) |
| `subcategory` | Text | Optional | Specific subcategory (e.g., `Lighting`, `Audio`, `Tableware`) |
| `brand` | Text | Optional | Brand or manufacturer label |
| `unit` | Text | Optional | Measurement unit (e.g., `unit`, `pack`, `box`, `roll`) |
| `unit_cost` | Number | Optional | Procurement cost per unit in INR (₹) |
| `selling_price` | Number | **Required** | Retail / wholesale selling price in INR (₹) |
| `reorder_point` | Number | Optional | Inventory threshold triggering a purchase order |
| `safety_stock` | Number | Optional | Buffer stock required to mitigate supply delays |
| `lead_time_days` | Number | Optional | Supplier replenishment lead time in days |
| `shelf_life_days` | Number | Optional | Perishability / expiration duration in days |
| `minimum_order_quantity` | Number | Optional | Minimum purchase batch size from supplier |
| `maximum_stock` | Number | Optional | Maximum warehouse storage capacity for this SKU |
| `product_status` | Text | Optional | Operational status (`ACTIVE`, `INACTIVE`, `DISCONTINUED`) |
| `image_url` | Text | Optional | Product preview image link |

### 2. Inventory Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `inventory_id` | Text | Optional | Unique inventory lot identifier |
| `current_stock` | Number | **Required** | Total on-hand physical stock quantity |
| `reserved_stock` | Number | Optional | Units allocated to pending customer orders |
| `damaged_stock` | Number | Optional | Units identified as damaged / unsellable |
| `in_transit_stock` | Number | Optional | Units currently on purchase orders in transit |
| `last_updated` | ISO Date | Optional | Timestamp of latest stock update |

### 3. Warehouse & Zone Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `warehouse_id` | Text | Optional | Warehouse identifier (e.g., `WH-A`, `WH-B`) |
| `warehouse_name` | Text | **Required** | Warehouse facility name |
| `warehouse_location` | Text | Optional | City / Industrial hub location |
| `total_capacity` | Number | Optional | Total storage capacity in units |
| `used_capacity` | Number | Optional | Current utilized storage capacity |
| `warehouse_manager` | Text | Optional | Assigned facility manager name |
| `number_of_zones` | Number | Optional | Number of designated warehouse zones |
| `warehouse_status` | Text | Optional | Operational status (`ACTIVE`, `MAINTENANCE`) |
| `zone_id` | Text | Optional | Pick floor zone identifier (e.g., `Z-A1`, `Z-B2`) |
| `zone_name` | Text | Optional | Designated name for pick zone |
| `zone_utilization` | Number | Optional | Zone capacity utilization percentage |
| `zone_risk` | Text | Optional | Zone congestion risk (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`) |

### 4. Supplier Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `supplier_id` | Text | Optional | Supplier account identifier (e.g., `SUP-TEC`) |
| `supplier_name` | Text | **Required** | Vendor company name |
| `supplier_contact` | Text | Optional | Phone / toll-free contact |
| `supplier_location` | Text | Optional | City / regional hub of supplier |
| `reliability_score` | Number | Optional | Historical vendor reliability rating (0–100) |
| `quality_score` | Number | Optional | Material quality score (0–100) |
| `average_lead_time` | Number | Optional | Average delivery fulfillment lead time (days) |
| `on_time_delivery_rate` | Number | Optional | Percentage of on-time shipments (0–100) |
| `supplier_minimum_order_quantity` | Number | Optional | Vendor minimum order batch size |
| `payment_terms` | Text | Optional | Commercial credit terms (e.g., `Net 30`, `Net 45`) |
| `unit_cost_index` | Number | Optional | Price competitiveness index (0–100) |
| `supplier_status` | Text | Optional | Vendor status (`ACTIVE`, `ON_HOLD`, `RESTRICTED`) |

### 5. AI Forecasting Parameters
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `predicted_demand` | Number | Optional | 30-day baseline machine learning demand forecast |
| `lower_bound` | Number | Optional | 95% confidence lower demand bound |
| `upper_bound` | Number | Optional | 95% confidence upper demand bound |
| `confidence_score` | Number | Optional | Model confidence percentage (0–100) |
| `forecast_horizon_days` | Number | Optional | Forecast horizon window (default: 30) |

### 6. RFM Clustering History
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `transaction_count` | Number | Optional | Number of historical inventory movements for the SKU. Use several months of activity where available. |
| `last_transaction_date` | ISO Date/Time | Optional | Timestamp of the latest movement. Used for the Recency dimension of RFM clustering. |
| `transaction_quantity` | Number | Optional | Total units moved across the historical movements. Used with selling price for Monetary value. |

The importer expands these aggregate fields into historical movements. This lets one SKU remain one CSV row while supplying the recency, frequency, and monetary features required for K-Means clustering.

### 7. Upcoming Festivals & Demand Multipliers
| Parameter | Type | Required | Description |
| :--- | :--- | :--- | :--- |
| `festival_id` | Text | Optional | Festival identifier (e.g., `F-DIW`, `F-NAV`, `F-CHR`, `F-HOL`) |
| `festival_name` | Text | Optional | Upcoming festival name (e.g., Diwali, Navratri, Christmas, Holi) |
| `start_date` | Date | Optional | Upcoming festival start date (`YYYY-MM-DD`) |
| `end_date` | Date | Optional | Festival conclusion date (`YYYY-MM-DD`) |
| `region` | Text | Optional | Cultural & market region (e.g., `Pan-India`, `West India`, `South India`) |
| `festival_category` | Text | Optional | Primary merchandise category affected |
| `historical_demand_multiplier` | Number | Optional | Historical peak demand surge multiplier (e.g., `2.33` for Diwali) |
| `expected_demand_multiplier` | Number | Optional | Projected demand lift multiplier (e.g., `1.64` for Diwali) |
| `festival_importance` | Text | Optional | Strategic importance tier (`CRITICAL`, `HIGH`, `MEDIUM`, `LOW`) |
| `normal_demand` | Number | Optional | Baseline regular monthly demand units |
| `festival_demand` | Number | Optional | Peak demand units during the festival window |
| `festival_demand_multiplier` | Number | Optional | Product-specific surge multiplier (`festival_demand / normal_demand`) |
