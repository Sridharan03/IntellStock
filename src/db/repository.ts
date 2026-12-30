import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "./index.ts";
import {
  aiRecommendations,
  anomalyRecords,
  appSettings,
  assets,
  auditLogs,
  categories,
  datasetImportHistory,
  demandForecasts,
  demandPoints,
  festivalDemand,
  festivals,
  goodsReceipts,
  importValidationErrors,
  inventoryBalances,
  inventoryTransactions,
  notifications,
  permissions,
  products,
  purchaseOrderItems,
  purchaseOrders,
  rolePermissions,
  roles,
  sessions,
  stockTransfers,
  suppliers,
  users,
  warehouses,
  warehouseZones,
} from "./schema.ts";
import { parseCsvRows, validateDataset } from "../../lib/datasetImport.js";
import { createWorkspace, hashPassword, nowIsoSeconds, shortId } from "../../lib/store.js";
import { detectAnomalies, productIntel, recommendationCenter } from "../../lib/logic.js";

const SESSION_TTL_HOURS = 24;
const MAX_NUMERIC_VALUE = 1_000_000_000;
const MAX_MONEY_VALUE = 999_999_999_999.99;
const MAX_EXPANDED_TRANSACTIONS = 100_000;

let seedPromise: Promise<void> | null = null;

function sanitizeUser(row: typeof users.$inferSelect) {
  return {
    user_id: row.userId,
    username: row.username,
    full_name: row.fullName,
    role: row.role,
    email: row.email,
    is_active: row.isActive,
  };
}

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(String(rawToken)).digest("hex");
}

function makeError(message: string, status = 400): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

function extractPgError(err: unknown): { code?: string; constraint?: string; detail?: string } {
  const e = err as { code?: string; constraint?: string; detail?: string; cause?: unknown };
  if (e?.code) return e;
  const cause = e?.cause as { code?: string; constraint?: string; detail?: string } | undefined;
  if (cause?.code) return cause;
  return {};
}

function wrapDbError(context: string, err: unknown): Error {
  const e = err as { status?: number };
  if (e && typeof e.status === "number" && e.status >= 400 && e.status < 500) {
    return err as Error;
  }
  const pg = extractPgError(err);
  console.error(`[DB ERROR] ${context}:`, err);
  if (pg.code === "23505") {
    if (pg.constraint?.includes("sku") || pg.detail?.toLowerCase().includes("(sku)")) {
      return makeError("A product with that SKU already exists.", 409);
    }
    return makeError("A record with that unique identifier already exists.", 409);
  }
  if (pg.code === "23503") {
    return makeError("Cannot complete operation because this record is referenced by other records.", 409);
  }
  if (pg.code === "22P02") {
    return makeError("Invalid input value format.", 400);
  }
  if (pg.code === "22003") {
    return makeError("Numeric value is out of the supported range.", 400);
  }
  if (pg.code === "23502") {
    return makeError("A required database field was missing.", 400);
  }
  if (pg.code === "40P01") {
    return makeError("A concurrent update conflicted with this request. Please retry.", 409);
  }
  if (pg.code === "57014") {
    return makeError("The database query timed out. Please retry.", 503);
  }
  return new Error("Database operation failed. Please try again later.", { cause: err });
}

function clampMoney(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "0";
  return String(Math.round(Math.min(MAX_MONEY_VALUE, value) * 100) / 100);
}

function toBoundedInt(value: unknown, fallback: number, min: number, max: number, label: string): number {
  if (value === undefined || value === null || (typeof value === "string" && value.trim() === "")) {
    return fallback;
  }
  if (typeof value === "boolean") {
    throw makeError(`${label} must be a valid number.`);
  }
  const n = Number(value);
  if (!Number.isFinite(n)) {
    throw makeError(`${label} must be a valid finite number.`);
  }
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function toNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function getText(row: Record<string, unknown>, key: string, def = ""): string {
  return String(row[key] ?? def ?? "").trim();
}

function getNumber(row: Record<string, unknown>, key: string, rowNumber: number, def = 0): number {
  const val = getText(row, key);
  if (!val) return def;
  const cleaned = val.replace(/\b(rs|inr|usd)\b/gi, "").replace(/[₹$€£,\s]/g, "");
  const num = Number(cleaned);
  if (Number.isNaN(num) || cleaned === "") throw new Error(`Row ${rowNumber}: ${key} must be a number.`);
  if (!Number.isFinite(num)) throw new Error(`Row ${rowNumber}: ${key} must be finite.`);
  if (num < 0) throw new Error(`Row ${rowNumber}: ${key} cannot be negative.`);
  if (num > MAX_NUMERIC_VALUE) throw new Error(`Row ${rowNumber}: ${key} is too large.`);
  return num;
}

function isValidYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseIsoDate(value: string, rowNumber: number, column: string): string {
  const text = String(value || "").trim();
  if (!text) return "";
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!isValidYmd(y, mo, d)) throw new Error(`Row ${rowNumber}: ${column} must be a valid date.`);
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  m = text.match(/^(\d{2})[/\-.](\d{2})[/\-.](\d{4})$/);
  if (m) {
    const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (isValidYmd(y, mo, d)) return `${m[3]}-${m[2]}-${m[1]}`;
  }
  m = text.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (isValidYmd(y, mo, d)) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  throw new Error(`Row ${rowNumber}: ${column} must be a date like YYYY-MM-DD (got '${text}').`);
}

function makeIdentifier(prefix: string, value: string, fallback: number | string): string {
  const clean = String(value || "").toUpperCase().replace(/[^A-Z0-9_-]+/g, "-").replace(/^-|-$/g, "");
  return `${prefix}-${clean.slice(0, 40) || fallback}`;
}

export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      const defaultRoles = [
        { name: "ADMIN", description: "Full system administrator access" },
        { name: "WAREHOUSE_MANAGER", description: "Manages inventory, products, and warehouse transfers" },
        { name: "PROCUREMENT_MANAGER", description: "Manages suppliers, purchase orders, and receipts" },
        { name: "OPERATOR", description: "Records stock movements and imports datasets" },
        { name: "VIEWER", description: "Read-only analytics and reporting access" },
      ];
      for (const r of defaultRoles) {
        await db.insert(roles).values(r).onConflictDoNothing({ target: roles.name });
      }

      const defaultPerms = [
        { code: "inventory:read", description: "View inventory and dashboards" },
        { code: "inventory:write", description: "Record stock-in, stock-out, and transfers" },
        { code: "products:write", description: "Create, edit, and delete/archive products" },
        { code: "procurement:write", description: "Manage purchase orders and goods receipts" },
        { code: "dataset:import", description: "Validate and import CSV datasets" },
        { code: "admin:all", description: "Manage workspace settings and database status" },
      ];
      for (const p of defaultPerms) {
        await db.insert(permissions).values(p).onConflictDoNothing({ target: permissions.code });
      }

      const allRoles = await db.select().from(roles);
      const allPerms = await db.select().from(permissions);
      const roleIdByName = new Map(allRoles.map((r) => [r.name, r.id]));
      const permIdByCode = new Map(allPerms.map((p) => [p.code, p.id]));

      const grants: Record<string, string[]> = {
        ADMIN: ["inventory:read", "inventory:write", "products:write", "procurement:write", "dataset:import", "admin:all"],
        WAREHOUSE_MANAGER: ["inventory:read", "inventory:write", "products:write", "dataset:import"],
        PROCUREMENT_MANAGER: ["inventory:read", "procurement:write", "dataset:import"],
        OPERATOR: ["inventory:read", "inventory:write", "products:write", "dataset:import"],
        VIEWER: ["inventory:read"],
      };

      for (const [roleName, codes] of Object.entries(grants)) {
        const rid = roleIdByName.get(roleName);
        if (!rid) continue;
        for (const code of codes) {
          const pid = permIdByCode.get(code);
          if (!pid) continue;
          await db.insert(rolePermissions).values({ roleId: rid, permissionId: pid }).onConflictDoNothing();
        }
      }

      const demoUsers = [
        { userId: "U-001", username: "alex", password: "intellstock123", fullName: "Alex Mehta", role: "WAREHOUSE_MANAGER", email: "alex@intellstock.ai" },
        { userId: "U-002", username: "admin", password: "123", fullName: "IntellStock Administrator", role: "ADMIN", email: "admin@intellstock.ai" },
        { userId: "U-003", username: "ravi", password: "proc123", fullName: "Ravi Iyer", role: "PROCUREMENT_MANAGER", email: "ravi@intellstock.ai" },
        { userId: "U-004", username: "neha", password: "ops123", fullName: "Neha Kapoor", role: "OPERATOR", email: "neha@intellstock.ai" },
        { userId: "U-005", username: "viewer", password: "view123", fullName: "Arun Das", role: "VIEWER", email: "arun@intellstock.ai" },
      ];

      for (const u of demoUsers) {
        const existing = await db.select({ userId: users.userId }).from(users).where(eq(users.username, u.username));
        if (existing.length > 0) continue;
        await db
          .insert(users)
          .values({
            userId: u.userId,
            username: u.username,
            passwordHash: hashPassword(u.password),
            fullName: u.fullName,
            role: u.role,
            roleId: roleIdByName.get(u.role) ?? null,
            email: u.email,
            isActive: true,
          })
          .onConflictDoNothing();
      }

      // Auto-seed the permanent bundled dataset whenever the database has no products yet
      const prodCountRes = await db.execute(sql`SELECT count(*)::int AS cnt FROM products`);
      const prodCount = Number((prodCountRes.rows[0] as { cnt?: number })?.cnt ?? 0);
      if (prodCount === 0) {
        const defaultCsvPath = path.resolve(
          path.dirname(fileURLToPath(import.meta.url)),
          "..",
          "..",
          "dataset",
          "dataset.csv"
        );
        if (fs.existsSync(defaultCsvPath)) {
          const csvText = fs.readFileSync(defaultCsvPath, "utf8");
          await importDatasetDb(
            csvText,
            { user_id: "U-002", full_name: "IntellStock System Seed", role: "ADMIN" },
            { fileName: "dataset.csv", importMode: "add_only" }
          );
        } else {
          console.warn("[SEED] Default dataset not found at", defaultCsvPath);
        }
      }
    })().catch((err) => {
      seedPromise = null;
      throw wrapDbError("ensureSeeded", err);
    });
  }
  await seedPromise;
}

export async function checkDbHealth(): Promise<{ ok: boolean }> {
  try {
    await db.execute(sql`SELECT 1`);
    return { ok: true };
  } catch (err) {
    console.error("[DB HEALTH] Connectivity check failed:", err);
    return { ok: false };
  }
}

// ── Auth & Sessions ──────────────────────────────────────────────────────────
export async function findUserByUsername(username: string) {
  try {
    await ensureSeeded();
    const clean = String(username || "").trim().toLowerCase();
    if (!clean) return null;
    const rows = await db.select().from(users).where(eq(users.username, clean)).limit(1);
    return rows[0] || null;
  } catch (err) {
    throw wrapDbError("findUserByUsername", err);
  }
}

export async function upsertFirebaseUser(uid: string, email: string, displayName?: string) {
  try {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) throw makeError("Missing authentication user identifier.", 400);
    await ensureSeeded();
    const cleanEmail = String(email || "").trim().toLowerCase();
    const baseUsername = (cleanEmail.split("@")[0] || `user_${cleanUid.slice(0, 8)}`).replace(/[^a-z0-9._-]/g, "_").slice(0, 32);
    const fullName = String(displayName || baseUsername || "Google User").trim().slice(0, 120);

    const existingByUid = await db.select().from(users).where(eq(users.uid, cleanUid)).limit(1);
    if (existingByUid.length > 0) {
      const updated = await db
        .update(users)
        .set({ email: cleanEmail || existingByUid[0].email, fullName, updatedAt: new Date() })
        .where(eq(users.uid, cleanUid))
        .returning();
      return sanitizeUser(updated[0]);
    }

    if (cleanEmail) {
      const existingByEmail = await db.select().from(users).where(eq(users.email, cleanEmail)).limit(1);
      if (existingByEmail.length > 0 && !existingByEmail[0].uid) {
        try {
          const linked = await db
            .update(users)
            .set({ uid: cleanUid, updatedAt: new Date() })
            .where(eq(users.id, existingByEmail[0].id))
            .returning();
          if (linked[0]) return sanitizeUser(linked[0]);
        } catch (linkErr) {
          if (extractPgError(linkErr).code !== "23505") throw linkErr;
          const retryByUid = await db.select().from(users).where(eq(users.uid, cleanUid)).limit(1);
          if (retryByUid[0]) return sanitizeUser(retryByUid[0]);
        }
      }
    }

    const viewerRole = await db.select().from(roles).where(eq(roles.name, "VIEWER")).limit(1);
    const candidates = [
      `${baseUsername}_${cleanUid.slice(0, 6)}`.toLowerCase(),
      `${baseUsername}_${crypto.randomBytes(4).toString("hex")}`.toLowerCase(),
    ];

    for (let i = 0; i < candidates.length; i++) {
      try {
        const inserted = await db
          .insert(users)
          .values({
            userId: shortId("U", 8).toUpperCase(),
            uid: cleanUid,
            username: candidates[i],
            passwordHash: null,
            fullName,
            role: "VIEWER",
            roleId: viewerRole[0]?.id ?? null,
            email: cleanEmail,
            isActive: true,
          })
          .onConflictDoUpdate({
            target: users.uid,
            set: { email: cleanEmail, fullName, updatedAt: new Date() },
          })
          .returning();
        if (inserted[0]) return sanitizeUser(inserted[0]);
      } catch (insErr) {
        if (extractPgError(insErr).code === "23505") {
          const retryByUid = await db.select().from(users).where(eq(users.uid, cleanUid)).limit(1);
          if (retryByUid[0]) return sanitizeUser(retryByUid[0]);
          if (i < candidates.length - 1) continue;
        }
        throw insErr;
      }
    }

    throw makeError("Unable to provision user account.", 500);
  } catch (err) {
    throw wrapDbError("upsertFirebaseUser", err);
  }
}

export async function createSession(userId: string, authMethod = "password"): Promise<{ token: string; expiresAt: string }> {
  try {
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashToken(rawToken);
    const expires = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000);
    await db.insert(sessions).values({
      tokenHash,
      userId,
      authMethod,
      expiresAt: expires,
    });
    return { token: rawToken, expiresAt: expires.toISOString() };
  } catch (err) {
    throw wrapDbError("createSession", err);
  }
}

export async function getSessionUser(rawToken: string) {
  try {
    if (typeof rawToken !== "string" || rawToken.length < 16) return null;
    const tokenHash = hashToken(rawToken);
    const rows = await db
      .select({
        session: sessions,
        user: users,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.userId))
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);

    const match = rows[0];
    if (!match) return null;
    if (match.session.revokedAt) return null;
    if (!match.user.isActive) return null;
    if (match.session.expiresAt.getTime() <= Date.now()) return null;

    // Best-effort touch lastSeenAt (non-blocking)
    db.update(sessions)
      .set({ lastSeenAt: new Date() })
      .where(eq(sessions.tokenHash, tokenHash))
      .catch((err) => {
        console.error("[SESSION] Failed to update lastSeenAt:", err?.message || err);
      });

    return sanitizeUser(match.user);
  } catch (err) {
    throw wrapDbError("getSessionUser", err);
  }
}

export async function revokeSession(rawToken: string): Promise<void> {
  try {
    if (!rawToken) return;
    const tokenHash = hashToken(rawToken);
    await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.tokenHash, tokenHash));
  } catch (err) {
    throw wrapDbError("revokeSession", err);
  }
}

export async function listUsers() {
  try {
    await ensureSeeded();
    const rows = await db.select().from(users).orderBy(users.username);
    return rows.map(sanitizeUser);
  } catch (err) {
    throw wrapDbError("listUsers", err);
  }
}

export async function listRoles() {
  try {
    await ensureSeeded();
    const roleRows = await db.select().from(roles).orderBy(roles.name);
    const permRows = await db
      .select({
        roleId: rolePermissions.roleId,
        code: permissions.code,
      })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id));

    const permsByRole = new Map<number, string[]>();
    for (const row of permRows) {
      if (!permsByRole.has(row.roleId)) permsByRole.set(row.roleId, []);
      permsByRole.get(row.roleId)!.push(row.code);
    }

    return roleRows.map((r) => ({
      name: r.name,
      description: r.description,
      permissions: permsByRole.get(r.id) || [],
    }));
  } catch (err) {
    throw wrapDbError("listRoles", err);
  }
}

// ── Shared Workspace Snapshot Loader ─────────────────────────────────────────
export async function loadWorkspaceSnapshot() {
  await ensureSeeded();
  return loadWorkspaceSnapshotInternal();
}

async function loadWorkspaceSnapshotInternal() {
  try {
    const [
      whRows,
      zoneRows,
      supRows,
      prodRows,
      invRows,
      txRows,
      assetRows,
      festRows,
      fdRows,
      poRows,
      poiRows,
      fcRows,
      noteRows,
      auditRows,
      dpRows,
      settingRows,
      userRows,
    ] = await Promise.all([
      db.select().from(warehouses),
      db.select().from(warehouseZones),
      db.select().from(suppliers),
      db.select().from(products),
      db.select().from(inventoryBalances),
      db.select().from(inventoryTransactions),
      db.select().from(assets),
      db.select().from(festivals),
      db.select().from(festivalDemand),
      db.select().from(purchaseOrders),
      db.select().from(purchaseOrderItems),
      db.select().from(demandForecasts),
      db.select().from(notifications),
      db.select().from(auditLogs).orderBy(desc(auditLogs.timestamp)).limit(250),
      db.select().from(demandPoints).orderBy(demandPoints.dayOffset),
      db.select().from(appSettings),
      db.select().from(users),
    ]);

    const store = createWorkspace();

    for (const u of userRows) {
      store.users.set(u.username, sanitizeUser(u));
    }
    for (const w of whRows) {
      store.warehouses.set(w.warehouseId, {
        warehouse_id: w.warehouseId,
        warehouse_name: w.warehouseName,
        location: w.location,
        total_capacity: w.totalCapacity,
        used_capacity: w.usedCapacity,
        manager: w.manager,
        number_of_zones: w.numberOfZones,
        status: w.status,
      });
    }
    for (const z of zoneRows) {
      store.warehouse_zones.set(z.zoneId, {
        zone_id: z.zoneId,
        warehouse_id: z.warehouseId,
        zone_name: z.zoneName,
        utilization: z.utilization,
        inventory_value: toNum(z.inventoryValue),
        risk: z.risk,
        top_product: z.topProduct,
      });
    }
    for (const s of supRows) {
      store.suppliers.set(s.supplierId, {
        supplier_id: s.supplierId,
        supplier_name: s.supplierName,
        contact: s.contact,
        location: s.location,
        reliability_score: s.reliabilityScore,
        quality_score: s.qualityScore,
        average_lead_time: s.averageLeadTime,
        on_time_delivery_rate: s.onTimeDeliveryRate,
        minimum_order_quantity: s.minimumOrderQuantity,
        payment_terms: s.paymentTerms,
        unit_cost_index: s.unitCostIndex,
        status: s.status,
      });
    }
    for (const p of prodRows) {
      if (p.status === "ARCHIVED") continue;
      store.products.set(p.productId, {
        product_id: p.productId,
        sku: p.sku,
        product_name: p.productName,
        product_description: p.productDescription,
        category: p.category,
        subcategory: p.subcategory,
        brand: p.brand,
        unit: p.unit,
        unit_cost: toNum(p.unitCost),
        selling_price: toNum(p.sellingPrice),
        reorder_point: p.reorderPoint,
        safety_stock: p.safetyStock,
        lead_time_days: p.leadTimeDays,
        shelf_life_days: p.shelfLifeDays,
        minimum_order_quantity: p.minimumOrderQuantity,
        maximum_stock: p.maximumStock,
        supplier_id: p.supplierId,
        warehouse_id: p.warehouseId,
        status: p.status,
        image_url: p.imageUrl,
      });
    }
    for (const inv of invRows) {
      store.inventory.set(`${inv.productId}::${inv.warehouseId}`, {
        inventory_id: inv.inventoryId,
        product_id: inv.productId,
        warehouse_id: inv.warehouseId,
        current_stock: inv.currentStock,
        reserved_stock: inv.reservedStock,
        damaged_stock: inv.damagedStock,
        in_transit_stock: inv.inTransitStock,
        last_updated: inv.lastUpdated,
      });
    }
    store.inventory_transactions = txRows.map((t) => ({
      transaction_id: t.transactionId,
      product_id: t.productId,
      warehouse_id: t.warehouseId,
      to_warehouse_id: t.toWarehouseId,
      transaction_type: t.transactionType,
      quantity: t.quantity,
      reference_id: t.referenceId,
      performed_by: t.performedBy,
      timestamp: t.timestamp,
      reason: t.reason,
    }));
    for (const a of assetRows) {
      store.assets.set(a.assetId, {
        asset_id: a.assetId,
        asset_name: a.assetName,
        asset_type: a.assetType,
        warehouse_id: a.warehouseId,
        location: a.location,
        purchase_date: a.purchaseDate,
        value: toNum(a.value),
        status: a.status,
        maintenance_date: a.maintenanceDate,
        next_maintenance_date: a.nextMaintenanceDate,
      });
    }
    for (const f of festRows) {
      store.festivals.set(f.festivalId, {
        festival_id: f.festivalId,
        festival_name: f.festivalName,
        start_date: f.startDate,
        end_date: f.endDate,
        region: f.region,
        category: f.category,
        historical_demand_multiplier: toNum(f.historicalDemandMultiplier, 1.6),
        expected_demand_multiplier: toNum(f.expectedDemandMultiplier, 1.35),
        festival_importance: f.festivalImportance,
      });
    }
    for (const fd of fdRows) {
      store.festival_demand.set(`${fd.festivalId}::${fd.productId}::${fd.year}`, {
        festival_id: fd.festivalId,
        product_id: fd.productId,
        year: fd.year,
        normal_demand: fd.normalDemand,
        festival_demand: fd.festivalDemandQty,
        demand_multiplier: toNum(fd.demandMultiplier, 1),
      });
    }
    for (const po of poRows) {
      store.purchase_orders.set(po.poId, {
        po_id: po.poId,
        supplier_id: po.supplierId,
        warehouse_id: po.warehouseId,
        status: po.status,
        order_date: po.orderDate,
        expected_delivery_date: po.expectedDeliveryDate,
        actual_delivery_date: po.actualDeliveryDate,
        total_value: toNum(po.totalValue),
        created_by: po.createdBy,
        notes: po.notes,
      });
    }
    store.purchase_order_items = poiRows.map((i) => ({
      id: i.id,
      po_id: i.poId,
      product_id: i.productId,
      quantity: i.quantity,
      unit_cost: toNum(i.unitCost),
    }));
    for (const fc of fcRows) {
      store.forecasts.set(fc.productId, {
        product_id: fc.productId,
        predicted_demand: fc.predictedDemand,
        lower_bound: fc.lowerBound,
        upper_bound: fc.upperBound,
        confidence_score: fc.confidenceScore,
        forecast_horizon_days: fc.forecastHorizonDays,
      });
    }
    store.notifications = noteRows.map((n) => ({
      notification_id: n.notificationId,
      severity: n.severity,
      title: n.title,
      body: n.body,
      is_read: n.isRead,
      created_at: n.createdAt.toISOString().slice(0, 19),
    }));
    store.audit_logs = auditRows.map((a) => ({
      audit_id: a.auditId,
      user_id: a.userId,
      action: a.action,
      entity_type: a.entityType,
      entity_id: a.entityId,
      old_value: a.oldValue,
      new_value: a.newValue,
      timestamp: a.timestamp,
    }));
    store.demand_points = dpRows.map((d) => ({
      id: d.id,
      day_offset: d.dayOffset,
      historical: d.historical,
      forecast: d.forecast,
      lower_bound: d.lowerBound,
      upper_bound: d.upperBound,
    }));
    for (const st of settingRows) {
      store.app_settings.set(st.key, st.value);
    }

    return store;
  } catch (err) {
    throw wrapDbError("loadWorkspaceSnapshot", err);
  }
}

export async function getDatasetStatusDb() {
  try {
    await ensureSeeded();
    const [countRes, settingRes, lastImport] = await Promise.all([
      db.execute(sql`SELECT count(*)::int AS cnt FROM products WHERE status <> 'ARCHIVED'`),
      db.select().from(appSettings).where(eq(appSettings.key, "dataset_imported_at")).limit(1),
      db
        .select()
        .from(datasetImportHistory)
        .where(eq(datasetImportHistory.status, "SUCCESS"))
        .orderBy(desc(datasetImportHistory.createdAt))
        .limit(1),
    ]);
    const count = Number((countRes.rows[0] as { cnt?: number })?.cnt ?? 0);
    const importedAt = settingRes[0]?.value || null;
    return {
      loaded: count > 0,
      imported_at: importedAt || (count > 0 ? lastImport[0]?.createdAt?.toISOString().slice(0, 19) || null : null),
      products: count,
      last_import: lastImport[0]
        ? {
            import_id: lastImport[0].importId,
            file_name: lastImport[0].fileName,
            import_mode: lastImport[0].importMode,
            status: lastImport[0].status,
            inserted_rows: lastImport[0].insertedRows,
            updated_rows: lastImport[0].updatedRows,
            skipped_rows: lastImport[0].skippedRows,
            created_at: lastImport[0].createdAt.toISOString().slice(0, 19),
          }
        : null,
    };
  } catch (err) {
    throw wrapDbError("getDatasetStatusDb", err);
  }
}

async function recalcWarehousesTx(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], warehouseIds?: string[]) {
  if (warehouseIds && warehouseIds.length > 0) {
    const unique = [...new Set(warehouseIds.filter(Boolean))];
    for (const wid of unique) {
      const sumRes = await tx
        .select({ total: sql<number>`COALESCE(SUM(${inventoryBalances.currentStock}), 0)::int` })
        .from(inventoryBalances)
        .where(eq(inventoryBalances.warehouseId, wid));
      await tx
        .update(warehouses)
        .set({ usedCapacity: Number(sumRes[0]?.total ?? 0), updatedAt: new Date() })
        .where(eq(warehouses.warehouseId, wid));
    }
    return;
  }
  await tx.execute(sql`
    UPDATE warehouses w
    SET used_capacity = COALESCE(s.total, 0), updated_at = NOW()
    FROM (
      SELECT warehouse_id, SUM(current_stock)::int AS total
      FROM inventory_balances
      GROUP BY warehouse_id
    ) s
    WHERE w.warehouse_id = s.warehouse_id
  `);
  await tx.execute(sql`
    UPDATE warehouses w
    SET used_capacity = 0, updated_at = NOW()
    WHERE NOT EXISTS (
      SELECT 1 FROM inventory_balances ib WHERE ib.warehouse_id = w.warehouse_id
    )
  `);
}

async function ensureCategoryTx(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], name: string): Promise<number> {
  const clean = name.trim();
  const inserted = await tx
    .insert(categories)
    .values({ name: clean })
    .onConflictDoNothing({ target: categories.name })
    .returning({ id: categories.id });
  if (inserted[0]) return inserted[0].id;
  const existing = await tx.select({ id: categories.id }).from(categories).where(eq(categories.name, clean)).limit(1);
  if (!existing[0]) {
    throw makeError(`Failed to resolve category "${clean}".`, 500);
  }
  return existing[0].id;
}

// ── Product Management (PostgreSQL Transactions) ────────────────────────────
function cleanProductPayload(data: Record<string, unknown>) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw makeError("A valid product object is required.");
  }
  const product_name = String(data.product_name ?? "").trim();
  if (!product_name) throw makeError("Product name is required.");
  if (product_name.length > 200) throw makeError("Product name must be 200 characters or fewer.");
  const product_description = String(data.product_description ?? "").trim();
  if (product_description.length > 2000) throw makeError("Product description must be 2000 characters or fewer.");
  const category = String(data.category ?? "").trim();
  if (!category) throw makeError("Category is required.");
  if (category.length > 100) throw makeError("Category must be 100 characters or fewer.");
  if (typeof data.selling_price === "boolean") throw makeError("Price must be a number.");
  const selling_price = Number(data.selling_price);
  if (!Number.isFinite(selling_price) || selling_price < 0 || selling_price > MAX_NUMERIC_VALUE) {
    throw makeError("Price must be a finite bounded number.");
  }
  if (typeof data.quantity === "boolean") throw makeError("Quantity must be a number.");
  const rawQty = Number(data.quantity);
  if (!Number.isFinite(rawQty) || rawQty < 0 || rawQty > MAX_NUMERIC_VALUE || !Number.isInteger(rawQty)) {
    throw makeError("Quantity must be a non-negative whole number.");
  }
  const image_url = String(data.image_url ?? "").trim();
  if (image_url && !/^https?:\/\//i.test(image_url)) {
    throw makeError("Image URL must start with http:// or https://.");
  }
  if (image_url.length > 1000) throw makeError("Image URL must be 1000 characters or fewer.");
  const sku = data.sku ? String(data.sku).trim().toUpperCase() : null;
  if (sku && sku.length > 64) throw makeError("SKU must be 64 characters or fewer.");
  return {
    product_name,
    product_description,
    category,
    selling_price,
    quantity: Math.trunc(rawQty),
    image_url,
    warehouse_id: data.warehouse_id ? String(data.warehouse_id).trim() : null,
    supplier_id: data.supplier_id ? String(data.supplier_id).trim() : null,
    sku,
  };
}

function generateSku(name: string): string {
  const letters = String(name || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) || "PRODUCT";
  return `${letters}-${shortId("", 5).slice(1).toUpperCase()}`;
}

export async function createProductDb(data: Record<string, unknown>, user: { user_id: string }) {
  try {
    const item = cleanProductPayload(data);
    const now = nowIsoSeconds();
    const productId = shortId("P", 10).toUpperCase();
    const sku = item.sku || generateSku(item.product_name);

    await db.transaction(async (tx) => {
      const whRows = await tx.select().from(warehouses).orderBy(warehouses.warehouseName);
      const supRows = await tx.select().from(suppliers).orderBy(suppliers.supplierName);
      if (!whRows.length || !supRows.length) {
        throw makeError("Create at least one warehouse and supplier before adding a product.");
      }

      const targetWh = item.warehouse_id ? whRows.find((w) => w.warehouseId === item.warehouse_id) : whRows[0];
      const targetSup = item.supplier_id ? supRows.find((s) => s.supplierId === item.supplier_id) : supRows[0];
      if (!targetWh) throw makeError("Selected warehouse does not exist.");
      if (!targetSup) throw makeError("Selected supplier does not exist.");

      const categoryId = await ensureCategoryTx(tx, item.category);
      const unitCost = Math.round(item.selling_price * 0.6 * 100) / 100;

      await tx.insert(products).values({
        productId,
        sku,
        productName: item.product_name,
        productDescription: item.product_description,
        categoryId,
        category: item.category,
        subcategory: "General",
        brand: "Manual entry",
        unit: "unit",
        unitCost: String(unitCost),
        sellingPrice: String(item.selling_price),
        reorderPoint: Math.max(1, Math.floor(item.quantity * 0.2)),
        safetyStock: Math.max(0, Math.floor(item.quantity * 0.1)),
        leadTimeDays: 7,
        shelfLifeDays: null,
        minimumOrderQuantity: 1,
        maximumStock: Math.max(1, item.quantity * 3),
        supplierId: targetSup.supplierId,
        warehouseId: targetWh.warehouseId,
        status: "ACTIVE",
        imageUrl: item.image_url,
      });

      await tx.insert(inventoryBalances).values({
        inventoryId: shortId("INV", 10),
        productId,
        warehouseId: targetWh.warehouseId,
        currentStock: item.quantity,
        reservedStock: 0,
        damagedStock: 0,
        inTransitStock: 0,
        lastUpdated: now,
      });

      await tx.insert(demandForecasts).values({
        productId,
        predictedDemand: 0,
        lowerBound: 0,
        upperBound: 0,
        confidenceScore: 70,
        forecastHorizonDays: 30,
        model: "Dataset forecast",
      });

      await recalcWarehousesTx(tx, [targetWh.warehouseId]);

      await tx.insert(auditLogs).values({
        auditId: shortId("AUD", 10),
        userId: user.user_id,
        action: "CREATE_PRODUCT",
        entityType: "product",
        entityId: productId,
        oldValue: null,
        newValue: item.product_name,
        timestamp: now,
      });
    });

    const snapshot = await loadWorkspaceSnapshot();
    return productIntel(snapshot, productId);
  } catch (err) {
    throw wrapDbError("createProductDb", err);
  }
}

export async function updateProductDb(productId: string, data: Record<string, unknown>, user: { user_id: string }) {
  try {
    const cleanId = String(productId || "").trim();
    if (!cleanId) return null;
    const item = cleanProductPayload(data);
    const now = nowIsoSeconds();
    let found = false;

    await db.transaction(async (tx) => {
      const existingRes = await tx.execute(
        sql`SELECT product_id, product_name, warehouse_id FROM products WHERE product_id = ${cleanId} FOR UPDATE`
      );
      const existing = existingRes.rows[0] as { product_id: string; product_name: string; warehouse_id: string } | undefined;
      if (!existing) return;
      found = true;

      const categoryId = await ensureCategoryTx(tx, item.category);
      const unitCost = Math.round(item.selling_price * 0.6 * 100) / 100;

      await tx
        .update(products)
        .set({
          productName: item.product_name,
          productDescription: item.product_description,
          categoryId,
          category: item.category,
          sellingPrice: String(item.selling_price),
          unitCost: String(unitCost),
          imageUrl: item.image_url,
          reorderPoint: Math.max(1, Math.floor(item.quantity * 0.2)),
          safetyStock: Math.max(0, Math.floor(item.quantity * 0.1)),
          maximumStock: Math.max(1, item.quantity * 3),
          updatedAt: new Date(),
        })
        .where(eq(products.productId, cleanId));

      await tx
        .insert(inventoryBalances)
        .values({
          inventoryId: shortId("INV", 10),
          productId: cleanId,
          warehouseId: existing.warehouse_id,
          currentStock: item.quantity,
          reservedStock: 0,
          damagedStock: 0,
          inTransitStock: 0,
          lastUpdated: now,
        })
        .onConflictDoUpdate({
          target: [inventoryBalances.productId, inventoryBalances.warehouseId],
          set: { currentStock: item.quantity, lastUpdated: now, updatedAt: new Date() },
        });

      await recalcWarehousesTx(tx, [existing.warehouse_id]);

      await tx.insert(auditLogs).values({
        auditId: shortId("AUD", 10),
        userId: user.user_id,
        action: "UPDATE_PRODUCT",
        entityType: "product",
        entityId: cleanId,
        oldValue: existing.product_name,
        newValue: item.product_name,
        timestamp: now,
      });
    });

    if (!found) return null;
    const snapshot = await loadWorkspaceSnapshot();
    return productIntel(snapshot, cleanId);
  } catch (err) {
    throw wrapDbError("updateProductDb", err);
  }
}

export async function deleteProductDb(productId: string, user: { user_id: string }, archive = false) {
  try {
    const cleanId = String(productId || "").trim();
    if (!cleanId) return { status: "not_found" as const };
    const now = nowIsoSeconds();
    return await db.transaction(async (tx) => {
      const existingRes = await tx.execute(
        sql`SELECT product_id, product_name, warehouse_id FROM products WHERE product_id = ${cleanId} FOR UPDATE`
      );
      const existingRow = existingRes.rows[0] as { product_id: string; product_name: string; warehouse_id: string } | undefined;
      if (!existingRow) return { status: "not_found" as const };
      const existing = { productName: existingRow.product_name, warehouseId: existingRow.warehouse_id };

      if (archive) {
        await tx
          .update(products)
          .set({ status: "ARCHIVED", updatedAt: new Date() })
          .where(eq(products.productId, cleanId));
        await tx.insert(auditLogs).values({
          auditId: shortId("AUD", 10),
          userId: user.user_id,
          action: "ARCHIVE_PRODUCT",
          entityType: "product",
          entityId: cleanId,
          oldValue: existing.productName,
          newValue: "ARCHIVED",
          timestamp: now,
        });
        return { status: "archived" as const };
      }

      const [txCountRes, poCountRes, trCountRes] = await Promise.all([
        tx.select({ cnt: sql<number>`count(*)::int` }).from(inventoryTransactions).where(eq(inventoryTransactions.productId, cleanId)),
        tx.select({ cnt: sql<number>`count(*)::int` }).from(purchaseOrderItems).where(eq(purchaseOrderItems.productId, cleanId)),
        tx.select({ cnt: sql<number>`count(*)::int` }).from(stockTransfers).where(eq(stockTransfers.productId, cleanId)),
      ]);

      const txCnt = Number(txCountRes[0]?.cnt ?? 0);
      const poCnt = Number(poCountRes[0]?.cnt ?? 0);
      const trCnt = Number(trCountRes[0]?.cnt ?? 0);

      if (txCnt > 0 || poCnt > 0 || trCnt > 0) {
        throw makeError(
          `Cannot permanently delete "${existing.productName}" because it has linked history (${txCnt} transactions, ${poCnt} purchase order items, ${trCnt} transfers). Archive it instead to preserve audit integrity.`,
          409
        );
      }

      await tx.delete(products).where(eq(products.productId, cleanId));
      await recalcWarehousesTx(tx, [existing.warehouseId]);
      await tx.insert(auditLogs).values({
        auditId: shortId("AUD", 10),
        userId: user.user_id,
        action: "DELETE_PRODUCT",
        entityType: "product",
        entityId: cleanId,
        oldValue: existing.productName,
        newValue: null,
        timestamp: now,
      });
      return { status: "deleted" as const };
    });
  } catch (err) {
    throw wrapDbError("deleteProductDb", err);
  }
}

// ── Atomic Concurrency-Safe Stock Movements ──────────────────────────────────
export async function moveStockDb(
  body: Record<string, unknown>,
  user: { user_id: string; full_name: string },
  kind: "STOCK_IN" | "STOCK_OUT" | "TRANSFER"
) {
  try {
    const productId = String(body.product_id || "").trim();
    const warehouseId = String(body.warehouse_id || "").trim();
    const destId = kind === "TRANSFER" ? String(body.to_warehouse_id || "").trim() : null;

    if (!productId || !warehouseId) {
      return { status: 400, data: { detail: "Product and warehouse are required." } };
    }
    if (typeof body.quantity === "boolean") {
      return { status: 400, data: { detail: "Quantity must be a positive whole number." } };
    }
    const rawQty = Number(body.quantity || 0);
    if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty <= 0 || rawQty > 1_000_000) {
      return { status: 400, data: { detail: "Quantity must be a positive whole number within bounds." } };
    }
    const qty = Math.trunc(rawQty);

    if (kind === "TRANSFER") {
      if (!destId) return { status: 400, data: { detail: "Choose a destination warehouse." } };
      if (destId === warehouseId) {
        return { status: 400, data: { detail: "Choose a different destination warehouse." } };
      }
    }

    const now = nowIsoSeconds();
    const txId = shortId("TX", 8).toUpperCase();

    return await db.transaction(async (tx) => {
      // Lock balance rows in deterministic order to avoid deadlocks under concurrency
      const lockTargets = kind === "TRANSFER" && destId ? [warehouseId, destId].sort() : [warehouseId];
      const locked = new Map<string, { current_stock: number; reserved_stock: number; damaged_stock: number }>();

      for (const wid of lockTargets) {
        const res = await tx.execute(
          sql`SELECT current_stock, reserved_stock, damaged_stock FROM inventory_balances WHERE product_id = ${productId} AND warehouse_id = ${wid} FOR UPDATE`
        );
        if (res.rows[0]) {
          const r = res.rows[0] as { current_stock: number; reserved_stock: number; damaged_stock: number };
          locked.set(wid, {
            current_stock: Number(r.current_stock),
            reserved_stock: Number(r.reserved_stock),
            damaged_stock: Number(r.damaged_stock),
          });
        }
      }

      const src = locked.get(warehouseId);
      if (!src) {
        return { status: 400, data: { detail: "Inventory record not found." } };
      }

      const avail = src.current_stock - src.reserved_stock - src.damaged_stock;
      if ((kind === "STOCK_OUT" || kind === "TRANSFER") && qty > avail) {
        return { status: 400, data: { detail: "Available stock is lower than the requested quantity." } };
      }

      let updated = src.current_stock;
      if (kind === "STOCK_IN") {
        updated = src.current_stock + qty;
        await tx
          .update(inventoryBalances)
          .set({ currentStock: updated, lastUpdated: now, updatedAt: new Date() })
          .where(sql`${inventoryBalances.productId} = ${productId} AND ${inventoryBalances.warehouseId} = ${warehouseId}`);
      } else if (kind === "STOCK_OUT") {
        updated = src.current_stock - qty;
        await tx
          .update(inventoryBalances)
          .set({ currentStock: updated, lastUpdated: now, updatedAt: new Date() })
          .where(sql`${inventoryBalances.productId} = ${productId} AND ${inventoryBalances.warehouseId} = ${warehouseId}`);
      } else if (destId) {
        const dest = locked.get(destId);
        if (!dest) {
          // Verify destination warehouse exists and create balance row safely if product isn't stocked there yet
          const whCheck = await tx.select().from(warehouses).where(eq(warehouses.warehouseId, destId)).limit(1);
          if (!whCheck.length) {
            return { status: 400, data: { detail: "Destination warehouse does not exist." } };
          }
          updated = src.current_stock - qty;
          await tx
            .update(inventoryBalances)
            .set({ currentStock: updated, lastUpdated: now, updatedAt: new Date() })
            .where(sql`${inventoryBalances.productId} = ${productId} AND ${inventoryBalances.warehouseId} = ${warehouseId}`);
          await tx
            .insert(inventoryBalances)
            .values({
              inventoryId: shortId("INV", 10),
              productId,
              warehouseId: destId,
              currentStock: qty,
              reservedStock: 0,
              damagedStock: 0,
              inTransitStock: 0,
              lastUpdated: now,
            })
            .onConflictDoUpdate({
              target: [inventoryBalances.productId, inventoryBalances.warehouseId],
              set: {
                currentStock: sql`${inventoryBalances.currentStock} + ${qty}`,
                lastUpdated: now,
                updatedAt: new Date(),
              },
            });
        } else {
          updated = src.current_stock - qty;
          await tx
            .update(inventoryBalances)
            .set({ currentStock: updated, lastUpdated: now, updatedAt: new Date() })
            .where(sql`${inventoryBalances.productId} = ${productId} AND ${inventoryBalances.warehouseId} = ${warehouseId}`);
          await tx
            .update(inventoryBalances)
            .set({ currentStock: dest.current_stock + qty, lastUpdated: now, updatedAt: new Date() })
            .where(sql`${inventoryBalances.productId} = ${productId} AND ${inventoryBalances.warehouseId} = ${destId}`);
        }
      }

      const reason = String(body.reason || "Manual").trim().slice(0, 300);
      const reference = body.reference ? String(body.reference).trim().slice(0, 100) : null;

      await tx.insert(inventoryTransactions).values({
        transactionId: txId,
        productId,
        warehouseId,
        toWarehouseId: destId,
        transactionType: kind,
        quantity: qty,
        referenceId: reference,
        performedBy: user.full_name,
        userId: user.user_id,
        timestamp: now,
        reason,
      });

      if (kind === "TRANSFER" && destId) {
        await tx.insert(stockTransfers).values({
          transferId: shortId("TRF", 8).toUpperCase(),
          productId,
          fromWarehouseId: warehouseId,
          toWarehouseId: destId,
          quantity: qty,
          status: "COMPLETED",
          referenceId: reference,
          reason,
          performedBy: user.full_name,
          userId: user.user_id,
          transactionId: txId,
          completedAt: new Date(),
        });
      }

      await tx.insert(auditLogs).values({
        auditId: shortId("AUD", 8),
        userId: user.user_id,
        action: kind,
        entityType: "inventory",
        entityId: productId,
        oldValue: String(src.current_stock),
        newValue: String(updated),
        timestamp: now,
      });

      await recalcWarehousesTx(tx, destId ? [warehouseId, destId] : [warehouseId]);

      return {
        status: 200,
        data: {
          ok: true,
          transaction_id: txId,
          new_stock: updated,
          message: `${kind.replace("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())} recorded.`,
        },
      };
    });
  } catch (err) {
    throw wrapDbError("moveStockDb", err);
  }
}

// ── Procurement & Goods Receipts ─────────────────────────────────────────────
export async function confirmCopilotActionDb(
  action: Record<string, unknown>,
  user: { user_id: string; full_name: string }
) {
  try {
    const actionType = String(action?.type || "");
    const now = nowIsoSeconds();

    if (actionType === "STOCK_IN") {
      const res = await moveStockDb(
        {
          product_id: action.product_id,
          warehouse_id: action.warehouse_id,
          quantity: action.quantity,
          reference: "COPILOT",
          reason: "Confirmed via IntellStock Copilot",
        },
        user,
        "STOCK_IN"
      );
      if (res.status !== 200) return { ok: false, message: (res.data as { detail?: string }).detail || "Stock-in failed." };
      return {
        ok: true,
        message: `Stock-in recorded. Current stock is now ${Number((res.data as { new_stock?: number }).new_stock || 0).toLocaleString("en-IN")} units.`,
      };
    }

    if (actionType === "PURCHASE_REQUEST") {
      const productId = String(action.product_id || "").trim();
      const warehouseId = String(action.warehouse_id || "").trim();
      const supplierId = String(action.supplier_id || "").trim();
      const rawQty = Number(action.quantity);
      if (!productId || !warehouseId || !supplierId || !Number.isInteger(rawQty) || rawQty <= 0 || rawQty > 1_000_000) {
        return { ok: false, message: "Invalid purchase request details." };
      }

      return await db.transaction(async (tx) => {
        const prodRows = await tx.select().from(products).where(eq(products.productId, productId)).limit(1);
        const product = prodRows[0];
        if (!product || product.warehouseId !== warehouseId || product.supplierId !== supplierId) {
          return { ok: false, message: "Supplier and warehouse do not match the selected product." };
        }
        const unitCost = toNum(product.unitCost);
        const total = Math.round(rawQty * unitCost * 100) / 100;
        const stamp = now.replace(/[-:T]/g, "");
        const poId = `PR-${stamp}-${shortId("", 4).slice(1).toUpperCase()}`;

        await tx.insert(purchaseOrders).values({
          poId,
          supplierId: product.supplierId,
          warehouseId: product.warehouseId,
          status: "PENDING",
          orderDate: now.slice(0, 10),
          totalValue: String(total),
          createdBy: user.full_name,
          userId: user.user_id,
          notes: String(action.reason || "Copilot").slice(0, 300),
        });

        await tx.insert(purchaseOrderItems).values({
          poId,
          productId,
          quantity: rawQty,
          unitCost: String(unitCost),
        });

        await tx.insert(auditLogs).values({
          auditId: shortId("AUD", 10),
          userId: user.user_id,
          action: "CREATE_PURCHASE_REQUEST",
          entityType: "purchase_order",
          entityId: poId,
          oldValue: null,
          newValue: poId,
          timestamp: now,
        });

        return { ok: true, message: `Purchase request created: ${poId}`, po_id: poId };
      });
    }

    return { ok: false, message: "Unsupported action type." };
  } catch (err) {
    throw wrapDbError("confirmCopilotActionDb", err);
  }
}

export async function cancelPurchaseOrderDb(poId: string, user: { user_id: string }) {
  try {
    const cleanId = String(poId || "").trim();
    if (!cleanId || cleanId.length > 100) return { ok: false, message: "A valid purchase order is required." };
    const now = nowIsoSeconds();
    return await db.transaction(async (tx) => {
      const poRes = await tx.execute(sql`SELECT po_id, status FROM purchase_orders WHERE po_id = ${cleanId} FOR UPDATE`);
      const order = poRes.rows[0] as { po_id: string; status: string } | undefined;
      if (!order) return { ok: false, message: "Purchase order not found." };
      if (order.status === "RECEIVED") {
        return { ok: false, message: "Received purchase orders cannot be cancelled." };
      }
      if (order.status === "CANCELLED") {
        return { ok: false, message: "Purchase order is already cancelled." };
      }
      await tx
        .update(purchaseOrders)
        .set({ status: "CANCELLED", notes: "Cancelled via IntellStock Copilot.", updatedAt: new Date() })
        .where(eq(purchaseOrders.poId, cleanId));
      await tx.insert(auditLogs).values({
        auditId: shortId("AUD", 10),
        userId: user.user_id,
        action: "CANCEL_PURCHASE_ORDER",
        entityType: "purchase_order",
        entityId: cleanId,
        oldValue: order.status,
        newValue: "CANCELLED",
        timestamp: now,
      });
      return { ok: true, message: `Purchase order ${cleanId} cancelled.`, po_id: cleanId };
    });
  } catch (err) {
    throw wrapDbError("cancelPurchaseOrderDb", err);
  }
}

export async function receivePurchaseOrderDb(poId: string, user: { user_id: string; full_name: string }, notes = "") {
  try {
    const cleanId = String(poId || "").trim();
    if (!cleanId) throw makeError("Purchase order ID is required.");
    const now = nowIsoSeconds();
    const receiptId = shortId("GRN", 8).toUpperCase();

    return await db.transaction(async (tx) => {
      const poRes = await tx.execute(sql`SELECT po_id, warehouse_id, status FROM purchase_orders WHERE po_id = ${cleanId} FOR UPDATE`);
      const order = poRes.rows[0] as { po_id: string; warehouse_id: string; status: string } | undefined;
      if (!order) return null;
      if (order.status === "RECEIVED") throw makeError("Purchase order has already been received.", 409);
      if (order.status === "CANCELLED") throw makeError("Cancelled purchase orders cannot be received.", 409);

      const items = await tx.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.poId, cleanId));

      await tx.insert(goodsReceipts).values({
        receiptId,
        poId: cleanId,
        warehouseId: order.warehouse_id,
        receivedBy: user.full_name,
        userId: user.user_id,
        status: "COMPLETED",
        notes: String(notes || "Goods receipt recorded").slice(0, 300),
        receivedAt: now,
      });

      for (const item of items) {
        if (!Number.isFinite(item.quantity) || item.quantity <= 0) continue;
        await tx
          .insert(inventoryBalances)
          .values({
            inventoryId: shortId("INV", 10),
            productId: item.productId,
            warehouseId: order.warehouse_id,
            currentStock: item.quantity,
            reservedStock: 0,
            damagedStock: 0,
            inTransitStock: 0,
            lastUpdated: now,
          })
          .onConflictDoUpdate({
            target: [inventoryBalances.productId, inventoryBalances.warehouseId],
            set: {
              currentStock: sql`${inventoryBalances.currentStock} + ${item.quantity}`,
              lastUpdated: now,
              updatedAt: new Date(),
            },
          });
        await tx.insert(inventoryTransactions).values({
          transactionId: shortId("TX", 8).toUpperCase(),
          productId: item.productId,
          warehouseId: order.warehouse_id,
          toWarehouseId: null,
          transactionType: "STOCK_IN",
          quantity: item.quantity,
          referenceId: receiptId,
          performedBy: user.full_name,
          userId: user.user_id,
          timestamp: now,
          reason: `Goods receipt for ${cleanId}`,
        });
      }

      await tx
        .update(purchaseOrders)
        .set({ status: "RECEIVED", actualDeliveryDate: now.slice(0, 10), updatedAt: new Date() })
        .where(eq(purchaseOrders.poId, cleanId));

      await recalcWarehousesTx(tx, [order.warehouse_id]);

      await tx.insert(auditLogs).values({
        auditId: shortId("AUD", 10),
        userId: user.user_id,
        action: "GOODS_RECEIPT",
        entityType: "purchase_order",
        entityId: cleanId,
        oldValue: order.status,
        newValue: "RECEIVED",
        timestamp: now,
      });

      return { ok: true, receipt_id: receiptId, po_id: cleanId, message: `Goods receipt ${receiptId} recorded for ${cleanId}.` };
    });
  } catch (err) {
    throw wrapDbError("receivePurchaseOrderDb", err);
  }
}

export async function deletePurchaseOrderDb(poId: string, user: { user_id: string }) {
  try {
    const cleanId = String(poId || "").trim();
    if (!cleanId) return false;
    const now = nowIsoSeconds();
    return await db.transaction(async (tx) => {
      const existingRes = await tx.execute(sql`SELECT po_id, status FROM purchase_orders WHERE po_id = ${cleanId} FOR UPDATE`);
      const existing = existingRes.rows[0] as { po_id: string; status: string } | undefined;
      if (!existing) return false;

      const receiptRows = await tx.select({ cnt: sql<number>`count(*)::int` }).from(goodsReceipts).where(eq(goodsReceipts.poId, cleanId));
      if (Number(receiptRows[0]?.cnt ?? 0) > 0) {
        throw makeError("Cannot delete a purchase order that already has goods receipts recorded.", 409);
      }

      await tx.delete(purchaseOrders).where(eq(purchaseOrders.poId, cleanId));
      await tx.insert(auditLogs).values({
        auditId: shortId("AUD", 10),
        userId: user.user_id,
        action: "DELETE_PURCHASE_ORDER",
        entityType: "purchase_order",
        entityId: cleanId,
        oldValue: existing.status,
        newValue: null,
        timestamp: now,
      });
      return true;
    });
  } catch (err) {
    throw wrapDbError("deletePurchaseOrderDb", err);
  }
}

export async function listGoodsReceiptsDb() {
  try {
    const rows = await db.select().from(goodsReceipts).orderBy(desc(goodsReceipts.createdAt)).limit(100);
    return rows.map((r) => ({
      receipt_id: r.receiptId,
      po_id: r.poId,
      warehouse_id: r.warehouseId,
      received_by: r.receivedBy,
      status: r.status,
      notes: r.notes,
      received_at: r.receivedAt,
    }));
  } catch (err) {
    throw wrapDbError("listGoodsReceiptsDb", err);
  }
}

// ── Safe Non-Destructive CSV Dataset Import ──────────────────────────────────
export async function importDatasetDb(
  csvText: string,
  user: { user_id: string; full_name: string; role: string },
  options: { fileName?: string; importMode?: string } = {}
) {
  const fileName = String(options.fileName || "dataset.csv").trim().slice(0, 120) || "dataset.csv";
  const rawMode = String(options.importMode || "upsert").toLowerCase();
  const importMode = ["upsert", "add_only", "replace_all"].includes(rawMode) ? rawMode : "upsert";
  if (importMode === "replace_all" && user.role !== "ADMIN") {
    throw makeError("Only administrators can perform a full dataset replacement.", 403);
  }

  const validation = validateDataset(csvText);
  const importId = shortId("IMP", 10).toUpperCase();

  if (!validation.valid) {
    try {
      await db.transaction(async (tx) => {
        await tx.insert(datasetImportHistory).values({
          importId,
          fileName,
          importMode,
          status: "FAILED",
          totalRows: validation.total_rows,
          insertedRows: 0,
          updatedRows: 0,
          skippedRows: 0,
          errorCount: validation.error_count,
          importedBy: user.full_name,
          userId: user.user_id,
          summary: validation.summary.slice(0, 4000),
        });
        for (const msg of validation.errors.slice(0, 50)) {
          const rowMatch = String(msg).match(/^Row\s+(\d+):/i);
          await tx.insert(importValidationErrors).values({
            importId,
            rowNumber: rowMatch ? Number(rowMatch[1]) : null,
            columnName: null,
            errorMessage: String(msg).slice(0, 500),
          });
        }
      });
    } catch (logErr) {
      console.error("[IMPORT] Failed to record validation error history:", logErr);
    }
    throw makeError(`Dataset validation failed: ${validation.errors.slice(0, 3).join("; ")}`, 400);
  }

  try {
    const { rows } = parseCsvRows(csvText);
    const timestamp = nowIsoSeconds();
    let insertedRows = 0;
    let updatedRows = 0;
    let skippedRows = 0;

    await db.transaction(async (tx) => {
      if (importMode === "replace_all") {
        // Explicit admin replacement only
        await tx.delete(importValidationErrors);
        await tx.delete(anomalyRecords);
        await tx.delete(aiRecommendations);
        await tx.delete(goodsReceipts);
        await tx.delete(stockTransfers);
        await tx.delete(purchaseOrderItems);
        await tx.delete(purchaseOrders);
        await tx.delete(inventoryTransactions);
        await tx.delete(festivalDemand);
        await tx.delete(demandForecasts);
        await tx.delete(demandPoints);
        await tx.delete(inventoryBalances);
        await tx.delete(products);
        await tx.delete(assets);
        await tx.delete(warehouseZones);
        await tx.delete(warehouses);
        await tx.delete(suppliers);
        await tx.delete(festivals);
      }

      // Preload existing warehouses, suppliers, products to prevent duplicates by name or SKU
      const existingWhs = await tx.select().from(warehouses);
      const existingSups = await tx.select().from(suppliers);
      const existingProds = await tx.select().from(products);

      const whByName = new Map(existingWhs.map((w) => [w.warehouseName.toLowerCase(), w.warehouseId]));
      const whById = new Set(existingWhs.map((w) => w.warehouseId));
      const supByName = new Map(existingSups.map((s) => [s.supplierName.toLowerCase(), s.supplierId]));
      const supById = new Set(existingSups.map((s) => s.supplierId));
      const prodBySku = new Map(existingProds.map((p) => [p.sku.toLowerCase(), p.productId]));

      let expandedTx = 0;

      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx] as Record<string, unknown>;
        const rowNumber = idx + 2;
        const sku = getText(row, "sku");
        const productName = getText(row, "product_name");
        const category = getText(row, "category");
        const warehouseName = getText(row, "warehouse_name");
        const supplierName = getText(row, "supplier_name");

        const existingProdId = prodBySku.get(sku.toLowerCase());
        if (existingProdId && importMode === "add_only") {
          skippedRows++;
          continue;
        }

        const currentStock = Math.trunc(getNumber(row, "current_stock", rowNumber));
        const reservedStock = Math.trunc(getNumber(row, "reserved_stock", rowNumber));
        const damagedStock = Math.trunc(getNumber(row, "damaged_stock", rowNumber));
        const inTransitStock = Math.trunc(getNumber(row, "in_transit_stock", rowNumber));
        const unitCost = getNumber(row, "unit_cost", rowNumber);
        const sellingPrice = getNumber(row, "selling_price", rowNumber);

        // Safely resolve or create Warehouse
        let warehouseId = whByName.get(warehouseName.toLowerCase());
        if (!warehouseId) {
          let candidateWhId = getText(row, "warehouse_id") || makeIdentifier("WH", warehouseName, whById.size + 1);
          if (whById.has(candidateWhId)) {
            candidateWhId = makeIdentifier("WH", `${warehouseName}-${shortId("", 4).slice(1)}`, whById.size + 1);
          }
          const insertedWh = await tx
            .insert(warehouses)
            .values({
              warehouseId: candidateWhId,
              warehouseName,
              location: getText(row, "warehouse_location", "Not specified"),
              totalCapacity: Math.trunc(getNumber(row, "total_capacity", rowNumber, Math.max(currentStock, 1))),
              usedCapacity: Math.trunc(getNumber(row, "used_capacity", rowNumber, currentStock)),
              manager: getText(row, "warehouse_manager", "Unassigned"),
              numberOfZones: Math.trunc(getNumber(row, "number_of_zones", rowNumber, 0)),
              status: getText(row, "warehouse_status", "ACTIVE"),
            })
            .onConflictDoNothing()
            .returning({ warehouseId: warehouses.warehouseId });
          if (insertedWh[0]) {
            warehouseId = insertedWh[0].warehouseId;
          } else {
            const existingWh = await tx
              .select({ warehouseId: warehouses.warehouseId })
              .from(warehouses)
              .where(sql`LOWER(${warehouses.warehouseName}) = LOWER(${warehouseName}) OR ${warehouses.warehouseId} = ${candidateWhId}`)
              .limit(1);
            if (!existingWh[0]) {
              throw makeError(`Row ${rowNumber}: failed to resolve warehouse "${warehouseName}".`, 500);
            }
            warehouseId = existingWh[0].warehouseId;
          }
          whByName.set(warehouseName.toLowerCase(), warehouseId);
          whById.add(warehouseId);
        }

        // Safely resolve or create Supplier
        let supplierId = supByName.get(supplierName.toLowerCase());
        if (!supplierId) {
          let candidateSupId = getText(row, "supplier_id") || makeIdentifier("SUP", supplierName, supById.size + 1);
          if (supById.has(candidateSupId)) {
            candidateSupId = makeIdentifier("SUP", `${supplierName}-${shortId("", 4).slice(1)}`, supById.size + 1);
          }
          const insertedSup = await tx
            .insert(suppliers)
            .values({
              supplierId: candidateSupId,
              supplierName,
              contact: getText(row, "supplier_contact"),
              location: getText(row, "supplier_location"),
              reliabilityScore: Math.trunc(getNumber(row, "reliability_score", rowNumber, 70)),
              qualityScore: Math.trunc(getNumber(row, "quality_score", rowNumber, 70)),
              averageLeadTime: Math.trunc(getNumber(row, "average_lead_time", rowNumber, 7)),
              onTimeDeliveryRate: Math.trunc(getNumber(row, "on_time_delivery_rate", rowNumber, 70)),
              minimumOrderQuantity: Math.trunc(getNumber(row, "supplier_minimum_order_quantity", rowNumber, 1)),
              paymentTerms: getText(row, "payment_terms"),
              unitCostIndex: Math.trunc(getNumber(row, "unit_cost_index", rowNumber, 50)),
              status: getText(row, "supplier_status", "ACTIVE"),
            })
            .onConflictDoNothing()
            .returning({ supplierId: suppliers.supplierId });
          if (insertedSup[0]) {
            supplierId = insertedSup[0].supplierId;
          } else {
            const existingSup = await tx
              .select({ supplierId: suppliers.supplierId })
              .from(suppliers)
              .where(sql`LOWER(${suppliers.supplierName}) = LOWER(${supplierName}) OR ${suppliers.supplierId} = ${candidateSupId}`)
              .limit(1);
            if (!existingSup[0]) {
              throw makeError(`Row ${rowNumber}: failed to resolve supplier "${supplierName}".`, 500);
            }
            supplierId = existingSup[0].supplierId;
          }
          supByName.set(supplierName.toLowerCase(), supplierId);
          supById.add(supplierId);
        }

        const categoryId = await ensureCategoryTx(tx, category);
        const candidateProductId = existingProdId || getText(row, "product_id") || makeIdentifier("P", sku, rowNumber);

        const productUpdateValues = {
          sku,
          productName,
          productDescription: getText(row, "product_description"),
          categoryId,
          category,
          subcategory: getText(row, "subcategory"),
          brand: getText(row, "brand"),
          unit: getText(row, "unit", "unit"),
          unitCost: clampMoney(unitCost),
          sellingPrice: clampMoney(sellingPrice),
          reorderPoint: Math.trunc(getNumber(row, "reorder_point", rowNumber)),
          safetyStock: Math.trunc(getNumber(row, "safety_stock", rowNumber)),
          leadTimeDays: Math.trunc(getNumber(row, "lead_time_days", rowNumber, 7)),
          shelfLifeDays: Math.trunc(getNumber(row, "shelf_life_days", rowNumber)) || null,
          minimumOrderQuantity: Math.trunc(getNumber(row, "minimum_order_quantity", rowNumber, 1)),
          maximumStock: Math.trunc(getNumber(row, "maximum_stock", rowNumber, Math.max(currentStock, 1))),
          supplierId,
          warehouseId,
          status: getText(row, "product_status", "ACTIVE"),
          imageUrl: getText(row, "image_url"),
          updatedAt: new Date(),
        };

        let productId = candidateProductId;
        if (existingProdId) {
          await tx.update(products).set(productUpdateValues).where(eq(products.productId, existingProdId));
          productId = existingProdId;
          updatedRows++;
        } else {
          const upserted = await tx
            .insert(products)
            .values({ productId: candidateProductId, ...productUpdateValues })
            .onConflictDoUpdate({
              target: products.sku,
              set: productUpdateValues,
            })
            .returning({ productId: products.productId });
          productId = upserted[0]?.productId || candidateProductId;
          prodBySku.set(sku.toLowerCase(), productId);
          insertedRows++;
        }

        const lastUpdated = getText(row, "last_updated", timestamp);
        await tx
          .insert(inventoryBalances)
          .values({
            inventoryId: shortId("INV", 10),
            productId,
            warehouseId,
            currentStock,
            reservedStock,
            damagedStock,
            inTransitStock,
            lastUpdated,
          })
          .onConflictDoUpdate({
            target: [inventoryBalances.productId, inventoryBalances.warehouseId],
            set: { currentStock, reservedStock, damagedStock, inTransitStock, lastUpdated, updatedAt: new Date() },
          });

        const defaultValue = clampMoney(currentStock * unitCost);
        const zoneId = getText(row, "zone_id");
        const zoneName = getText(row, "zone_name");
        if (zoneId && zoneName) {
          const zoneVal = getText(row, "zone_inventory_value")
            ? clampMoney(getNumber(row, "zone_inventory_value", rowNumber))
            : defaultValue;
          await tx
            .insert(warehouseZones)
            .values({
              zoneId,
              warehouseId,
              zoneName,
              utilization: Math.trunc(getNumber(row, "zone_utilization", rowNumber, 75)),
              inventoryValue: zoneVal,
              risk: getText(row, "zone_risk", "LOW"),
              topProduct: getText(row, "zone_top_product", productName),
            })
            .onConflictDoUpdate({
              target: warehouseZones.zoneId,
              set: {
                warehouseId,
                zoneName,
                utilization: Math.trunc(getNumber(row, "zone_utilization", rowNumber, 75)),
                inventoryValue: zoneVal,
                risk: getText(row, "zone_risk", "LOW"),
                topProduct: getText(row, "zone_top_product", productName),
                updatedAt: new Date(),
              },
            });
        }

        const trackedId = `TRACK-${productId}`;
        const trackedDate = lastUpdated.slice(0, 10);
        await tx
          .insert(assets)
          .values({
            assetId: trackedId,
            assetName: productName,
            assetType: "Tracked Product",
            warehouseId,
            location: getText(row, "warehouse_location", "Warehouse stock"),
            purchaseDate: trackedDate,
            value: defaultValue,
            status: getText(row, "product_status", "ACTIVE"),
            maintenanceDate: trackedDate,
            nextMaintenanceDate: null,
          })
          .onConflictDoUpdate({
            target: assets.assetId,
            set: { assetName: productName, warehouseId, value: defaultValue, updatedAt: new Date() },
          });

        const assetId = getText(row, "asset_id");
        const assetName = getText(row, "asset_name");
        if (assetId && assetName) {
          await tx
            .insert(assets)
            .values({
              assetId,
              assetName,
              assetType: getText(row, "asset_type", "Equipment"),
              warehouseId,
              location: getText(row, "asset_location", "Zone A"),
              purchaseDate: getText(row, "asset_purchase_date", "2024-01-01"),
              value: String(getNumber(row, "asset_value", rowNumber, 50000)),
              status: getText(row, "asset_status", "ACTIVE"),
              maintenanceDate: getText(row, "asset_maintenance_date", "2026-08-01"),
              nextMaintenanceDate: getText(row, "asset_next_maintenance_date", "2026-11-01"),
            })
            .onConflictDoNothing();
        }

        const txCount = Math.trunc(getNumber(row, "transaction_count", rowNumber, 0));
        expandedTx += txCount;
        if (txCount > 365) throw new Error(`Row ${rowNumber}: transaction_count cannot exceed 365.`);
        if (expandedTx > MAX_EXPANDED_TRANSACTIONS) {
          throw new Error(`Expanded transaction history exceeds ${MAX_EXPANDED_TRANSACTIONS} rows.`);
        }
        if (txCount > 0) {
          const txQty = Math.trunc(getNumber(row, "transaction_quantity", rowNumber, 0));
          const lastTxRaw = getText(row, "last_transaction_date");
          let lastTxMs = Date.now();
          if (lastTxRaw) {
            const parsedMs = Date.parse(lastTxRaw);
            const fallbackIso = Number.isNaN(parsedMs) ? parseIsoDate(lastTxRaw, rowNumber, "last_transaction_date") : "";
            const candidateMs = Number.isNaN(parsedMs) ? (fallbackIso ? Date.parse(fallbackIso) : NaN) : parsedMs;
            lastTxMs = Number.isFinite(candidateMs) ? candidateMs : Date.now();
          }
          const qtyPerTx = Math.max(1, Math.round(txQty / txCount));
          const histBatch = [];
          for (let i = 0; i < txCount; i++) {
            histBatch.push({
              transactionId: `HIST-${productId}-${i + 1}`,
              productId,
              warehouseId,
              toWarehouseId: null,
              transactionType: "STOCK_OUT",
              quantity: qtyPerTx,
              referenceId: "DATASET_HISTORY",
              performedBy: "Dataset import",
              userId: user.user_id,
              timestamp: new Date(lastTxMs - (txCount - 1 - i) * 7 * 86400000).toISOString().slice(0, 19),
              reason: "Historical demand for RFM clustering",
            });
          }
          await tx.insert(inventoryTransactions).values(histBatch).onConflictDoNothing();
        }

        const predicted = Math.trunc(getNumber(row, "predicted_demand", rowNumber));
        await tx
          .insert(demandForecasts)
          .values({
            productId,
            predictedDemand: predicted,
            lowerBound: Math.trunc(getNumber(row, "lower_bound", rowNumber, predicted)),
            upperBound: Math.trunc(getNumber(row, "upper_bound", rowNumber, predicted)),
            confidenceScore: Math.trunc(getNumber(row, "confidence_score", rowNumber, 70)),
            forecastHorizonDays: Math.trunc(getNumber(row, "forecast_horizon_days", rowNumber, 30)),
            model: "Dataset forecast",
          })
          .onConflictDoUpdate({
            target: demandForecasts.productId,
            set: {
              predictedDemand: predicted,
              lowerBound: Math.trunc(getNumber(row, "lower_bound", rowNumber, predicted)),
              upperBound: Math.trunc(getNumber(row, "upper_bound", rowNumber, predicted)),
              confidenceScore: Math.trunc(getNumber(row, "confidence_score", rowNumber, 70)),
              forecastHorizonDays: Math.trunc(getNumber(row, "forecast_horizon_days", rowNumber, 30)),
              updatedAt: new Date(),
            },
          });

        const festName = getText(row, "festival_name");
        const festId = getText(row, "festival_id") || (festName ? makeIdentifier("F", festName, rowNumber) : "");
        const startRaw = getText(row, "start_date") || getText(row, "festival_start_date") || getText(row, "festival_date");
        const endRaw = getText(row, "end_date") || getText(row, "festival_end_date") || startRaw;
        const startDate = startRaw ? parseIsoDate(startRaw, rowNumber, "start_date") : "";
        const endDate = endRaw ? parseIsoDate(endRaw, rowNumber, "end_date") : startDate;
        const festRegion = getText(row, "region") || getText(row, "festival_region", "Pan-India");
        const festCat = getText(row, "festival_category") || category;
        const histMult = getNumber(row, "historical_demand_multiplier", rowNumber, 1.6);
        const expMult = getNumber(row, "expected_demand_multiplier", rowNumber, 1.35);
        let festImportance = getText(row, "festival_importance", "HIGH").toUpperCase();
        if (!["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(festImportance)) festImportance = "HIGH";

        if (festId && startDate) {
          await tx
            .insert(festivals)
            .values({
              festivalId: festId,
              festivalName: festName || festId,
              startDate,
              endDate,
              region: festRegion,
              category: festCat,
              historicalDemandMultiplier: String(histMult),
              expectedDemandMultiplier: String(expMult),
              festivalImportance: festImportance,
            })
            .onConflictDoUpdate({
              target: festivals.festivalId,
              set: {
                festivalName: festName || festId,
                startDate,
                endDate,
                expectedDemandMultiplier: String(expMult),
                festivalImportance: festImportance,
                updatedAt: new Date(),
              },
            });

          const normalDem = Math.trunc(getNumber(row, "normal_demand", rowNumber, predicted));
          const festDem = Math.trunc(getNumber(row, "festival_demand", rowNumber, Math.round(normalDem * expMult)));
          const demMult = getNumber(row, "festival_demand_multiplier", rowNumber, Math.round((festDem / Math.max(1, normalDem)) * 100) / 100);

          await tx
            .insert(festivalDemand)
            .values({
              festivalId: festId,
              productId,
              year: 2026,
              normalDemand: normalDem,
              festivalDemandQty: festDem,
              demandMultiplier: String(demMult),
            })
            .onConflictDoUpdate({
              target: [festivalDemand.festivalId, festivalDemand.productId, festivalDemand.year],
              set: { normalDemand: normalDem, festivalDemandQty: festDem, demandMultiplier: String(demMult), updatedAt: new Date() },
            });
        }
      }

      await recalcWarehousesTx(tx);

      // Rebuild observed demand points from persistent transaction history
      const dailyRes = await tx.execute(sql`
        SELECT SUBSTRING(timestamp, 1, 10) AS day, SUM(ABS(quantity))::int AS total
        FROM inventory_transactions
        WHERE transaction_type = 'STOCK_OUT' AND LENGTH(timestamp) >= 10
        GROUP BY day
        ORDER BY day ASC
      `);
      await tx.delete(demandPoints);
      const dayRows = (dailyRes.rows as Array<{ day: string; total: number }>).filter((d) =>
        Number.isFinite(Number(d.total))
      );
      if (dayRows.length > 0) {
        await tx.insert(demandPoints).values(
          dayRows.map((d, idx) => ({
            dayOffset: idx - dayRows.length + 1,
            historical: Math.trunc(Number(d.total)),
            forecast: null,
            lowerBound: null,
            upperBound: null,
          }))
        );
      }

      await tx
        .insert(appSettings)
        .values({ key: "dataset_imported_at", value: timestamp })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: timestamp, updatedAt: new Date() } });

      await tx.insert(datasetImportHistory).values({
        importId,
        fileName,
        importMode,
        status: "SUCCESS",
        totalRows: rows.length,
        insertedRows,
        updatedRows,
        skippedRows,
        errorCount: 0,
        importedBy: user.full_name,
        userId: user.user_id,
        summary: `Mode: ${importMode} · Inserted ${insertedRows}, updated ${updatedRows}, skipped ${skippedRows}.`,
      });

      await tx.insert(auditLogs).values({
        auditId: shortId("AUD", 8),
        userId: user.user_id,
        action: "IMPORT_DATASET",
        entityType: "dataset",
        entityId: importId,
        oldValue: importMode,
        newValue: `inserted=${insertedRows}, updated=${updatedRows}, skipped=${skippedRows}`,
        timestamp,
      });
    });

    // Persist fresh AI anomaly & recommendation records derived from the committed workspace
    const snapshot = await loadWorkspaceSnapshotInternal();
    await persistIntelligenceSnapshots(snapshot).catch((err) => {
      console.error("[INTEL SNAPSHOT] Failed to persist intelligence snapshots:", err);
    });

    return {
      loaded: true,
      import_id: importId,
      import_mode: importMode,
      imported_at: timestamp,
      inserted_rows: insertedRows,
      updated_rows: updatedRows,
      skipped_rows: skippedRows,
      products: snapshot.products.size,
      warehouses: snapshot.warehouses.size,
      suppliers: snapshot.suppliers.size,
      festivals: snapshot.festivals.size,
      zones: snapshot.warehouse_zones.size,
      validation_report: validation,
    };
  } catch (err) {
    throw wrapDbError("importDatasetDb", err);
  }
}

export async function persistIntelligenceSnapshots(store: Awaited<ReturnType<typeof loadWorkspaceSnapshot>>) {
  const anomalies = detectAnomalies(store);
  const recs = recommendationCenter(store);

  await db.transaction(async (tx) => {
    await tx.delete(anomalyRecords);
    for (const a of anomalies) {
      const txMatch = store.inventory_transactions.find((t) => t.transaction_id === a.transaction_id);
      if (!txMatch || !store.products.has(txMatch.product_id) || !store.warehouses.has(txMatch.warehouse_id)) continue;
      const observed = Number(a.observed);
      const expected = Number(a.expected);
      const score = Number(a.score);
      if (!Number.isFinite(observed) || !Number.isFinite(expected) || !Number.isFinite(score)) continue;
      await tx.insert(anomalyRecords).values({
        anomalyId: shortId("ANM", 10).toUpperCase(),
        transactionId: txMatch.transaction_id,
        productId: txMatch.product_id,
        warehouseId: txMatch.warehouse_id,
        observed: Math.trunc(observed),
        expected: Math.trunc(expected),
        score: Math.trunc(score),
        reason: String(a.reason || "").slice(0, 500),
        status: "OPEN",
      });
    }

    await tx.delete(aiRecommendations);
    for (const r of recs.reorders || []) {
      if (!store.products.has(r.product_id)) continue;
      const qty = Number(r.quantity);
      const confidence = Number(r.confidence);
      await tx.insert(aiRecommendations).values({
        recommendationId: shortId("REC", 10).toUpperCase(),
        recType: "REORDER",
        productId: r.product_id,
        recommendedQty: Number.isFinite(qty) ? Math.max(0, Math.trunc(qty)) : 0,
        riskLevel: String(r.risk || "HIGH"),
        confidenceScore: Number.isFinite(confidence) ? Math.max(0, Math.min(100, Math.trunc(confidence))) : 70,
        reason: String(r.reason || "").slice(0, 500),
        status: "ACTIVE",
      });
    }
    for (const rt of recs.routes || []) {
      if (
        !store.products.has(rt.product_id) ||
        !store.warehouses.has(rt.from_warehouse_id) ||
        !store.warehouses.has(rt.to_warehouse_id)
      ) {
        continue;
      }
      const qty = Number(rt.quantity);
      await tx.insert(aiRecommendations).values({
        recommendationId: shortId("REC", 10).toUpperCase(),
        recType: "TRANSFER",
        productId: rt.product_id,
        fromWarehouseId: rt.from_warehouse_id,
        toWarehouseId: rt.to_warehouse_id,
        recommendedQty: Number.isFinite(qty) ? Math.max(0, Math.trunc(qty)) : 0,
        riskLevel: "MEDIUM",
        confidenceScore: 80,
        reason: String(rt.reason || "").slice(0, 500),
        status: "ACTIVE",
      });
    }
  });
}

export async function listImportHistoryDb() {
  try {
    const history = await db.select().from(datasetImportHistory).orderBy(desc(datasetImportHistory.createdAt)).limit(20);
    if (!history.length) return [];
    const ids = history.map((h) => h.importId);
    const errs = await db.select().from(importValidationErrors).where(inArray(importValidationErrors.importId, ids));
    const errsByImport = new Map<string, Array<{ row_number: number | null; column_name: string | null; error_message: string }>>();
    for (const e of errs) {
      if (!errsByImport.has(e.importId)) errsByImport.set(e.importId, []);
      errsByImport.get(e.importId)!.push({
        row_number: e.rowNumber,
        column_name: e.columnName,
        error_message: e.errorMessage,
      });
    }
    return history.map((h) => ({
      import_id: h.importId,
      file_name: h.fileName,
      import_mode: h.importMode,
      status: h.status,
      total_rows: h.totalRows,
      inserted_rows: h.insertedRows,
      updated_rows: h.updatedRows,
      skipped_rows: h.skippedRows,
      error_count: h.errorCount,
      imported_by: h.importedBy,
      summary: h.summary,
      created_at: h.createdAt.toISOString().slice(0, 19),
      errors: errsByImport.get(h.importId) || [],
    }));
  } catch (err) {
    throw wrapDbError("listImportHistoryDb", err);
  }
}

export async function resetWorkspaceDb(user: { user_id: string }) {
  try {
    const now = nowIsoSeconds();
    await db.transaction(async (tx) => {
      await tx.delete(anomalyRecords);
      await tx.delete(aiRecommendations);
      await tx.delete(goodsReceipts);
      await tx.delete(stockTransfers);
      await tx.delete(purchaseOrderItems);
      await tx.delete(purchaseOrders);
      await tx.delete(inventoryTransactions);
      await tx.delete(festivalDemand);
      await tx.delete(demandForecasts);
      await tx.delete(demandPoints);
      await tx.delete(inventoryBalances);
      await tx.delete(products);
      await tx.delete(assets);
      await tx.delete(warehouseZones);
      await tx.delete(warehouses);
      await tx.delete(suppliers);
      await tx.delete(festivals);
      await tx.delete(appSettings).where(eq(appSettings.key, "dataset_imported_at"));
      await tx.insert(auditLogs).values({
        auditId: shortId("AUD", 10),
        userId: user.user_id,
        action: "RESET_WORKSPACE",
        entityType: "dataset",
        entityId: "all",
        oldValue: null,
        newValue: "cleared",
        timestamp: now,
      });
    });
  } catch (err) {
    throw wrapDbError("resetWorkspaceDb", err);
  }
}

export async function updateSupplierDb(supplierId: string, body: Record<string, unknown>, user: { user_id: string }) {
  try {
    const cleanId = String(supplierId || "").trim();
    if (!cleanId) return null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw makeError("A valid supplier object is required.");
    }
    const name = String(body.supplier_name || "").trim();
    if (!name) throw makeError("Supplier name is required.");
    if (name.length > 200) throw makeError("Supplier name must be 200 characters or fewer.");
    const reliabilityScore = toBoundedInt(body.reliability_score, 70, 0, 100, "Reliability score");
    const qualityScore = toBoundedInt(body.quality_score, 70, 0, 100, "Quality score");
    const averageLeadTime = toBoundedInt(body.average_lead_time, 7, 1, 365, "Average lead time");
    const onTimeDeliveryRate = toBoundedInt(body.on_time_delivery_rate, 70, 0, 100, "On-time delivery rate");
    const now = nowIsoSeconds();
    const updated = await db
      .update(suppliers)
      .set({
        supplierName: name,
        contact: String(body.contact ?? "").trim().slice(0, 200),
        location: String(body.location ?? "").trim().slice(0, 200),
        reliabilityScore,
        qualityScore,
        averageLeadTime,
        onTimeDeliveryRate,
        paymentTerms: String(body.payment_terms ?? "").trim().slice(0, 120),
        status: String(body.status ?? "ACTIVE").trim().toUpperCase().slice(0, 40) || "ACTIVE",
        updatedAt: new Date(),
      })
      .where(eq(suppliers.supplierId, cleanId))
      .returning();

    if (!updated.length) return null;
    await db.insert(auditLogs).values({
      auditId: shortId("AUD", 10),
      userId: user.user_id,
      action: "UPDATE_SUPPLIER",
      entityType: "supplier",
      entityId: supplierId,
      oldValue: null,
      newValue: name,
      timestamp: now,
    });
    return {
      supplier_id: updated[0].supplierId,
      supplier_name: updated[0].supplierName,
      contact: updated[0].contact,
      location: updated[0].location,
      reliability_score: updated[0].reliabilityScore,
      quality_score: updated[0].qualityScore,
      average_lead_time: updated[0].averageLeadTime,
      on_time_delivery_rate: updated[0].onTimeDeliveryRate,
      payment_terms: updated[0].paymentTerms,
      status: updated[0].status,
    };
  } catch (err) {
    throw wrapDbError("updateSupplierDb", err);
  }
}

export async function listAuditLogsDb(limit = 200) {
  try {
    const rows = await db
      .select({
        audit: auditLogs,
        fullName: users.fullName,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.userId, users.userId))
      .orderBy(desc(auditLogs.timestamp))
      .limit(Math.min(500, Math.max(1, limit)));

    return rows.map((r) => ({
      audit_id: r.audit.auditId,
      user_id: r.audit.userId,
      full_name: r.fullName || null,
      action: r.audit.action,
      entity_type: r.audit.entityType,
      entity_id: r.audit.entityId,
      old_value: r.audit.oldValue,
      new_value: r.audit.newValue,
      timestamp: r.audit.timestamp,
    }));
  } catch (err) {
    throw wrapDbError("listAuditLogsDb", err);
  }
}

export async function getProductHistoryDb(productId: string) {
  try {
    const rows = await db
      .select({
        tx: inventoryTransactions,
        warehouseName: warehouses.warehouseName,
      })
      .from(inventoryTransactions)
      .leftJoin(warehouses, eq(inventoryTransactions.warehouseId, warehouses.warehouseId))
      .where(eq(inventoryTransactions.productId, productId))
      .orderBy(desc(inventoryTransactions.timestamp))
      .limit(200);

    return rows.map((r) => ({
      transaction_id: r.tx.transactionId,
      product_id: r.tx.productId,
      warehouse_id: r.tx.warehouseId,
      warehouse_name: r.warehouseName || r.tx.warehouseId,
      to_warehouse_id: r.tx.toWarehouseId,
      transaction_type: r.tx.transactionType,
      quantity: r.tx.quantity,
      reference_id: r.tx.referenceId,
      performed_by: r.tx.performedBy,
      timestamp: r.tx.timestamp,
      reason: r.tx.reason,
    }));
  } catch (err) {
    throw wrapDbError("getProductHistoryDb", err);
  }
}
