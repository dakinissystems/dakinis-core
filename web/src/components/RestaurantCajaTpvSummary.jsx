import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../context/LocaleContext.jsx";
import {
  dakinisCashFloatDateKey,
  dakinisFetchCashDay,
  dakinisReadCashFloat,
  dakinisSaveCashFloatRemote,
  dakinisWriteCashFloat
} from "../utils/restaurantCashFloat.js";

/**
 * Resumen TPV encima de cierre/facturas + dinero inicio de día.
 * B4: el fondo se guarda en servidor cuando hay sesión API.
 */
export default function RestaurantCajaTpvSummary({ dayClose, onJumpCierre, businessId, apiSession, fetchOpts }) {
  const { t } = useLocale();
  const dateKey = dakinisCashFloatDateKey();
  const [openingInput, setOpeningInput] = useState("");
  const [openingSaved, setOpeningSaved] = useState(null);
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);

  const sessionToken = apiSession?.token || "";
  const apiSessionRef = useRef(apiSession);
  apiSessionRef.current = apiSession;
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const local = dakinisReadCashFloat(businessId, dateKey);
      if (!cancelled) {
        setOpeningSaved(local);
        setOpeningInput(local != null ? String(local) : "");
      }
      const sess = apiSessionRef.current;
      if (!sessionToken || !sess?.token) return;
      try {
        const day = await dakinisFetchCashDay(sess, businessId, dateKey);
        if (cancelled) return;
        setOpeningSaved(day.openingFloat);
        setOpeningInput(day.openingFloat != null ? String(day.openingFloat) : "");
      } catch {
        /* conservar caché local si el servidor falla */
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // Depend on token string — apiSession object identity remounts caused cash-day storms → 429.
  }, [businessId, dateKey, sessionToken]);

  const byPayment = Array.isArray(dayClose?.byPayment) ? dayClose.byPayment : [];
  const total = dayClose?.grandTotal ?? dayClose?.cashTotal ?? dayClose?.total ?? null;
  const orderCount = dayClose?.closed?.length ?? dayClose?.orderCount ?? dayClose?.orders ?? "—";

  const cashSales = useMemo(() => {
    const row = byPayment.find((r) => r.id === "efectivo" || /efectivo|cash/i.test(String(r.label || "")));
    return row ? Number(row.total ?? row.amount ?? 0) || 0 : 0;
  }, [byPayment]);

  const expectedCash =
    openingSaved != null ? Math.round((openingSaved + cashSales) * 100) / 100 : null;

  async function saveOpening() {
    setNotice("");
    if (String(openingInput).trim() === "") {
      setNotice("Escribe el importe del fondo. Un campo vacío no es 0 €.");
      return;
    }
    setSaving(true);
    try {
      let n;
      if (apiSession?.token) {
        n = await dakinisSaveCashFloatRemote(apiSession, businessId, openingInput, dateKey);
      } else {
        n = dakinisWriteCashFloat(businessId, openingInput, dateKey);
      }
      setOpeningSaved(n);
      setOpeningInput(String(n));
      setNotice(t("restaurant.cajaOpeningSaved", "Fondo de caja guardado"));
    } catch (e) {
      setNotice(e instanceof Error ? e.message : t("restaurant.cajaOpeningError", "No se pudo guardar"));
    } finally {
      setSaving(false);
    }
  }

  if (!dayClose) return null;

  return (
    <article className="card restaurant-caja-tpv" style={{ marginBottom: "0.75rem" }}>
      <h4 style={{ marginTop: 0 }}>{t("restaurant.cajaTpvTitle", "Caja (hoy)")}</h4>
      <p className="kpi-label" style={{ margin: "0 0 0.65rem" }}>
        {t(
          "restaurant.cajaTpvLead",
          "Ya cobrado hoy (comandas entregadas). No es dinero pendiente de mesas abiertas."
        )}
        {dayClose.truncated
          ? ` ${t("fermina.dayCloseTruncated", "El cierre no vio todas las comandas de hoy.")}`
          : ""}
      </p>
      <ul className="restaurant-caja-tpv__stats">
        <li>
          <span className="restaurant-caja-tpv__value">{orderCount}</span>
          <span className="restaurant-caja-tpv__label">{t("restaurant.cajaTpvOrders", "Cobros")}</span>
        </li>
        <li>
          <span className="restaurant-caja-tpv__value">
            {total != null ? `${Number(total).toFixed(2)} €` : "—"}
          </span>
          <span className="restaurant-caja-tpv__label">{t("restaurant.cajaTpvCash", "Total")}</span>
        </li>
        <li>
          <span className="restaurant-caja-tpv__value">
            {openingSaved != null ? `${openingSaved.toFixed(2)} €` : "—"}
          </span>
          <span className="restaurant-caja-tpv__label">
            {t("restaurant.cajaOpeningLabel", "Inicio de día")}
          </span>
        </li>
        <li>
          <span className="restaurant-caja-tpv__value">
            {expectedCash != null ? `${expectedCash.toFixed(2)} €` : "—"}
          </span>
          <span className="restaurant-caja-tpv__label">
            {t("restaurant.cajaExpectedCash", "Efectivo esperado")}
          </span>
        </li>
        <li>
          <span className="restaurant-caja-tpv__value">
            {dayClose.marginEur == null ? "—" : `${Number(dayClose.marginEur).toFixed(2)} €`}
          </span>
          <span className="restaurant-caja-tpv__label">{t("restaurant.cajaMargin", "Margen de hoy")}</span>
        </li>
      </ul>

      <div
        className="restaurant-caja-tpv__opening"
        style={{
          marginTop: "0.85rem",
          display: "flex",
          flexWrap: "wrap",
          gap: "0.5rem",
          alignItems: "flex-end"
        }}
      >
        <label className="mockup-field" style={{ margin: 0, minWidth: "10rem" }}>
          <span>{t("restaurant.cajaOpeningInput", "Dinero inicio de día (€)")}</span>
          <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={openingInput}
            onChange={(e) => setOpeningInput(e.target.value)}
            placeholder="Importe del fondo"
          />
        </label>
        <button
          type="button"
          className="btn"
          onClick={() => void saveOpening()}
          disabled={saving || String(openingInput).trim() === ""}
        >
          {t("restaurant.cajaOpeningSave", "Guardar fondo")}
        </button>
      </div>
      <p className="kpi-label" style={{ margin: "0.35rem 0 0" }}>
        {t(
          "restaurant.cajaOpeningHint",
          "Efectivo esperado = inicio + cobros en efectivo del día."
        )}
      </p>
      {notice ? (
        <p className="kpi-label" style={{ margin: "0.35rem 0 0", color: "#5eead4" }}>
          {notice}
        </p>
      ) : null}

      {byPayment.length > 0 ? (
        <ul className="kpi-label" style={{ margin: "0.5rem 0 0", paddingLeft: "1.1rem" }}>
          {byPayment.map((row) => (
            <li key={row.label || row.method || row.id}>
              {row.label || row.method}: <strong>{Number(row.total ?? row.amount ?? 0).toFixed(2)} €</strong>
              {row.count != null ? ` · ${row.count}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
      {onJumpCierre ? (
        <button type="button" className="btn" style={{ marginTop: "0.75rem" }} onClick={onJumpCierre}>
          {t("restaurant.cajaTpvClose", "Ir a cierre")}
        </button>
      ) : null}
    </article>
  );
}
