import { useEffect, useRef, useState } from "react";
import FerminaKitchenOrderTime from "./FerminaKitchenOrderTime.jsx";
import RestaurantMesasPanel from "./RestaurantMesasPanel.jsx";
import {
  dakinisRestaurantChannelLabel,
  dakinisRestaurantPaymentLabel,
  DAKINIS_RESTAURANT_APP_CHANNEL_IDS,
  DAKINIS_RESTAURANT_LOCAL_CHANNEL_IDS
} from "../utils/restaurantOrderMeta.js";
import { dakinisCashFloatDateKey, dakinisReadCashFloat, dakinisReadCashClose, dakinisWriteCashClose } from "../utils/restaurantCashFloat.js";
import { dakinisTenantJsonFetch } from "../services/api.js";
import {
  DAKINIS_DAY_STOCK_LIMIT,
  DAKINIS_RESTAURANT_PAYMENT_IDS,
  dakinisDayProduction,
  dakinisDayPurchases,
  dakinisDayWaste,
  dakinisFetchTruncated,
  dakinisLocalDayBounds
} from "@dakinis/shared/catalog/restaurant-kitchen.js";

const STATUS_FLOW = ["nueva", "cocina", "lista", "entregada", "cancelada"];

function dakinisOrderSnapshotGapText(snapshot, t) {
  const reasons = new Set();
  for (const gap of snapshot.gaps || []) {
    if (gap?.reason === "unmapped" || gap?.reason === "unknown_recipe") reasons.add(gap.reason);
  }
  if (Array.isArray(snapshot.missing) && snapshot.missing.length) reasons.add("missing_cost");
  const labels = [];
  if (reasons.has("unknown_recipe")) labels.push(t("fermina.orderCostGapRecipe"));
  if (reasons.has("missing_cost")) labels.push(t("fermina.orderCostGapIngredient"));
  if (reasons.has("unmapped")) labels.push(t("fermina.orderCostGapUnmapped"));
  return labels.join(" · ");
}

function dakinisOrderSnapshotText(snapshot, t) {
  if (!snapshot || typeof snapshot !== "object") return null;
  const costOk = typeof snapshot.foodCostEur === "number" && Number.isFinite(snapshot.foodCostEur);
  const marginOk = typeof snapshot.marginEur === "number" && Number.isFinite(snapshot.marginEur);
  if (costOk && marginOk) {
    return t("fermina.orderCostSnapshot", {
      cost: snapshot.foodCostEur.toFixed(2),
      margin: snapshot.marginEur.toFixed(2)
    });
  }
  const why = dakinisOrderSnapshotGapText(snapshot, t);
  const base = costOk
    ? t("fermina.orderCostKnownOpen", { cost: snapshot.foodCostEur.toFixed(2) })
    : t("fermina.orderCostOpen");
  return why ? `${base} · ${why}` : base;
}

function dakinisDayProductionLine(line, t) {
  if (line.actual == null) {
    return t("fermina.dayCloseProductionUncounted", "{planned} {unit} {name} sin conteo", line);
  }
  if (Number(line.shortfall) > 0) {
    return t(
      "fermina.dayCloseProductionShort",
      "{actual} de {planned} {unit} {name} ({shortfall} de menos)",
      line
    );
  }
  return t("fermina.dayCloseProductionExact", "{actual} de {planned} {unit} {name}", line);
}

function OrderCostSnapshotNote({ snapshot, t }) {
  const text = dakinisOrderSnapshotText(snapshot, t);
  if (!text) return null;
  return <p className="kpi-label">{text}</p>;
}

export function RestaurantComandasMesasView(props) {
  const {
    t,
    menu,
    tables,
    tableSessions,
    selectedTableId,
    setSelectedTableId,
    setTables,
    setTableSessions,
    dakinisPatchTableSession,
    staffRole,
    dakinisSaveFloor,
    busy,
    mesaClosePayment,
    setMesaClosePayment,
    dakinisSubmitTableOrder,
    dakinisSettleTableOpenOrders,
    dakinisMoveOpenOrders,
    dakinisSetDishSoldOut,
    dakinisMarkPrepError,
    dakinisEditSentOrder,
    openOrders = []
  } = props;

  return (
    <RestaurantMesasPanel
      t={t}
      menu={menu}
      tables={tables}
      sessions={tableSessions}
      selectedTableId={selectedTableId}
      onSelectTable={setSelectedTableId}
      onTablesChange={setTables}
      onSessionsChange={setTableSessions}
      onSessionPatch={dakinisPatchTableSession}
      layoutEditable={false}
      positionEditable={false}
      onFloorSave={dakinisSaveFloor}
      busy={busy}
      mesaClosePayment={mesaClosePayment}
      onMesaClosePaymentChange={setMesaClosePayment}
      openOrders={openOrders}
      onSendKitchen={(tableId, lines, notes) =>
        dakinisSubmitTableOrder(tableId, lines, notes, "cocina", "tarjeta")
      }
      onCloseTable={(tableId, payMethod, lines, notes, paymentMeta) =>
        dakinisSubmitTableOrder(tableId, lines, notes, "entregada", payMethod, paymentMeta)
      }
      onSettleOpenOrders={dakinisSettleTableOpenOrders}
      onMoveOrders={dakinisMoveOpenOrders}
      onSoldOut={dakinisSetDishSoldOut}
    onPrepError={dakinisMarkPrepError}
    onEditOrder={dakinisEditSentOrder}
    />
  );
}

export function RestaurantComandasTarifaView({ t, channel, setChannel, setComandasView }) {
  return (
    <div>
      <h4 style={{ marginTop: 0 }}>{t("fermina.tarifaTitle")}</h4>
      <p className="lead" style={{ fontSize: "0.9rem", marginTop: 0 }}>
        {t("fermina.tarifaLead")}
      </p>
      <p className="kpi-label" style={{ margin: "0 0 0.35rem" }}>
        {t("fermina.tarifaLocalGroup")}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
        {DAKINIS_RESTAURANT_LOCAL_CHANNEL_IDS.map((id) => (
          <button
            key={id}
            type="button"
            className={channel === id ? "btn" : "btn btn-outline"}
            onClick={() => setChannel(id)}
          >
            {dakinisRestaurantChannelLabel(id, t)}
          </button>
        ))}
      </div>
      <p className="kpi-label" style={{ margin: "0 0 0.35rem" }}>
        {t("fermina.tarifaAppGroup")}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
        {DAKINIS_RESTAURANT_APP_CHANNEL_IDS.map((id) => (
          <button
            key={id}
            type="button"
            className={channel === id ? "btn" : "btn btn-outline"}
            onClick={() => setChannel(id)}
          >
            {dakinisRestaurantChannelLabel(id, t)}
          </button>
        ))}
      </div>
      <button type="button" className="btn" onClick={() => setComandasView("pedido")}>
        {t("fermina.tarifaContinue")}
      </button>
    </div>
  );
}

export function RestaurantComandasPedidoView({
  t,
  channel,
  setComandasView,
  customerName,
  setCustomerName,
  table,
  setTable,
  notes,
  setNotes,
  menu,
  cart,
  cartLines,
  dakinisCartQty,
  dakinisSetDishSoldOut,
  busy,
  cartTotal,
  cartItemCount,
  dakinisEmptyCart,
  setCart
}) {
  const [query, setQuery] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const visibleMenu = menu.filter((item) => {
    const name = String(item.nameEs || item.name || "").toLowerCase();
    return !query.trim() || name.includes(query.trim().toLowerCase());
  });
  return (
    <div>
      <h4 style={{ marginTop: 0 }}>{t("fermina.pedidoTitle")}</h4>
      <p className="kpi-label" style={{ marginTop: 0 }}>
        {t("fermina.pedidoTariff", { channel: dakinisRestaurantChannelLabel(channel, t) })}{" "}
        <button
          type="button"
          className="btn btn-outline"
          style={{ padding: "0.1rem 0.5rem", fontSize: "0.8rem" }}
          onClick={() => setComandasView("tarifa")}
        >
          {t("fermina.pedidoChangeTariff")}
        </button>
      </p>
      <div className="fermina-ops__fields" style={{ marginTop: "0.75rem" }}>
        <label className="mockup-field">
          <span>{t("fermina.customer")}</span>
          <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Ej. María" />
        </label>
        <label className="mockup-field">
          <span>{t("fermina.table")}</span>
          <input value={table} onChange={(e) => setTable(e.target.value)} placeholder="Mesa 3 / Barra" />
        </label>
      </div>
      <label className="mockup-field" style={{ display: "block", marginBottom: "0.75rem" }}>
        <span>{t("fermina.orderNotes")}</span>
        <input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <label className="mockup-field">
        <span>Buscar productos</span>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nombre del producto" />
      </label>
      <ul className="fermina-menu-list" style={{ marginBottom: "0.75rem" }}>
        {visibleMenu.map((item) => (
          <li key={item.id} className="fermina-menu-item">
            <div>
              <strong style={{ display: "block" }}>{item.nameEs || item.name}</strong>
              <span className="kpi-label" style={{ display: "block", marginTop: "0.15rem" }}>
                {item.soldOut ? t("restaurant.soldOut") : `${item.priceEur?.toFixed(2)} €`}
                {item.portionQty
                  ? ` · ${t("fermina.portionHint", { qty: item.portionQty, pack: item.packSize })}`
                  : ""}
              </span>
              <button
                type="button"
                className="btn btn-outline"
                style={{ marginTop: "0.35rem" }}
                disabled={busy}
                onClick={() => dakinisSetDishSoldOut?.(item.id, !item.soldOut)}
              >
                {item.soldOut ? t("restaurant.soldOutClear") : t("restaurant.soldOutMark")}
              </button>
            </div>
            <div className="fermina-menu-item__qty">
              <button
                type="button"
                className="btn btn-outline"
                disabled={(cart[item.id] || 0) <= 0}
                onClick={() => dakinisCartQty(item.id, -1)}
              >
                −
              </button>
              <span>{cart[item.id] || 0}</span>
              <button type="button" className="btn btn-outline" disabled={item.soldOut} onClick={() => dakinisCartQty(item.id, 1)}>
                +
              </button>
            </div>
          </li>
        ))}
      </ul>
      <p className="allergen-panel__summary">
        <strong>{cartTotal.toFixed(2)} €</strong>
        {cartItemCount > 0 ? (
          <span className="kpi-label">{t("fermina.pedidoUnits", { count: cartItemCount })}</span>
        ) : null}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
        <button type="button" className="btn btn-outline" onClick={() => setComandasView("tarifa")}>
          {t("fermina.pedidoBackTarifa")}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!cartLines.length}
          onClick={() => setComandasView("cobro")}
        >
          {t("fermina.pedidoGoCobro")}
        </button>
        {confirmClear ? (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setCart(dakinisEmptyCart());
              setConfirmClear(false);
            }}
          >
            Confirmar vaciado
          </button>
        ) : (
          <button type="button" className="btn btn-outline" disabled={!cartItemCount} onClick={() => setConfirmClear(true)}>
            {t("fermina.pedidoClear")}
          </button>
        )}
      </div>
    </div>
  );
}

export function RestaurantComandasCobroView({
  t,
  cartLines,
  cartTotal,
  customerName,
  table,
  channel,
  paymentMethod,
  setPaymentMethod,
  setComandasView,
  busy,
  dakinisSubmitOrder,
  dakinisCreateInvoice
}) {
  return (
    <div>
      <h4 style={{ marginTop: 0 }}>{t("fermina.cobroTitle")}</h4>
      {cartLines.length === 0 ? (
        <p className="lead">{t("fermina.cobroEmpty")}</p>
      ) : (
        <>
          <article className="card" style={{ marginBottom: "1rem", boxShadow: "none", border: "1px solid var(--line)" }}>
            <p className="kpi-label" style={{ margin: "0 0 0.5rem" }}>
              {customerName || "—"} · {table || "—"} · {dakinisRestaurantChannelLabel(channel, t)}
            </p>
            <ul style={{ margin: 0, paddingLeft: "1.1rem" }}>
              {cartLines.map((l) => (
                <li key={l.menuId}>
                  {l.qty}× {l.name} — {(l.qty * l.unitPrice).toFixed(2)} €
                </li>
              ))}
            </ul>
            <p style={{ margin: "0.75rem 0 0" }}>
              <strong>{t("fermina.cobroTotal", { total: cartTotal.toFixed(2) })}</strong>
            </p>
          </article>
          <p className="lead" style={{ fontSize: "0.9rem" }}>
            {t("fermina.cobroQuestion")}
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
            {DAKINIS_RESTAURANT_PAYMENT_IDS.map((id) => (
              <button
                key={id}
                type="button"
                className={paymentMethod === id ? "btn" : "btn btn-outline"}
                style={{ minWidth: "7rem" }}
                onClick={() => setPaymentMethod(id)}
              >
                {dakinisRestaurantPaymentLabel(id, t)}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            <button type="button" className="btn btn-outline" onClick={() => setComandasView("pedido")}>
              {t("fermina.cobroBackPedido")}
            </button>
            <button type="button" className="btn" disabled={busy || !cartLines.length} onClick={dakinisSubmitOrder}>
              {t("fermina.sendKitchen")}
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy || !cartLines.length}
              onClick={() => dakinisCreateInvoice(null)}
            >
              {t("fermina.invoiceCart")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function RestaurantComandasActivasView({
  t,
  staffRole,
  kitchenOrders,
  openOrders,
  orders,
  locale,
  dateLocale,
  setPrintDoc,
  dakinisCreateInvoice,
  busy,
  dakinisPatchStatus,
  dakinisMarkPrepError,
  setComandasView
}) {
  const activeOrders = staffRole === "cocina" ? kitchenOrders : openOrders;

  return (
    <div>
      <h4 style={{ marginTop: 0 }}>
        {staffRole === "cocina" ? t("restaurant.kitchenQueue") : t("fermina.activeOrders")}
      </h4>
      {activeOrders.length === 0 ? (
        <p className="lead">{orders.length === 0 ? t("fermina.noOrders") : t("fermina.noOpenOrders")}</p>
      ) : (
        <ul className="fermina-order-list">
          {activeOrders.map((o) => (
            <li key={o.id} className={`fermina-order-card status-${o.status}`}>
              <div className="fermina-order-card__head">
                <strong>
                  #{o.orderNumber} · {o.customerName}
                </strong>
                <span className="pill">{o.status}</span>
              </div>
              {staffRole === "cocina" ? (
                <FerminaKitchenOrderTime createdAt={o.createdAt} t={t} locale={locale} />
              ) : null}
              <p className="kpi-label">
                {o.table || "—"} · {dakinisRestaurantChannelLabel(o.channel, t)} ·{" "}
                {dakinisRestaurantPaymentLabel(o.paymentMethod, t)}
                {staffRole !== "cocina" ? ` · ${new Date(o.createdAt).toLocaleString(dateLocale)}` : null}
              </p>
              <ul>
                {o.lines?.map((l, idx) => (
                  <li key={`${o.id}-${idx}`}>
                    {l.qty}× {l.name}{" "}
                    {l.prepError ? (
                      t("restaurant.prepError")
                    ) : (
                      <>
                        ({(l.qty * l.unitPrice).toFixed(2)} €)
                        {(o.status === "cocina" || o.status === "lista") && !o.payment && !o.costSnapshot ? (
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ marginLeft: "0.5rem" }}
                            disabled={busy}
                            onClick={() => dakinisMarkPrepError?.(o.id, idx)}
                          >
                            {t("restaurant.prepErrorMark")}
                          </button>
                        ) : null}
                      </>
                    )}
                  </li>
                ))}
              </ul>
              <p>
                <strong>{o.total?.toFixed(2)} €</strong>
              </p>
              <OrderCostSnapshotNote snapshot={o.costSnapshot} t={t} />
              <div className="fermina-order-card__actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setPrintDoc({ kind: "comanda", data: o })}
                >
                  {t("fermina.print")}
                </button>
                {staffRole !== "cocina" ? (
                  <button type="button" className="btn btn-outline" onClick={() => dakinisCreateInvoice(o)}>
                    {t("fermina.invoice")}
                  </button>
                ) : null}
                {(staffRole === "cocina"
                  ? STATUS_FLOW.filter((s) => s !== o.status && s !== "cancelada")
                  : STATUS_FLOW.filter((s) => s !== o.status)
                ).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={() => dakinisPatchStatus(o.id, s)}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
      {staffRole !== "cocina" ? (
        <button
          type="button"
          className="btn btn-outline"
          style={{ marginTop: "0.75rem" }}
          onClick={() => setComandasView(staffRole === "camarero" ? "mesas" : "pedido")}
        >
          {t("fermina.newOrderBtn")}
        </button>
      ) : null}
    </div>
  );
}

export function RestaurantComandasCierrePanel({ t, dayClose, businessId, apiSession, fetchOpts }) {
  const [opening, setOpening] = useState(() =>
    typeof window !== "undefined" ? dakinisReadCashFloat(businessId) : null
  );
  const cashRow = Array.isArray(dayClose?.byPayment)
    ? dayClose.byPayment.find((r) => r.id === "efectivo")
    : null;
  const cashSales = cashRow ? Number(cashRow.total) || 0 : 0;
  const expectedCash = opening != null ? Math.round((opening + cashSales) * 100) / 100 : null;
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [closeError, setCloseError] = useState("");
  const [snapshot, setSnapshot] = useState(() => dakinisReadCashClose(businessId));
  const sessionToken = apiSession?.token || "";
  const apiSessionRef = useRef(apiSession);
  apiSessionRef.current = apiSession;
  const [waste, setWaste] = useState(null);
  const [purchases, setPurchases] = useState(null);
  const [production, setProduction] = useState(null);
  const [stockTruncated, setStockTruncated] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadCashDay() {
      const sess = apiSessionRef.current;
      if (!sessionToken || !sess?.token) return;
      try {
        const { dakinisFetchCashDay } = await import("../utils/restaurantCashFloat.js");
        const day = await dakinisFetchCashDay(sess, businessId);
        if (cancelled) return;
        setOpening(day.openingFloat);
        if (day.close) setSnapshot(day.close);
      } catch {
        /* local cache */
      }
    }
    loadCashDay();
    return () => {
      cancelled = true;
    };
    // Token string — identidad del objeto apiSession remountaba cash-day → 429.
  }, [businessId, sessionToken]);

  useEffect(() => {
    let cancelled = false;
    async function loadDayStock() {
      const sess = apiSessionRef.current;
      if (!sessionToken || !sess?.token) return;
      const [wasteResult, purchaseResult, productionResult] = await Promise.allSettled([
        dakinisTenantJsonFetch("/api/tenant/restaurant/day-waste", sess, fetchOpts),
        dakinisTenantJsonFetch("/api/tenant/restaurant/day-purchases", sess, fetchOpts),
        dakinisTenantJsonFetch("/api/tenant/restaurant/day-production", sess, fetchOpts)
      ]);
      if (cancelled) return;
      const wasteRows = wasteResult.status === "fulfilled" ? wasteResult.value?.data?.movements || [] : [];
      const purchaseRows = purchaseResult.status === "fulfilled" ? purchaseResult.value?.data?.movements || [] : [];
      const productionRows =
        productionResult.status === "fulfilled" ? productionResult.value?.data?.batches || [] : [];
      setWaste(dakinisDayWaste(wasteRows));
      setPurchases(dakinisDayPurchases(purchaseRows));
      setProduction(dakinisDayProduction(productionRows));
      const bounds = dakinisLocalDayBounds(new Date());
      const from = bounds ? Date.parse(bounds.from) : NaN;
      const wasteLimit = Number(wasteResult.status === "fulfilled" ? wasteResult.value?.data?.limit : 0) || DAKINIS_DAY_STOCK_LIMIT;
      const purchaseLimit =
        Number(purchaseResult.status === "fulfilled" ? purchaseResult.value?.data?.limit : 0) || DAKINIS_DAY_STOCK_LIMIT;
      const productionLimit =
        Number(productionResult.status === "fulfilled" ? productionResult.value?.data?.limit : 0) || DAKINIS_DAY_STOCK_LIMIT;
      setStockTruncated(
        dakinisFetchTruncated(wasteRows, from, wasteLimit) ||
          dakinisFetchTruncated(purchaseRows, from, purchaseLimit) ||
          dakinisFetchTruncated(productionRows, from, productionLimit)
      );
    }
    loadDayStock();
    return () => {
      cancelled = true;
    };
  }, [sessionToken, fetchOpts]);
  const countedNumber = Number(String(counted).replace(",", "."));
  const difference =
    expectedCash != null && Number.isFinite(countedNumber) ? Math.round((countedNumber - expectedCash) * 100) / 100 : null;
  const needsNote = difference != null && Math.abs(difference) >= 0.01;
  const canClose = expectedCash != null && Number.isFinite(countedNumber) && countedNumber >= 0 && (!needsNote || note.trim().length >= 3);

  return (
    <article className="card" style={{ marginTop: "1rem" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.75rem", marginBottom: "0.75rem" }}>
        <h4 style={{ margin: 0 }}>{t("fermina.dayCloseTitle", "Cierre del día (control)")}</h4>
        <span className="mockup-badge">
          {t("fermina.dayCloseDelivered", "{count} entregadas", { count: dayClose.closed.length })}
        </span>
        {dayClose.truncated ? (
          <span className="mockup-badge">{t("fermina.dayCloseTruncated", "El cierre no vio todas las comandas de hoy.")}</span>
        ) : null}
        {stockTruncated ? (
          <span className="mockup-badge">
            {t("fermina.dayCloseStockTruncated", "El cierre no vio todos los movimientos de hoy.")}
          </span>
        ) : null}
      </div>
      <p className="lead" style={{ fontSize: "0.9rem", marginTop: 0 }}>
        {t(
          "fermina.dayCloseLead",
          "Comandas entregadas hoy. El margen usa la foto de cada cobro."
        )}
      </p>
      <ul className="kpi-label" style={{ margin: "0 0 1rem", paddingLeft: "1.1rem" }}>
        <li>
          {t("restaurant.cajaOpeningLabel", "Inicio de día")}:{" "}
          <strong>{opening != null ? `${opening.toFixed(2)} €` : "—"}</strong>
        </li>
        <li>
          {t("restaurant.cajaCashSales", "Cobros en efectivo")}:{" "}
          <strong>{cashSales.toFixed(2)} €</strong>
        </li>
        <li>
          {t("restaurant.cajaExpectedCash", "Efectivo esperado")}:{" "}
          <strong>{expectedCash != null ? `${expectedCash.toFixed(2)} €` : "—"}</strong>
        </li>
        {dayClose.closed.length > 0 ? (
          <li>
            {t("fermina.dayCloseFood", "Comida")}: <strong>{Number(dayClose.foodCostEur || 0).toFixed(2)} €</strong>
            {" · "}
            {dayClose.marginEur == null
              ? t("fermina.dayCloseMarginIncomplete", "Margen incompleto: alguna comanda no tiene foto de coste.")
              : `${t("fermina.dayCloseMargin", "Margen")} ${Number(dayClose.marginEur).toFixed(2)} €`}
          </li>
        ) : null}
        <li>
          {t("fermina.dayCloseWaste", "Merma de hoy")}:{" "}
          <strong>
            {waste == null
              ? "—"
              : waste.lines.length === 0
                ? t("fermina.dayCloseWasteEmpty", "Sin merma")
                : waste.lines.map((line) => `${line.qty} ${line.unit} ${line.name}`).join(", ")}
          </strong>
          {waste && waste.lines.length > 0
            ? waste.costEur == null
              ? ` · ${t("fermina.dayCloseWasteCostIncomplete", "Importe incompleto: algún insumo no tiene coste.")}`
              : ` · ${Number(waste.costEur).toFixed(2)} €`
            : ""}
        </li>
        {waste && waste.lines.length > 0 ? (
          <li>{t("fermina.dayCloseWasteCostNote", "El importe usa el coste medio de ahora, no una foto del momento.")}</li>
        ) : null}
        <li>
          {t("fermina.dayClosePurchases", "Compras de hoy")}:{" "}
          <strong>
            {purchases == null
              ? "—"
              : purchases.lines.length === 0
                ? t("fermina.dayClosePurchasesEmpty", "Sin compras")
                : purchases.lines.map((line) => `${line.qty} ${line.unit} ${line.name}`).join(", ")}
          </strong>
          {purchases && purchases.lines.length > 0
            ? purchases.costEur == null
              ? ` · ${t("fermina.dayClosePurchasesCostIncomplete", "Importe incompleto: alguna entrada no tiene precio.")}`
              : ` · ${Number(purchases.costEur).toFixed(2)} €`
            : ""}
        </li>
        {purchases && purchases.lines.length > 0 ? (
          <li>{t("fermina.dayClosePurchasesCostNote", "El importe es el de la recepción, no el coste medio de ahora.")}</li>
        ) : null}
        <li>
          {t("fermina.dayCloseProduction", "Producción de hoy")}:{" "}
          <strong>
            {production == null
              ? "—"
              : production.lines.length === 0
                ? t("fermina.dayCloseProductionEmpty", "Sin producción")
                : production.lines.map((line) => dakinisDayProductionLine(line, t)).join(", ")}
          </strong>
        </li>
        {production && production.lines.length > 0 ? (
          <li>
            {t(
              "fermina.dayCloseProductionNote",
              "La diferencia no vuelve a descontar stock: el plan ya consumió los insumos."
            )}
          </li>
        ) : null}
      </ul>
      <form
        className="mockup-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!canClose || !apiSession?.token) return;
          setBusy(true);
          setCloseError("");
          try {
            const json = await dakinisTenantJsonFetch("/api/tenant/restaurant/cash-close", apiSession, {
              ...fetchOpts,
              method: "POST",
              body: {
                expectedCash,
                countedCash: countedNumber,
                note: note.trim(),
                dateKey: dakinisCashFloatDateKey()
              }
            });
            const close = json?.data?.close;
            if (!close) throw new Error("El cierre no ha devuelto la instantánea.");
            dakinisWriteCashClose(businessId, close);
            setSnapshot(close);
            setCounted("");
            setNote("");
          } catch (err) {
            setCloseError(err instanceof Error ? err.message : "No se pudo cerrar la caja.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <h5 style={{ margin: "0 0 0.35rem" }}>Arqueo de caja</h5>
        <p className="kpi-label">
          {expectedCash == null
            ? "Pendiente de fondo inicial"
            : "Pendiente de conciliación hasta que el efectivo contado coincida o quede justificado."}
        </p>
        <label className="mockup-field">
          <span>Efectivo contado</span>
          <input
            inputMode="decimal"
            value={counted}
            placeholder="Introducir importe"
            onChange={(e) => setCounted(e.target.value)}
            disabled={expectedCash == null || busy}
          />
        </label>
        {expectedCash != null ? (
          <p className="kpi-label">Diferencia: {difference == null ? "—" : `${difference.toFixed(2)} €`}</p>
        ) : null}
        {needsNote ? (
          <label className="mockup-field">
            <span>Justificación</span>
            <input
              value={note}
              placeholder="Escribe el motivo de la diferencia..."
              onChange={(e) => setNote(e.target.value)}
              disabled={busy}
            />
          </label>
        ) : null}
        {expectedCash == null ? (
          <p className="kpi-label">
            Completa primero el fondo inicial. Sin ese dato no podemos calcular el efectivo esperado ni conciliar la caja.
          </p>
        ) : null}
        {!apiSession?.token ? <p className="kpi-label">Inicia sesión para registrar el cierre.</p> : null}
        {closeError ? <p className="lead" style={{ color: "var(--dakinis-warning)" }}>{closeError}</p> : null}
        <button
          type="submit"
          className="btn"
          disabled={!canClose || busy || !apiSession?.token}
          aria-disabled={!canClose || busy || !apiSession?.token}
        >
          {busy ? "Guardando…" : "Confirmar cierre"}
        </button>
        {snapshot?.closedAt ? (
          <p className="kpi-label">
            Último cierre: {new Date(snapshot.closedAt).toLocaleString("es-ES")}
            {snapshot.actorEmail ? ` · ${snapshot.actorEmail}` : ""}
            {snapshot.difference != null ? ` · diferencia ${Number(snapshot.difference).toFixed(2)} €` : ""}
          </p>
        ) : null}
      </form>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
          gap: "1rem",
          marginBottom: "1rem"
        }}
      >
        <div>
          <h5 style={{ marginTop: 0 }}>{t("fermina.dayCloseByPayment", "Por forma de cobro")}</h5>
          {dayClose.byPayment.length === 0 ? (
            <p className="kpi-label">No hay cobros registrados.</p>
          ) : (
            <table className="mockup-table">
              <thead>
                <tr>
                  <th>{t("fermina.colPayment", "Cobro")}</th>
                  <th>{t("fermina.dayCloseOrdersCol", "Pedidos")}</th>
                  <th>{t("fermina.colTotal", "Total")}</th>
                </tr>
              </thead>
              <tbody>
                {dayClose.byPayment.map((row) => (
                  <tr key={row.id}>
                    <td>{row.label}</td>
                    <td>{row.count}</td>
                    <td>{row.total.toFixed(2)} €</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={2}>{t("fermina.dayCloseCashTotal", "Caja (entregadas)")}</th>
                  <th>{dayClose.grandTotal.toFixed(2)} €</th>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
        <div>
          <h5 style={{ marginTop: 0 }}>{t("fermina.dayCloseByChannel")}</h5>
          {dayClose.byChannel.length === 0 ? (
            <p className="kpi-label">No hay cobros por canal registrados.</p>
          ) : (
            <table className="mockup-table">
              <thead>
                <tr>
                  <th>{t("fermina.colChannel")}</th>
                  <th>{t("fermina.dayCloseOrdersCol")}</th>
                  <th>{t("fermina.colTotal")}</th>
                </tr>
              </thead>
              <tbody>
                {dayClose.byChannel.map((row) => (
                  <tr key={row.id}>
                    <td>{row.label}</td>
                    <td>{row.count}</td>
                    <td>{row.total.toFixed(2)} €</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <table className="mockup-table">
        <thead>
          <tr>
            <th>{t("fermina.colNumber")}</th>
            <th>{t("fermina.customer")}</th>
            <th>{t("fermina.colChannel")}</th>
            <th>{t("fermina.colPayment")}</th>
            <th>{t("fermina.colTotal")}</th>
            <th>{t("fermina.colMargin")}</th>
          </tr>
        </thead>
        <tbody>
          {dayClose.closed.length === 0 ? (
            <tr>
              <td colSpan={6} className="lead">
                {t("fermina.dayCloseEmpty")}
              </td>
            </tr>
          ) : (
            dayClose.closed.map((o) => (
              <tr key={o.id}>
                <td>{o.orderNumber}</td>
                <td>{o.customerName}</td>
                <td>{dakinisRestaurantChannelLabel(o.channel, t)}</td>
                <td>{dakinisRestaurantPaymentLabel(o.paymentMethod, t)}</td>
                <td>{o.total?.toFixed(2)} €</td>
                <td>{dakinisOrderSnapshotText(o.costSnapshot, t) || "—"}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </article>
  );
}

export function RestaurantComandasFacturasPanel({
  t,
  invoiceType,
  setInvoiceType,
  taxId,
  setTaxId,
  invoices,
  setPrintDoc
}) {
  return (
    <article className="card" style={{ marginTop: "1rem" }}>
      <h4>{t("fermina.invoicesTitle")}</h4>
      <div className="fermina-ops__fields" style={{ marginBottom: "0.75rem" }}>
        <label className="mockup-field">
          <span>{t("fermina.invoiceType")}</span>
          <select value={invoiceType} onChange={(e) => setInvoiceType(e.target.value)}>
            <option value="cliente">{t("fermina.invoiceClient")}</option>
            <option value="gestor">{t("fermina.invoiceManager")}</option>
          </select>
        </label>
        <label className="mockup-field">
          <span>{t("fermina.taxId")}</span>
          <input value={taxId} onChange={(e) => setTaxId(e.target.value)} placeholder="CUIT / DNI" />
        </label>
      </div>
      {invoices.length === 0 ? (
        <p className="lead">{t("fermina.noInvoices")}</p>
      ) : (
        <table className="mockup-table">
          <thead>
            <tr>
              <th>{t("fermina.colNumber")}</th>
              <th>{t("fermina.colType")}</th>
              <th>{t("fermina.customer")}</th>
              <th>{t("fermina.colTotal")}</th>
              <th scope="col">{t("fermina.print")}</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((inv) => (
              <tr key={inv.id}>
                <td>{inv.invoiceNumber}</td>
                <td>{inv.type === "gestor" ? t("fermina.invoiceManager") : t("fermina.invoiceClient")}</td>
                <td>{inv.customerName}</td>
                <td>{inv.total?.toFixed(2)} €</td>
                <td>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setPrintDoc({ kind: "factura", data: inv })}
                  >
                    {t("fermina.print")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </article>
  );
}
