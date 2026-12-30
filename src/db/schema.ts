import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// 1. Roles & Permissions
export const roles = pgTable("roles", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const permissions = pgTable("permissions", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: integer("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: integer("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })]
);

// 2. Users
export const users = pgTable(
  "users",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull().unique(),
    uid: text("uid").unique(), // Firebase Auth UID (nullable for legacy password accounts)
    username: text("username").notNull().unique(),
    passwordHash: text("password_hash"),
    fullName: text("full_name").notNull(),
    role: text("role").notNull().default("VIEWER"),
    roleId: integer("role_id").references(() => roles.id, { onDelete: "set null" }),
    email: text("email").notNull().default(""),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_users_role").on(t.role), index("idx_users_email").on(t.email)]
);

// 3. Sessions (stores SHA-256 hash of session token, never raw tokens)
export const sessions = pgTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.userId, { onDelete: "cascade" }),
    authMethod: text("auth_method").notNull().default("password"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("idx_sessions_user").on(t.userId), index("idx_sessions_expires").on(t.expiresAt)]
);

// 4. Categories
export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// 5. Warehouses
export const warehouses = pgTable(
  "warehouses",
  {
    warehouseId: text("warehouse_id").primaryKey(),
    warehouseName: text("warehouse_name").notNull(),
    location: text("location").notNull().default("Not specified"),
    totalCapacity: integer("total_capacity").notNull().default(1),
    usedCapacity: integer("used_capacity").notNull().default(0),
    manager: text("manager").notNull().default("Unassigned"),
    numberOfZones: integer("number_of_zones").notNull().default(0),
    status: text("status").notNull().default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("idx_warehouses_name_unique").on(t.warehouseName)]
);

// 6. Warehouse Zones & Locations
export const warehouseZones = pgTable(
  "warehouse_zones",
  {
    zoneId: text("zone_id").primaryKey(),
    warehouseId: text("warehouse_id")
      .notNull()
      .references(() => warehouses.warehouseId, { onDelete: "cascade" }),
    zoneName: text("zone_name").notNull(),
    utilization: integer("utilization").notNull().default(0),
    inventoryValue: numeric("inventory_value", { precision: 14, scale: 2 }).notNull().default("0"),
    risk: text("risk").notNull().default("LOW"),
    topProduct: text("top_product").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_zones_warehouse").on(t.warehouseId)]
);

// 7. Suppliers
export const suppliers = pgTable(
  "suppliers",
  {
    supplierId: text("supplier_id").primaryKey(),
    supplierName: text("supplier_name").notNull(),
    contact: text("contact").notNull().default(""),
    location: text("location").notNull().default(""),
    reliabilityScore: integer("reliability_score").notNull().default(70),
    qualityScore: integer("quality_score").notNull().default(70),
    averageLeadTime: integer("average_lead_time").notNull().default(7),
    onTimeDeliveryRate: integer("on_time_delivery_rate").notNull().default(70),
    minimumOrderQuantity: integer("minimum_order_quantity").notNull().default(1),
    paymentTerms: text("payment_terms").notNull().default(""),
    unitCostIndex: integer("unit_cost_index").notNull().default(50),
    status: text("status").notNull().default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("idx_suppliers_name_unique").on(t.supplierName)]
);

// 8. Products
export const products = pgTable(
  "products",
  {
    productId: text("product_id").primaryKey(),
    sku: text("sku").notNull().unique(),
    productName: text("product_name").notNull(),
    productDescription: text("product_description").notNull().default(""),
    categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
    category: text("category").notNull(),
    subcategory: text("subcategory").notNull().default(""),
    brand: text("brand").notNull().default(""),
    unit: text("unit").notNull().default("unit"),
    unitCost: numeric("unit_cost", { precision: 14, scale: 2 }).notNull().default("0"),
    sellingPrice: numeric("selling_price", { precision: 14, scale: 2 }).notNull().default("0"),
    reorderPoint: integer("reorder_point").notNull().default(0),
    safetyStock: integer("safety_stock").notNull().default(0),
    leadTimeDays: integer("lead_time_days").notNull().default(7),
    shelfLifeDays: integer("shelf_life_days"),
    minimumOrderQuantity: integer("minimum_order_quantity").notNull().default(1),
    maximumStock: integer("maximum_stock").notNull().default(1),
    supplierId: text("supplier_id")
      .notNull()
      .references(() => suppliers.supplierId, { onDelete: "restrict" }),
    warehouseId: text("warehouse_id")
      .notNull()
      .references(() => warehouses.warehouseId, { onDelete: "restrict" }),
    status: text("status").notNull().default("ACTIVE"),
    imageUrl: text("image_url").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_products_category").on(t.category),
    index("idx_products_supplier").on(t.supplierId),
    index("idx_products_warehouse").on(t.warehouseId),
    index("idx_products_status").on(t.status),
  ]
);

// 9. Inventory Balances
export const inventoryBalances = pgTable(
  "inventory_balances",
  {
    inventoryId: text("inventory_id").notNull().unique(),
    productId: text("product_id")
      .notNull()
      .references(() => products.productId, { onDelete: "cascade" }),
    warehouseId: text("warehouse_id")
      .notNull()
      .references(() => warehouses.warehouseId, { onDelete: "restrict" }),
    zoneId: text("zone_id").references(() => warehouseZones.zoneId, { onDelete: "set null" }),
    currentStock: integer("current_stock").notNull().default(0),
    reservedStock: integer("reserved_stock").notNull().default(0),
    damagedStock: integer("damaged_stock").notNull().default(0),
    inTransitStock: integer("in_transit_stock").notNull().default(0),
    lastUpdated: text("last_updated").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.warehouseId] }),
    index("idx_inventory_warehouse").on(t.warehouseId),
  ]
);

// 10. Inventory Transactions
export const inventoryTransactions = pgTable(
  "inventory_transactions",
  {
    transactionId: text("transaction_id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.productId, { onDelete: "restrict" }),
    warehouseId: text("warehouse_id")
      .notNull()
      .references(() => warehouses.warehouseId, { onDelete: "restrict" }),
    toWarehouseId: text("to_warehouse_id").references(() => warehouses.warehouseId, {
      onDelete: "restrict",
    }),
    transactionType: text("transaction_type").notNull(),
    quantity: integer("quantity").notNull(),
    referenceId: text("reference_id"),
    performedBy: text("performed_by").notNull(),
    userId: text("user_id").references(() => users.userId, { onDelete: "set null" }),
    timestamp: text("timestamp").notNull(),
    reason: text("reason").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_tx_product").on(t.productId),
    index("idx_tx_warehouse").on(t.warehouseId),
    index("idx_tx_timestamp").on(t.timestamp),
    index("idx_tx_type").on(t.transactionType),
  ]
);

// 11. Stock Transfers
export const stockTransfers = pgTable(
  "stock_transfers",
  {
    transferId: text("transfer_id").primaryKey(),
    productId: text("product_id")
      .notNull()
      .references(() => products.productId, { onDelete: "restrict" }),
    fromWarehouseId: text("from_warehouse_id")
      .notNull()
      .references(() => warehouses.warehouseId, { onDelete: "restrict" }),
    toWarehouseId: text("to_warehouse_id")
      .notNull()
      .references(() => warehouses.warehouseId, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    status: text("status").notNull().default("COMPLETED"),
    referenceId: text("reference_id"),
    reason: text("reason").notNull().default(""),
    performedBy: text("performed_by").notNull(),
    userId: text("user_id").references(() => users.userId, { onDelete: "set null" }),
    transactionId: text("transaction_id").references(() => inventoryTransactions.transactionId, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [index("idx_transfers_product").on(t.productId), index("idx_transfers_created").on(t.createdAt)]
);

// 12. Purchase Orders & Items
export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    poId: text("po_id").primaryKey(),
    supplierId: text("supplier_id")
      .notNull()
      .references(() => suppliers.supplierId, { onDelete: "restrict" }),
    warehouseId: text("warehouse_id")
      .notNull()
      .references(() => warehouses.warehouseId, { onDelete: "restrict" }),
    status: text("status").notNull().default("PENDING"),
    orderDate: text("order_date").notNull(),
    expectedDeliveryDate: text("expected_delivery_date"),
    actualDeliveryDate: text("actual_delivery_date"),
    totalValue: numeric("total_value", { precision: 14, scale: 2 }).notNull().default("0"),
    createdBy: text("created_by").notNull(),
    userId: text("user_id").references(() => users.userId, { onDelete: "set null" }),
    notes: text("notes").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_po_status").on(t.status), index("idx_po_supplier").on(t.supplierId)]
);

export const purchaseOrderItems = pgTable(
  "purchase_order_items",
  {
    id: serial("id").primaryKey(),
    poId: text("po_id")
      .notNull()
      .references(() => purchaseOrders.poId, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.productId, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
    unitCost: numeric("unit_cost", { precision: 14, scale: 2 }).notNull().default("0"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_poi_po").on(t.poId), index("idx_poi_product").on(t.productId)]
);

// 13. Goods Receipts
export const goodsReceipts = pgTable(
  "goods_receipts",
  {
    receiptId: text("receipt_id").primaryKey(),
    poId: text("po_id")
      .notNull()
      .references(() => purchaseOrders.poId, { onDelete: "restrict" }),
    warehouseId: text("warehouse_id")
      .notNull()
      .references(() => warehouses.warehouseId, { onDelete: "restrict" }),
    receivedBy: text("received_by").notNull(),
    userId: text("user_id").references(() => users.userId, { onDelete: "set null" }),
    status: text("status").notNull().default("COMPLETED"),
    notes: text("notes").notNull().default(""),
    receivedAt: text("received_at").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_receipts_po").on(t.poId)]
);

// 14. Assets (for existing QR asset tracking page)
export const assets = pgTable(
  "assets",
  {
    assetId: text("asset_id").primaryKey(),
    assetName: text("asset_name").notNull(),
    assetType: text("asset_type").notNull().default("Equipment"),
    warehouseId: text("warehouse_id")
      .notNull()
      .references(() => warehouses.warehouseId, { onDelete: "restrict" }),
    location: text("location").notNull().default(""),
    purchaseDate: text("purchase_date").notNull().default(""),
    value: numeric("value", { precision: 14, scale: 2 }).notNull().default("0"),
    status: text("status").notNull().default("ACTIVE"),
    maintenanceDate: text("maintenance_date"),
    nextMaintenanceDate: text("next_maintenance_date"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_assets_warehouse").on(t.warehouseId)]
);

// 15. Festival Records & Demand
export const festivals = pgTable("festivals", {
  festivalId: text("festival_id").primaryKey(),
  festivalName: text("festival_name").notNull(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  region: text("region").notNull().default("Pan-India"),
  category: text("category").notNull().default(""),
  historicalDemandMultiplier: numeric("historical_demand_multiplier", { precision: 8, scale: 3 })
    .notNull()
    .default("1.600"),
  expectedDemandMultiplier: numeric("expected_demand_multiplier", { precision: 8, scale: 3 })
    .notNull()
    .default("1.350"),
  festivalImportance: text("festival_importance").notNull().default("HIGH"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const festivalDemand = pgTable(
  "festival_demand",
  {
    festivalId: text("festival_id")
      .notNull()
      .references(() => festivals.festivalId, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => products.productId, { onDelete: "cascade" }),
    year: integer("year").notNull().default(2026),
    normalDemand: integer("normal_demand").notNull().default(0),
    festivalDemandQty: integer("festival_demand").notNull().default(0),
    demandMultiplier: numeric("demand_multiplier", { precision: 8, scale: 3 })
      .notNull()
      .default("1.000"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.festivalId, t.productId, t.year] })]
);

// 16. Demand Forecasts & Time-Series Points
export const demandForecasts = pgTable("demand_forecasts", {
  productId: text("product_id")
    .primaryKey()
    .references(() => products.productId, { onDelete: "cascade" }),
  predictedDemand: integer("predicted_demand").notNull().default(0),
  lowerBound: integer("lower_bound").notNull().default(0),
  upperBound: integer("upper_bound").notNull().default(0),
  confidenceScore: integer("confidence_score").notNull().default(70),
  forecastHorizonDays: integer("forecast_horizon_days").notNull().default(30),
  model: text("model").notNull().default("Dataset forecast"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const demandPoints = pgTable("demand_points", {
  id: serial("id").primaryKey(),
  dayOffset: integer("day_offset").notNull(),
  historical: integer("historical"),
  forecast: integer("forecast"),
  lowerBound: integer("lower_bound"),
  upperBound: integer("upper_bound"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// 17. Anomaly Records
export const anomalyRecords = pgTable(
  "anomaly_records",
  {
    anomalyId: text("anomaly_id").primaryKey(),
    transactionId: text("transaction_id").references(() => inventoryTransactions.transactionId, {
      onDelete: "set null",
    }),
    productId: text("product_id")
      .notNull()
      .references(() => products.productId, { onDelete: "cascade" }),
    warehouseId: text("warehouse_id")
      .notNull()
      .references(() => warehouses.warehouseId, { onDelete: "cascade" }),
    observed: integer("observed").notNull(),
    expected: integer("expected").notNull(),
    score: integer("score").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("OPEN"),
    detectedAt: timestamp("detected_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_anomalies_score").on(t.score), index("idx_anomalies_product").on(t.productId)]
);

// 18. AI Recommendations
export const aiRecommendations = pgTable(
  "ai_recommendations",
  {
    recommendationId: text("recommendation_id").primaryKey(),
    recType: text("rec_type").notNull(), // REORDER, TRANSFER, FESTIVAL
    productId: text("product_id").references(() => products.productId, { onDelete: "cascade" }),
    fromWarehouseId: text("from_warehouse_id").references(() => warehouses.warehouseId, {
      onDelete: "set null",
    }),
    toWarehouseId: text("to_warehouse_id").references(() => warehouses.warehouseId, {
      onDelete: "set null",
    }),
    recommendedQty: integer("recommended_qty").notNull().default(0),
    riskLevel: text("risk_level").notNull().default("MEDIUM"),
    confidenceScore: integer("confidence_score").notNull().default(70),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_ai_recs_type").on(t.recType), index("idx_ai_recs_status").on(t.status)]
);

// 19. Notifications
export const notifications = pgTable(
  "notifications",
  {
    notificationId: text("notification_id").primaryKey(),
    severity: text("severity").notNull().default("INFO"),
    title: text("title").notNull(),
    body: text("body").notNull(),
    isRead: boolean("is_read").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_notifications_created").on(t.createdAt)]
);

// 20. Audit Logs
export const auditLogs = pgTable(
  "audit_logs",
  {
    auditId: text("audit_id").primaryKey(),
    userId: text("user_id").references(() => users.userId, { onDelete: "set null" }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    timestamp: text("timestamp").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_audit_timestamp").on(t.timestamp), index("idx_audit_entity").on(t.entityType)]
);

// 21. Dataset Import History & Validation Errors
export const datasetImportHistory = pgTable(
  "dataset_import_history",
  {
    importId: text("import_id").primaryKey(),
    fileName: text("file_name").notNull().default("dataset.csv"),
    importMode: text("import_mode").notNull().default("upsert"),
    status: text("status").notNull(), // SUCCESS, FAILED
    totalRows: integer("total_rows").notNull().default(0),
    insertedRows: integer("inserted_rows").notNull().default(0),
    updatedRows: integer("updated_rows").notNull().default(0),
    skippedRows: integer("skipped_rows").notNull().default(0),
    errorCount: integer("error_count").notNull().default(0),
    importedBy: text("imported_by").notNull(),
    userId: text("user_id").references(() => users.userId, { onDelete: "set null" }),
    summary: text("summary").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_import_history_created").on(t.createdAt)]
);

export const importValidationErrors = pgTable(
  "import_validation_errors",
  {
    id: serial("id").primaryKey(),
    importId: text("import_id")
      .notNull()
      .references(() => datasetImportHistory.importId, { onDelete: "cascade" }),
    rowNumber: integer("row_number"),
    columnName: text("column_name"),
    errorMessage: text("error_message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_import_errors_import").on(t.importId)]
);

// 22. Application Settings
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
