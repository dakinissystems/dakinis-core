import { randomUUID } from "node:crypto";
import { dakinisQueryAll, dakinisQueryOne, dakinisRun } from "../../db/query.js";
import { dakinisWriteTenantRecordVersioned } from "../../lib/tenant-record-write.js";
import {
  DAKINIS_HOSPITALITY_EVENTS,
  dakinisHospitalityEmit,
  dakinisHospitalityEmitAsync
} from "./events.js";
import { dakinisApplyPriceListToLines } from "./PriceListService.js";
import { dakinisOrderTableMove } from "@dakinis/shared/catalog/restaurant-floor.js";
import {
  DAKINIS_DAY_ORDERS_LIMIT,
  dakinisChargeableSubtotal,
  dakinisOrderEditPlan,
  dakinisOrdersInWindow,
  dakinisSoldOutLineNames
} from "@dakinis/shared/catalog/restaurant-kitchen.js";
import { dakinisMenuListItems } from "./MenuService.js";
import { dakinisApplyPrepErrorForOrder } from "./InventoryService.js";

export const ENTITY_ORDER = "restaurant_order";
export const ENTITY_INVOICE = "restaurant_invoice";

function dakinisNewId(prefix) {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function dakinisParsePayload(row) {
  const version = Number(row?.version);
  const meta = {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
    version: Number.isFinite(version) && version > 0 ? version : 1
  };
  try {
    return { ...JSON.parse(row.payload || "{}"), ...meta };
  } catch {
    return meta;
  }
}

async function dakinisPersistOrderChange({
  businessId,
  orderId,
  current,
  next,
  action,
  actorUserId,
  requestId
}) {
  const previousVersion = Number(current.version) || 1;
  const { id: _id, createdAt: _c, updatedAt: _u, version: _v, ...previousPayload } = current;
  const { id: __id, createdAt: __c, updatedAt: __u, version: __v, ...nextPayload } = next;
  const written = await dakinisWriteTenantRecordVersioned({
    businessId,
    entity: ENTITY_ORDER,
    recordId: orderId,
    previousVersion,
    previousPayload,
    nextPayload,
    actorId: actorUserId,
    action,
    requestId
  });
  if (written.error) return written;
  return {
    order: {
      id: orderId,
      ...nextPayload,
      version: written.version,
      updatedAt: written.updatedAt,
      createdAt: current.createdAt
    }
  };
}

function dakinisNextNumber(rows, field) {
  let max = 0;
  for (const row of rows) {
    const p = dakinisParsePayload(row);
    const n = Number(p[field] || 0);
    if (n > max) max = n;
  }
  return max + 1;
}

function dakinisSumLines(lines = []) {
  return lines.reduce((acc, l) => acc + Number(l.qty || 0) * Number(l.unitPrice || 0), 0);
}

export async function dakinisOrdersList(businessId) {
  const rows = await dakinisQueryAll(
    `SELECT id, payload, created_at, updated_at, version FROM tenant_records
     WHERE business_id = ? AND entity = ?
     ORDER BY created_at DESC LIMIT 80`,
    [businessId, ENTITY_ORDER]
  );
  return rows.map(dakinisParsePayload);
}

/** Cierre del día: más allá de las 80 de la sala. No avisa al Hub. */
export async function dakinisOrdersForWindow(businessId, fromMs, toMs) {
  const rows = await dakinisQueryAll(
    `SELECT id, payload, created_at, updated_at, version FROM tenant_records
     WHERE business_id = ? AND entity = ?
     ORDER BY created_at DESC LIMIT ?`,
    [businessId, ENTITY_ORDER, DAKINIS_DAY_ORDERS_LIMIT]
  );
  const parsed = rows.map(dakinisParsePayload);
  return dakinisOrdersInWindow(parsed, fromMs, toMs, parsed.length, DAKINIS_DAY_ORDERS_LIMIT);
}

/** Same open-order rule as tenant-signals / Panel (DEV-006C). */
export function dakinisCountOpenRestaurantOrders(orders = []) {
  return orders.filter((p) => {
    if (!p) return false;
    const st = String(p.status || p.estado || "").toLowerCase();
    if (!st) return false;
    return st !== "entregada" && st !== "cancelada" && st !== "cerrada" && !/cancel/i.test(st);
  }).length;
}

/** Emit live open-order COUNT for Hub Operaciones (await Hub POST). */
export async function dakinisSyncOrderSummaryToHub(businessId) {
  const orders = await dakinisOrdersList(businessId);
  const count = dakinisCountOpenRestaurantOrders(orders);
  const slot = new Date().toISOString().slice(0, 16); // YYYY-MM-DDTHH:MM
  const hub = await dakinisHospitalityEmitAsync(DAKINIS_HOSPITALITY_EVENTS.OrderSummary, {
    businessId,
    count,
    at: new Date().toISOString(),
    // Include count so a same-minute change is not collapsed by outbox idempotency.
    eventId: `OrderSummary:${businessId}:${slot}:${count}`
  });
  return { count, hub };
}

/**
 * Idempotencia delivery: busca pedido por provider + external_order_id.
 * @param {string} businessId
 * @param {string} providerId
 * @param {string} externalOrderId
 */
export async function dakinisOrdersFindByExternalId(businessId, providerId, externalOrderId) {
  const ext = String(externalOrderId || "").trim();
  if (!ext) return null;
  const provider = String(providerId || "").toLowerCase();
  const orders = await dakinisOrdersList(businessId);
  return (
    orders.find((o) => {
      if (String(o.externalOrderId || "") !== ext) return false;
      const p = String(o.externalProvider || o.channel || "").toLowerCase();
      return !provider || p === provider || p === provider.replace("eats", "");
    }) || null
  );
}

/**
 * @param {string} businessId
 * @param {object} body
 * @param {{ venueName?: string }} [ctx]
 */
export async function dakinisOrdersCreate(businessId, body, ctx = {}) {
  let lines = Array.isArray(body.lines) ? body.lines : [];
  if (!lines.length) {
    return { error: { status: 400, code: "VALIDATION_ERROR", message: "La comanda necesita al menos un plato" } };
  }

  const menu = await dakinisMenuListItems(businessId);
  const soldOutIds = menu.filter((item) => item.soldOut).map((item) => item.id);
  const blocked = dakinisSoldOutLineNames(lines, soldOutIds);
  if (blocked.length) {
    return {
      error: {
        status: 409,
        code: "DISH_SOLD_OUT",
        message: `Agotado: ${blocked.join(", ")}. No entra en la comanda.`
      }
    };
  }

  const channel = body.channel || "salon";
  // Tarifas por canal: resuelve precio si falta unitPrice o si viene de delivery (forcePriceList)
  lines = await dakinisApplyPriceListToLines(businessId, lines, channel, {
    force: body.forcePriceList === true || Boolean(body.externalProvider)
  });

  const existing = await dakinisQueryAll(
    `SELECT id, payload FROM tenant_records WHERE business_id = ? AND entity = ?`,
    [businessId, ENTITY_ORDER]
  );
  const orderNumber = dakinisNextNumber(existing, "orderNumber");
  const subtotal = dakinisSumLines(lines);
  const total = Math.round((subtotal + Number(body.tax || 0)) * 100) / 100;

  const payload = {
    orderNumber,
    channel,
    table: String(body.table || "").trim(),
    customerName: String(body.customerName || "Cliente").trim() || "Cliente",
    status: "nueva",
    notes: String(body.notes || "").trim(),
    lines: lines.map((l) => ({
      menuId: l.menuId,
      name: l.name,
      qty: Number(l.qty) || 1,
      unitPrice: Number(l.unitPrice) || 0,
      notes: String(l.notes || "").trim(),
      priceListKey: l.priceListKey,
      priceSource: l.priceSource
    })),
    subtotal,
    tax: Number(body.tax || 0),
    total,
    venueName: ctx.venueName || "",
    delivery: body.delivery || null,
    payment: body.payment || null,
    externalOrderId: body.externalOrderId || null,
    externalProvider: body.externalProvider || null
  };

  const id = dakinisNewId("ord");
  const createdAt = new Date().toISOString();
  await dakinisRun(
    `INSERT INTO tenant_records (id, business_id, entity, payload, updated_at, version) VALUES (?, ?, ?, ?, ?, 1)`,
    [id, businessId, ENTITY_ORDER, JSON.stringify(payload), createdAt]
  );

  const order = { id, ...payload, createdAt, updatedAt: createdAt, version: 1 };
  dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.OrderCreated, {
    businessId,
    orderId: id,
    status: payload.status,
    channel: payload.channel,
    total: payload.total
  });
  await dakinisSyncOrderSummaryToHub(businessId).catch(() => {});
  return { order };
}

async function dakinisApplyOrderEdit(businessId, orderId, current, edit, opts = {}) {
  const plan = dakinisOrderEditPlan(current, edit);
  if (plan.error === "closed") {
    return {
      error: {
        status: 409,
        code: "ORDER_CLOSED",
        message: "Una comanda cobrada o cerrada no se modifica."
      }
    };
  }
  if (plan.error === "decrease") {
    return {
      error: {
        status: 409,
        code: "LINE_LOCKED",
        message: "No se quitan platos de una comanda enviada. Si se preparó mal, márcalo como error de preparación."
      }
    };
  }
  if (plan.error) {
    return { error: { status: 400, code: "VALIDATION_ERROR", message: "La modificación no tiene platos ni notas válidas." } };
  }

  const menu = await dakinisMenuListItems(businessId);
  const byId = new Map(menu.map((item) => [item.id, item]));
  const additions = [];
  for (const line of Array.isArray(edit.addLines) ? edit.addLines : []) {
    const item = byId.get(String(line.menuId).trim());
    if (!item) {
      return { error: { status: 400, code: "VALIDATION_ERROR", message: "Ese plato no está en la carta." } };
    }
    additions.push({
      menuId: item.id,
      name: item.name,
      qty: Number(line.qty),
      notes: String(line.notes || "").trim()
    });
  }
  const blocked = dakinisSoldOutLineNames(additions, menu.filter((item) => item.soldOut).map((item) => item.id));
  if (blocked.length) {
    return {
      error: {
        status: 409,
        code: "DISH_SOLD_OUT",
        message: `Agotado: ${blocked.join(", ")}. No entra en la comanda.`
      }
    };
  }
  const priced = additions.length
    ? await dakinisApplyPriceListToLines(businessId, additions, current.channel || "salon", { force: true })
    : [];
  if (priced.some((line) => !(Number(line.unitPrice) > 0))) {
    return { error: { status: 400, code: "VALIDATION_ERROR", message: "Ese plato no tiene precio." } };
  }

  const qtyUpdates = [];
  for (const change of Array.isArray(edit.lineQty) ? edit.lineQty : []) {
    const index = Number(change?.index);
    const qty = Number(change?.qty);
    if (!Number.isInteger(index)) continue;
    qtyUpdates.push({ index, qty });
  }
  const noteUpdates = [];
  for (const note of Array.isArray(edit.lineNotes) ? edit.lineNotes : []) {
    const index = Number(note?.index);
    if (!Number.isInteger(index) || typeof note?.notes !== "string") continue;
    noteUpdates.push({ index, notes: note.notes.trim() });
  }
  let lines = (Array.isArray(current.lines) ? current.lines : []).map((line, index) => {
    const qty = qtyUpdates.find((row) => row.index === index);
    const note = noteUpdates.find((row) => row.index === index);
    if (!qty && !note) return { ...line };
    return {
      ...line,
      ...(qty ? { qty: qty.qty } : {}),
      ...(note ? { notes: note.notes } : {})
    };
  });
  for (const line of priced) {
    const next = {
      menuId: line.menuId,
      name: line.name,
      qty: line.qty,
      unitPrice: line.unitPrice,
      notes: String(line.notes || "").trim(),
      priceListKey: line.priceListKey,
      priceSource: line.priceSource
    };
    const same = lines.findIndex(
      (existing) => existing.menuId === next.menuId && existing.prepError !== true && !existing.notes && !next.notes
    );
    if (same >= 0) {
      lines = lines.map((existing, index) =>
        index === same ? { ...existing, qty: Number(existing.qty) + Number(next.qty) } : existing
      );
    } else {
      lines = [...lines, next];
    }
  }
  const subtotal = Math.round(dakinisChargeableSubtotal(lines) * 100) / 100;
  const next = {
    ...current,
    lines,
    subtotal,
    total: Math.round((subtotal + Number(current.tax || 0)) * 100) / 100,
    ...(edit.notes !== undefined ? { notes: String(edit.notes).trim() } : {})
  };
  const saved = await dakinisPersistOrderChange({
    businessId,
    orderId,
    current,
    next,
    action: "order.edit",
    actorUserId: opts.actorUserId,
    requestId: opts.requestId
  });
  if (saved.error) return saved;
  await dakinisSyncOrderSummaryToHub(businessId).catch(() => {});
  return saved;
}

/**
 * @param {string} businessId
 * @param {string} orderId
 * @param {object} body
 * @param {{ actorUserId?: string, requestId?: string }} [opts]
 */
export async function dakinisOrdersPatch(businessId, orderId, body, opts = {}) {
  const row = await dakinisQueryOne(
    `SELECT id, payload, created_at, updated_at, version FROM tenant_records WHERE id = ? AND business_id = ? AND entity = ?`,
    [orderId, businessId, ENTITY_ORDER]
  );
  if (!row) {
    return { error: { status: 404, code: "NOT_FOUND", message: "Comanda no encontrada" } };
  }

  const current = dakinisParsePayload(row);
  const prevStatus = current.status;
  if (body?.orderEdit && body.status === undefined && body.prepErrorLine === undefined) {
    return dakinisApplyOrderEdit(businessId, orderId, current, body.orderEdit, opts);
  }
  if (body && Object.prototype.hasOwnProperty.call(body, "prepErrorLine") && body.status === undefined) {
    return dakinisApplyPrepErrorForOrder({
      businessId,
      orderId,
      lineIndex: body.prepErrorLine,
      actorUserId: opts.actorUserId,
      requestId: opts.requestId
    });
  }
  if (prevStatus === "cancelada") {
    return {
      error: {
        status: 409,
        code: "ORDER_CANCELLED",
        message: "El pedido cancelado no se puede volver a cobrar. Crea un pedido nuevo."
      }
    };
  }
  const requestedTable = body.table !== undefined ? String(body.table).trim() : null;
  const changingStatus = Boolean(body.status) && body.status !== prevStatus;
  let tablePatch = null;
  if (requestedTable != null && requestedTable !== String(current.table || "").trim() && !changingStatus) {
    const move = dakinisOrderTableMove(current, requestedTable);
    if (move.error === "empty") {
      return { error: { status: 400, code: "VALIDATION_ERROR", message: "Elige una mesa." } };
    }
    if (move.error === "closed") {
      return {
        error: {
          status: 409,
          code: "ORDER_CLOSED",
          message: "Una comanda entregada no cambia de mesa."
        }
      };
    }
    if (!move.skipped) tablePatch = move.patch;
  }
  const delivering = body.status === "entregada" && prevStatus !== "entregada" && !current.deliveredAt;
  const next = {
    ...current,
    ...(delivering ? { deliveredAt: new Date().toISOString() } : {}),
    ...(body.status ? { status: body.status } : {}),
    ...(body.table !== undefined ? { table: String(body.table).trim() } : {}),
    ...(tablePatch?.customerName && body.customerName === undefined ? { customerName: tablePatch.customerName } : {}),
    ...(body.customerName !== undefined ? { customerName: String(body.customerName).trim() } : {}),
    ...(body.notes !== undefined ? { notes: String(body.notes).trim() } : {}),
    ...(body.payment !== undefined ? { payment: body.payment } : {}),
    ...(body.paymentMethod !== undefined
      ? {
          paymentMethod: body.paymentMethod,
          payment: {
            ...(current.payment && typeof current.payment === "object" ? current.payment : {}),
            ...(body.payment && typeof body.payment === "object" ? body.payment : {}),
            method: body.paymentMethod
          }
        }
      : {})
  };

  const saved = await dakinisPersistOrderChange({
    businessId,
    orderId,
    current,
    next,
    action: body.status && body.status !== prevStatus ? "order.status" : "order.patch",
    actorUserId: opts.actorUserId,
    requestId: opts.requestId
  });
  if (saved.error) return saved;

  if (body.status && body.status !== prevStatus) {
    dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.OrderStatusChanged, {
      businessId,
      orderId,
      from: prevStatus,
      to: body.status
    });
    if (body.status === "cocina") {
      dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.KitchenStarted, { businessId, orderId });
    }
    if (body.status === "lista") {
      dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.KitchenReady, { businessId, orderId });
    }
    const cancelling = body.status === "cancelada";
    if (!cancelling && body.status === "entregada") {
      dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.Delivered, { businessId, orderId });
      dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.OrderPaid, {
        businessId,
        orderId,
        total: next.total,
        eventId: `OrderPaid:${orderId}`
      });
    } else if (!cancelling && body.paid === true) {
      dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.OrderPaid, {
        businessId,
        orderId,
        total: next.total,
        eventId: `OrderPaid:${orderId}`
      });
    }
    if (cancelling) {
      dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.Cancelled, {
        businessId,
        orderId,
        from: prevStatus
      });
    }
  }

  // Await so Hub Operaciones drops to 0 under the same JWT after cobro/cierre.
  await dakinisSyncOrderSummaryToHub(businessId).catch(() => {});
  return saved;
}

export async function dakinisInvoicesList(businessId) {
  const rows = await dakinisQueryAll(
    `SELECT id, payload, created_at FROM tenant_records
     WHERE business_id = ? AND entity = ?
     ORDER BY created_at DESC LIMIT 80`,
    [businessId, ENTITY_INVOICE]
  );
  return rows.map(dakinisParsePayload);
}

/**
 * @param {string} businessId
 * @param {object} body
 * @param {{ venueName?: string }} [ctx]
 */
export async function dakinisInvoicesCreate(businessId, body, ctx = {}) {
  const invoiceType = body.type === "gestor" ? "gestor" : "cliente";
  let lines = Array.isArray(body.lines) ? [...body.lines] : [];
  if (!lines.length && body.orderId) {
    const orderRow = await dakinisQueryOne(
      `SELECT payload FROM tenant_records WHERE id = ? AND business_id = ? AND entity = ?`,
      [body.orderId, businessId, ENTITY_ORDER]
    );
    if (orderRow) {
      const order = dakinisParsePayload(orderRow);
      lines.push(...(order.lines || []));
    }
  }
  if (!lines.length) {
    return { error: { status: 400, code: "VALIDATION_ERROR", message: "La factura necesita lineas o orderId" } };
  }

  const existing = await dakinisQueryAll(
    `SELECT id, payload FROM tenant_records WHERE business_id = ? AND entity = ?`,
    [businessId, ENTITY_INVOICE]
  );
  const seq = dakinisNextNumber(existing, "seq");
  const prefix = invoiceType === "gestor" ? "FF-G" : "FF-C";
  const invoiceNumber = `${prefix}-${new Date().getFullYear()}-${String(seq).padStart(4, "0")}`;
  const subtotal = dakinisSumLines(lines);
  const tax = Number(body.tax || 0);
  const total = Math.round((subtotal + tax) * 100) / 100;

  const payload = {
    seq,
    invoiceNumber,
    type: invoiceType,
    orderId: body.orderId || null,
    orderNumber: body.orderNumber ?? null,
    customerName: String(body.customerName || "Cliente").trim() || "Cliente",
    taxId: String(body.taxId || "").trim(),
    lines: lines.map((l) => ({
      name: l.name,
      qty: Number(l.qty) || 1,
      unitPrice: Number(l.unitPrice) || 0
    })),
    subtotal,
    tax,
    total,
    venueName: ctx.venueName || "",
    issuedAt: new Date().toISOString()
  };

  const id = dakinisNewId("inv");
  const issuedAt = new Date().toISOString();
  await dakinisRun(
    `INSERT INTO tenant_records (id, business_id, entity, payload, updated_at, version) VALUES (?, ?, ?, ?, ?, 1)`,
    [id, businessId, ENTITY_INVOICE, JSON.stringify(payload), issuedAt]
  );

  const invoice = { id, ...payload, createdAt: issuedAt, updatedAt: issuedAt, version: 1 };
  dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.InvoiceGenerated, {
    businessId,
    invoiceId: id,
    orderId: payload.orderId
  });

  // Bridge to independent fiscal module when VERI*FACTU settings are enabled.
  let fiscal = null;
  try {
    const { dakinisFiscalMaybeFromHospitality } = await import("../fiscal/FiscalService.js");
    const fiscalResult = await dakinisFiscalMaybeFromHospitality(businessId, invoice, {
      venueName: ctx.venueName
    });
    if (fiscalResult?.invoice) fiscal = fiscalResult.invoice;
    else if (fiscalResult?.error) fiscal = { error: fiscalResult.error };
    else if (fiscalResult?.skipped) fiscal = { skipped: fiscalResult.reason };
  } catch (err) {
    fiscal = { error: { message: String(err?.message || err) } };
  }

  return { invoice, fiscal };
}

/** Pedidos activos para KDS (Fase 1 thin). */
export async function dakinisKitchenActiveOrders(businessId) {
  const orders = await dakinisOrdersList(businessId);
  return orders.filter((o) => ["nueva", "cocina", "lista"].includes(String(o.status || "")));
}
