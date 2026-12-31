import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { DAKINIS_FERMINA_HOUSE_SLUG, dakinisLocalDayBounds } from "@dakinis/shared/catalog/restaurant-kitchen.js";
import { useLocale } from "../context/LocaleContext.jsx";
import {
  dakinisIsRestaurantRateLimited,
  dakinisMarkRestaurantRateLimited,
  dakinisTenantJsonFetch
} from "../services/api.js";
import { dakinisFetchRestaurantFloor } from "../services/restaurant-floor.js";
import { dakinisEffectiveTenantSlug } from "../utils/tenantSlug.js";
import { dakinisEmptyCart } from "../components/RestaurantComandasSection.shared.js";
import { dakinisTableIsOccupied, dakinisTableLabel } from "../utils/restaurantFloorPlan.js";
import { dakinisRestaurantDayCloseSummary } from "../utils/restaurantOrderMeta.js";
import { dakinisPlayKitchenBell } from "../utils/kitchenBell.js";
import { RESTAURANT_COMANDAS_INITIAL, restaurantComandasReducer } from "../components/restaurantComandasReducer.js";

const ROLE_DEFAULT_VIEW = {
  camarero: "mesas",
  cocina: "activas",
  admin: "cierre"
};

export function useRestaurantComandasSection({
  apiSession,
  tenantSlugForVertical,
  activeSystemKey,
  staffRole = "camarero",
  opsMode = false
}) {
  const { locale, t } = useLocale();
  const dateLocale = locale === "en" ? "en-US" : "es-ES";
  const effectiveSlug = dakinisEffectiveTenantSlug(apiSession, tenantSlugForVertical);
  const isFermina = effectiveSlug === DAKINIS_FERMINA_HOUSE_SLUG;

  const [state, dispatch] = useReducer(restaurantComandasReducer, {
    ...RESTAURANT_COMANDAS_INITIAL,
    tables: []
  });
  const {
    menu,
    brand,
    orders,
    invoices,
    cart,
    table,
    customerName,
    channel,
    paymentMethod,
    notes,
    invoiceType,
    taxId,
    printDoc,
    tables,
    tableSessions,
    selectedTableId,
    mesaClosePayment,
    error,
    errorCode,
    busy,
    loaded
  } = state;

  const setMenu = (value) =>
    dispatch({ type: "setField", field: "menu", value: typeof value === "function" ? value(menu) : value });
  const setBrand = (value) =>
    dispatch({ type: "setField", field: "brand", value: typeof value === "function" ? value(brand) : value });
  const setOrders = (value) =>
    dispatch({ type: "setField", field: "orders", value: typeof value === "function" ? value(orders) : value });
  const setInvoices = (value) =>
    dispatch({ type: "setField", field: "invoices", value: typeof value === "function" ? value(invoices) : value });
  const setCart = (value) =>
    dispatch({ type: "setField", field: "cart", value: typeof value === "function" ? value(cart) : value });
  const setTable = (value) => dispatch({ type: "setField", field: "table", value });
  const setCustomerName = (value) => dispatch({ type: "setField", field: "customerName", value });
  const setChannel = (value) => dispatch({ type: "setField", field: "channel", value });
  const setPaymentMethod = (value) => dispatch({ type: "setField", field: "paymentMethod", value });
  const setNotes = (value) => dispatch({ type: "setField", field: "notes", value });
  const setInvoiceType = (value) => dispatch({ type: "setField", field: "invoiceType", value });
  const setTaxId = (value) => dispatch({ type: "setField", field: "taxId", value });
  const setPrintDoc = (value) => dispatch({ type: "setField", field: "printDoc", value });
  const setTables = (value) =>
    dispatch({ type: "setField", field: "tables", value: typeof value === "function" ? value(tables) : value });
  const setTableSessions = (value) =>
    dispatch({
      type: "setField",
      field: "tableSessions",
      value: typeof value === "function" ? value(tableSessions) : value
    });
  const setSelectedTableId = (value) => dispatch({ type: "setField", field: "selectedTableId", value });
  const setMesaClosePayment = (value) => dispatch({ type: "setField", field: "mesaClosePayment", value });
  const setError = (value, code = "") => dispatch({ type: "setError", error: value, code });
  const setBusy = (value) => dispatch({ type: "setBusy", busy: value });

  const comandasViews = useMemo(() => {
    const all = {
      mesas: { id: "mesas", label: t("fermina.viewMesas", "Mesas") },
      tarifa: { id: "tarifa", label: t("fermina.viewTarifa", "Tarifa") },
      pedido: { id: "pedido", label: t("fermina.viewPedido", "Pedido") },
      cobro: { id: "cobro", label: t("fermina.viewCobro", "Cobro") },
      activas: { id: "activas", label: t("fermina.viewActivas", "Activas") },
      cierre: { id: "cierre", label: t("fermina.viewCierre", "Cierre día") },
      facturas: { id: "facturas", label: t("fermina.viewFacturas", "Facturas") }
    };
    const byRole = {
      camarero: ["mesas"],
      cocina: ["activas"],
      admin: ["cierre", "facturas"]
    };
    return (byRole[staffRole] || Object.keys(all)).flatMap((id) => (all[id] ? [all[id]] : []));
  }, [staffRole, t]);

  const roleDefaultView = ROLE_DEFAULT_VIEW[staffRole] || "mesas";
  const [comandasViewPick, setComandasViewPick] = useState(null);
  const [seenStaffRole, setSeenStaffRole] = useState(staffRole);
  if (staffRole !== seenStaffRole) {
    setSeenStaffRole(staffRole);
    setComandasViewPick(null);
  }
  const comandasView = comandasViewPick ?? roleDefaultView;
  const setComandasView = setComandasViewPick;

  const cartItemCount = useMemo(
    () => Object.values(cart).reduce((sum, qty) => sum + (qty || 0), 0),
    [cart]
  );

  const fetchOpts = useMemo(
    () => ({
      businessId: effectiveSlug,
      businessTypeHeader: activeSystemKey
    }),
    [effectiveSlug, activeSystemKey]
  );

  const sessionToken = apiSession?.token;
  const apiSessionRef = useRef(apiSession);
  apiSessionRef.current = apiSession;
  const inFlightRef = useRef(false);
  const [dayOrders, setDayOrders] = useState(null);
  const [dayOrdersTruncated, setDayOrdersTruncated] = useState(false);

  const fetchDayOrders = useCallback(async (sess) => {
    const bounds = dakinisLocalDayBounds(new Date());
    if (!bounds) return null;
    const query = `?from=${encodeURIComponent(bounds.from)}&to=${encodeURIComponent(bounds.to)}`;
    try {
      const res = await dakinisTenantJsonFetch(`/api/tenant/restaurant/day-orders${query}`, sess, fetchOpts);
      return {
        orders: Array.isArray(res?.data?.orders) ? res.data.orders : [],
        truncated: res?.data?.truncated === true
      };
    } catch (error) {
      if (error?.status === 429 || error?.code === "RATE_LIMIT_EXCEEDED") {
        dakinisMarkRestaurantRateLimited();
      }
      return null;
    }
  }, [fetchOpts]);

  const beginReload = useCallback(() => {
    const sess = apiSessionRef.current;
    if (!sessionToken || !sess?.token) return null;
    if (inFlightRef.current) return null;
    if (dakinisIsRestaurantRateLimited()) {
      dispatch({
        type: "setError",
        error: "El servicio limitó peticiones. Espera ~1 min y reintenta."
      });
      return null;
    }
    inFlightRef.current = true;
    dispatch({ type: "setError", error: "" });
    return sess;
  }, [sessionToken]);

  const endReload = useCallback((error) => {
    if (error) {
      if (error?.status === 429 || error?.code === "RATE_LIMIT_EXCEEDED") {
        dakinisMarkRestaurantRateLimited();
      }
      dispatch({
        type: "setError",
        error: error instanceof Error ? error.message : t("fermina.loadError")
      });
    }
    inFlightRef.current = false;
  }, [t]);

  /** Carga operativa (menú + pedidos + plano). Facturas van lazy al abrir esa pestaña. */
  const reload = useCallback(async () => {
    const sess = beginReload();
    if (!sess) return;
    try {
      const [menuRes, ordersRes, floorState, day] = await Promise.all([
        dakinisTenantJsonFetch("/api/tenant/restaurant/menu", sess, fetchOpts),
        dakinisTenantJsonFetch("/api/tenant/restaurant/orders", sess, fetchOpts),
        dakinisFetchRestaurantFloor(sess, fetchOpts),
        fetchDayOrders(sess)
      ]);
      if (day) {
        setDayOrders(day.orders);
        setDayOrdersTruncated(day.truncated);
      }
      dispatch({
        type: "loaded",
        menu: Array.isArray(menuRes?.data?.menu) ? menuRes.data.menu : [],
        brand: menuRes?.data?.brand ?? null,
        orders: Array.isArray(ordersRes?.data?.orders) ? ordersRes.data.orders : [],
        tables: floorState.tables,
        tableSessions: floorState.sessions
      });
      endReload(null);
    } catch (e) {
      endReload(e);
    }
  }, [beginReload, endReload, fetchDayOrders, fetchOpts]);

  /** Tras mutaciones: no re-pide menú (estable) — corta fan-out que dispara 429. */
  const reloadLive = useCallback(async () => {
    const sess = beginReload();
    if (!sess) return;
    try {
      const [ordersRes, floorState, day] = await Promise.all([
        dakinisTenantJsonFetch("/api/tenant/restaurant/orders", sess, fetchOpts),
        dakinisFetchRestaurantFloor(sess, fetchOpts),
        fetchDayOrders(sess)
      ]);
      if (day) {
        setDayOrders(day.orders);
        setDayOrdersTruncated(day.truncated);
      }
      dispatch({
        type: "patch",
        payload: {
          orders: Array.isArray(ordersRes?.data?.orders) ? ordersRes.data.orders : [],
          tables: floorState.tables,
          tableSessions: floorState.sessions,
          error: "",
          errorCode: "",
          loaded: true
        }
      });
      endReload(null);
    } catch (e) {
      endReload(e);
    }
  }, [beginReload, endReload, fetchDayOrders, fetchOpts]);

  /** HOSP-066-UI: conflicto de versión → recargar estado reciente + mensaje (no pisar en silencio). */
  const dakinisOnOrderMutateError = useCallback(
    async (e, fallbackKey) => {
      const isConflict = e?.code === "VERSION_CONFLICT" || e?.status === 409;
      if (isConflict) {
        try {
          await reloadLive();
        } catch {
          /* keep conflict message even if refresh fails */
        }
        setError(
          e instanceof Error && e.message
            ? e.message
            : t(
                "fermina.versionConflict",
                "Otro cambio ya guardó esta comanda. Recarga y vuelve a aplicar el tuyo."
              ),
          "VERSION_CONFLICT"
        );
        return;
      }
      setError(e instanceof Error ? e.message : t(fallbackKey), e?.code || "");
    },
    [reloadLive, t]
  );

  const reloadInvoices = useCallback(async () => {
    const sess = apiSessionRef.current;
    if (!sessionToken || !sess?.token) return;
    if (dakinisIsRestaurantRateLimited()) return;
    try {
      const invRes = await dakinisTenantJsonFetch("/api/tenant/restaurant/invoices", sess, fetchOpts);
      setInvoices(Array.isArray(invRes?.data?.invoices) ? invRes.data.invoices : []);
    } catch (e) {
      if (e?.status === 429 || e?.code === "RATE_LIMIT_EXCEEDED") {
        dakinisMarkRestaurantRateLimited();
      }
    }
  }, [sessionToken, fetchOpts]);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    if (comandasView === "facturas") reloadInvoices();
  }, [comandasView, reloadInvoices]);

  const menuById = useMemo(() => {
    const list = Array.isArray(menu) ? menu : [];
    return new Map(list.map((m) => [m.id, m]));
  }, [menu]);

  const cartLines = useMemo(() => {
    const lines = [];
    for (const [menuId, qty] of Object.entries(cart)) {
      if (qty <= 0) continue;
      const item = menuById.get(menuId);
      lines.push({
        menuId,
        name: item?.nameEs || item?.name || menuId,
        qty,
        unitPrice: item?.priceEur ?? 0
      });
    }
    return lines;
  }, [cart, menuById]);

  const cartTotal = useMemo(
    () => cartLines.reduce((a, l) => a + l.qty * l.unitPrice, 0),
    [cartLines]
  );

  const dayClose = useMemo(() => {
    const summary = dakinisRestaurantDayCloseSummary(dayOrders ?? (Array.isArray(orders) ? orders : []), t);
    return { ...summary, truncated: dayOrdersTruncated };
  }, [dayOrders, dayOrdersTruncated, orders, t]);

  const openOrders = useMemo(
    () => (Array.isArray(orders) ? orders : []).filter((o) => o.status !== "entregada" && o.status !== "cancelada"),
    [orders]
  );

  const kitchenOrders = useMemo(
    () =>
      openOrders.filter((o) => o.status === "nueva" || o.status === "cocina" || o.status === "lista"),
    [openOrders]
  );

  const occupiedTablesCount = useMemo(
    () =>
      (Array.isArray(tables) ? tables : []).filter((tbl) =>
        dakinisTableIsOccupied(tableSessions[tbl.id], tbl, openOrders)
      ).length,
    [tables, tableSessions, openOrders]
  );

  async function dakinisSaveFloor(nextTables) {
    setTables(nextTables);
    if (!apiSession?.token) return;
    try {
      await dakinisTenantJsonFetch("/api/tenant/restaurant/floor", apiSession, {
        ...fetchOpts,
        method: "PATCH",
        body: { tables: nextTables }
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : t("restaurant.floorSaveError"));
    }
  }

  async function dakinisPatchTableSession(tableId, session, opts = {}) {
    setTableSessions((prev) => {
      if (opts.clear) {
        const next = { ...prev };
        delete next[tableId];
        return next;
      }
      return { ...prev, [tableId]: { cart: session.cart, notes: session.notes } };
    });
    if (!apiSession?.token) return;
    try {
      await dakinisTenantJsonFetch(
        `/api/tenant/restaurant/table-sessions/${encodeURIComponent(tableId)}`,
        apiSession,
        { ...fetchOpts, method: "PATCH", body: opts.clear ? { clear: true } : session }
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : t("fermina.orderError"));
    }
  }

  async function dakinisSubmitTableOrder(tableId, lines, notes, status, payMethod, paymentMeta = null) {
    const label = dakinisTableLabel(tables, tableId);
    setBusy(true);
    setError("");
    try {
      const method = payMethod || "tarjeta";
      const payment =
        status === "entregada"
          ? {
              method,
              ...(paymentMeta && typeof paymentMeta === "object" ? paymentMeta : {})
            }
          : undefined;
      const json = await dakinisTenantJsonFetch("/api/tenant/restaurant/orders", apiSession, {
        ...fetchOpts,
        method: "POST",
        body: {
          channel: "salon",
          paymentMethod: method,
          ...(payment ? { payment } : {}),
          table: label,
          customerName: label,
          notes,
          lines
        }
      });
      const order = json?.data?.order;
      if (order && status !== "nueva") {
        await dakinisTenantJsonFetch(
          `/api/tenant/restaurant/orders/${encodeURIComponent(order.id)}`,
          apiSession,
          {
            ...fetchOpts,
            method: "PATCH",
            body: {
              status,
              ...(payment ? { payment, paymentMethod: method } : {})
            }
          }
        );
      }
      // Cobro/cierre libera la mesa. Envío a cocina NO debe hacer clear: si no, el plano marca «Libre»
      // con la comanda aún abierta y el modal pierde líneas para cobrar.
      if (status === "entregada") {
        await dakinisPatchTableSession(tableId, { cart: {}, notes: "" }, { clear: true });
      }
      setPrintDoc({ kind: "comanda", data: order });
      if (status === "cocina") dakinisPlayKitchenBell();
      if (staffRole === "cocina") setComandasView("activas");
      await reloadLive();
    } catch (e) {
      await dakinisOnOrderMutateError(e, "fermina.orderError");
    } finally {
      setBusy(false);
    }
  }

  function dakinisCartQty(menuId, delta) {
    if (delta > 0 && menu.some((item) => item.id === menuId && item.soldOut)) return;
    setCart((prev) => {
      const next = { ...prev };
      const cur = next[menuId] || 0;
      const v = Math.max(0, cur + delta);
      if (v === 0) delete next[menuId];
      else next[menuId] = v;
      return next;
    });
  }

  async function dakinisSubmitOrder() {
    if (!cartLines.length) return;
    setBusy(true);
    setError("");
    try {
      const json = await dakinisTenantJsonFetch("/api/tenant/restaurant/orders", apiSession, {
        ...fetchOpts,
        method: "POST",
        body: {
          channel,
          paymentMethod,
          table,
          customerName,
          notes,
          lines: cartLines
        }
      });
      setCart(dakinisEmptyCart());
      setPrintDoc({ kind: "comanda", data: json?.data?.order });
      dakinisPlayKitchenBell();
      if (staffRole === "cocina") setComandasView("activas");
      await reloadLive();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("fermina.orderError"));
    } finally {
      setBusy(false);
    }
  }

  async function dakinisPatchStatus(orderId, status) {
    setBusy(true);
    try {
      await dakinisTenantJsonFetch(`/api/tenant/restaurant/orders/${encodeURIComponent(orderId)}`, apiSession, {
        ...fetchOpts,
        method: "PATCH",
        body: { status }
      });
      await reloadLive();
    } catch (e) {
      await dakinisOnOrderMutateError(e, "fermina.statusError");
    } finally {
      setBusy(false);
    }
  }

  /** Cobrar mesa cuando la comanda ya se envió (carrito vacío) — marca pedidos abiertos entregada y libera sesión. */
  async function dakinisSettleTableOpenOrders(tableId, payMethod, tableOrders, paymentMeta = null) {
    const list = Array.isArray(tableOrders) ? tableOrders : [];
    if (!tableId || !list.length) return;
    setBusy(true);
    setError("");
    try {
      const method = payMethod || "tarjeta";
      const payment = {
        method,
        ...(paymentMeta && typeof paymentMeta === "object" ? paymentMeta : {})
      };
      for (const order of list) {
        if (!order?.id) continue;
        await dakinisTenantJsonFetch(`/api/tenant/restaurant/orders/${encodeURIComponent(order.id)}`, apiSession, {
          ...fetchOpts,
          method: "PATCH",
          body: { status: "entregada", paymentMethod: method, payment }
        });
      }
      await dakinisPatchTableSession(tableId, { cart: {}, notes: "" }, { clear: true });
      await reloadLive();
    } catch (e) {
      await dakinisOnOrderMutateError(e, "fermina.orderError");
    } finally {
      setBusy(false);
    }
  }

  async function dakinisEditSentOrder(orderId, orderEdit) {
    if (!orderId || !apiSession?.token) return false;
    setBusy(true);
    setError("");
    try {
      await dakinisTenantJsonFetch(`/api/tenant/restaurant/orders/${encodeURIComponent(orderId)}`, apiSession, {
        ...fetchOpts,
        method: "PATCH",
        body: { orderEdit }
      });
      await reloadLive();
      return true;
    } catch (e) {
      await dakinisOnOrderMutateError(e, "fermina.orderError");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function dakinisMarkPrepError(orderId, lineIndex) {
    if (!orderId || !apiSession?.token) return false;
    setBusy(true);
    setError("");
    try {
      await dakinisTenantJsonFetch(`/api/tenant/restaurant/orders/${encodeURIComponent(orderId)}`, apiSession, {
        ...fetchOpts,
        method: "PATCH",
        body: { prepErrorLine: lineIndex }
      });
      await reloadLive();
      return true;
    } catch (e) {
      await dakinisOnOrderMutateError(e, "fermina.orderError");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function dakinisSetDishSoldOut(menuId, soldOut) {
    if (!menuId || !apiSession?.token) return false;
    setBusy(true);
    setError("");
    try {
      await dakinisTenantJsonFetch("/api/tenant/restaurant/menu", apiSession, {
        ...fetchOpts,
        method: "PATCH",
        body: { items: [{ id: menuId, soldOut: Boolean(soldOut) }] }
      });
      await reload();
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : t("fermina.orderError"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function dakinisMoveOpenOrders(orders, targetTableId) {
    const label = dakinisTableLabel(tables, targetTableId);
    const list = Array.isArray(orders) ? orders.filter((order) => order?.id) : [];
    if (!label || !list.length) return false;
    setBusy(true);
    setError("");
    try {
      for (const order of list) {
        await dakinisTenantJsonFetch(`/api/tenant/restaurant/orders/${encodeURIComponent(order.id)}`, apiSession, {
          ...fetchOpts,
          method: "PATCH",
          body: { table: label }
        });
      }
      setSelectedTableId(targetTableId);
      await reloadLive();
      return true;
    } catch (e) {
      await dakinisOnOrderMutateError(e, "fermina.orderError");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function dakinisCreateInvoice(fromOrder) {
    setBusy(true);
    setError("");
    try {
      const body = fromOrder
        ? {
            type: invoiceType,
            orderId: fromOrder.id,
            orderNumber: fromOrder.orderNumber,
            customerName: fromOrder.customerName,
            taxId,
            lines: fromOrder.lines
          }
        : {
            type: invoiceType,
            customerName,
            taxId,
            lines: cartLines
          };
      const json = await dakinisTenantJsonFetch("/api/tenant/restaurant/invoices", apiSession, {
        ...fetchOpts,
        method: "POST",
        body
      });
      setPrintDoc({ kind: "factura", data: json?.data?.invoice });
      await reloadLive();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("fermina.invoiceError"));
    } finally {
      setBusy(false);
    }
  }

  const venueName = brand?.name || t("mockupPanels.restaurante.brand", "Restaurante");
  const shouldRender =
    Boolean(apiSession?.token) && (opsMode || isFermina || menu.length > 0 || (tables && tables.length > 0));

  return {
    shouldRender,
    panelsCtx: {
      venueName,
      t,
      error,
      errorCode,
      reload,
      dataReady: Boolean(loaded) && (!error || errorCode === "VERSION_CONFLICT"),
      staffRole,
      opsMode,
      apiSessionBusinessId: apiSession?.businessId || apiSession?.business?.id || effectiveSlug || null,
      apiSession,
      fetchOpts,
      comandasViews,
      comandasView,
      setComandasView,
      occupiedTablesCount,
      cartItemCount,
      kitchenOrders,
      openOrders,
      menu,
      tables,
      tableSessions,
      selectedTableId,
      setSelectedTableId,
      setTables,
      setTableSessions,
      dakinisPatchTableSession,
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
      channel,
      setChannel,
      customerName,
      setCustomerName,
      table,
      setTable,
      notes,
      setNotes,
      cart,
      dakinisCartQty,
      cartTotal,
      cartLines,
      dakinisEmptyCart,
      setCart,
      paymentMethod,
      setPaymentMethod,
      dakinisSubmitOrder,
      dakinisCreateInvoice,
      orders,
      locale,
      dateLocale,
      setPrintDoc,
      dakinisPatchStatus,
      dayClose,
      invoiceType,
      setInvoiceType,
      taxId,
      setTaxId,
      invoices,
      printDoc
    }
  };
}
