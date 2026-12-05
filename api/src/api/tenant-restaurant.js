import { randomUUID } from "node:crypto";
import { dakinisSqlOrderCreatedAtDesc, dakinisSqlTimestampNow } from "../db/dialect.js";
import { dakinisQueryOne, dakinisQueryAll, dakinisRun, dakinisWithTransaction } from "../db/query.js";
import { dakinisAuditLog } from "../lib/audit-log.js";
import { dakinisIsMissingRelation } from "../modules/hospitality/sql-errors.js";
import { dakinisEnsureAllRestaurantProfilesAsync } from "../db/restaurant-kitchen-seed.js";
import { dakinisEnsureRestaurantProfileAsync } from "../db/restaurant-kitchen-async.js";
import {
  DAKINIS_RESTAURANT_ALLERGEN_CATALOG,
  DAKINIS_RESTAURANT_EXTRA_ALLERGENS,
  dakinisAllergensForPublicDisplay,
  dakinisMergeAllergenChecklist,
  dakinisSerializeAllergenProfile,
  dakinisSplitPublicAllergenDisplay
} from "@dakinis/shared/catalog/restaurant-allergens.js";
import {
  DAKINIS_HOSPITALITY_EVENTS,
  dakinisHospitalityEmit,
  dakinisHospitalityEmitAsync
} from "../modules/hospitality/events.js";
import {
  DAKINIS_DUMPLING_DEFAULT_RECIPES,
  DAKINIS_DUMPLING_HOUSE_SLUG,
  DAKINIS_DUMPLING_STOCK_ITEMS,
  DAKINIS_FERMINA_DEFAULT_RECIPES,
  DAKINIS_FERMINA_DISH_ALLERGEN_ROWS,
  DAKINIS_FERMINA_DEMO_PURCHASE,
  DAKINIS_FERMINA_DEMO_PRODUCTION,
  DAKINIS_FERMINA_HOUSE_SLUG,
  DAKINIS_FERMINA_STOCK_ITEMS,
  DAKINIS_RESTAURANT_DEFAULT_ITEMS,
  DAKINIS_RESTAURANT_DEFAULT_RECIPES,
  DAKINIS_DAY_STOCK_LIMIT,
  DAKINIS_MOVEMENT_HINT_LIMIT,
  DAKINIS_REORDER_WINDOW_DAYS,
  dakinisCashDateKey,
  dakinisFetchTruncated,
  dakinisPutStockUnitCost,
  dakinisReorderFromMovements,
  dakinisStockMoveReason,
  dakinisWasteFromMovements,
  dakinisRestaurantMaxBatchesPerRecipe,
  dakinisRestaurantPlanConsumption,
  dakinisProductionActuals,
  dakinisRestaurantPlanOutputs,
  dakinisRestaurantValidatePlan,
  dakinisStockUnitCostNumber,
  dakinisInventoryIntegrity,
  dakinisMenuMetaRecipeSlug,
  dakinisStockUnitCostsFromConfig,
  dakinisPlanStockReceipt,
  dakinisReceiptReference,
  dakinisParseReceiptReference,
  dakinisCostChangeSource,
  dakinisCostChangeReason,
  dakinisCostChangeReference,
  dakinisParseCostChangeReference,
  dakinisShouldAutoSeedKitchenStock,
  dakinisLooksLikeOrphanedZeroDefaultKitchenSeed,
  dakinisLooksLikeOrphanedDefaultKitchenRecipes
} from "@dakinis/shared/catalog/restaurant-kitchen.js";
import {
  dakinisNormalizeStockScanCode,
  dakinisResolveStockItemSlug,
  dakinisSlugFromBarcode,
  dakinisSlugFromName
} from "@dakinis/shared/catalog/stock-barcodes.js";
import {
  DAKINIS_DEFAULT_STOCK_LOCATIONS,
  dakinisDaysUntilExpiry,
  dakinisExpirySeverity
} from "@dakinis/shared/catalog/inventory-lots.js";
import { dakinisIsHospitalityBusiness } from "@dakinis/shared/catalog/hospitality.js";
import { dakinisJsonError, dakinisJsonSuccess } from "./responses.js";
import { dakinisRequireTenantJwt, dakinisRequireTenantJwtAdmin } from "./tenant-supply.js";
import { dakinisFloorGet } from "../modules/hospitality/FloorService.js";
import {
  dakinisHandleRestaurantFloorGet,
  dakinisHandleRestaurantFloorPatch,
  dakinisHospitalityOnly
} from "../modules/hospitality/http.js";

export { dakinisHandleRestaurantFloorGet, dakinisHandleRestaurantFloorPatch, dakinisHospitalityOnly };

function dakinisParseJson(rawBody) {
  try {
    return JSON.parse(rawBody || "{}");
  } catch {
    return null;
  }
}

function dakinisRestaurantOnly(business) {
  return dakinisHospitalityOnly(business);
}

function dakinisMeta(req) {
  const b = req.dakinisBusiness;
  return { businessId: b.id, businessSlug: b.slug };
}

function dakinisNewId(prefix) {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function dakinisRowStockItem(r, barcode, unitCost) {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    unit: r.unit,
    quantity: r.quantity,
    minQuantity: r.min_quantity,
    barcode: barcode || undefined,
    unitCost: unitCost == null ? undefined : unitCost,
    updatedAt: r.updated_at
  };
}

async function dakinisLoadBusinessConfig(businessId) {
  const biz = await dakinisQueryOne(`SELECT config_json FROM business WHERE id = ?`, [businessId]);
  try {
    return JSON.parse(biz?.config_json || "{}");
  } catch {
    return {};
  }
}

async function dakinisSaveBusinessConfig(businessId, config) {
  await dakinisRun(`UPDATE business SET config_json = ? WHERE id = ?`, [JSON.stringify(config), businessId]);
}

/** Solo claves slug seguras (evita prototype / remote property injection). */
const DAKINIS_SAFE_STOCK_SLUG_RE = /^[a-z0-9-]{1,64}$/;

function dakinisIsSafeStockSlug(slug) {
  const key = String(slug || "");
  return DAKINIS_SAFE_STOCK_SLUG_RE.test(key) && !["__proto__", "constructor", "prototype"].includes(key);
}

function dakinisStockBarcodesFromConfig(config) {
  const map = config?.stockBarcodes;
  if (!map || typeof map !== "object" || Array.isArray(map)) return Object.create(null);
  // Map + allowlist: evita remote property injection al copiar claves de config.
  const next = new Map();
  for (const key of Object.keys(map)) {
    if (!dakinisIsSafeStockSlug(key)) continue;
    const val = map[key];
    if (typeof val === "string" && val.trim()) next.set(key, val.trim());
  }
  return Object.assign(Object.create(null), Object.fromEntries(next));
}

function dakinisPutStockBarcode(barcodes, slug, barcode) {
  if (!dakinisIsSafeStockSlug(slug)) return barcodes;
  const value = String(barcode || "").trim();
  if (!value) return barcodes;
  // Map evita asignar propiedades dinámicas sobre un Object heredado.
  const next = new Map(Object.entries(barcodes || {}));
  next.set(slug, value);
  return Object.assign(Object.create(null), Object.fromEntries(next));
}

async function dakinisMaybeCreateLotOnReceive(businessId, { productName, productBarcode, expiryDate, quantity }) {
  const expiry = String(expiryDate || "").trim();
  if (!expiry) return null;

  const config = await dakinisLoadBusinessConfig(businessId);
  const inv = config.inventory && typeof config.inventory === "object" ? config.inventory : {};
  const locations =
    Array.isArray(inv.locations) && inv.locations.length
      ? inv.locations
      : DAKINIS_DEFAULT_STOCK_LOCATIONS.map((loc, i) => ({
          id: `loc_${loc.slug}`,
          slug: loc.slug,
          name: loc.name,
          kind: loc.kind,
          sortOrder: loc.sortOrder ?? i + 1
        }));
  const lots = Array.isArray(inv.lots) ? [...inv.lots] : [];
  const loc = locations[0];
  const year = new Date().getFullYear();
  const seq = String(Math.floor(Math.random() * 999999)).padStart(6, "0");
  const lot = {
    id: dakinisNewId("lot"),
    labelCode: `LOT-${year}-${seq}`,
    productName: String(productName || "Producto").trim() || "Producto",
    productBarcode: String(productBarcode || "").trim(),
    supplierLot: "",
    supplier: "",
    expiryDate: expiry,
    quantityRemaining: Number(quantity) > 0 ? Number(quantity) : 1,
    locationId: loc?.id || null,
    locationName: loc?.name || "Almacén"
  };
  const daysUntilExpiry = dakinisDaysUntilExpiry(lot.expiryDate);
  const enriched = {
    ...lot,
    daysUntilExpiry,
    expirySeverity: dakinisExpirySeverity(lot.expiryDate)
  };
  await dakinisSaveBusinessConfig(businessId, {
    ...config,
    inventory: { ...inv, locations, lots: [enriched, ...lots] }
  });
  return enriched;
}

function dakinisRowRecipe(r) {
  let lines = [];
  try {
    lines = JSON.parse(r.lines_json || "[]");
  } catch {
    lines = [];
  }
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    outputLabel: r.output_label,
    outputQuantity: r.output_quantity,
    outputUnit: r.output_unit,
    lines,
    createdAt: r.created_at
  };
}

async function dakinisStockMapBySlug(businessId) {
  const rows = await dakinisQueryAll(`SELECT slug, quantity FROM tenant_stock_items WHERE business_id = ?`, [
    businessId
  ]);
  const map = {};
  for (const r of rows) map[r.slug] = r.quantity;
  return map;
}

async function dakinisListRecipes(businessId) {
  const rows = await dakinisQueryAll(
    `SELECT id, slug, name, output_label, output_quantity, output_unit, lines_json, created_at
       FROM tenant_recipes WHERE business_id = ? ORDER BY name`,
    [businessId]
  );
  return rows.map(dakinisRowRecipe);
}

/** Publica stock.low a Hub por cada ítem bajo mínimo (eventId diario → idempotente). Cierra I-4/I-11. */
export async function dakinisSyncLowStockToHub(businessId) {
  const day = new Date().toISOString().slice(0, 10);
  const rows = await dakinisQueryAll(
    `SELECT id, slug, name, quantity, min_quantity FROM tenant_stock_items
     WHERE business_id = ? AND quantity <= min_quantity`,
    [businessId]
  );
  for (const row of rows) {
    dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.StockReduced, {
      businessId,
      stockId: row.id,
      slug: row.slug,
      name: row.name,
      quantity: Number(row.quantity),
      minQuantity: Number(row.min_quantity),
      lowStock: true,
      force: true,
      eventId: `StockLowSync:${businessId}:${row.id}:${day}`
    });
  }
  // DEV-006C / I-7: live COUNT + severity split for Hub Atención.
  // critical = qty≤0 · warning = 0<qty≤min · count = critical+warning (Inventario KPI).
  let criticalCount = 0;
  let warningCount = 0;
  for (const row of rows) {
    const qty = Number(row.quantity);
    if (Number.isFinite(qty) && qty <= 0) criticalCount += 1;
    else warningCount += 1;
  }
  // eventId includes split so a same-day severity change is not swallowed by outbox idempotency.
  // Await Hub bridge so dashboard/inventario sync finishes under the request actor token.
  const hub = await dakinisHospitalityEmitAsync(DAKINIS_HOSPITALITY_EVENTS.StockSummary, {
    businessId,
    count: rows.length,
    criticalCount,
    warningCount,
    at: new Date().toISOString(),
    eventId: `StockSummary:${businessId}:${day}:${rows.length}:${criticalCount}:${warningCount}`
  });
  return { count: rows.length, hub };
}

/** Exported for InventoryService sale-deduct (OrderPaid). */
export async function dakinisAdjustStock(businessId, itemId, delta, reason, referenceId) {
  await dakinisRun(
    `UPDATE tenant_stock_items SET quantity = quantity + ?, updated_at = ${dakinisSqlTimestampNow()} WHERE id = ? AND business_id = ?`,
    [delta, itemId, businessId]
  );
  await dakinisRun(
    `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [dakinisNewId("sm"), businessId, itemId, delta, reason, referenceId ?? null]
  );
  try {
    const row = await dakinisQueryOne(
      `SELECT id, slug, name, quantity, min_quantity FROM tenant_stock_items WHERE id = ? AND business_id = ?`,
      [itemId, businessId]
    );
    if (row) {
      dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.StockReduced, {
        businessId,
        stockId: row.id,
        slug: row.slug,
        name: row.name,
        quantity: Number(row.quantity),
        minQuantity: Number(row.min_quantity),
        delta,
        reason,
        referenceId: referenceId ?? null,
        // B3: stable id so outbox + consumers do not double-apply on retry
        eventId: referenceId
          ? `StockReduced:${referenceId}:${row.id}`
          : `StockReduced:${row.id}:${delta}:${Date.now()}`,
        lowStock: Number(row.quantity) <= Number(row.min_quantity)
      });
    }
    // Sincroniza el resto de mínimos (stock ya en 0 no dispara eventos hasta un movimiento).
    await dakinisSyncLowStockToHub(businessId);
  } catch (err) {
    console.warn("[restaurant:stock] hub stock event:", err instanceof Error ? err.message : err);
  }
}

async function dakinisPruneOrphanedZeroDefaultKitchenSeedAsync(businessId) {
  const items = await dakinisQueryAll(
    `SELECT slug, quantity FROM tenant_stock_items WHERE business_id = ?`,
    [businessId]
  );
  if (!dakinisLooksLikeOrphanedZeroDefaultKitchenSeed(items)) return false;

  await dakinisRun(`DELETE FROM tenant_stock_items WHERE business_id = ?`, [businessId]);

  const recipes = await dakinisQueryAll(`SELECT slug FROM tenant_recipes WHERE business_id = ?`, [businessId]);
  if (dakinisLooksLikeOrphanedDefaultKitchenRecipes(recipes)) {
    await dakinisRun(`DELETE FROM tenant_recipes WHERE business_id = ?`, [businessId]);
  }
  return true;
}

/** Seed Manu recipes without stock so cocina/sale-deduct work; never inserts qty=0 items. */
async function dakinisEnsureDefaultRecipesOnlyAsync(businessId) {
  const recipeRows = await dakinisQueryAll(`SELECT slug FROM tenant_recipes WHERE business_id = ?`, [
    businessId
  ]);
  if (recipeRows.length > 0) return false;

  for (const recipe of DAKINIS_RESTAURANT_DEFAULT_RECIPES) {
    await dakinisRun(
      `INSERT INTO tenant_recipes (id, business_id, slug, name, output_label, output_quantity, output_unit, lines_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        dakinisNewId("rcp"),
        businessId,
        recipe.slug,
        recipe.name,
        recipe.outputLabel,
        recipe.outputQuantity,
        recipe.outputUnit,
        JSON.stringify(recipe.lines)
      ]
    );
  }
  return true;
}

async function dakinisEnsureRestaurantKitchenSeedAsync(businessId) {
  await dakinisEnsureRestaurantProfileAsync(businessId);

  const biz = await dakinisQueryOne(`SELECT slug FROM business WHERE id = ?`, [businessId]);
  // Real customers: no qty=0 stock (avoids I-7), but recipes-only so BOM/sale-deduct can map.
  // Also prune untouched qty=0 Manu seed left by the pre-#45 auto-seed.
  if (!dakinisShouldAutoSeedKitchenStock(biz?.slug)) {
    await dakinisPruneOrphanedZeroDefaultKitchenSeedAsync(businessId);
    await dakinisEnsureDefaultRecipesOnlyAsync(businessId);
    return;
  }

  const isDumpling = biz?.slug === DAKINIS_DUMPLING_HOUSE_SLUG;
  const isFermina = biz?.slug === DAKINIS_FERMINA_HOUSE_SLUG;
  const defaultItems = isFermina
    ? DAKINIS_FERMINA_STOCK_ITEMS
    : isDumpling
      ? DAKINIS_DUMPLING_STOCK_ITEMS
      : DAKINIS_RESTAURANT_DEFAULT_ITEMS;
  const defaultRecipes = isFermina
    ? DAKINIS_FERMINA_DEFAULT_RECIPES
    : isDumpling
      ? DAKINIS_DUMPLING_DEFAULT_RECIPES
      : DAKINIS_RESTAURANT_DEFAULT_RECIPES;

  const countRow = await dakinisQueryOne(`SELECT COUNT(*) AS c FROM tenant_stock_items WHERE business_id = ?`, [
    businessId
  ]);
  if (Number(countRow?.c) === 0) {
    for (const item of defaultItems) {
      const id = dakinisNewId("stk");
      await dakinisRun(
        `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
        [id, businessId, item.slug, item.name, item.unit, item.minQuantity]
      );
    }
  }

  const recipeRows = await dakinisQueryAll(`SELECT slug FROM tenant_recipes WHERE business_id = ?`, [businessId]);
  const recipeSlugs = recipeRows.map((r) => r.slug);
  const hasManuRecipes = recipeSlugs.some((s) => s === "pizza-prepizza" || s === "empanadas-docena");
  const needsRecipes =
    recipeSlugs.length === 0 || ((isDumpling || isFermina) && hasManuRecipes);

  if (needsRecipes) {
    if (recipeSlugs.length > 0) {
      await dakinisRun(`DELETE FROM tenant_recipes WHERE business_id = ?`, [businessId]);
    }
    for (const recipe of defaultRecipes) {
      await dakinisRun(
        `INSERT INTO tenant_recipes (id, business_id, slug, name, output_label, output_quantity, output_unit, lines_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          dakinisNewId("rcp"),
          businessId,
          recipe.slug,
          recipe.name,
          recipe.outputLabel,
          recipe.outputQuantity,
          recipe.outputUnit,
          JSON.stringify(recipe.lines)
        ]
      );
    }
  }
}

async function dakinisAttachReorderHints(businessId, items) {
  if (!items.length) return false;
  let rows = [];
  try {
    rows = await dakinisQueryAll(
      `SELECT stock_item_id, delta, reason, created_at
         FROM tenant_stock_movements
        WHERE business_id = ? AND reason IN ('venta', 'merma') AND delta < 0
        ORDER BY created_at DESC
        LIMIT ?`,
      [businessId, DAKINIS_MOVEMENT_HINT_LIMIT]
    );
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
    return false;
  }
  const mapped = rows.map((row) => ({
    stockItemId: row.stock_item_id,
    delta: row.delta,
    reason: row.reason,
    createdAt: row.created_at
  }));
  const hints = dakinisReorderFromMovements(items, mapped);
  const waste = dakinisWasteFromMovements(items, mapped);
  for (const item of items) {
    if (hints[item.id]) item.reorder = hints[item.id];
    if (waste[item.id]) item.waste = waste[item.id];
  }
  const since = Date.now() - DAKINIS_REORDER_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  return dakinisFetchTruncated(mapped, since, DAKINIS_MOVEMENT_HINT_LIMIT);
}

export async function dakinisLoadInventoryIntegrity(businessId, items, recipes, unitCosts) {
  let menuRows = [];
  let countRows = [];
  try {
    menuRows = await dakinisQueryAll(
      `SELECT id, name, meta_json FROM tenant_menu_items WHERE business_id = ?`,
      [businessId]
    );
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
  }
  try {
    countRows = await dakinisQueryAll(
      `SELECT stock_item_id, COUNT(*) AS n
         FROM tenant_stock_movements
        WHERE business_id = ? AND reason NOT IN ('coste-inicial', 'coste-manual')
        GROUP BY stock_item_id`,
      [businessId]
    );
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
  }
  const countById = new Map(countRows.map((row) => [row.stock_item_id, Number(row.n) || 0]));
  const menuItems = menuRows.map((row) => {
    let meta = {};
    try {
      meta = JSON.parse(row.meta_json || "{}");
    } catch {
      meta = {};
    }
    return {
      id: row.id,
      name: row.name,
      recipeSlug: dakinisMenuMetaRecipeSlug(meta) || "",
      yieldAck: meta.yieldAck === true
    };
  });
  return dakinisInventoryIntegrity({
    menuItems,
    recipes,
    stockItems: items.map((item) => ({
      name: item.name,
      slug: item.slug,
      quantity: item.quantity,
      movementCount: countById.get(item.id) || 0
    })),
    unitCostBySlug: unitCosts
  });
}

export async function dakinisHandleRestaurantDayWasteGet(req) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;
  const businessId = req.dakinisBusiness.id;
  const config = await dakinisLoadBusinessConfig(businessId);
  const unitCosts = dakinisStockUnitCostsFromConfig(config);
  let rows = [];
  try {
    rows = await dakinisQueryAll(
      `SELECT m.stock_item_id, m.delta, m.reason, m.created_at, i.name, i.slug, i.unit
         FROM tenant_stock_movements m
         JOIN tenant_stock_items i ON i.id = m.stock_item_id
        WHERE m.business_id = ? AND m.reason = 'merma' AND m.delta < 0
        ORDER BY ${dakinisSqlOrderCreatedAtDesc("m.created_at")}
        LIMIT ?`,
      [businessId, DAKINIS_DAY_STOCK_LIMIT]
    );
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
  }
  const movements = rows.map((row) => {
    const unitCost = Object.prototype.hasOwnProperty.call(unitCosts, row.slug) ? unitCosts[row.slug] : null;
    return {
      stockItemId: row.stock_item_id,
      delta: row.delta,
      reason: row.reason,
      createdAt: row.created_at,
      name: row.name,
      unit: row.unit,
      unitCost
    };
  });
  return dakinisJsonSuccess(
    { movements, limit: DAKINIS_DAY_STOCK_LIMIT },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

export async function dakinisHandleRestaurantDayPurchasesGet(req) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;
  const businessId = req.dakinisBusiness.id;
  let rows = [];
  try {
    rows = await dakinisQueryAll(
      `SELECT m.stock_item_id, m.delta, m.reason, m.reference_id, m.created_at, i.name, i.unit
         FROM tenant_stock_movements m
         JOIN tenant_stock_items i ON i.id = m.stock_item_id
        WHERE m.business_id = ? AND m.reason = 'compra' AND m.delta > 0
        ORDER BY ${dakinisSqlOrderCreatedAtDesc("m.created_at")}
        LIMIT ?`,
      [businessId, DAKINIS_DAY_STOCK_LIMIT]
    );
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
  }
  const movements = rows.map((row) => ({
    stockItemId: row.stock_item_id,
    delta: row.delta,
    reason: row.reason,
    referenceId: row.reference_id,
    createdAt: row.created_at,
    name: row.name,
    unit: row.unit
  }));
  return dakinisJsonSuccess(
    { movements, limit: DAKINIS_DAY_STOCK_LIMIT },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

export async function dakinisHandleRestaurantDayProductionGet(req) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;
  const businessId = req.dakinisBusiness.id;
  let rows = [];
  try {
    rows = await dakinisQueryAll(
      `SELECT outputs_json, created_at
         FROM tenant_production_batches
        WHERE business_id = ?
        ORDER BY ${dakinisSqlOrderCreatedAtDesc("created_at")}
        LIMIT ?`,
      [businessId, DAKINIS_DAY_STOCK_LIMIT]
    );
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
  }
  const batches = rows.map((row) => {
    let outputs = [];
    try {
      outputs = JSON.parse(row.outputs_json || "[]");
    } catch {
      outputs = [];
    }
    return {
      createdAt: row.created_at,
      outputs: Array.isArray(outputs) ? outputs : []
    };
  });
  return dakinisJsonSuccess(
    { batches, limit: DAKINIS_DAY_STOCK_LIMIT },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

export async function dakinisHandleRestaurantKitchenGet(req) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;

  const businessId = req.dakinisBusiness.id;
  await dakinisEnsureRestaurantKitchenSeedAsync(businessId);

  const config = await dakinisLoadBusinessConfig(businessId);
  const barcodes = dakinisStockBarcodesFromConfig(config);
  const unitCosts = dakinisStockUnitCostsFromConfig(config);

  const items = (
    await dakinisQueryAll(
      `SELECT id, slug, name, unit, quantity, min_quantity, updated_at
       FROM tenant_stock_items WHERE business_id = ? ORDER BY name`,
      [businessId]
    )
  ).map((r) => dakinisRowStockItem(r, barcodes[r.slug], unitCosts[r.slug]));
  const movementWindowTruncated = await dakinisAttachReorderHints(businessId, items);

  // Best-effort: al abrir inventario, alinea Hub Mi día con mínimos reales (idempotente / día).
  void dakinisSyncLowStockToHub(businessId).catch((err) => {
    console.warn("[restaurant:stock] low-stock hub sync:", err instanceof Error ? err.message : err);
  });

  const recipes = await dakinisListRecipes(businessId);
  const stockBySlug = await dakinisStockMapBySlug(businessId);
  const recipeSlugs = recipes.map((r) => ({ ...r, slug: r.slug, lines: r.lines }));
  const maxPerRecipe = dakinisRestaurantMaxBatchesPerRecipe(stockBySlug, recipeSlugs);

  await dakinisEnsureRestaurantProfileAsync(businessId);

  const profile = await dakinisQueryOne(
    `SELECT public_token, venue_name, allergies_json, updated_at FROM tenant_restaurant_profile WHERE business_id = ?`,
    [businessId]
  );

  let savedAllergies = [];
  try {
    savedAllergies = JSON.parse(profile?.allergies_json || "[]");
  } catch {
    savedAllergies = [];
  }

  const { checklist: allergenChecklist, customAllergies } = dakinisMergeAllergenChecklist(savedAllergies);
  const presentCount = allergenChecklist.filter((a) => a.present).length + customAllergies.filter((a) => a.present).length;

  const batches = (
    await dakinisQueryAll(
      `SELECT id, label, plan_json, outputs_json, notes, created_at
       FROM tenant_production_batches WHERE business_id = ?
       ORDER BY ${dakinisSqlOrderCreatedAtDesc("created_at")} LIMIT 20`,
      [businessId]
    )
  ).map((b) => {
    let plan = [];
    let outputs = [];
    try {
      plan = JSON.parse(b.plan_json || "[]");
    } catch {
      plan = [];
    }
    try {
      outputs = JSON.parse(b.outputs_json || "[]");
    } catch {
      outputs = [];
    }
    return {
      id: b.id,
      label: b.label,
      plan: Array.isArray(plan) ? plan : [],
      outputs: Array.isArray(outputs) ? outputs : [],
      notes: b.notes,
      createdAt: b.created_at
    };
  });

  const floor = await dakinisFloorGet(businessId);
  let movements = [];
  try {
    movements = await dakinisQueryAll(
      `SELECT m.id, m.delta, m.reason, m.reference_id, m.created_at, i.name, i.unit
         FROM tenant_stock_movements m
         JOIN tenant_stock_items i ON i.id = m.stock_item_id
        WHERE m.business_id = ?
        ORDER BY ${dakinisSqlOrderCreatedAtDesc("m.created_at")}
        LIMIT 30`,
      [businessId]
    );
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
    movements = [];
  }

  const integrity = await dakinisLoadInventoryIntegrity(businessId, items, recipes, unitCosts);

  return dakinisJsonSuccess(
    {
      items,
      recipes,
      movementWindowTruncated: movementWindowTruncated === true,
      integrity,
      maxPerRecipe,
      productionHistory: batches,
      movements: movements.map((row) => {
        const costChange = dakinisParseCostChangeReference(row.reference_id);
        return {
          id: row.id,
          delta: row.delta,
          reason: row.reason,
          receipt: dakinisParseReceiptReference(row.reference_id),
          costChange,
          actorEmail: costChange?.actor || undefined,
          name: row.name,
          unit: row.unit,
          createdAt: row.created_at
        };
      }),
      floor,
      profile: profile
        ? {
            publicToken: profile.public_token,
            venueName: profile.venue_name,
            businessSlug: req.dakinisBusiness.slug,
            allergies: savedAllergies,
            allergenChecklist,
            customAllergies,
            allergenCatalog: {
              mandatory: DAKINIS_RESTAURANT_ALLERGEN_CATALOG,
              extra: DAKINIS_RESTAURANT_EXTRA_ALLERGENS
            },
            presentAllergenCount: presentCount,
            totalCatalogCount: DAKINIS_RESTAURANT_ALLERGEN_CATALOG.length,
            updatedAt: profile.updated_at,
            publicPath: `/alergenos/${profile.public_token}`,
            publicPathBySlug: `/alergenos/${req.dakinisBusiness.slug}`
          }
        : null
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

export async function dakinisHandleRestaurantStockItemsPost(req, rawBody) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const barcode = dakinisNormalizeStockScanCode(body.barcode);
  const unit = typeof body.unit === "string" && body.unit.trim() ? body.unit.trim() : "u";
  const minQuantity = Number(body.minQuantity);
  const initialQuantity = Number(body.initialQuantity);
  const expiryDate = typeof body.expiryDate === "string" ? body.expiryDate.trim() : "";

  if (!name) return dakinisJsonError(400, "VALIDATION_ERROR", "El nombre es obligatorio");

  const businessId = req.dakinisBusiness.id;
  await dakinisEnsureRestaurantKitchenSeedAsync(businessId);

  const slug = dakinisSlugFromBarcode(barcode) || dakinisSlugFromName(name);
  if (!slug || !dakinisIsSafeStockSlug(slug)) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "No se pudo generar slug valido");
  }

  const existing = await dakinisQueryOne(
    `SELECT id, slug, name, unit, quantity, min_quantity, updated_at
       FROM tenant_stock_items WHERE business_id = ? AND slug = ?`,
    [businessId, slug]
  );
  if (existing) {
    if (!barcode && Number.isFinite(initialQuantity) && initialQuantity > 0) {
      await dakinisAdjustStock(businessId, existing.id, initialQuantity, "entrada-manual", null);
      const updated = await dakinisQueryOne(
        `SELECT id, slug, name, unit, quantity, min_quantity, updated_at
           FROM tenant_stock_items WHERE id = ?`,
        [existing.id]
      );
      return dakinisJsonSuccess(
        { item: dakinisRowStockItem(updated, null) },
        req.dakinisBusiness.type,
        dakinisMeta(req)
      );
    }
    return dakinisJsonError(409, "CONFLICT", barcode ? "Ya existe un insumo con este codigo" : "Ya existe un insumo con este nombre");
  }

  const id = dakinisNewId("stk");
  const qty = Number.isFinite(initialQuantity) && initialQuantity > 0 ? initialQuantity : 0;
  const minQ = Number.isFinite(minQuantity) && minQuantity >= 0 ? minQuantity : 0;

  await dakinisRun(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, businessId, slug, name, unit, qty, minQ]
  );

  if (qty > 0) {
    await dakinisRun(
      `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [dakinisNewId("sm"), businessId, id, qty, barcode ? "alta-escaneo" : "alta-manual", null]
    );
  }

  let savedBarcode = null;
  if (barcode) {
    const config = await dakinisLoadBusinessConfig(businessId);
    const barcodes = dakinisPutStockBarcode(dakinisStockBarcodesFromConfig(config), slug, barcode);
    await dakinisSaveBusinessConfig(businessId, { ...config, stockBarcodes: barcodes });
    savedBarcode = barcodes[slug] || barcode;
  }

  if (expiryDate) {
    await dakinisMaybeCreateLotOnReceive(businessId, {
      productName: name,
      productBarcode: barcode,
      expiryDate,
      quantity: qty > 0 ? qty : 1
    });
  }

  const row = await dakinisQueryOne(
    `SELECT id, slug, name, unit, quantity, min_quantity, updated_at
       FROM tenant_stock_items WHERE id = ?`,
    [id]
  );
  return dakinisJsonSuccess(
    { item: dakinisRowStockItem(row, savedBarcode) },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

/** Escribe el medio a mano y deja un movimiento de procedencia, sin cambiar la cantidad. */
export async function dakinisApplyStockUnitCost(businessId, input) {
  const slug = typeof input?.slug === "string" ? input.slug.trim() : "";
  if (!dakinisIsSafeStockSlug(slug)) {
    return { error: { status: 400, code: "VALIDATION_ERROR", message: "Slug invalido" } };
  }
  const clearing = input?.unitCost == null || input?.unitCost === "";
  const unitCost = clearing ? null : dakinisStockUnitCostNumber(input.unitCost);
  if (!clearing && unitCost == null) {
    return {
      error: {
        status: 400,
        code: "VALIDATION_ERROR",
        message: "El coste tiene que ser un numero mayor o igual que cero"
      }
    };
  }

  return dakinisWithTransaction(async (tx) => {
    const row = await tx.queryOne(
      `SELECT id, slug, name, unit, quantity, min_quantity, updated_at
         FROM tenant_stock_items WHERE business_id = ? AND slug = ?`,
      [businessId, slug]
    );
    if (!row) return { error: { status: 404, code: "NOT_FOUND", message: "No está ese producto en el inventario" } };

    const biz = await tx.queryOne(`SELECT config_json FROM business WHERE id = ?`, [businessId]);
    let config = {};
    try {
      config = JSON.parse(biz?.config_json || "{}");
    } catch {
      config = {};
    }
    const current = dakinisStockUnitCostsFromConfig(config);
    const previous = Object.prototype.hasOwnProperty.call(current, slug) ? current[slug] : null;
    if (previous === unitCost) return { unchanged: true, item: row, unitCost: previous };

    const source = dakinisCostChangeSource(previous);
    const costs = dakinisPutStockUnitCost(current, slug, unitCost);
    config.stockUnitCosts = costs;
    await tx.run(`UPDATE business SET config_json = ? WHERE id = ?`, [JSON.stringify(config), businessId]);
    await tx.run(
      `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
       VALUES (?, ?, ?, 0, ?, ?)`,
      [
        dakinisNewId("sm"),
        businessId,
        row.id,
        dakinisCostChangeReason(source),
        dakinisCostChangeReference({ source, previous, next: unitCost, actor: input?.actorEmail })
      ]
    );
    return { item: row, unitCost: Object.prototype.hasOwnProperty.call(costs, slug) ? costs[slug] : null, source };
  });
}

export async function dakinisHandleRestaurantStockCostPost(req, rawBody) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const result = await dakinisApplyStockUnitCost(req.dakinisBusiness.id, {
    slug: body.slug,
    unitCost: body.unitCost,
    actorEmail: req.dakinisAuth?.email || null
  });
  if (result.error) return dakinisJsonError(result.error.status, result.error.code, result.error.message);

  return dakinisJsonSuccess(
    { item: dakinisRowStockItem(result.item, null, result.unitCost) },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

export async function dakinisHandleRestaurantStockMovePost(req, rawBody) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const itemId = typeof body.itemId === "string" ? body.itemId.trim() : "";
  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  const qty = Number(body.quantity);
  const direction = String(body.direction || "in").toLowerCase() === "out" ? "out" : "in";
  if (!itemId && !slug) return dakinisJsonError(400, "VALIDATION_ERROR", "Elige un producto");
  if (!Number.isFinite(qty) || qty <= 0) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "La cantidad tiene que ser mayor que cero");
  }

  const businessId = req.dakinisBusiness.id;
  const row = itemId
    ? await dakinisQueryOne(
        `SELECT id, slug, name, unit, quantity FROM tenant_stock_items WHERE id = ? AND business_id = ?`,
        [itemId, businessId]
      )
    : await dakinisQueryOne(
        `SELECT id, slug, name, unit, quantity FROM tenant_stock_items WHERE slug = ? AND business_id = ?`,
        [slug, businessId]
      );
  if (!row) return dakinisJsonError(404, "NOT_FOUND", "No está ese producto en el inventario");

  const delta = direction === "out" ? -qty : qty;
  if (direction === "out" && Number(row.quantity) + delta < -1e-9) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "Stock insuficiente");
  }

  const reason = dakinisStockMoveReason(direction, body.kind);
  if (!reason) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "La merma solo se registra como salida");
  }
  await dakinisAdjustStock(businessId, row.id, delta, reason, null);

  await dakinisAuditLog({
    action: "inventory.stock_adjust",
    tenantId: businessId,
    userId: req.dakinisAuth?.userId || null,
    resourceType: "stock_item",
    resourceId: row.id,
    slug: row.slug,
    direction,
    quantity: qty,
    delta,
    reason,
    actorEmail: req.dakinisAuth?.email || null
  });

  const updated = await dakinisQueryOne(
    `SELECT id, slug, name, unit, quantity, min_quantity, updated_at
       FROM tenant_stock_items WHERE id = ?`,
    [row.id]
  );
  return dakinisJsonSuccess(
    { item: dakinisRowStockItem(updated, null) },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

export async function dakinisHandleRestaurantStockScanPost(req, rawBody) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const barcode = dakinisNormalizeStockScanCode(body.barcode);
  const qty = Number(body.quantity);
  const direction = String(body.direction || "in").toLowerCase() === "out" ? "out" : "in";
  if (!barcode) return dakinisJsonError(400, "VALIDATION_ERROR", "barcode es obligatorio");
  if (!Number.isFinite(qty) || qty <= 0) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "quantity debe ser > 0");
  }

  const businessId = req.dakinisBusiness.id;
  await dakinisEnsureRestaurantKitchenSeedAsync(businessId);

  const config = await dakinisLoadBusinessConfig(businessId);
  const barcodes = dakinisStockBarcodesFromConfig(config);
  const rows = await dakinisQueryAll(
    `SELECT id, slug, name, unit, quantity, min_quantity, updated_at
       FROM tenant_stock_items WHERE business_id = ?`,
    [businessId]
  );
  const items = rows.map((r) => dakinisRowStockItem(r, barcodes[r.slug]));
  const slug = dakinisResolveStockItemSlug(barcode, items);
  if (!slug) {
    return dakinisJsonError(404, "BARCODE_UNKNOWN", "Codigo no reconocido");
  }

  const row = rows.find((r) => r.slug === slug);
  if (!row) return dakinisJsonError(404, "BARCODE_UNKNOWN", "Codigo no reconocido");

  const delta = direction === "out" ? -qty : qty;
  if (direction === "out" && Number(row.quantity) + delta < -1e-9) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "Stock insuficiente");
  }

  const reason = direction === "out" ? "salida-escaneo" : "entrada-escaneo";
  await dakinisAdjustStock(businessId, row.id, delta, reason, null);

  await dakinisAuditLog({
    action: "inventory.stock_adjust",
    tenantId: businessId,
    userId: req.dakinisAuth?.userId || null,
    resourceType: "stock_item",
    resourceId: row.id,
    slug: row.slug,
    direction,
    quantity: qty,
    delta,
    reason,
    barcode,
    actorEmail: req.dakinisAuth?.email || null
  });

  const updated = await dakinisQueryOne(
    `SELECT id, slug, name, unit, quantity, min_quantity, updated_at
       FROM tenant_stock_items WHERE id = ?`,
    [row.id]
  );
  return dakinisJsonSuccess(
    { item: dakinisRowStockItem(updated, barcodes[slug] || barcode) },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

const DAKINIS_RECEIPT_ERRORS = {
  quantity: "La cantidad tiene que ser mayor que cero",
  unit: "El producto no tiene unidad de stock",
  factor: "Esta unidad necesita las unidades de stock que trae el envase",
  cost: "El precio de la entrada tiene que ser mayor que cero",
  slug: "No está ese producto en el inventario",
  partial: "Cada línea de una recepción con precio tiene que llevar precio"
};

function dakinisReceiptError(code) {
  const error = new Error(DAKINIS_RECEIPT_ERRORS[code] || DAKINIS_RECEIPT_ERRORS.cost);
  error.code = "VALIDATION_ERROR";
  return error;
}

function dakinisLineHasReceiptPrice(line) {
  return line && line.lineCostEur != null && String(line.lineCostEur).trim() !== "";
}

function dakinisReceiptKey(raw) {
  if (raw == null || String(raw).trim() === "") return "";
  const key = String(raw).trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(key) ? key : null;
}

function dakinisReceiptMovementId(key, index) {
  return `rcp_${key}_${index}`;
}

function dakinisIsUniqueConstraint(error) {
  return /unique|constraint/i.test(String(error?.message || error));
}

/** Recepción con precio: suma stock, recalcula el medio y deja el precio en el movimiento. */
export async function dakinisApplyValuedStockReceipt(businessId, lines, receiptKey = "") {
  if (lines.some((line) => !dakinisLineHasReceiptPrice(line))) throw dakinisReceiptError("partial");
  const firstId = receiptKey ? dakinisReceiptMovementId(receiptKey, 0) : "";
  const write = async () =>
    dakinisWithTransaction(async (tx) => {
    const biz = await tx.queryOne(`SELECT config_json FROM business WHERE id = ?`, [businessId]);
    let config = {};
    try {
      config = JSON.parse(biz?.config_json || "{}");
    } catch {
      config = {};
    }
    if (firstId) {
      const prior = await tx.queryOne(
        `SELECT id FROM tenant_stock_movements WHERE id = ? AND business_id = ?`,
        [firstId, businessId]
      );
      if (prior) return { replay: true, written: [] };
    }
    let costs = dakinisStockUnitCostsFromConfig(config);
    const written = [];
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const slug = typeof line?.itemSlug === "string" ? line.itemSlug.trim() : "";
      if (!dakinisIsSafeStockSlug(slug)) throw dakinisReceiptError("slug");
      const row = await tx.queryOne(
        `SELECT id, slug, unit, quantity FROM tenant_stock_items WHERE business_id = ? AND slug = ?`,
        [businessId, slug]
      );
      if (!row) throw dakinisReceiptError("slug");
      const plan = dakinisPlanStockReceipt(line, {
        unit: row.unit,
        quantity: row.quantity,
        unitCost: costs[row.slug]
      });
      if (!plan.ok) throw dakinisReceiptError(plan.error);
      costs = dakinisPutStockUnitCost(costs, row.slug, plan.average);
      await tx.run(
        `UPDATE tenant_stock_items SET quantity = quantity + ?, updated_at = ${dakinisSqlTimestampNow()} WHERE id = ? AND business_id = ?`,
        [plan.stockQty, row.id, businessId]
      );
      await tx.run(
        `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
         VALUES (?, ?, ?, ?, 'compra', ?)`,
        [firstId ? dakinisReceiptMovementId(receiptKey, index) : dakinisNewId("sm"), businessId, row.id, plan.stockQty, dakinisReceiptReference(plan)]
      );
      written.push({ slug: row.slug, ...plan });
    }
    config.stockUnitCosts = costs;
    await tx.run(`UPDATE business SET config_json = ? WHERE id = ?`, [JSON.stringify(config), businessId]);
    return { replay: false, written };
  });
  let applied;
  try {
    applied = await write();
  } catch (error) {
    if (!firstId || !dakinisIsUniqueConstraint(error)) throw error;
    const prior = await dakinisQueryOne(
      `SELECT id FROM tenant_stock_movements WHERE id = ? AND business_id = ?`,
      [firstId, businessId]
    );
    if (!prior) throw error;
    return [];
  }
  if (applied.replay) return [];
  await dakinisSyncLowStockToHub(businessId).catch(() => {});
  return applied.written;
}

export async function dakinisApplyStockPurchase(businessId, body) {
  const lines = Array.isArray(body?.lines) ? body.lines : [];
  if (lines.length === 0) {
    return { error: { status: 400, code: "VALIDATION_ERROR", message: "lines[] con itemSlug y quantity" } };
  }
  const receiptKey = dakinisReceiptKey(body?.receiptKey);
  if (receiptKey == null) {
    return { error: { status: 400, code: "VALIDATION_ERROR", message: "La clave de la recepción no es válida." } };
  }
  if (lines.some(dakinisLineHasReceiptPrice)) {
    try {
      return { applied: await dakinisApplyValuedStockReceipt(businessId, lines, receiptKey) };
    } catch (error) {
      if (error?.code === "VALIDATION_ERROR") {
        return { error: { status: 400, code: "VALIDATION_ERROR", message: error.message } };
      }
      throw error;
    }
  }

  const label = typeof body?.label === "string" ? body.label.trim() : "Compra / pedido";
  const refId = dakinisNewId("pur");
  for (const line of lines) {
    const slug = typeof line.itemSlug === "string" ? line.itemSlug.trim() : "";
    const qty = Number(line.quantity);
    if (!slug || !Number.isFinite(qty) || qty <= 0) continue;
    const row = await dakinisQueryOne(`SELECT id FROM tenant_stock_items WHERE business_id = ? AND slug = ?`, [
      businessId,
      slug
    ]);
    if (!row) continue;
    await dakinisAdjustStock(businessId, row.id, qty, label || "compra", refId);
  }
  return { applied: [] };
}

export async function dakinisHandleRestaurantStockPurchasePost(req, rawBody) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const businessId = req.dakinisBusiness.id;
  await dakinisEnsureRestaurantKitchenSeedAsync(businessId);
  const result = await dakinisApplyStockPurchase(businessId, body);
  if (result.error) return dakinisJsonError(result.error.status, result.error.code, result.error.message);

  return dakinisHandleRestaurantKitchenGet(req);
}

export async function dakinisHandleRestaurantProductionSimulatePost(req, rawBody) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const plan = Array.isArray(body.plan) ? body.plan : [];
  const businessId = req.dakinisBusiness.id;
  await dakinisEnsureRestaurantKitchenSeedAsync(businessId);

  const recipes = await dakinisListRecipes(businessId);
  const stockBySlug = await dakinisStockMapBySlug(businessId);
  const validation = dakinisRestaurantValidatePlan(plan, recipes, stockBySlug);

  return dakinisJsonSuccess(
    {
      plan,
      validation,
      outputs: validation.ok ? dakinisRestaurantPlanOutputs(plan, recipes) : [],
      consumption: dakinisRestaurantPlanConsumption(plan, recipes)
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

export async function dakinisHandleRestaurantProductionPost(req, rawBody) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const plan = Array.isArray(body.plan) ? body.plan : [];
  if (plan.length === 0) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "plan[] con recipeSlug y batches");
  }

  const businessId = req.dakinisBusiness.id;
  await dakinisEnsureRestaurantKitchenSeedAsync(businessId);

  const recipes = await dakinisListRecipes(businessId);
  const stockBySlug = await dakinisStockMapBySlug(businessId);
  const validation = dakinisRestaurantValidatePlan(plan, recipes, stockBySlug);
  if (!validation.ok) {
    return dakinisJsonError(409, "INSUFFICIENT_STOCK", "Stock insuficiente para el plan", {
      shortages: validation.shortages
    });
  }

  const needed = validation.needed;
  const planned = dakinisRestaurantPlanOutputs(plan, recipes);
  const yielded = dakinisProductionActuals(planned, body.actuals === undefined ? null : body.actuals);
  if (yielded.error === "over") {
    return dakinisJsonError(409, "PRODUCTION_YIELD", "Salió más de lo previsto. Registra otro lote.");
  }
  if (yielded.error) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "Indica cuánto salió de cada receta.");
  }
  const batchId = dakinisNewId("pb");
  const label = typeof body.label === "string" ? body.label.trim() : "Produccion";

  for (const [slug, qty] of Object.entries(needed)) {
    const row = await dakinisQueryOne(`SELECT id FROM tenant_stock_items WHERE business_id = ? AND slug = ?`, [
      businessId,
      slug
    ]);
    if (!row) continue;
    await dakinisAdjustStock(businessId, row.id, -qty, label, batchId);
  }

  const outputs = yielded.outputs;
  await dakinisRun(
    `INSERT INTO tenant_production_batches (id, business_id, label, plan_json, outputs_json, notes)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      batchId,
      businessId,
      label,
      JSON.stringify(plan),
      JSON.stringify(outputs),
      typeof body.notes === "string" ? body.notes.trim() : ""
    ]
  );

  return dakinisHandleRestaurantKitchenGet(req);
}

export async function dakinisHandleRestaurantProfilePatch(req, rawBody) {
  const gate = dakinisRestaurantOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const businessId = req.dakinisBusiness.id;
  await dakinisEnsureRestaurantKitchenSeedAsync(businessId);
  await dakinisEnsureRestaurantProfileAsync(businessId);

  const venueName =
    typeof body.venueName === "string" && body.venueName.trim()
      ? body.venueName.trim()
      : undefined;
  const checklist = Array.isArray(body.allergenChecklist) ? body.allergenChecklist : null;
  const customAllergies = Array.isArray(body.customAllergies) ? body.customAllergies : null;
  const legacyAllergies = Array.isArray(body.allergies) ? body.allergies : null;

  const current = await dakinisQueryOne(
    `SELECT venue_name, allergies_json FROM tenant_restaurant_profile WHERE business_id = ?`,
    [businessId]
  );

  if (!current) {
    return dakinisJsonError(500, "PROFILE_ERROR", "No se pudo crear el perfil del restaurante");
  }

  const nextVenue = venueName ?? current.venue_name ?? "Restaurante";
  let nextAllergies = current?.allergies_json ?? "[]";
  if (checklist || customAllergies) {
    nextAllergies = JSON.stringify(
      dakinisSerializeAllergenProfile(checklist || [], customAllergies || [])
    );
  } else if (legacyAllergies) {
    nextAllergies = JSON.stringify(
      dakinisSerializeAllergenProfile(
        dakinisMergeAllergenChecklist(legacyAllergies).checklist,
        dakinisMergeAllergenChecklist(legacyAllergies).customAllergies
      )
    );
  }

  await dakinisRun(
    `UPDATE tenant_restaurant_profile SET venue_name = ?, allergies_json = ?, updated_at = ${dakinisSqlTimestampNow()}
     WHERE business_id = ?`,
    [nextVenue, nextAllergies, businessId]
  );

  return dakinisHandleRestaurantKitchenGet(req);
}

async function dakinisLoadPublicAllergenProfile(key) {
  return dakinisQueryOne(
    `SELECT p.public_token, p.venue_name, p.allergies_json, p.updated_at, b.name AS business_name, b.slug
       FROM tenant_restaurant_profile p
       JOIN business b ON b.id = p.business_id
       WHERE p.public_token = ? OR lower(b.slug) = lower(?)`,
    [key, key]
  );
}

async function dakinisProvisionPublicAllergenProfile(key) {
  const biz = await dakinisQueryOne(
    `SELECT id, name, slug, type FROM business WHERE lower(slug) = lower(?) OR id = ? LIMIT 1`,
    [key, key]
  );

  if (!biz || !dakinisIsHospitalityBusiness(biz.type)) {
    return null;
  }

  await dakinisEnsureRestaurantKitchenSeedAsync(biz.id);

  return dakinisQueryOne(
    `SELECT p.public_token, p.venue_name, p.allergies_json, p.updated_at, b.name AS business_name, b.slug
       FROM tenant_restaurant_profile p
       JOIN business b ON b.id = p.business_id
       WHERE p.business_id = ?`,
    [biz.id]
  );
}

export async function dakinisHandlePublicRestaurantAllergiesGet(token) {
  let t = typeof token === "string" ? token.trim() : "";
  try {
    t = decodeURIComponent(t).trim();
  } catch {
    /* keep raw */
  }
  if (!t) return dakinisJsonError(400, "VALIDATION_ERROR", "token invalido");

  await dakinisEnsureAllRestaurantProfilesAsync();

  let profile = await dakinisLoadPublicAllergenProfile(t);
  if (!profile) {
    profile = await dakinisProvisionPublicAllergenProfile(t);
  }

  if (!profile) {
    return dakinisJsonError(404, "NOT_FOUND", "Cartel de alergias no encontrado para este enlace.", {
      token: t,
      hint: "Usa el enlace del panel Cocina/stock o /alergenos/restaurante-demo si eres el tenant demo."
    });
  }

  let savedAllergies = [];
  try {
    savedAllergies = JSON.parse(profile.allergies_json || "[]");
  } catch {
    savedAllergies = [];
  }

  if (profile.slug === DAKINIS_FERMINA_HOUSE_SLUG) {
    const hasDishRows = savedAllergies.some(
      (r) => r?.present !== false && String(r?.id || "").startsWith("dish_")
    );
    if (!hasDishRows) {
      savedAllergies = [...savedAllergies, ...DAKINIS_FERMINA_DISH_ALLERGEN_ROWS];
    }
  }

  const presentAllergies = dakinisAllergensForPublicDisplay(savedAllergies);
  const { dishes, infoRows, catalogRows } = dakinisSplitPublicAllergenDisplay(presentAllergies);
  const { checklist, customAllergies } = dakinisMergeAllergenChecklist(savedAllergies);

  return dakinisJsonSuccess(
    {
      venueName: profile.venue_name || profile.business_name,
      businessSlug: profile.slug,
      publicToken: profile.public_token,
      publicPath: `/alergenos/${profile.public_token}`,
      allergies: presentAllergies,
      presentAllergies,
      dishes,
      infoRows,
      catalogRows,
      absentCount:
        checklist.filter((a) => !a.present).length +
        customAllergies.filter((c) => !c.present).length,
      updatedAt: profile.updated_at
    },
    "restaurante",
    { public: true }
  );
}

let cashDaySchemaReady = false;

async function dakinisEnsureRestaurantCashDaySchema() {
  if (cashDaySchemaReady) return;
  try {
    await dakinisRun(`
      CREATE TABLE IF NOT EXISTS tenant_restaurant_cash_day (
        business_id TEXT NOT NULL,
        date_key TEXT NOT NULL,
        opening_float DOUBLE PRECISION,
        expected_cash DOUBLE PRECISION,
        counted_cash DOUBLE PRECISION,
        difference DOUBLE PRECISION,
        note TEXT NOT NULL DEFAULT '',
        closed_at TEXT,
        closed_by_user_id TEXT,
        closed_by_email TEXT,
        updated_at TEXT,
        PRIMARY KEY (business_id, date_key)
      )
    `);
  } catch (e) {
    if (!dakinisIsMissingRelation(e) && !/already exists/i.test(String(e?.message || e))) {
      // SQLite/Postgres pueden diferir en tipos; si la tabla ya existe, seguir.
      if (!/syntax|type/i.test(String(e?.message || e))) throw e;
    }
  }
  cashDaySchemaReady = true;
}

function dakinisCashDayFromRow(row) {
  if (!row) return null;
  const opening =
    row.opening_float == null || row.opening_float === ""
      ? null
      : Number(row.opening_float);
  const close =
    row.closed_at
      ? {
          dateKey: row.date_key,
          expectedCash: Number(row.expected_cash),
          countedCash: Number(row.counted_cash),
          difference: Number(row.difference),
          note: row.note || "",
          closedAt: row.closed_at,
          actorEmail: row.closed_by_email || null,
          actorUserId: row.closed_by_user_id || null
        }
      : null;
  return {
    dateKey: row.date_key,
    openingFloat: Number.isFinite(opening) ? opening : null,
    close
  };
}

/** GET /api/tenant/restaurant/cash-day?dateKey=YYYY-MM-DD — fondo y cierre del día (B4). */
export async function dakinisHandleRestaurantCashDayGet(req, url) {
  const blocked = dakinisRestaurantOnly(req.dakinisBusiness);
  if (blocked) return blocked;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;
  await dakinisEnsureRestaurantCashDaySchema();
  const dateKey =
    String(url?.searchParams?.get("dateKey") || new Date().toISOString().slice(0, 10)).trim() ||
    new Date().toISOString().slice(0, 10);
  const row = await dakinisQueryOne(
    `SELECT * FROM tenant_restaurant_cash_day WHERE business_id = ? AND date_key = ?`,
    [req.dakinisBusiness.id, dateKey]
  );
  return dakinisJsonSuccess(
    { day: dakinisCashDayFromRow(row) || { dateKey, openingFloat: null, close: null } },
    req.dakinisBusiness.type,
    { businessId: req.dakinisBusiness.id }
  );
}

/** PUT /api/tenant/restaurant/cash-day — guarda el fondo inicial del día (servidor, multi-dispositivo). */
export async function dakinisHandleRestaurantCashDayPut(req, rawBody) {
  const blocked = dakinisRestaurantOnly(req.dakinisBusiness);
  if (blocked) return blocked;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;
  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");
  await dakinisEnsureRestaurantCashDaySchema();

  const dateKey = String(body.dateKey || new Date().toISOString().slice(0, 10)).trim();
  const openingRaw = body.openingFloat ?? body.opening_float;
  if (openingRaw === "" || openingRaw == null) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "Escribe el importe del fondo. Un campo vacío no es 0 €.");
  }
  const openingFloat = Number(openingRaw);
  if (!Number.isFinite(openingFloat) || openingFloat < 0) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "El fondo tiene que ser un importe válido.");
  }
  const rounded = Math.round(openingFloat * 100) / 100;
  const now = new Date().toISOString();

  await dakinisRun(
    `INSERT INTO tenant_restaurant_cash_day (business_id, date_key, opening_float, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (business_id, date_key) DO UPDATE SET
       opening_float = excluded.opening_float,
       updated_at = excluded.updated_at`,
    [req.dakinisBusiness.id, dateKey, rounded, now]
  );

  const row = await dakinisQueryOne(
    `SELECT * FROM tenant_restaurant_cash_day WHERE business_id = ? AND date_key = ?`,
    [req.dakinisBusiness.id, dateKey]
  );
  return dakinisJsonSuccess(
    { day: dakinisCashDayFromRow(row) },
    req.dakinisBusiness.type,
    { businessId: req.dakinisBusiness.id }
  );
}

export async function dakinisHandleRestaurantCashClosePost(req, rawBody) {
  const blocked = dakinisRestaurantOnly(req.dakinisBusiness);
  if (blocked) return blocked;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;
  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const expected = Number(body.expectedCash);
  const counted = Number(body.countedCash);
  if (!Number.isFinite(expected) || !Number.isFinite(counted) || counted < 0) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "El efectivo esperado y el contado tienen que ser importes.");
  }
  const difference = Math.round((counted - expected) * 100) / 100;
  const note = String(body.note || "").trim();
  if (Math.abs(difference) >= 0.01 && note.length < 3) {
    return dakinisJsonError(400, "JUSTIFICATION_REQUIRED", "Escribe el motivo de la diferencia antes de cerrar.");
  }

  const closedAt = new Date().toISOString();
  const provided = body.dateKey == null ? "" : String(body.dateKey).trim();
  if (provided && !dakinisCashDateKey(provided)) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "Indica el día del cierre.");
  }
  const dateKey = dakinisCashDateKey(provided) || closedAt.slice(0, 10);
  const actorEmail = req.dakinisAuth?.email || null;
  const actorUserId = req.dakinisAuth?.userId || null;
  await dakinisAuditLog({
    action: "restaurant.cash_close",
    tenantId: req.dakinisBusiness.id,
    userId: actorUserId,
    resourceType: "cash_close",
    resourceId: dateKey,
    expectedCash: expected,
    countedCash: counted,
    difference,
    note,
    actorEmail,
    closedAt
  });

  await dakinisEnsureRestaurantCashDaySchema();
  await dakinisRun(
    `INSERT INTO tenant_restaurant_cash_day
      (business_id, date_key, expected_cash, counted_cash, difference, note, closed_at, closed_by_user_id, closed_by_email, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (business_id, date_key) DO UPDATE SET
       expected_cash = excluded.expected_cash,
       counted_cash = excluded.counted_cash,
       difference = excluded.difference,
       note = excluded.note,
       closed_at = excluded.closed_at,
       closed_by_user_id = excluded.closed_by_user_id,
       closed_by_email = excluded.closed_by_email,
       updated_at = excluded.updated_at`,
    [
      req.dakinisBusiness.id,
      dateKey,
      expected,
      counted,
      difference,
      note,
      closedAt,
      actorUserId,
      actorEmail,
      closedAt
    ]
  );

  return dakinisJsonSuccess(
    {
      close: {
        dateKey,
        expectedCash: expected,
        countedCash: counted,
        difference,
        note,
        closedAt,
        actorEmail,
        actorUserId
      }
    },
    req.dakinisBusiness.type,
    { businessId: req.dakinisBusiness.id }
  );
}
