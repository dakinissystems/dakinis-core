import { useMemo } from "react";
import RestaurantFloorPlan from "./RestaurantFloorPlan.jsx";
import RestaurantMesaOpsModal from "./RestaurantMesaOpsModal.jsx";
import {
  dakinisTableCartLines,
  dakinisTableCartTotal,
  dakinisTableIsOccupied,
  dakinisTableItemCount,
  dakinisNewTableAtZone
} from "../utils/restaurantFloorPlan.js";

const EMPTY_TABLE_CART = Object.freeze({});

export default function RestaurantMesasPanel({
  t,
  menu,
  tables,
  sessions,
  selectedTableId,
  onSelectTable,
  onTablesChange,
  onSessionsChange,
  onSessionPatch,
  layoutEditable,
  positionEditable,
  onFloorSave,
  busy,
  onSendKitchen,
  onCloseTable,
  onSettleOpenOrders,
  onMoveOrders,
  onSoldOut,
  onPrepError,
  onEditOrder,
  mesaClosePayment,
  onMesaClosePaymentChange,
  openOrders = []
}) {
  const session = selectedTableId ? sessions[selectedTableId] : null;
  const mesaNotes = session?.notes ?? "";

  const mesaLines = useMemo(
    () => dakinisTableCartLines(session?.cart ?? EMPTY_TABLE_CART, menu, "salon"),
    [session, menu]
  );
  const mesaTotal = useMemo(
    () => dakinisTableCartTotal(session?.cart ?? EMPTY_TABLE_CART, menu),
    [session, menu]
  );
  const mesaItemCount = useMemo(
    () => dakinisTableItemCount(session?.cart ?? EMPTY_TABLE_CART),
    [session]
  );
  const mesaCart = session?.cart ?? EMPTY_TABLE_CART;

  const selectedTableLabel = useMemo(() => {
    if (!selectedTableId) return "";
    return tables.find((tbl) => tbl.id === selectedTableId)?.label || selectedTableId;
  }, [selectedTableId, tables]);

  const occupiedCount = useMemo(
    () => tables.filter((tbl) => dakinisTableIsOccupied(sessions[tbl.id], tbl, openOrders)).length,
    [tables, sessions, openOrders]
  );

  const sentOrdersForTable = useMemo(() => {
    const label = String(selectedTableLabel || "").trim();
    if (!label) return [];
    return (Array.isArray(openOrders) ? openOrders : []).filter(
      (order) => String(order?.table || "").trim() === label
    );
  }, [openOrders, selectedTableLabel]);

  function setTableCartQty(tableId, menuId, delta) {
    if (!tableId) return;
    if (delta > 0 && menu.some((item) => item.id === menuId && item.soldOut)) return;
    const cur = sessions[tableId] || { cart: {}, notes: "" };
    const cartNext = { ...cur.cart };
    const v = Math.max(0, (cartNext[menuId] || 0) + delta);
    if (v === 0) delete cartNext[menuId];
    else cartNext[menuId] = v;
    const next = { ...cur, cart: cartNext };
    onSessionsChange({ ...sessions, [tableId]: next });
    onSessionPatch?.(tableId, next);
  }

  function setTableNotes(tableId, value) {
    if (!tableId) return;
    const cur = sessions[tableId] || { cart: {}, notes: "" };
    const next = { ...cur, notes: value };
    onSessionsChange({ ...sessions, [tableId]: next });
    onSessionPatch?.(tableId, next);
  }

  function handleAddTable(zone) {
    const created = dakinisNewTableAtZone(tables, zone);
    const next = [...tables, created];
    onTablesChange?.(next);
    onFloorSave?.(next);
  }

  function tableTotalFn(tableId) {
    return dakinisTableCartTotal(sessions[tableId]?.cart, menu);
  }

  function closeModal() {
    onSelectTable(null);
  }

  function handlePay(paymentId, paymentMeta = null) {
    if (!selectedTableId) return;
    onMesaClosePaymentChange(paymentId);
    if (mesaLines.length) {
      onCloseTable(selectedTableId, paymentId, mesaLines, mesaNotes, paymentMeta);
    } else if (sentOrdersForTable.length) {
      onSettleOpenOrders?.(selectedTableId, paymentId, sentOrdersForTable, paymentMeta);
    } else {
      return;
    }
    onSelectTable(null);
  }

  return (
    <div className="restaurant-mesas">
      <div className="restaurant-mesas__head">
        <h4 style={{ margin: 0 }}>{t("restaurant.mesasTitle")}</h4>
        {occupiedCount > 0 ? (
          <span className="mockup-badge">
            {t("restaurant.mesasOccupied", { count: occupiedCount })}
          </span>
        ) : null}
      </div>
      <p className="lead" style={{ fontSize: "0.9rem", marginTop: "0.35rem" }}>
        {t("restaurant.mesasLead")}
      </p>

      <RestaurantFloorPlan
        tables={tables}
        sessions={sessions}
        selectedTableId={selectedTableId}
        onSelectTable={onSelectTable}
        onTablesChange={onTablesChange}
        onDragEnd={onFloorSave}
        layoutEditable={layoutEditable}
        positionEditable={positionEditable}
        onAddTable={handleAddTable}
        tableTotal={tableTotalFn}
        openOrders={openOrders}
        t={t}
      />

      {!selectedTableId ? (
        <p className="kpi-label" style={{ marginTop: "1rem" }}>
          {t("restaurant.mesaSelectHint")}
        </p>
      ) : null}

      {selectedTableId ? (
        <RestaurantMesaOpsModal
          key={selectedTableId}
          tableLabel={selectedTableLabel}
          mesaNotes={mesaNotes}
          mesaCart={mesaCart}
          mesaLines={mesaLines}
          mesaTotal={mesaTotal}
          mesaItemCount={mesaItemCount}
          sentOrders={sentOrdersForTable}
          otherTables={tables.filter((tbl) => tbl.id !== selectedTableId)}
          menu={menu}
          busy={busy}
          mesaClosePayment={mesaClosePayment}
          t={t}
          onClose={closeModal}
          onNotesChange={(value) => setTableNotes(selectedTableId, value)}
          onCartQtyChange={(menuId, delta) => setTableCartQty(selectedTableId, menuId, delta)}
          onSendKitchen={() => onSendKitchen(selectedTableId, mesaLines, mesaNotes)}
          onPay={handlePay}
          onMoveOrders={onMoveOrders}
          onSoldOut={onSoldOut}
          onPrepError={onPrepError}
          onEditOrder={onEditOrder}
          onClear={() => {
            const next = { ...sessions };
            delete next[selectedTableId];
            onSessionsChange(next);
            onSessionPatch?.(selectedTableId, { cart: {}, notes: "" }, { clear: true });
          }}
        />
      ) : null}
    </div>
  );
}
