/**
 * InventoryService — facade + contrato spike inventario inteligente (2026-12-04).
 *
 * Hoy: stock/scan/purchase/production viven en api/tenant-restaurant.js.
 * Spike: contrato de descuento BOM al cobrar (sin wire completo a OrderPaid).
 *
 * Diseño aprobado en docs/TEMP-OPORTUNIDADES-FUNCIONALES.md §10:
 * 1. Mapear menuId → recipeSlug vía tenant_menu_items.meta_json.recipeSlug
 * 2. Escuchar OrderPaid (ADR-014); no acoplar deduct dentro de OrderService
 * 3. plan = dakinisRestaurantSalePlanFromOrderLines (1 venta = 1 batch)
 * 4. Movimientos con reference_id = SaleDeduct:{orderId} (idempotente)
 * 5. Modo v1: soft (no bloquea cobro); unresolved = skip + log
 *
 * @see shared/catalog/restaurant-kitchen.js — dakinisRestaurantSalePlanFromOrderLines
 */

import {
  dakinisMenuMetaRecipeSlug,
  dakinisRestaurantPlanConsumption,
  dakinisRestaurantSalePlanFromOrderLines,
  dakinisSaleDeductReferenceId
} from "@dakinis/shared/catalog/restaurant-kitchen.js";

export const DAKINIS_INVENTORY_SERVICE = {
  /** @deprecated use tenant-restaurant stock handlers until Phase 2 move */
  note: "Stock/scan/purchase remain in api/tenant-restaurant.js; sale deduct listens to OrderPaid (spike)"
};

/**
 * Resuelve mapa menuId → recipeSlug desde filas de menú (id + meta_json parseado).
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
 * Calcula consumo previsto de un pedido cobrado (puro; sin tocar DB).
 * @param {{ lines?: Array }} order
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
 * Wire pendiente (no registrar hasta decisión piloto / flag):
 * dakinisHospitalityOn(OrderPaid, async (p) => {
 *   if already moved for SaleDeduct:{orderId} → return
 *   preview → dakinisAdjustStock(-qty, reason: "venta", referenceId)
 *   emit StockReduced (ya lo hace adjust)
 * })
 */
export const DAKINIS_SALE_DEDUCT_WIRE = {
  event: "OrderPaid",
  referencePrefix: "SaleDeduct:",
  modeDefault: "off", // off | soft | hard
  status: "spike_designed"
};
