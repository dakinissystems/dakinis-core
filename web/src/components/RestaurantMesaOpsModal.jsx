import { useEffect, useMemo, useRef, useState } from "react";
import { DAKINIS_RESTAURANT_PAYMENT_IDS, dakinisSentOrderIsEditable } from "@dakinis/shared/catalog/restaurant-kitchen.js";
import { dakinisRestaurantPaymentLabel } from "../utils/restaurantOrderMeta.js";

/**
 * Fase 1 — centro de operaciones de mesa (tablet-first).
 * Tabs: pedido enviado | añadir ronda. Un solo scroll. Barra de acciones fija.
 */
export default function RestaurantMesaOpsModal({
  tableLabel,
  mesaNotes,
  mesaCart,
  mesaLines,
  mesaTotal,
  mesaItemCount,
  sentOrders = [],
  otherTables = [],
  menu,
  busy,
  mesaClosePayment,
  t,
  onClose,
  onNotesChange,
  onCartQtyChange,
  onSendKitchen,
  onPay,
  onClear,
  onMoveOrders,
  onSoldOut,
  onPrepError,
  onEditOrder
}) {
  const dialogRef = useRef(null);
  const [query, setQuery] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [payMethod, setPayMethod] = useState(null);
  const [tenderInput, setTenderInput] = useState("");
  const [moveTo, setMoveTo] = useState("");

  const sentTotal = useMemo(
    () => sentOrders.reduce((sum, order) => sum + Number(order.total || 0), 0),
    [sentOrders]
  );
  const tableTotal = mesaTotal + sentTotal;
  const inService = sentOrders.length > 0 || mesaItemCount > 0;
  const dueCents = Math.round(tableTotal * 100);
  const tenderCents = Math.round((Number(String(tenderInput).replace(",", ".")) || 0) * 100);
  const changeCents = tenderCents - dueCents;
  const tenderOk =
    payMethod === "tarjeta"
      ? true
      : payMethod === "efectivo"
        ? tenderCents >= dueCents && dueCents > 0
        : false;

  const quickTenders = useMemo(() => {
    const due = tableTotal;
    if (!(due > 0)) return [];
    const exact = Number(due.toFixed(2));
    const tips = [exact];
    for (const step of [5, 10, 20, 50, 100]) {
      const rounded = Math.ceil(due / step) * step;
      if (rounded > exact + 0.001) tips.push(Number(rounded.toFixed(2)));
    }
    return [...new Set(tips)].slice(0, 5);
  }, [tableTotal]);

  const [tab, setTab] = useState(() =>
    sentOrders.length > 0 && mesaItemCount === 0 ? "pedido" : "anadir"
  );

  const visibleMenu = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (Array.isArray(menu) ? menu : []).filter((item) => {
      const name = String(item.nameEs || item.name || "").toLowerCase();
      return !q || name.includes(q);
    });
  }, [menu, query]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    function onCancel(e) {
      e.preventDefault();
      onClose();
    }
    dialog.addEventListener("cancel", onCancel);
    return () => dialog.removeEventListener("cancel", onCancel);
  }, [onClose]);

  const canPay = !busy && (mesaLines.length > 0 || sentOrders.length > 0) && tableTotal > 0;
  const clearLabel =
    mesaItemCount > 0 || sentOrders.length > 0
      ? t("restaurant.mesaClear")
      : t("restaurant.mesaLiberar");

  function selectPayMethod(id) {
    if (!canPay) return;
    setPayMethod(id);
    setConfirmClear(false);
    if (id === "efectivo") {
      setTenderInput(tableTotal > 0 ? tableTotal.toFixed(2) : "");
    } else {
      setTenderInput(tableTotal > 0 ? tableTotal.toFixed(2) : "");
    }
  }

  function confirmPay() {
    if (!payMethod || !tenderOk || busy) return;
    const amountTendered = Number((tenderCents / 100).toFixed(2));
    const changeDue = Number((Math.max(0, changeCents) / 100).toFixed(2));
    onPay(payMethod, {
      amountTendered,
      changeDue,
      amountDue: Number(tableTotal.toFixed(2))
    });
  }

  return (
    <dialog
      ref={dialogRef}
      className="restaurant-mesa-modal"
      aria-labelledby="restaurant-mesa-modal-title"
    >
      <button
        type="button"
        className="restaurant-mesa-modal__backdrop"
        aria-label={t("restaurant.mesaModalClose")}
        onClick={onClose}
      />
      <div className="restaurant-mesa-modal__panel">
        <button
          type="button"
          className="allergen-modal__close"
          aria-label={t("restaurant.mesaModalClose")}
          onClick={onClose}
        >
          ×
        </button>

        <header className="restaurant-mesa-modal__header">
          <p className="kicker restaurant-mesa-modal__kicker">{t("restaurant.mesaModalKicker")}</p>
          <h3 id="restaurant-mesa-modal-title" className="restaurant-mesa-modal__title">
            {tableLabel}
          </h3>
          <p className="restaurant-mesa-modal__meta">
            <span>
              {sentOrders.length} {t("restaurant.mesaOpsOrders")}
            </span>
            <span aria-hidden>·</span>
            <span>
              {tableTotal.toFixed(2)} €
            </span>
            {inService ? (
              <>
                <span aria-hidden>·</span>
                <span className="restaurant-mesa-modal__status">{t("restaurant.mesaOpsInService")}</span>
              </>
            ) : null}
          </p>
        </header>

        <div className="restaurant-mesa-modal__tabs" role="tablist" aria-label={t("restaurant.mesaOpsTabs")}>
          <button
            type="button"
            role="tab"
            id="mesa-tab-pedido"
            aria-selected={tab === "pedido"}
            aria-controls="mesa-panel-pedido"
            className={
              tab === "pedido"
                ? "restaurant-mesa-modal__tab restaurant-mesa-modal__tab--active"
                : "restaurant-mesa-modal__tab"
            }
            onClick={() => setTab("pedido")}
          >
            {t("restaurant.mesaOpsTabPedido")}
            {sentOrders.length > 0 ? (
              <span className="restaurant-mesa-modal__tab-count">{sentOrders.length}</span>
            ) : null}
          </button>
          <button
            type="button"
            role="tab"
            id="mesa-tab-anadir"
            aria-selected={tab === "anadir"}
            aria-controls="mesa-panel-anadir"
            className={
              tab === "anadir"
                ? "restaurant-mesa-modal__tab restaurant-mesa-modal__tab--active"
                : "restaurant-mesa-modal__tab"
            }
            onClick={() => setTab("anadir")}
          >
            {t("restaurant.mesaOpsTabAnadir")}
            {mesaItemCount > 0 ? (
              <span className="restaurant-mesa-modal__tab-count">{mesaItemCount}</span>
            ) : null}
          </button>
        </div>

        <div className="restaurant-mesa-modal__body">
          {tab === "pedido" ? (
            <section
              id="mesa-panel-pedido"
              role="tabpanel"
              aria-labelledby="mesa-tab-pedido"
              className="restaurant-mesa-modal__pedido"
            >
              {sentOrders.length === 0 ? (
                <p className="kpi-label restaurant-mesa-modal__empty">
                  {t("restaurant.mesaOpsPedidoEmpty")}
                </p>
              ) : (
                <ul className="restaurant-mesa-modal__order-list">
                  {sentOrders.map((order) => (
                    <li key={order.id || order.orderNumber} className="restaurant-mesa-modal__order">
                      <div className="restaurant-mesa-modal__order-head">
                        <strong>
                          {t("restaurant.mesaOpsComanda")} #{order.orderNumber ?? "—"}
                        </strong>
                        <span className="kpi-label">{order.status || "abierta"}</span>
                      </div>
                      <ul className="restaurant-mesa-modal__order-lines">
                        {(Array.isArray(order.lines) ? order.lines : []).map((line, idx) => (
                          <li key={`${order.id || order.orderNumber}-${line.menuId || idx}`}>
                            <span>
                              {line.qty}× {line.name}
                              {line.prepError ? ` · ${t("restaurant.prepError")}` : ""}
                            </span>
                            <span className="kpi-label">
                              {line.prepError
                                ? t("restaurant.prepErrorUncharged")
                                : `${(Number(line.qty || 0) * Number(line.unitPrice || 0)).toFixed(2)} €`}
                              {dakinisSentOrderIsEditable(order) && !line.prepError ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-outline"
                                    style={{ marginLeft: "0.5rem" }}
                                    disabled={busy}
                                    onClick={() =>
                                      onEditOrder?.(order.id, {
                                        lineQty: [{ index: idx, qty: Number(line.qty) + 1 }]
                                      })
                                    }
                                  >
                                    {t("restaurant.orderEditQty")}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-outline"
                                    style={{ marginLeft: "0.5rem" }}
                                    disabled={busy}
                                    onClick={() => onPrepError?.(order.id, idx)}
                                  >
                                    {t("restaurant.prepErrorMark")}
                                  </button>
                                </>
                              ) : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="restaurant-mesa-modal__order-sub">
                        <strong>{Number(order.total || 0).toFixed(2)} €</strong>
                      </p>
                      {dakinisSentOrderIsEditable(order) ? (
                        <form
                          className="restaurant-mesa-modal__order-edit"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const data = new FormData(event.currentTarget);
                            const menuId = String(data.get("menuId") || "");
                            const notes = String(data.get("notes") || "");
                            const orderEdit = {};
                            if (menuId) orderEdit.addLines = [{ menuId, qty: 1 }];
                            if (notes !== String(order.notes || "")) orderEdit.notes = notes;
                            if (!orderEdit.addLines && orderEdit.notes === undefined) return;
                            onEditOrder?.(order.id, orderEdit);
                          }}
                        >
                          <label className="mockup-field">
                            <span>{t("restaurant.orderEditAdd")}</span>
                            <select name="menuId" defaultValue="">
                              <option value="">{t("restaurant.orderEditAdd")}</option>
                              {(Array.isArray(menu) ? menu : [])
                                .filter((item) => item?.id && !item.soldOut)
                                .map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                          <label className="mockup-field">
                            <span>{t("restaurant.orderEditNote")}</span>
                            <input name="notes" defaultValue={order.notes || ""} />
                          </label>
                          <button type="submit" className="btn btn-outline" disabled={busy}>
                            {t("restaurant.orderEditSaveNote")}
                          </button>
                        </form>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
              {sentOrders.length > 0 ? (
                <p className="kpi-label" style={{ marginTop: "0.75rem" }}>
                  {t("restaurant.mesaOpsPedidoHint")}
                </p>
              ) : null}
              {sentOrders.length > 0 && otherTables.length > 0 ? (
                <div style={{ marginTop: "0.75rem" }}>
                  <label className="mockup-field">
                    <span>{t("restaurant.mesaMove")}</span>
                    <select value={moveTo} onChange={(event) => setMoveTo(event.target.value)}>
                      <option value="">{t("restaurant.mesaMoveChoose")}</option>
                      {otherTables.map((tbl) => (
                        <option key={tbl.id} value={tbl.id}>
                          {tbl.label || tbl.id}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={busy || !moveTo}
                    onClick={() => onMoveOrders?.(sentOrders, moveTo)}
                  >
                    {t("restaurant.mesaMoveAction")}
                  </button>
                  <p className="kpi-label">{t("restaurant.mesaMoveHint")}</p>
                </div>
              ) : null}
            </section>
          ) : (
            <section
              id="mesa-panel-anadir"
              role="tabpanel"
              aria-labelledby="mesa-tab-anadir"
              className="restaurant-mesa-modal__anadir"
            >
              <label className="mockup-field restaurant-mesa-modal__notes">
                <span>{t("restaurant.mesaOpsRoundNote")}</span>
                <input
                  value={mesaNotes}
                  onChange={(e) => onNotesChange(e.target.value)}
                  placeholder={t("restaurant.mesaNotesPlaceholder")}
                />
              </label>

              <label className="mockup-field restaurant-mesa-modal__search">
                <span>{t("restaurant.mesaOpsSearch")}</span>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("restaurant.mesaOpsSearchPh")}
                  autoComplete="off"
                />
              </label>

              <p className="kpi-label">
                {mesaLines.length
                  ? t("restaurant.mesaOpsPendingReady")
                  : t("restaurant.mesaOpsPickProducts")}
              </p>

              <ul className="fermina-menu-list restaurant-mesa-modal__menu">
                {visibleMenu.map((item) => {
                  const qty = mesaCart[item.id] || 0;
                  return (
                    <li key={item.id} className="fermina-menu-item restaurant-mesa-modal__product">
                      <div>
                        <strong style={{ display: "block" }}>{item.nameEs || item.name}</strong>
                        <span className="kpi-label" style={{ display: "block", marginTop: "0.15rem" }}>
                          {item.soldOut ? t("restaurant.soldOut") : `${item.priceEur?.toFixed(2)} €`}
                        </span>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ marginTop: "0.35rem" }}
                          disabled={busy}
                          onClick={() => onSoldOut?.(item.id, !item.soldOut)}
                        >
                          {item.soldOut ? t("restaurant.soldOutClear") : t("restaurant.soldOutMark")}
                        </button>
                      </div>
                      <div className="restaurant-mesa-modal__qty">
                        <button
                          type="button"
                          className="restaurant-mesa-modal__qty-btn"
                          disabled={qty <= 0 || busy}
                          aria-label="−"
                          onClick={() => onCartQtyChange(item.id, -1)}
                        >
                          −
                        </button>
                        <span className="restaurant-mesa-modal__qty-val" aria-live="polite">
                          {qty}
                        </span>
                        <button
                          type="button"
                          className="restaurant-mesa-modal__qty-btn"
                          disabled={busy || item.soldOut}
                          aria-label="+"
                          onClick={() => onCartQtyChange(item.id, 1)}
                        >
                          +
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <footer className="restaurant-mesa-modal__bar">
          <div className="restaurant-mesa-modal__bar-summary">
            <span>
              {t("restaurant.mesaOpsPendingUnits", { count: mesaItemCount })}
              {mesaItemCount > 0 ? ` · ${mesaTotal.toFixed(2)} €` : ""}
            </span>
            <span className="kpi-label">
              {t("restaurant.mesaOpsSentTotal")}: {sentTotal.toFixed(2)} €
            </span>
            <strong>
              {t("restaurant.mesaOpsTableTotal")}: {tableTotal.toFixed(2)} €
            </strong>
          </div>

          <div className="restaurant-mesa-modal__bar-primary">
            <button
              type="button"
              className="btn restaurant-mesa-modal__send"
              disabled={busy || !mesaLines.length}
              onClick={onSendKitchen}
            >
              {mesaLines.length
                ? t("restaurant.mesaOpsSendWithTotal", { total: mesaTotal.toFixed(2) })
                : t("fermina.sendKitchen")}
            </button>
          </div>

          <div className="restaurant-mesa-modal__bar-pay">
            <span className="kpi-label restaurant-mesa-modal__pay-label">
              {canPay ? t("restaurant.mesaPayLabel") : t("restaurant.mesaOpsPayDisabled")}
            </span>
            <div className="restaurant-mesa-modal__pay-buttons">
              {DAKINIS_RESTAURANT_PAYMENT_IDS.map((id) => {
                const selected = canPay && (payMethod || mesaClosePayment) === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className={selected ? "btn" : "btn btn-outline"}
                    disabled={!canPay}
                    aria-disabled={!canPay}
                    onClick={() => selectPayMethod(id)}
                  >
                    {dakinisRestaurantPaymentLabel(id, t)}
                  </button>
                );
              })}
            </div>

            {canPay && payMethod ? (
              <div className="restaurant-mesa-modal__tender">
                <div className="restaurant-mesa-modal__tender-row">
                  <span>{t("restaurant.mesaOpsAmountDue")}</span>
                  <strong>{tableTotal.toFixed(2)} €</strong>
                </div>
                <label className="mockup-field restaurant-mesa-modal__tender-field">
                  <span>
                    {payMethod === "efectivo"
                      ? t("restaurant.mesaOpsAmountTendered")
                      : t("restaurant.mesaOpsAmountCard")}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="0.01"
                    value={tenderInput}
                    disabled={busy || payMethod === "tarjeta"}
                    onChange={(e) => setTenderInput(e.target.value)}
                  />
                </label>
                {payMethod === "efectivo" ? (
                  <>
                    <div className="restaurant-mesa-modal__tender-chips">
                      {quickTenders.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          className="btn btn-outline restaurant-mesa-modal__tender-chip"
                          disabled={busy}
                          onClick={() => setTenderInput(amt.toFixed(2))}
                        >
                          {amt.toFixed(2)} €
                        </button>
                      ))}
                    </div>
                    <div
                      className={
                        changeCents < 0
                          ? "restaurant-mesa-modal__tender-row restaurant-mesa-modal__tender-row--warn"
                          : "restaurant-mesa-modal__tender-row restaurant-mesa-modal__tender-row--ok"
                      }
                    >
                      <span>{t("restaurant.mesaOpsChange")}</span>
                      <strong>
                        {changeCents < 0
                          ? t("restaurant.mesaOpsTenderShort")
                          : `${(changeCents / 100).toFixed(2)} €`}
                      </strong>
                    </div>
                  </>
                ) : null}
                <button
                  type="button"
                  className="btn restaurant-mesa-modal__tender-confirm"
                  disabled={busy || !tenderOk}
                  onClick={confirmPay}
                >
                  {t("restaurant.mesaOpsConfirmPay")}
                </button>
              </div>
            ) : null}
          </div>

          <div className="restaurant-mesa-modal__bar-more">
            {confirmClear ? (
              <>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={busy}
                  onClick={() => {
                    onClear();
                    setConfirmClear(false);
                  }}
                >
                  {t("restaurant.mesaOpsConfirmClear")}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={busy}
                  onClick={() => setConfirmClear(false)}
                >
                  {t("restaurant.mesaModalClose")}
                </button>
                <p className="kpi-label">
                  {mesaItemCount > 0 || sentOrders.length > 0
                    ? t("restaurant.mesaOpsClearHint")
                    : t("restaurant.mesaOpsLiberarHint")}
                </p>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy}
                onClick={() => setConfirmClear(true)}
              >
                {clearLabel}
              </button>
            )}
          </div>
        </footer>
      </div>
    </dialog>
  );
}
