/**
 * Internal → Core live Hub Inventario/Ops counts (service key, by tenant slug).
 */

import { dakinisQueryOne, dakinisQueryAll } from "../db/query.js";
import { dakinisJsonError, dakinisJsonSuccess } from "./responses.js";
import { dakinisOrdersList } from "../modules/hospitality/OrderService.js";
import { dakinisCountOpenRestaurantOrders } from "../modules/hospitality/OrderService.js";

function dakinisRequireInternalKey(req) {
  const expected = String(
    process.env.DAKINIS_INTERNAL_SERVICE_KEY ||
      process.env.DAKINIS_INTERNAL_API_KEY ||
      process.env.INTERNAL_API_KEY ||
      ""
  ).trim();
  if (!expected) {
    return dakinisJsonError(503, "SERVICE_AUTH_NOT_CONFIGURED", "Internal API key no configurada");
  }
  const header = String(req.headers.authorization || "");
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const alt = String(req.headers["x-internal-api-key"] || "").trim();
  if (token !== expected && alt !== expected) {
    return dakinisJsonError(401, "UNAUTHORIZED", "Token interno invalido");
  }
  return null;
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {URL} url
 */
export async function dakinisHandleInternalHubOpsSummary(req, url) {
  const authErr = dakinisRequireInternalKey(req);
  if (authErr) return authErr;

  const slug = String(url.searchParams.get("slug") || "").trim().toLowerCase();
  if (!slug) {
    return dakinisJsonError(400, "VALIDATION", "slug required");
  }

  const business = await dakinisQueryOne(
    `SELECT id, slug, name, type FROM business WHERE lower(slug) = ? LIMIT 1`,
    [slug]
  );
  if (!business?.id) {
    return dakinisJsonError(404, "NOT_FOUND", "Negocio no encontrado");
  }

  const lowRows = await dakinisQueryAll(
    `SELECT id, quantity, min_quantity FROM tenant_stock_items
     WHERE business_id = ? AND quantity <= min_quantity`,
    [business.id]
  );
  let criticalCount = 0;
  let warningCount = 0;
  for (const row of lowRows || []) {
    const qty = Number(row.quantity);
    if (Number.isFinite(qty) && qty <= 0) criticalCount += 1;
    else warningCount += 1;
  }

  const orders = await dakinisOrdersList(business.id);
  const openOrders = dakinisCountOpenRestaurantOrders(orders);
  const at = new Date().toISOString();

  return dakinisJsonSuccess(
    {
      workspaceSlug: business.slug,
      lowStockCount: (lowRows || []).length,
      criticalCount,
      warningCount,
      openOrdersCount: openOrders,
      at,
      source: "core-live",
    },
    business.type,
    { businessId: business.id, businessSlug: business.slug }
  );
}
