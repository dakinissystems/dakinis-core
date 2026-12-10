/**
 * InventoryService — stock facade + sale deduct on OrderPaid (flagged).
 *
 * Config: business.config_json.hospitality.saleDeductMode
 *   - soft (default when unset): deduct BOM even if stock goes negative; never blocks cobro
 *   - hard: reserved (same as soft for now; blocking pay needs OrderService gate)
 *   - off: explicit no-op
 *
 * @see docs/TEMP-OPORTUNIDADES-FUNCIONALES.md §10.1
 */

import { createHash, randomUUID } from "node:crypto";
import { dakinisSqlTimestampNow } from "../../db/dialect.js";
import { dakinisQueryAll, dakinisQueryOne, dakinisWithTransaction } from "../../db/query.js";
import {
  dakinisMenuMetaRecipeSlug,
  dakinisRestaurantPlanConsumption,
  dakinisRestaurantSalePlanFromOrderLines,
  dakinisOrderReachedKitchen,
  dakinisChargeableSubtotal,
  dakinisPrepErrorPlan,
  dakinisPrepErrorReference,
  dakinisPreviewSaleRestore,
  dakinisSaleCostSnapshot,
  dakinisSaleCostGaps,
  dakinisSaleDeductReferenceId,
  dakinisStockUnitCostsFromConfig
} from "@dakinis/shared/catalog/restaurant-kitchen.js";
import {
  DAKINIS_HOSPITALITY_EVENTS,
  dakinisHospitalityEmit,
  dakinisHospitalityOn
} from "./events.js";

export const DAKINIS_INVENTORY_SERVICE = {
  note: "Sale deduct listens to OrderPaid when hospitality.saleDeductMode is soft|hard"
};

export const DAKINIS_SALE_DEDUCT_WIRE = {
  event: "OrderPaid",
  referencePrefix: "SaleDeduct:",
  modeDefault: "soft",
  status: "wired"
};

/**
 * @param {Array<{ id: string, meta?: object, meta_json?: string }>} menuItems
 * @returns {Record<string, string>}
 */
export function dakinisBuildMenuRecipeMap(menuItems = []) {
  const map = {};
  for (const item of menuItems) {
    const id = typeof item?.id === "string" ? item.id.trim() : "";
    if (!id) continue;
    let meta = item.meta;
    if (!meta && typeof item.meta_json === "string") {
      try {
        meta = JSON.parse(item.meta_json || "{}");
      } catch {
        meta = {};
      }
    }
    const slug = dakinisMenuMetaRecipeSlug(meta);
    if (slug) map[id] = slug;
  }
  return map;
}

/**
 * @param {{ lines?: Array, id?: string, orderId?: string }} order
 * @param {Record<string, string>} recipeSlugByMenuId
 * @param {Array} recipes
 */
export function dakinisPreviewSaleDeduct(order, recipeSlugByMenuId, recipes) {
  const { plan, skipped, unresolved } = dakinisRestaurantSalePlanFromOrderLines(
    order?.lines || [],
    recipeSlugByMenuId,
    recipes
  );
  return {
    referenceId: dakinisSaleDeductReferenceId(order?.id || order?.orderId),
    plan,
    skipped,
    unresolved,
    needed: dakinisRestaurantPlanConsumption(plan, recipes)
  };
}

/**
 * @param {unknown} raw
 * @param {{ unsetDefault?: "off"|"soft"|"hard" }} [opts]
 * @returns {"off"|"soft"|"hard"}
 */
export function dakinisNormalizeSaleDeductMode(raw, opts = {}) {
  if (raw == null || String(raw).trim() === "") {
    return opts.unsetDefault === "off" || opts.unsetDefault === "hard" ? opts.unsetDefault : "soft";
  }
  const mode = String(raw).trim().toLowerCase();
  if (mode === "soft" || mode === "hard" || mode === "off") return mode;
  return "off";
}

async function dakinisLoadSaleDeductMode(businessId) {
  const biz = await dakinisQueryOne(`SELECT config_json FROM business WHERE id = ?`, [businessId]);
  let config = {};
  try {
    config = JSON.parse(biz?.config_json || "{}");
  } catch {
    config = {};
  }
  // Unset → soft so real tenants deduct on cobro once dishes link recipeSlug.
  return dakinisNormalizeSaleDeductMode(config?.hospitality?.saleDeductMode, { unsetDefault: "soft" });
}

function dakinisSaleDeductMovementId(businessId, orderId, slug) {
  const digest = createHash("sha256").update(`${businessId}\0${orderId}\0${slug}`).digest("hex").slice(0, 24);
  return `sd_${digest}`;
}

function dakinisIsUniqueConstraint(error) {
  return /unique|constraint/i.test(String(error?.message || error));
}

async function dakinisLoadRecipes(businessId) {
  const rows = await dakinisQueryAll(
    `SELECT slug, name, output_quantity, lines_json FROM tenant_recipes WHERE business_id = ?`,
    [businessId]
  );
  return rows.map((r) => {
    let lines = [];
    try {
      lines = JSON.parse(r.lines_json || "[]");
    } catch {
      lines = [];
    }
    return {
      slug: r.slug,
      name: r.name,
      outputQuantity: r.output_quantity,
      lines
    };
  });
}

async function dakinisLoadMenuRecipeMap(businessId) {
  const rows = await dakinisQueryAll(
    `SELECT id, meta_json FROM tenant_menu_items WHERE business_id = ?`,
    [businessId]
  );
  return dakinisBuildMenuRecipeMap(rows);
}

async function dakinisLoadOrderPayload(businessId, orderId) {
  const row = await dakinisQueryOne(
    `SELECT id, payload FROM tenant_records WHERE id = ? AND business_id = ? AND entity = 'restaurant_order'`,
    [orderId, businessId]
  );
  if (!row) return null;
  try {
    const payload = JSON.parse(row.payload || "{}");
    return { id: row.id, ...payload };
  } catch {
    return { id: row.id };
  }
}

/**
 * Apply BOM deduct for a paid order when mode !== off.
 * @param {{ businessId: string, orderId: string }} p
 */
export async function dakinisApplySaleDeductForOrder(p) {
  const businessId = String(p?.businessId || "").trim();
  const orderId = String(p?.orderId || "").trim();
  if (!businessId || !orderId) {
    return { skipped: true, reason: "missing_ids" };
  }

  const mode = await dakinisLoadSaleDeductMode(businessId);
  if (mode === "off") {
    return { skipped: true, reason: "mode_off" };
  }

  const referenceId = dakinisSaleDeductReferenceId(orderId);
  const order = await dakinisLoadOrderPayload(businessId, orderId);
  if (!order) {
    return { skipped: true, reason: "order_not_found", referenceId };
  }

  const [recipes, recipeSlugByMenuId] = await Promise.all([
    dakinisLoadRecipes(businessId),
    dakinisLoadMenuRecipeMap(businessId)
  ]);
  const preview = dakinisPreviewSaleDeduct(order, recipeSlugByMenuId, recipes);
  const gaps = dakinisSaleCostGaps(preview);
  const unitCostBySlug = await dakinisLoadStockUnitCosts(businessId);
  const costSnapshot = dakinisSaleCostSnapshot({
    at: new Date().toISOString(),
    plan: preview.plan,
    recipes,
    unitCostBySlug,
    priceEur: order.total,
    gaps
  });
  if (!preview.plan.length) {
    if (gaps.length) await dakinisSaveOrderCostSnapshot(businessId, orderId, costSnapshot);
    return {
      skipped: true,
      reason: "no_mapped_lines",
      referenceId,
      unresolved: preview.unresolved,
      skippedLines: preview.skipped,
      costSnapshot: gaps.length ? costSnapshot : undefined
    };
  }

  let outcome;
  try {
    outcome = await dakinisWithTransaction(async (tx) => {
      await dakinisSaveOrderCostSnapshotTx(tx, businessId, orderId, costSnapshot);
      const existing = await tx.queryAll(
        `SELECT stock_item_id FROM tenant_stock_movements WHERE business_id = ? AND reference_id = ?`,
        [businessId, referenceId]
      );
      const done = new Set(existing.map((row) => row.stock_item_id));
      const applied = [];
      for (const [slug, qty] of Object.entries(preview.needed)) {
        if (!(qty > 0)) continue;
        const item = await tx.queryOne(
          `SELECT id FROM tenant_stock_items WHERE business_id = ? AND slug = ?`,
          [businessId, slug]
        );
        if (!item || done.has(item.id)) continue;
        const inserted = await tx.run(
          `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
           SELECT ?, ?, ?, ?, 'venta', ?
           WHERE NOT EXISTS (
             SELECT 1 FROM tenant_stock_movements
              WHERE business_id = ? AND reference_id = ? AND stock_item_id = ?
           )`,
          [
            dakinisSaleDeductMovementId(businessId, orderId, slug),
            businessId,
            item.id,
            -qty,
            referenceId,
            businessId,
            referenceId,
            item.id
          ]
        );
        if ((inserted?.changes ?? 0) < 1) continue;
        await tx.run(
          `UPDATE tenant_stock_items
              SET quantity = quantity + ?, updated_at = ${dakinisSqlTimestampNow()}
            WHERE id = ? AND business_id = ?`,
          [-qty, item.id, businessId]
        );
        applied.push({ slug, qty });
      }
      if (!applied.length && done.size) return { skipped: true, reason: "already_applied", referenceId };
      return {
        ok: true,
        mode,
        referenceId,
        applied,
        costSnapshot,
        unresolved: preview.unresolved,
        skipped: preview.skipped
      };
    });
  } catch (error) {
    if (!dakinisIsUniqueConstraint(error)) throw error;
    const prior = await dakinisQueryOne(
      `SELECT id FROM tenant_stock_movements WHERE business_id = ? AND reference_id = ? LIMIT 1`,
      [businessId, referenceId]
    );
    if (!prior?.id) throw error;
    return { skipped: true, reason: "already_applied", referenceId };
  }

  if (outcome.applied?.length) {
    const { dakinisSyncLowStockToHub } = await import("../../api/tenant-restaurant.js");
    await dakinisSyncLowStockToHub(businessId).catch(() => {});
    for (const line of outcome.applied) {
      const row = await dakinisQueryOne(
        `SELECT id, slug, name, quantity, min_quantity FROM tenant_stock_items WHERE business_id = ? AND slug = ?`,
        [businessId, line.slug]
      );
      if (!row) continue;
      dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.StockReduced, {
        businessId,
        stockId: row.id,
        slug: row.slug,
        name: row.name,
        quantity: Number(row.quantity),
        minQuantity: Number(row.min_quantity),
        delta: -line.qty,
        reason: "venta",
        referenceId,
        eventId: `StockReduced:${referenceId}:${row.id}`,
        lowStock: Number(row.quantity) <= Number(row.min_quantity)
      });
    }
  }

  if (outcome.ok && (preview.unresolved.length || preview.skipped.length)) {
    console.info("[hospitality:sale-deduct] partial", {
      businessId,
      orderId,
      unresolved: preview.unresolved,
      skipped: preview.skipped
    });
  }

  return outcome;
}

async function dakinisLoadStockUnitCosts(businessId) {
  const biz = await dakinisQueryOne(`SELECT config_json FROM business WHERE id = ?`, [businessId]);
  let config = {};
  try {
    config = JSON.parse(biz?.config_json || "{}");
  } catch {
    config = {};
  }
  return dakinisStockUnitCostsFromConfig(config);
}

/** Primera foto gana. Un cobro repetido no recalcula el margen con el coste de después. */
async function dakinisSaveOrderCostSnapshotTx(tx, businessId, orderId, snapshot) {
  const row = await tx.queryOne(
    `SELECT payload, version FROM tenant_records WHERE id = ? AND business_id = ? AND entity = 'restaurant_order'`,
    [orderId, businessId]
  );
  if (!row) return false;
  let payload;
  try {
    payload = JSON.parse(row.payload || "{}");
  } catch {
    return false;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || payload.costSnapshot) return false;
  const previous = { ...payload };
  payload.costSnapshot = snapshot;
  const previousVersion = Number(row.version) || 1;
  const now = new Date().toISOString();
  const updated = await tx.run(
    `UPDATE tenant_records
     SET payload = ?, updated_at = ?, version = version + 1
     WHERE id = ? AND business_id = ? AND entity = 'restaurant_order' AND version = ?`,
    [JSON.stringify(payload), now, orderId, businessId, previousVersion]
  );
  if ((updated?.changes ?? 0) < 1) return false;
  await tx.run(
    `INSERT INTO tenant_record_audit
      (record_id, business_id, entity, actor_id, action, previous_version, new_version, previous_payload, new_payload, request_id)
     VALUES (?, ?, 'restaurant_order', 'system', 'order.cost_snapshot', ?, ?, ?, ?, NULL)`,
    [orderId, businessId, previousVersion, previousVersion + 1, JSON.stringify(previous), JSON.stringify(payload)]
  );
  return true;
}

async function dakinisSaveOrderCostSnapshot(businessId, orderId, snapshot) {
  return dakinisWithTransaction((tx) => dakinisSaveOrderCostSnapshotTx(tx, businessId, orderId, snapshot));
}

/**
 * A line already in the kitchen was prepared wrong and has not been paid.
 * It drops off the bill. Its recipe is wasted once. The sale deduct later skips it.
 */
export async function dakinisApplyPrepErrorForOrder(p) {
  const businessId = String(p?.businessId || "").trim();
  const orderId = String(p?.orderId || "").trim();
  const lineIndex = Number(p?.lineIndex);
  if (!businessId || !orderId) {
    return { error: { status: 400, code: "VALIDATION_ERROR", message: "Falta la comanda." } };
  }

  const [recipes, recipeSlugByMenuId] = await Promise.all([
    dakinisLoadRecipes(businessId),
    dakinisLoadMenuRecipeMap(businessId)
  ]);

  const result = await dakinisWithTransaction(async (tx) => {
    const row = await tx.queryOne(
      `SELECT payload, version FROM tenant_records WHERE id = ? AND business_id = ? AND entity = 'restaurant_order'`,
      [orderId, businessId]
    );
    if (!row) {
      return { error: { status: 404, code: "NOT_FOUND", message: "Comanda no encontrada" } };
    }
    let payload;
    try {
      payload = JSON.parse(row.payload || "{}");
    } catch {
      return { error: { status: 400, code: "VALIDATION_ERROR", message: "La comanda no se puede leer." } };
    }
    const previousVersion = Number(row.version) || 1;
    const previousPayload = { ...payload };
    const plan = dakinisPrepErrorPlan({ id: orderId, ...payload }, lineIndex);
    if (plan.error === "not_started") {
      return {
        error: {
          status: 409,
          code: "PREP_NOT_STARTED",
          message: "El plato todavía no entró en cocina."
        }
      };
    }
    if (plan.error === "closed") {
      return {
        error: {
          status: 409,
          code: "ORDER_CLOSED",
          message: "Una comanda cobrada o cerrada no registra un error de preparación."
        }
      };
    }
    if (plan.error === "line") {
      return { error: { status: 400, code: "VALIDATION_ERROR", message: "Esa línea no está en la comanda." } };
    }
    if (plan.skipped) return { order: { id: orderId, ...payload }, skipped: true };

    const preview = dakinisPreviewSaleDeduct(
      { id: orderId, lines: [{ ...plan.line, prepError: false }] },
      recipeSlugByMenuId,
      recipes
    );
    for (const [slug, qty] of Object.entries(preview.needed)) {
      if (!(qty > 0)) continue;
      const item = await tx.queryOne(
        `SELECT id FROM tenant_stock_items WHERE business_id = ? AND slug = ?`,
        [businessId, slug]
      );
      if (!item) continue;
      const referenceId = dakinisPrepErrorReference(orderId, plan.index, slug);
      const id = `sm_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const inserted = await tx.run(
        `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
         SELECT ?, ?, ?, ?, 'merma', ?
         WHERE NOT EXISTS (
           SELECT 1 FROM tenant_stock_movements WHERE business_id = ? AND reference_id = ?
         )`,
        [id, businessId, item.id, -qty, referenceId, businessId, referenceId]
      );
      if ((inserted?.changes ?? 0) < 1) continue;
      await tx.run(
        `UPDATE tenant_stock_items
            SET quantity = quantity + ?, updated_at = ${dakinisSqlTimestampNow()}
          WHERE id = ? AND business_id = ?`,
        [-qty, item.id, businessId]
      );
    }

    const lines = payload.lines.map((line, index) => (index === plan.index ? { ...line, prepError: true } : line));
    const subtotal = Math.round(dakinisChargeableSubtotal(lines) * 100) / 100;
    payload.lines = lines;
    payload.subtotal = subtotal;
    payload.total = Math.round((subtotal + Number(payload.tax || 0)) * 100) / 100;
    const now = new Date().toISOString();
    const updated = await tx.run(
      `UPDATE tenant_records
       SET payload = ?, updated_at = ?, version = version + 1
       WHERE id = ? AND business_id = ? AND entity = 'restaurant_order' AND version = ?`,
      [JSON.stringify(payload), now, orderId, businessId, previousVersion]
    );
    if ((updated?.changes ?? 0) < 1) {
      return {
        error: {
          status: 409,
          code: "VERSION_CONFLICT",
          message: "Otro cambio ya guardó esta comanda. Recarga y vuelve a aplicar el tuyo."
        }
      };
    }
    await tx.run(
      `INSERT INTO tenant_record_audit
        (record_id, business_id, entity, actor_id, action, previous_version, new_version, previous_payload, new_payload, request_id)
       VALUES (?, ?, 'restaurant_order', ?, 'order.prep_error', ?, ?, ?, ?, ?)`,
      [
        orderId,
        businessId,
        String(p?.actorUserId || "system"),
        previousVersion,
        previousVersion + 1,
        JSON.stringify(previousPayload),
        JSON.stringify(payload),
        p?.requestId != null ? String(p.requestId) : null
      ]
    );
    return {
      order: {
        id: orderId,
        ...payload,
        version: previousVersion + 1,
        updatedAt: now
      }
    };
  });

  if (!result?.error) {
    const { dakinisSyncLowStockToHub } = await import("../../api/tenant-restaurant.js");
    await dakinisSyncLowStockToHub(businessId).catch(() => {});
  }
  return result;
}

/**
 * Cancel restores stock only if the order never reached the kitchen.
 * After cocina/lista/entregada the sale lines are reclassified as waste, with no second deduction.
 * Each restore points at its source movement so a retry finishes the lines still missing.
 * @param {{ businessId: string, orderId: string, from?: string }} p
 */
export async function dakinisApplySaleRestoreForOrder(p) {
  const businessId = String(p?.businessId || "").trim();
  const orderId = String(p?.orderId || "").trim();
  const deductRef = dakinisSaleDeductReferenceId(orderId);
  if (!businessId || !deductRef) {
    return { skipped: true, reason: "missing_ids" };
  }

  const like = `SaleRestore:${dakinisLikeLiteral(orderId)}:%`;
  const legacyRef = `SaleRestore:${orderId}`;
  const rows = await dakinisQueryAll(
    `SELECT id, stock_item_id, delta, reason, reference_id
       FROM tenant_stock_movements
      WHERE business_id = ? AND (reference_id = ? OR reference_id = ? OR reference_id LIKE ? ESCAPE '\\')`,
    [businessId, deductRef, legacyRef, like]
  );
  const preview = dakinisPreviewSaleRestore(
    orderId,
    rows.map((row) => ({
      id: row.id,
      stockItemId: row.stock_item_id,
      delta: row.delta,
      reason: row.reason,
      referenceId: row.reference_id
    })),
    { kitchenReached: dakinisOrderReachedKitchen(p?.from) }
  );
  if (!preview.ok) return preview;

  if (preview.action === "reclassify") {
    await dakinisWithTransaction(async (tx) => {
      for (const line of preview.lines) {
        await tx.run(
          `UPDATE tenant_stock_movements SET reason = 'merma' WHERE id = ? AND business_id = ? AND reason <> 'merma'`,
          [line.movementId, businessId]
        );
      }
    });
    return { ok: true, action: "reclassify", lines: preview.lines };
  }

  const restored = [];
  await dakinisWithTransaction(async (tx) => {
    for (const line of preview.lines) {
      const id = `sm_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const inserted = await tx.run(
        `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
         SELECT ?, ?, ?, ?, 'venta-anulada', ?
         WHERE NOT EXISTS (
           SELECT 1 FROM tenant_stock_movements WHERE business_id = ? AND reference_id = ?
         )`,
        [id, businessId, line.stockItemId, line.quantity, line.referenceId, businessId, line.referenceId]
      );
      if ((inserted?.changes ?? 0) < 1) continue;
      await tx.run(
        `UPDATE tenant_stock_items
            SET quantity = quantity + ?, updated_at = ${dakinisSqlTimestampNow()}
          WHERE id = ? AND business_id = ?`,
        [line.quantity, line.stockItemId, businessId]
      );
      restored.push(line);
    }
  });
  return { ok: true, action: "restore", restored };
}

function dakinisLikeLiteral(value) {
  return String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

let saleDeductRegistered = false;

/** Register once from hospitality event bootstrap. */
export function dakinisRegisterSaleDeductListener() {
  if (saleDeductRegistered) return;
  saleDeductRegistered = true;
  dakinisHospitalityOn(DAKINIS_HOSPITALITY_EVENTS.OrderPaid, (p) => {
    dakinisApplySaleDeductForOrder(p).catch((err) => {
      console.warn(
        "[hospitality:sale-deduct]",
        err instanceof Error ? err.message : err
      );
    });
  });
  dakinisHospitalityOn(DAKINIS_HOSPITALITY_EVENTS.Cancelled, (p) => {
    dakinisApplySaleRestoreForOrder(p).catch((err) => {
      console.warn(
        "[hospitality:sale-restore]",
        err instanceof Error ? err.message : err
      );
    });
  });
}
