/** Eventos de dominio hospitality — paquete propio (ADR-014). */

import {
  dakinisNewOutboxEventId,
  dakinisOutboxEnqueue,
  dakinisOutboxShouldPersist
} from "../../../lib/domain-outbox.js";

export const DAKINIS_HOSPITALITY_EVENTS = Object.freeze({
  OrderImported: "OrderImported",
  OrderValidated: "OrderValidated",
  OrderRejected: "OrderRejected",
  OrderCreated: "OrderCreated",
  OrderStatusChanged: "OrderStatusChanged",
  OrderPaid: "OrderPaid",
  KitchenStarted: "KitchenStarted",
  KitchenReady: "KitchenReady",
  DriverAssigned: "DriverAssigned",
  Delivered: "Delivered",
  Cancelled: "Cancelled",
  RefundRequested: "RefundRequested",
  RefundCompleted: "RefundCompleted",

  TableOpened: "TableOpened",
  TableClosed: "TableClosed",
  MenuUpdated: "MenuUpdated",
  InvoiceGenerated: "InvoiceGenerated",
  InvoiceCreated: "InvoiceCreated",
  StockReduced: "StockReduced",
  /** DEV-006C: live COUNT for Hub Inventario (not per-SKU timeline noise). */
  StockSummary: "StockSummary",
  /** DEV-006C: live open-order COUNT for Hub Operaciones. */
  OrderSummary: "OrderSummary",
  CashClosed: "CashClosed"
});

/** @type {Map<string, Set<(payload: object) => void>>} */
const listeners = new Map();

export function dakinisHospitalityOn(eventName, handler) {
  const key = String(eventName);
  if (!listeners.has(key)) listeners.set(key, new Set());
  listeners.get(key).add(handler);
  return () => listeners.get(key)?.delete(handler);
}

function dakinisHospitalityBuildEnvelope(eventName, payload = {}) {
  const key = String(eventName);
  const eventId =
    typeof payload.eventId === "string" && payload.eventId
      ? payload.eventId
      : dakinisNewOutboxEventId("hevt");
  const envelope = { event: key, at: new Date().toISOString(), eventId, ...payload };

  // B3: durable outbox for sale/stock domain events (best-effort; never blocks emit).
  if (dakinisOutboxShouldPersist(key)) {
    const businessId = payload.businessId || "";
    const stableId =
      payload.eventId ||
      (payload.referenceId ? `${key}:${payload.referenceId}:${payload.stockId || payload.orderId || ""}` : eventId);
    dakinisOutboxEnqueue({
      businessId,
      eventType: key,
      eventId: String(stableId),
      payload: envelope
    }).catch((err) => {
      console.warn(`[hospitality:outbox] ${key}`, err instanceof Error ? err.message : err);
    });
  }
  return { key, envelope };
}

export function dakinisHospitalityEmit(eventName, payload = {}) {
  const { key, envelope } = dakinisHospitalityBuildEnvelope(eventName, payload);
  const set = listeners.get(key);
  if (!set || !set.size) return;
  for (const handler of set) {
    try {
      handler(envelope);
    } catch (err) {
      console.warn(`[hospitality:event] ${key} listener error`, err?.message || err);
    }
  }
}

/** Await async listeners (Hub bridge POST) so dashboard sync finishes under the request ALS. */
export async function dakinisHospitalityEmitAsync(eventName, payload = {}) {
  const { key, envelope } = dakinisHospitalityBuildEnvelope(eventName, payload);
  const set = listeners.get(key);
  if (!set || !set.size) return { listeners: 0, results: [] };
  const pending = [];
  for (const handler of set) {
    try {
      const result = handler(envelope);
      if (result != null && typeof result.then === "function") pending.push(result);
    } catch (err) {
      console.warn(`[hospitality:event] ${key} listener error`, err?.message || err);
    }
  }
  const settled = pending.length ? await Promise.allSettled(pending) : [];
  return {
    listeners: set.size,
    results: settled.map((item) =>
      item.status === "fulfilled"
        ? item.value
        : { ok: false, error: item.reason instanceof Error ? item.reason.message : String(item.reason) }
    ),
  };
}

/** Listeners stub Fase 1 (prep KDS / stock / CRM / connectors). */
export function dakinisRegisterHospitalityDefaultListeners() {
  const noopLog = (p) => {
    if (process.env.DAKINIS_HOSPITALITY_EVENT_LOG === "1") {
      console.info("[hospitality:event]", p.event, p.businessId || "", p.orderId || p.tableId || "");
    }
  };
  for (const name of Object.values(DAKINIS_HOSPITALITY_EVENTS)) {
    dakinisHospitalityOn(name, noopLog);
  }
}

let defaultsRegistered = false;
export function dakinisEnsureHospitalityEventDefaults() {
  if (defaultsRegistered) return;
  defaultsRegistered = true;
  dakinisRegisterHospitalityDefaultListeners();
  // Lazy import avoids circular dependency (bridge → events). http.js also registers the bridge eagerly.
  import("../hub-timeline-bridge.js")
    .then((m) => m.dakinisRegisterHospitalityHubTimelineBridge())
    .catch((err) => {
      console.warn(
        "[hospitality] hub timeline bridge failed to register:",
        err instanceof Error ? err.message : err
      );
    });
  import("../InventoryService.js")
    .then((m) => m.dakinisRegisterSaleDeductListener())
    .catch((err) => {
      console.warn(
        "[hospitality] sale deduct listener failed to register:",
        err instanceof Error ? err.message : err
      );
    });
}

/** Await bridge registration before serving hospitality HTTP (cold-start race). */
export async function dakinisEnsureHospitalityHubBridgeReady() {
  dakinisEnsureHospitalityEventDefaults();
  try {
    const m = await import("../hub-timeline-bridge.js");
    m.dakinisRegisterHospitalityHubTimelineBridge();
  } catch (err) {
    console.warn(
      "[hospitality] hub timeline bridge ready failed:",
      err instanceof Error ? err.message : err
    );
  }
}
