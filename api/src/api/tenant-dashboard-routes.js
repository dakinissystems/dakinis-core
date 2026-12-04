import { randomUUID } from "node:crypto";
import { dakinisGetIndustryTemplate } from "@dakinis/shared/catalog/business-templates.js";
import { dakinisCompareToSector } from "@dakinis/shared/catalog/sector-benchmarks.js";
import { dakinisComputeGrowthScore } from "@dakinis/shared/catalog/tenant-growth-score.js";
import { dakinisBuildModuleRecommendations } from "@dakinis/shared/catalog/module-recommendations.js";
import { dakinisJsonSuccess } from "./responses.js";
import { dakinisGatherTenantSignals } from "./tenant-signals.js";
import { dakinisSyncOrderSummaryToHub } from "../modules/hospitality/OrderService.js";
import { dakinisSyncLowStockToHub } from "./tenant-restaurant.js";

function dakinisMeta(req) {
  const b = req.dakinisBusiness;
  return { businessId: b.id, businessSlug: b.slug };
}

function dakinisTenantMetricsFromSignals(signals) {
  return {
    crmContacts: signals.crmContacts ?? 0,
    stockAlerts: signals.stockAlerts ?? 0
  };
}

const HOSPITALITY_KPI_TYPES = new Set([
  "restaurante",
  "burger",
  "pizzeria",
  "bar",
  "cafeteria",
  "heladeria",
  "foodtruck"
]);

/** Exported for DEV-006C contract tests (Panel KPI ↔ Hub StockSummary). */
export function dakinisDashboardKpiValues(businessType, signals) {
  const open = signals.openOrders ?? 0;
  // DEV-006C: stock_alertas = lowStock only (same query as StockSummary / Hub Inventario).
  // Do NOT use signals.stockAlerts (supply_alerts + lowStock) — that diverged from Hub (I-4 class).
  const lowStock = signals.lowStock ?? 0;
  const alerts = signals.stockAlerts ?? 0;
  const crm = signals.crmContacts ?? 0;
  const act = signals.activities7d ?? 0;
  const type = String(businessType || "").toLowerCase();

  if (HOSPITALITY_KPI_TYPES.has(type)) {
    const salesToday = signals.salesToday;
    const tablesOccupied = signals.tablesOccupied;
    return {
      // I-6: floor + pedidos cerrados (antes hardcode «Datos no disponibles»)
      mesas_ocupadas:
        tablesOccupied == null ? "Datos no disponibles" : String(Number(tablesOccupied) || 0),
      ventas_hoy:
        salesToday == null || !Number.isFinite(Number(salesToday))
          ? "Datos no disponibles"
          : `${Number(salesToday).toFixed(2)} €`,
      comandas_abiertas: String(open),
      stock_alertas: String(lowStock),
      // I-7 Panel: same split as Hub Atención / StockSummary
      stock_alertas_critical: String(signals.lowStockCritical ?? 0),
      stock_alertas_warning: String(signals.lowStockWarning ?? 0)
    };
  }

  const byType = {
    clinica: {
      pacientes_hoy: "Datos no disponibles",
      citas_pendientes: "Datos no disponibles",
      no_show_semana: "Datos no disponibles",
      ingresos_estimados: "Datos no disponibles"
    },
    peluqueria: {
      citas_hoy: "Datos no disponibles",
      sillas_ocupadas: "Datos no disponibles",
      reservas_online: "Datos no disponibles",
      clientes_recurrentes: "Datos no disponibles"
    },
    inmobiliaria: {
      leads_activos: String(crm),
      visitas_hoy: "Datos no disponibles",
      propuestas_abiertas: "Datos no disponibles",
      cierres_mes: "Datos no disponibles"
    }
  };

  return byType[type] || {
    contactos: String(crm),
    actividad_7d: String(act),
    alertas: String(alerts)
  };
}

/** I-6: ingresos 30d desde pedidos cerrados cuando hay señal; sin margen hasta coste. */
export function dakinisFinanceSummaryFromSignals(signals = {}) {
  const incomeRaw = signals.sales30d;
  if (incomeRaw == null || !Number.isFinite(Number(incomeRaw))) {
    return {
      available: false,
      currency: "EUR",
      periodDays: 30
    };
  }
  return {
    available: true,
    currency: "EUR",
    periodDays: 30,
    income: Math.round(Number(incomeRaw) * 100) / 100
    // marginPct omitted until cost exists (null was rendering as «Margen null%» on stale web)
  };
}

/** @type {Map<string, { id: string, feature: string, startedAt: number }>} */
const telemetrySessions = new Map();

export async function dakinisHandleTenantDashboardRoute(req, rawBody, path) {
  const business = req.dakinisBusiness;
  if (!business) return null;

  if (path === "/api/v1/tenant/dashboard" && req.method === "GET") {
    const template = dakinisGetIndustryTemplate(business.type);
    const signals = await dakinisGatherTenantSignals(business.id, business.type);
    const values = dakinisDashboardKpiValues(business.type, signals);
    // Await Hub resync under this request's actor token (void+ALS race left Inventario stale).
    const hubSync = await Promise.allSettled([
      dakinisSyncOrderSummaryToHub(business.id),
      dakinisSyncLowStockToHub(business.id)
    ]);
    const kpis = (template?.dashboardKpis || []).map((k) => {
      const row = {
        key: k.key,
        label: k.label,
        value: values[k.key] ?? "—"
      };
      if (k.key === "stock_alertas") {
        row.criticalCount = Number(values.stock_alertas_critical) || 0;
        row.warningCount = Number(values.stock_alertas_warning) || 0;
      }
      return row;
    });
    return dakinisJsonSuccess(
      {
        dashboard: {
          industry: template?.label || business.type,
          industryKey: template?.key || business.type,
          kpis,
          signals,
          hubSync: {
            order: hubSync[0].status,
            stock: hubSync[1].status,
            orderHub: hubSync[0].status === "fulfilled" ? hubSync[0].value?.hub || hubSync[0].value : null,
            stockHub: hubSync[1].status === "fulfilled" ? hubSync[1].value?.hub || hubSync[1].value : null,
            orderError: hubSync[0].status === "rejected" ? String(hubSync[0].reason?.message || hubSync[0].reason) : null,
            stockError: hubSync[1].status === "rejected" ? String(hubSync[1].reason?.message || hubSync[1].reason) : null,
            workspaceSlug: business.slug || null
          }
        }
      },
      business.type,
      dakinisMeta(req)
    );
  }

  if (path === "/api/v1/tenant/benchmark" && req.method === "GET") {
    const signals = await dakinisGatherTenantSignals(business.id, business.type);
    const metrics = dakinisTenantMetricsFromSignals(signals);
    const benchmark = dakinisCompareToSector(business.type, metrics);
    return dakinisJsonSuccess({ benchmark }, business.type, dakinisMeta(req));
  }

  if (path === "/api/v1/tenant/growth-score" && req.method === "GET") {
    const growth = dakinisComputeGrowthScore(business, {});
    return dakinisJsonSuccess(
      { growth: growth.factors?.length ? growth : null },
      business.type,
      dakinisMeta(req)
    );
  }

  if (path === "/api/v1/tenant/recommendations" && req.method === "GET") {
    const recommendations = dakinisBuildModuleRecommendations(business, {}, {});
    return dakinisJsonSuccess({ recommendations }, business.type, dakinisMeta(req));
  }

  if (path === "/api/v1/tenant/finance/summary" && req.method === "GET") {
    const signals = await dakinisGatherTenantSignals(business.id, business.type);
    const summary = dakinisFinanceSummaryFromSignals(signals);
    return dakinisJsonSuccess({ summary }, business.type, dakinisMeta(req));
  }

  if (path === "/api/v1/tenant/telemetry/feature" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse(rawBody || "{}");
    } catch {
      body = {};
    }
    const event = String(body.event || "start");
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : null;

    if (event === "end" && sessionId) {
      telemetrySessions.delete(sessionId);
      return dakinisJsonSuccess({ telemetry: { ended: true, sessionId } }, business.type, dakinisMeta(req));
    }

    const id = `tel_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    telemetrySessions.set(id, {
      id,
      feature: body.feature || "unknown",
      startedAt: Date.now()
    });
    if (telemetrySessions.size > 500) {
      const oldest = telemetrySessions.keys().next().value;
      if (oldest) telemetrySessions.delete(oldest);
    }
    return dakinisJsonSuccess({ telemetry: { sessionId: id, feature: body.feature } }, business.type, dakinisMeta(req));
  }

  if (path.startsWith("/api/v1/tenant/telemetry/adoption") && req.method === "GET") {
    return dakinisJsonSuccess(
      { adoption: { periodDays: 30, modules: [], score: 0 } },
      business.type,
      dakinisMeta(req)
    );
  }

  return null;
}
