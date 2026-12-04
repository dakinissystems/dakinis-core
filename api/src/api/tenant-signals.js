import { dakinisQueryAll, dakinisQueryOne } from "../db/query.js";
import { DAKINIS_ENTITY_BY_BUSINESS_TYPE } from "./contracts.js";
import { dakinisCountOpenRestaurantOrders } from "../modules/hospitality/OrderService.js";

function dakinisParseRecordPayload(row) {
  try {
    return JSON.parse(row.payload);
  } catch {
    return null;
  }
}

async function dakinisCountOrZero(sql, params) {
  try {
    const row = await dakinisQueryOne(sql, params);
    return Number(row?.c) || 0;
  } catch {
    return 0;
  }
}

function dakinisDaysAgoIso(days) {
  return new Date(Date.now() - days * 86400000).toISOString();
}

const HOSPITALITY_TYPES = new Set([
  "restaurante",
  "burger",
  "pizzeria",
  "bar",
  "cafeteria",
  "heladeria",
  "foodtruck"
]);

/**
 * @param {string} businessId
 * @param {string} businessType
 */
export async function dakinisGatherTenantSignals(businessId, businessType) {
  const entity = DAKINIS_ENTITY_BY_BUSINESS_TYPE[businessType];
  const records =
    entity && entity !== "_platform"
      ? await dakinisQueryAll(
          `SELECT payload, created_at FROM tenant_records WHERE business_id = ? AND entity = ?`,
          [businessId, entity]
        )
      : [];

  const weekAgo = dakinisDaysAgoIso(7);
  const activities7d = records.filter((r) => String(r.created_at) >= weekAgo).length;

  const stockAlertsRow = await dakinisQueryOne(
    `SELECT COUNT(*) AS c FROM tenant_supply_alerts WHERE business_id = ? AND severity IN ('warning', 'critical')`,
    [businessId]
  );
  const stockAlerts = Number(stockAlertsRow?.c) || 0;

  // I-7: critical = qty≤0 · warning = 0<qty≤min · lowStock = sum (same as StockSummary / Hub).
  const lowStockSplit = await dakinisQueryOne(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN quantity <= 0 THEN 1 ELSE 0 END) AS critical,
       SUM(CASE WHEN quantity > 0 THEN 1 ELSE 0 END) AS warning
     FROM tenant_stock_items
     WHERE business_id = ? AND quantity <= min_quantity`,
    [businessId]
  );
  const lowStock = Number(lowStockSplit?.total) || 0;
  const lowStockCritical = Number(lowStockSplit?.critical) || 0;
  const lowStockWarning = Number(lowStockSplit?.warning) || 0;

  // DEV-006C / I-5: OrderService persists entity=restaurant_order; legacy seed used comanda.
  // Copérnico is heladeria — must not require businessType===restaurante only.
  let openOrders = 0;
  if (HOSPITALITY_TYPES.has(String(businessType || "").toLowerCase())) {
    const orderRows = await dakinisQueryAll(
      `SELECT payload FROM tenant_records
       WHERE business_id = ? AND entity IN ('restaurant_order', 'comanda')
       ORDER BY created_at DESC LIMIT 200`,
      [businessId]
    );
    const orders = orderRows.map(dakinisParseRecordPayload).filter(Boolean);
    openOrders = dakinisCountOpenRestaurantOrders(orders);
  }

  const usersRow = await dakinisQueryOne(`SELECT COUNT(*) AS c FROM users WHERE business_id = ?`, [businessId]);
  const users = Number(usersRow?.c) || 1;

  const deliveriesRow = await dakinisQueryOne(
    `SELECT COUNT(*) AS c FROM tenant_supply_deliveries WHERE business_id = ?`,
    [businessId]
  );
  const surplusItems = await dakinisCountOrZero(
    `SELECT COUNT(*) AS c FROM tenant_stock_items WHERE business_id = ? AND min_quantity > 0 AND quantity >= min_quantity * 2`,
    [businessId]
  );
  const linkedRecipes = await dakinisCountOrZero(
    `SELECT COUNT(*) AS c FROM tenant_recipes WHERE business_id = ?`,
    [businessId]
  );

  return {
    crmContacts: records.length,
    activities7d,
    reservations7d: activities7d,
    openOrders,
    stockAlerts: stockAlerts + lowStock,
    lowStock,
    lowStockCritical,
    lowStockWarning,
    supplyAlerts: stockAlerts,
    deliveries: Number(deliveriesRow?.c) || 0,
    surplusItems,
    linkedRecipes,
    seasonalityKnown: false,
    users,
    onboardingCompleted: records.length > 0
  };
}
