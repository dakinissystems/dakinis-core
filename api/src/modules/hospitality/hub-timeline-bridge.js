/**
 * Hospitality → Hub Mi día: map domain events to hub.timeline via Internal POST /events.
 * ADR-014 in-process bus → platform timeline (sale.*, order.*, stock.low).
 */

import { dakinisCurrentActorToken } from "../../api/request-id.js";
import { dakinisQueryOne } from "../../db/query.js";
import {
  dakinisInternalConfigured,
  dakinisInternalRequest,
} from "../../lib/internal-client.js";
import {
  DAKINIS_HOSPITALITY_EVENTS,
  dakinisHospitalityOn,
} from "./events.js";

const PENDING_STATUSES = new Set(["nueva", "cocina", "lista", "pending", "open"]);

const IDENTITY_KEYS = ["userId", "user_id", "platformUserId", "tenantId", "businessId"];

/**
 * El evento no nombra personas. Internal atribuye el userId al JWT y copia
 * la fila a los miembros de ese workspace. Sin JWT, X-Dakinis-Worker + workspaceSlug
 * permite fan-out de resúmenes (stock/order.summary) a los miembros del slug.
 * @param {string} event
 * @param {object} payload
 * @param {string} actorToken
 * @param {{ workerKey?: string }} [opts]
 */
export function dakinisHospitalityHubEventRequest(event, payload, actorToken, opts = {}) {
  const token = String(actorToken || "").trim();
  const workerKey = String(opts.workerKey || "").trim();
  const allowServiceOnly = opts.allowServiceOnly === true;
  if (!token && !workerKey && !allowServiceOnly) return null;
  const clean = { ...(payload && typeof payload === "object" ? payload : {}), product: "core" };
  for (const key of IDENTITY_KEYS) delete clean[key];
  const headers = {
    "Content-Type": "application/json",
  };
  if (token) headers["X-Dakinis-Actor"] = token;
  else if (workerKey) headers["X-Dakinis-Worker"] = workerKey;
  return {
    headers,
    body: {
      event,
      source: "core-hospitality",
      payload: clean,
    },
  };
}

async function loadOrderSnapshot(businessId, orderId) {
  if (!orderId) return null;
  try {
    const row = await dakinisQueryOne(
      `SELECT payload FROM tenant_records WHERE id = ? AND business_id = ? AND entity = 'restaurant_order'`,
      [orderId, businessId]
    );
    if (!row?.payload) return null;
    return typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload;
  } catch {
    return null;
  }
}

/**
 * @param {string} event
 * @param {object} payload
 * @param {string} userId
 */
async function resolveBusinessSlug(businessId) {
  if (!businessId) return "";
  try {
    const row = await dakinisQueryOne(`SELECT slug FROM business WHERE id = ?`, [businessId]);
    return String(row?.slug || "").trim();
  } catch {
    return "";
  }
}

/**
 * @param {string} event
 * @param {object} payload
 * @param {string} businessId
 * @param {{ preferWorker?: boolean }} [opts]
 */
async function postHubEvent(event, payload, businessId, opts = {}) {
  const slug = await resolveBusinessSlug(businessId);
  const workerKey = String(process.env.DAKINIS_WORKER_KEY || "").trim();
  const actor = dakinisCurrentActorToken();
  // Resúmenes agregados: sin persona (worker o solo service key + workspaceSlug).
  // Resto: actor si hay; si no, worker como fallback.
  const summaryNoPerson = Boolean(opts.preferWorker);
  const useWorker = summaryNoPerson
    ? Boolean(workerKey)
    : !actor && Boolean(workerKey);
  const request = dakinisHospitalityHubEventRequest(
    event,
    { ...payload, ...(slug ? { workspaceSlug: slug } : {}) },
    summaryNoPerson || useWorker ? "" : actor,
    {
      workerKey: useWorker ? workerKey : "",
      allowServiceOnly: summaryNoPerson && !workerKey && Boolean(slug),
    }
  );
  if (!request) return { skipped: true, reason: "no_actor" };
  if (!dakinisInternalConfigured()) {
    return { skipped: true, reason: "internal_not_configured" };
  }
  try {
    const res = await dakinisInternalRequest("/events", {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
    });
    if (!res.ok) {
      console.warn("[hospitality:hub-bridge] POST /events", event, res.status, res.data);
      // Si el actor IdP falla (401) y hay worker, reintentar como publicación de servicio.
      if (
        !useWorker &&
        workerKey &&
        (res.status === 401 || res.status === 403) &&
        (event === "stock.summary" || event === "order.summary")
      ) {
        const retry = dakinisHospitalityHubEventRequest(
          event,
          { ...payload, ...(slug ? { workspaceSlug: slug } : {}) },
          "",
          { workerKey }
        );
        if (retry) {
          const again = await dakinisInternalRequest("/events", {
            method: "POST",
            headers: retry.headers,
            body: JSON.stringify(retry.body),
          });
          if (!again.ok) {
            console.warn("[hospitality:hub-bridge] POST /events retry worker", event, again.status, again.data);
          }
          return again;
        }
      }
    }
    return res;
  } catch (err) {
    console.warn(
      "[hospitality:hub-bridge] emit failed:",
      event,
      err instanceof Error ? err.message : err
    );
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function onOrderCreated(p) {
  const order = await loadOrderSnapshot(p.businessId, p.orderId);
  const status = String(p.status || order?.status || "nueva");
  await postHubEvent(
    "order.pending",
    {
      status: PENDING_STATUSES.has(status) ? "pending" : status,
      orderId: p.orderId,
      amount: Number(order?.total ?? p.total ?? 0) || undefined,
      label: order?.customerName || p.orderId,
      channel: p.channel || order?.channel,
    },
    p.businessId
  );
}

/** Cierra el contador Hub (latest-per-orderId): sin esto, order.pending histórico infla Operaciones (DEV-005 I-5). */
async function emitOrderResolved(p, order, statusOverride) {
  await postHubEvent(
    "order.completed",
    {
      status: statusOverride || "resolved",
      orderId: p.orderId,
      amount: Number(order?.total ?? p.total ?? 0) || undefined,
      from: p.from,
      to: p.to || statusOverride || "resolved",
      label: order?.customerName || p.orderId,
      channel: order?.channel || p.channel,
    },
    p.businessId
  );
}

async function onOrderStatusChanged(p) {
  const to = String(p.to || "").toLowerCase();
  const order = await loadOrderSnapshot(p.businessId, p.orderId);
  if (PENDING_STATUSES.has(to)) {
    await postHubEvent(
      "order.pending",
      {
        status: "pending",
        orderId: p.orderId,
        amount: Number(order?.total ?? 0) || undefined,
        from: p.from,
        to,
        label: order?.customerName || p.orderId,
      },
      p.businessId
    );
    return;
  }
  await emitOrderResolved(p, order, to || "resolved");
}

async function onOrderPaid(p) {
  const order = await loadOrderSnapshot(p.businessId, p.orderId);
  const amount = Number(order?.total ?? p.total ?? 0);
  await postHubEvent(
    "sale.completed",
    {
      amount,
      orderId: p.orderId,
      label: order?.customerName || p.orderId,
      channel: order?.channel,
    },
    p.businessId
  );
  // sale.completed no baja core_orders_pending (solo order%): marcar pedido resuelto.
  await emitOrderResolved(p, order, "resolved");
}

async function onStockReduced(p) {
  const qty = Number(p.quantity);
  const min = Number(p.minQuantity ?? p.min_quantity);
  const isLow =
    p.lowStock === true ||
    (Number.isFinite(qty) && Number.isFinite(min) && qty <= min);
  if (!isLow && p.force !== true) return;
  await postHubEvent(
    "stock.low",
    {
      sku: p.sku || p.slug || p.stockId,
      label: p.name || p.sku || p.slug,
      quantity: qty,
      minQuantity: min,
    },
    p.businessId
  );
}

/** DEV-006C / I-7: live count + critical/warning split for Hub Inventario / Atención. */
async function onStockSummary(p) {
  const count = Number(p.count);
  if (!Number.isFinite(count) || count < 0) return { skipped: true, reason: "invalid_count" };
  const criticalCount = Number(p.criticalCount);
  const warningCount = Number(p.warningCount);
  return postHubEvent(
    "stock.summary",
    {
      count,
      ...(Number.isFinite(criticalCount) && criticalCount >= 0 ? { criticalCount } : {}),
      ...(Number.isFinite(warningCount) && warningCount >= 0 ? { warningCount } : {}),
      at: p.at || new Date().toISOString(),
      source: "tenant_stock_items",
    },
    p.businessId,
    { preferWorker: true }
  );
}

/** DEV-006C: single live count for Hub Operaciones widget. */
async function onOrderSummary(p) {
  const count = Number(p.count);
  if (!Number.isFinite(count) || count < 0) return { skipped: true, reason: "invalid_count" };
  return postHubEvent(
    "order.summary",
    {
      count,
      status: "pending",
      at: p.at || new Date().toISOString(),
      source: "restaurant_orders",
    },
    p.businessId,
    { preferWorker: true }
  );
}

let registered = false;

/** Register once — call from hospitality HTTP bootstrap. */
export function dakinisRegisterHospitalityHubTimelineBridge() {
  if (registered) return;
  registered = true;
  dakinisHospitalityOn(DAKINIS_HOSPITALITY_EVENTS.OrderCreated, (p) => {
    onOrderCreated(p).catch(() => {});
  });
  dakinisHospitalityOn(DAKINIS_HOSPITALITY_EVENTS.OrderStatusChanged, (p) => {
    onOrderStatusChanged(p).catch(() => {});
  });
  dakinisHospitalityOn(DAKINIS_HOSPITALITY_EVENTS.OrderPaid, (p) => {
    onOrderPaid(p).catch(() => {});
  });
  dakinisHospitalityOn(DAKINIS_HOSPITALITY_EVENTS.StockReduced, (p) => {
    onStockReduced(p).catch(() => {});
  });
  // Return the promise so emitAsync (dashboard/inventario sync) can await Hub POST.
  dakinisHospitalityOn(DAKINIS_HOSPITALITY_EVENTS.StockSummary, (p) => onStockSummary(p));
  dakinisHospitalityOn(DAKINIS_HOSPITALITY_EVENTS.OrderSummary, (p) => onOrderSummary(p));
}
