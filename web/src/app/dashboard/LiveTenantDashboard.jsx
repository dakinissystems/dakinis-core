import { useCallback, useEffect, useReducer, useState } from "react";
import { dakinisIsHospitalityBusiness } from "@dakinis/shared/catalog/hospitality.js";
import { useLocale } from "../../context/LocaleContext.jsx";
import {
  dakinisTenantIndustryDashboard,
  dakinisTenantHealthScore,
  dakinisTenantAiSuggestions,
  dakinisTenantGrowthScore,
  dakinisTenantRecommendations,
  dakinisTenantFinanceSummary,
  dakinisTenantOnboarding,
  dakinisTenantAdvanceOnboarding
} from "../../services/tenant-intelligence.js";
import { dakinisRestaurantTaskPath } from "../../utils/restaurantTaskStorage.js";
import SettingsOnboardingCard from "../settings/SettingsOnboardingCard.jsx";
import {
  LIVE_TENANT_DASHBOARD_INITIAL,
  dakinisMergeDashboardLoad,
  liveTenantDashboardReducer
} from "./liveTenantDashboardReducer.js";

const KPI_GROUPS = [
  { id: "performance", title: "Rendimiento", keys: ["ventas_hoy", "ingresos_mes", "margen"] },
  { id: "ops", title: "Operación", keys: ["comandas_abiertas", "mesas_ocupadas"] },
  { id: "attention", title: "Atención", keys: ["stock_alertas", "alertas"] }
];

function dakinisKpiGroup(key) {
  return KPI_GROUPS.find((group) => group.keys.includes(key))?.id || "performance";
}

function dakinisTaskLabel(t, key) {
  const task = HOSPITALITY_KPI_TASK[key];
  if (!task) return "";
  return t(
    {
      sala: "restaurant.taskSala",
      cocina: "restaurant.taskCocina",
      inventario: "restaurant.taskInventario",
      caja: "restaurant.taskCaja"
    }[task]
  );
}

const HEALTH_FACTOR_GROUPS = [
  { id: "setup", title: "Configuración", keys: ["onboarding"] },
  { id: "ops", title: "Salud operativa", keys: ["operations"] },
  { id: "commercial", title: "Actividad comercial", keys: ["crm", "activity", "engagement"] },
  { id: "adoption", title: "Adopción", keys: ["team"] }
];

function HealthFactors({ factors }) {
  const list = Array.isArray(factors) ? factors : [];
  return (
    <div className="module-grid dashboard-groups__grid">
      {HEALTH_FACTOR_GROUPS.map((group) => {
        const rows = list.filter((factor) => group.keys.includes(factor.key));
        if (!rows.length) return null;
        return (
          <article className="card dashboard-kpi" key={group.id}>
            <p className="kpi-label">{group.title}</p>
            {group.id === "setup" ? (
              <p className="kpi-label">Un negocio sin configurar no es una incidencia operativa.</p>
            ) : null}
            <ul className="kpi-label dashboard-kpi__factors">
              {rows.map((factor) => (
                <li key={factor.key}>
                  {factor.label}
                  {factor.key === "team" ? " registrados en el negocio" : ""}
                  {factor.key === "crm" ? " en la cartera" : ""}
                </li>
              ))}
            </ul>
          </article>
        );
      })}
    </div>
  );
}

function dakinisMissingKpi(value, failed) {
  if (value != null && value !== "" && value !== "—" && value !== "Datos no disponibles") return "";
  return failed ? "No se pudo consultar el servicio." : "El módulo no proporciona ese dato.";
}

function DashboardGroups({ t, growth, finance, kpis, hospitality, openKpi, panelFailed, financeFailed }) {
  const grouped = new Map(KPI_GROUPS.map((group) => [group.id, []]));
  for (const kpi of kpis) {
    const id = dakinisKpiGroup(kpi.key);
    grouped.get(id).push(kpi);
  }
  if (finance) grouped.get("performance").unshift({ key: "finance-30d", label: t("app.dashboard.finance30d"), finance: true });
  if (growth?.factors?.length) grouped.get("performance").unshift({ key: "growth", label: t("app.dashboard.growthScore"), growth: true });

  return (
    <div className="dashboard-groups">
      {KPI_GROUPS.map((group) => {
        const items = grouped.get(group.id) || [];
        if (!items.length) return null;
        return (
          <section key={group.id} aria-label={group.title}>
            <h3 style={{ margin: "0 0 0.35rem", fontSize: "1.05rem" }}>{group.title}</h3>
            <div className="module-grid dashboard-groups__grid">
              {items.map((item) => {
                if (item.growth) {
                  return (
                    <article className="card" key={item.key}>
                      <p className="kpi-label">{item.label}</p>
                      <p className="kpi-value">{growth.score}/100</p>
                      <p className="kpi-label">{growth.statusLabel}</p>
                      <ul className="kpi-label">
                        {growth.factors.map((factor) => (
                          <li key={factor.key}>{factor.label}</li>
                        ))}
                      </ul>
                    </article>
                  );
                }
                if (item.finance) {
                  return (
                    <article className="card" key={item.key}>
                      <p className="kpi-label">{item.label}</p>
                      {finance.available && finance.income != null ? (
                        <>
                          <p className="kpi-value">{finance.income} €</p>
                          {Number.isFinite(Number(finance.marginPct)) ? (
                            <p className="kpi-label">{t("app.dashboard.margin", { pct: finance.marginPct })}</p>
                          ) : (
                            <p className="kpi-label">Pedidos cerrados · 30 días</p>
                          )}
                        </>
                      ) : (
                        <>
                          <p className="kpi-value" style={{ fontSize: "1rem" }}>
                            {financeFailed ? "Sin consultar" : "El módulo no proporciona ese dato."}
                          </p>
                          {financeFailed ? (
                            <p className="kpi-label">No se pudieron cargar los datos de Caja.</p>
                          ) : null}
                        </>
                      )}
                      {hospitality ? (
                        <button type="button" className="btn" onClick={() => openKpi("ventas_hoy")}>
                          {t("restaurant.taskCaja")}
                        </button>
                      ) : null}
                    </article>
                  );
                }
                const missingText = dakinisMissingKpi(item.value, panelFailed);
                const alertCount = item.key === "stock_alertas" && !missingText ? Number(item.value) : 0;
                return (
                  <article className={`card dashboard-kpi${alertCount > 0 ? " dashboard-kpi--alert" : ""}`} key={item.key}>
                    <p className="kpi-label">{item.label}</p>
                    <p className="kpi-value" style={missingText ? { fontSize: "1rem" } : undefined}>
                      {missingText
                        ? panelFailed
                          ? "Sin consultar"
                          : missingText
                        : alertCount > 0
                          ? `${item.value} referencias`
                          : item.value}
                    </p>
                    {missingText && panelFailed ? (
                      <p className="kpi-label">No se pudieron cargar estos datos.</p>
                    ) : null}
                    {alertCount > 0 ? (
                      <>
                        <p className="kpi-label">
                          {Number.isFinite(Number(item.criticalCount)) || Number.isFinite(Number(item.warningCount))
                            ? `${Number(item.criticalCount) || 0} críticos · ${Number(item.warningCount) || 0} bajo mínimo.`
                            : "Hay productos por debajo de su stock mínimo."}
                        </p>
                        <p className="kpi-label">Siguiente paso: revisar cantidades y establecer reposición.</p>
                      </>
                    ) : null}
                    {HOSPITALITY_KPI_TASK[item.key] && hospitality ? (
                      <button type="button" className="btn" onClick={() => openKpi(item.key)}>
                        {alertCount > 0 ? "Abrir inventario" : dakinisTaskLabel(t, item.key)}
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

const HOSPITALITY_KPI_TASK = {
  mesas_ocupadas: "sala",
  comandas_abiertas: "cocina",
  stock_alertas: "inventario",
  ventas_hoy: "caja"
};

export default function LiveTenantDashboard({ session, navigate }) {
  const { t } = useLocale();
  const [data, dispatch] = useReducer(liveTenantDashboardReducer, LIVE_TENANT_DASHBOARD_INITIAL);
  const { industryDash, health, aiTips, growth, recommendations, finance, errors, loadedAt } = data;
  const [reloadNonce, setReloadNonce] = useState(0);
  const [onboarding, setOnboarding] = useState(null);

  const sessionToken = session?.token;

  const refreshOnboarding = useCallback(async () => {
    if (!session?.token) return;
    try {
      const json = await dakinisTenantOnboarding(session);
      setOnboarding(json?.data?.onboarding || null);
    } catch {
      setOnboarding(null);
    }
  }, [session]);

  useEffect(() => {
    if (!sessionToken) return undefined;
    let cancelled = false;
    const jobs = [
      ["panel", () => dakinisTenantIndustryDashboard(session)],
      ["salud", () => dakinisTenantHealthScore(session)],
      ["sugerencias", () => dakinisTenantAiSuggestions(session)],
      ["crecimiento", () => dakinisTenantGrowthScore(session)],
      ["recomendaciones", () => dakinisTenantRecommendations(session)],
      ["finanzas", () => dakinisTenantFinanceSummary(session)]
    ];
    Promise.all(
      jobs.map(async ([key, run]) => {
        try {
          return { key, ok: true, value: await run() };
        } catch (err) {
          const message = err instanceof Error ? err.message : "No se ha podido cargar";
          return { key, ok: false, message };
        }
      })
    ).then((results) => {
      if (cancelled) return;
      const merged = dakinisMergeDashboardLoad(data, results);
      dispatch({
        type: "loaded",
        loadedAt: new Date().toISOString(),
        errors: merged.errors,
        payload: merged
      });
    });
    refreshOnboarding();
    return () => {
      cancelled = true;
    };
    // Token and an explicit retry. A failed module does not borrar los que sí llegaron.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- session object identity churns
  }, [sessionToken, reloadNonce, refreshOnboarding]);

  const businessName = session.business?.name || t("businessDemo.dashboard.fallbackBusiness");
  const hospitality = dakinisIsHospitalityBusiness(session.business?.type);

  function openKpi(key) {
    if (!hospitality) return;
    const task = HOSPITALITY_KPI_TASK[key];
    if (!task) return;
    const extras = task === "inventario" ? { sub: "alerts" } : {};
    navigate(dakinisRestaurantTaskPath(session.business.type, task, extras));
  }

  async function completeOnboarding() {
    await dakinisTenantAdvanceOnboarding(session, { markComplete: true });
    await refreshOnboarding();
  }

  async function skipOnboardingStep(stepId) {
    await dakinisTenantAdvanceOnboarding(session, { stepId });
    await refreshOnboarding();
  }

  return (
    <section className="modules business-app-page">
      <div className="container">
        <p className="kicker">Panel del negocio</p>
        <h2>{businessName}</h2>
        <p className="lead">{t("app.dashboard.lead")}</p>
        {loadedAt ? (
          <p className="kpi-label">
            Panel consultado a las {new Date(loadedAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}.
            <button type="button" className="btn btn-outline" style={{ marginLeft: "0.5rem" }} onClick={() => setReloadNonce((value) => value + 1)}>
              Actualizar
            </button>
          </p>
        ) : null}

        <SettingsOnboardingCard
          onboarding={onboarding}
          onComplete={completeOnboarding}
          onSkipStep={skipOnboardingStep}
          navigate={navigate}
        />

        <DashboardGroups
          t={t}
          growth={growth}
          finance={finance}
          kpis={industryDash?.kpis || []}
          hospitality={hospitality}
          openKpi={openKpi}
          panelFailed={Boolean(errors.panel)}
          financeFailed={Boolean(errors.finanzas)}
        />

        {health?.factors?.length ? (
          <section aria-label="Estado del negocio" style={{ marginTop: "1rem" }}>
            <h3 style={{ margin: "0 0 0.35rem", fontSize: "1.05rem" }}>Estado del negocio</h3>
            <p className="kpi-label">Configuración, actividad y adopción. Las alertas de inventario están en Atención.</p>
            <HealthFactors factors={health.factors} />
          </section>
        ) : null}

        {(() => {
          const stockAlertKpi = (industryDash?.kpis || []).find((kpi) => kpi.key === "stock_alertas");
          const stockAlertCount =
            stockAlertKpi && stockAlertKpi.value != null && stockAlertKpi.value !== "Datos no disponibles"
              ? Number(stockAlertKpi.value)
              : 0;
          const tips = (aiTips?.suggestions || []).filter((item) => {
            if (item.available === false) return false;
            const isStock = item.action === "inventario" || /inventario|mínimo|stock/i.test(`${item.question} ${item.answer}`);
            if (isStock && stockAlertCount > 0) return false;
            return true;
          });
          if (!tips.length) return null;
          return (
            <div className="card" style={{ marginTop: "1rem" }}>
              <h3>Recomendaciones de Dakinis AI</h3>
              <ul>
                {tips.map((item) => {
                  const openInventory =
                    item.action === "inventario" || /inventario|mínimo|stock/i.test(`${item.question} ${item.answer}`);
                  return (
                    <li key={item.id}>
                      <strong>{item.question}</strong>
                      <p className="kpi-label">Motivo: {item.answer}</p>
                      <p className="kpi-label">{item.basis || "No hay una medición detrás de este texto."}</p>
                      <p className="kpi-label">Impacto: {item.impact == null ? "No calculado" : item.impact}</p>
                      {hospitality && openInventory ? (
                        <div>
                          <button type="button" className="btn btn-outline" onClick={() => openKpi("stock_alertas")}>
                            Revisar inventario
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })()}

        {recommendations.length ? (
          <div className="module-grid" style={{ marginTop: "1rem" }}>
            {recommendations.map((rec) => (
              <article className="card" key={rec.id}>
                <h3>{rec.title}</h3>
                <p>{rec.description}</p>
              </article>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
