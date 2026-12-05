/**
 * B10 — Checklist guiado de onboarding (estado derivado + deep links).
 */

import { dakinisQueryAll, dakinisQueryOne } from "../db/query.js";
import { dakinisIsPostgresDriver } from "../db/postgres.js";
import { dakinisStockUnitCostNumber, dakinisStockUnitCostsFromConfig } from "@dakinis/shared/catalog/restaurant-kitchen.js";

const DAKINIS_HOSPITALITY_TYPES = new Set([
  "restaurante",
  "burger",
  "pizzeria",
  "bar",
  "cafeteria",
  "heladeria",
  "foodtruck"
]);

export function dakinisIsHospitalityType(type) {
  return DAKINIS_HOSPITALITY_TYPES.has(String(type || "").trim().toLowerCase());
}

/**
 * Recetas y costes para abrir. Un plato sin receta, o un insumo de esa receta sin coste, no está listo.
 * @param {Array<{ active?: number, meta_json?: string }>} menuRows
 * @param {Array<{ slug?: string, lines_json?: string }>} recipeRows
 * @param {Record<string, number>} [unitCostBySlug]
 */
export function dakinisRestaurantSetupProgress(menuRows, recipeRows, unitCostBySlug) {
  let unlinked = 0;
  let linked = 0;
  const slugs = new Set();
  for (const row of menuRows || []) {
    if (Number(row?.active) === 0) continue;
    let meta = {};
    try {
      meta = JSON.parse(row?.meta_json || "{}");
    } catch {
      meta = {};
    }
    const slug = typeof meta?.recipeSlug === "string" ? meta.recipeSlug.trim() : "";
    if (!slug) unlinked += 1;
    else {
      linked += 1;
      slugs.add(slug);
    }
  }
  const recipeBySlug = new Map();
  for (const row of recipeRows || []) {
    const slug = String(row?.slug || "").trim();
    if (!slug) continue;
    let lines = [];
    try {
      lines = JSON.parse(row?.lines_json || "[]");
    } catch {
      lines = [];
    }
    recipeBySlug.set(slug, Array.isArray(lines) ? lines : []);
  }
  let unknown = 0;
  const missingCost = new Set();
  for (const slug of slugs) {
    const lines = recipeBySlug.get(slug);
    if (!lines) {
      unknown += 1;
      continue;
    }
    for (const line of lines) {
      const itemSlug = typeof line?.itemSlug === "string" ? line.itemSlug.trim() : "";
      if (!itemSlug) continue;
      if (dakinisStockUnitCostNumber(unitCostBySlug?.[itemSlug]) == null) missingCost.add(itemSlug);
    }
  }
  const dishes = linked + unlinked;
  return {
    dishes,
    unlinked,
    unknown,
    missingCost: missingCost.size,
    recipesDone: dishes > 0 && unlinked === 0 && unknown === 0,
    costsDone: linked > 0 && unknown === 0 && missingCost.size === 0
  };
}

const HUB_MEMBERS_URL = "https://hub.dakinissystems.com/admin/members";

/**
 * Settings form saves hours/logo/WhatsApp (not name/city). Branches live on config root.
 * @param {object} [config]
 */
export function dakinisSettingsLookConfigured(config = {}) {
  const settings =
    config && typeof config === "object" && config.settings && typeof config.settings === "object"
      ? config.settings
      : config && typeof config === "object"
        ? config
        : {};
  const name = String(settings.businessName || settings.name || settings.displayName || "").trim();
  const city = String(settings.city || settings.address || "").trim();
  const hours = String(settings.businessHours || "").trim();
  const logo = String(settings.logoUrl || "").trim();
  const whatsapp = String(settings.whatsappNumber || "").trim();
  const branches = Array.isArray(config?.branches)
    ? config.branches.filter((b) => b && typeof b === "object" && String(b.name || "").trim())
    : [];
  return Boolean(name || city || hours || logo || whatsapp || branches.length > 0);
}

/**
 * Equipo = max(usuarios Core, miembros activos Hub del workspace enlazado).
 * Así el invite Hub marca «empleados» sin esperar al primer login en One.
 * @param {number} coreUsers
 * @param {number|null|undefined} hubMembers
 */
export function dakinisResolveOnboardingTeamCount(coreUsers, hubMembers) {
  const core = Math.max(0, Number(coreUsers) || 0);
  const hub = hubMembers == null ? 0 : Math.max(0, Number(hubMembers) || 0);
  return Math.max(1, core, hub);
}

/**
 * @param {string} businessId
 * @param {{ slug?: string }} [business]
 */
async function dakinisCountHubWorkspaceMembers(businessId, business = {}) {
  if (!dakinisIsPostgresDriver()) return null;
  let slug = String(business?.slug || "").trim();
  if (!slug) {
    try {
      const row = await dakinisQueryOne(`SELECT slug FROM business WHERE id = ?`, [businessId]);
      slug = String(row?.slug || "").trim();
    } catch {
      return null;
    }
  }
  if (!slug) return null;
  try {
    const row = await dakinisQueryOne(
      `SELECT COUNT(*)::int AS c
       FROM meta.workspace_members wm
       INNER JOIN meta.workspaces w ON w.id = wm.workspace_id
       WHERE wm.status = 'active'
         AND wm.role IN ('owner', 'admin', 'member')
         AND lower(coalesce(nullif(w.core_tenant_slug, ''), w.slug)) = lower(?)`,
      [slug]
    );
    return Number(row?.c || 0);
  } catch {
    return null;
  }
}

/**
 * @param {string} businessId
 * @param {object} config
 * @param {{ type?: string; slug?: string }} business
 */
export async function dakinisBuildTenantOnboarding(businessId, config = {}, business = {}) {
  const forced =
    config.onboarding && typeof config.onboarding === "object" && config.onboarding.completed === true;

  let menuCount = 0;
  let stockReady = 0;
  let orderCount = 0;
  let coreUsers = 1;
  let hubMembers = null;

  try {
    const menu = await dakinisQueryOne(
      `SELECT COUNT(*) AS c FROM tenant_menu_items WHERE business_id = ?`,
      [businessId]
    );
    menuCount = Number(menu?.c || 0);
  } catch {
    menuCount = 0;
  }

  try {
    const stock = await dakinisQueryOne(
      `SELECT COUNT(*) AS c FROM tenant_stock_items WHERE business_id = ? AND quantity > 0`,
      [businessId]
    );
    stockReady = Number(stock?.c || 0);
  } catch {
    stockReady = 0;
  }

  try {
    const orders = await dakinisQueryOne(
      `SELECT COUNT(*) AS c FROM tenant_records WHERE business_id = ? AND entity = 'restaurant_order'`,
      [businessId]
    );
    orderCount = Number(orders?.c || 0);
  } catch {
    orderCount = 0;
  }

  try {
    const users = await dakinisQueryOne(
      `SELECT COUNT(*) AS c FROM users WHERE business_id = ?`,
      [businessId]
    );
    coreUsers = Math.max(0, Number(users?.c || 0));
  } catch {
    coreUsers = 1;
  }

  hubMembers = await dakinisCountHubWorkspaceMembers(businessId, business);
  const teamCount = dakinisResolveOnboardingTeamCount(coreUsers, hubMembers);
  let setup = null;
  if (dakinisIsHospitalityType(business.type)) {
    let menuRows = [];
    let recipeRows = [];
    try {
      menuRows = await dakinisQueryAll(
        `SELECT active, meta_json FROM tenant_menu_items WHERE business_id = ?`,
        [businessId]
      );
    } catch {
      menuRows = [];
    }
    try {
      recipeRows = await dakinisQueryAll(
        `SELECT slug, lines_json FROM tenant_recipes WHERE business_id = ?`,
        [businessId]
      );
    } catch {
      recipeRows = [];
    }
    setup = dakinisRestaurantSetupProgress(menuRows, recipeRows, dakinisStockUnitCostsFromConfig(config));
  }

  const skipped = new Set(
    Array.isArray(config.onboarding?.skipped) ? config.onboarding.skipped.map(String) : []
  );

  const teamDetail =
    teamCount > 1
      ? hubMembers != null && hubMembers >= teamCount
        ? `${teamCount} en Hub/workspace`
        : `${teamCount} usuarios`
      : "Desde Hub → Admin → Miembros";

  const steps = [
    {
      id: "empresa",
      label: "Datos de la empresa",
      href: "/app/settings",
      done: skipped.has("empresa") || dakinisSettingsLookConfigured(config),
    },
    {
      id: "empleados",
      label: "Invitar al equipo",
      href: HUB_MEMBERS_URL,
      external: true,
      done: skipped.has("empleados") || teamCount > 1,
      detail: teamDetail,
    },
    {
      id: "carta",
      label: "Cargar la carta",
      href: "/sistema/restaurante?task=config&sub=carta",
      done: skipped.has("carta") || menuCount > 0,
      detail:
        menuCount > 0
          ? `${menuCount} productos`
          : "Importa un CSV o añade el primer producto",
    },
    ...(setup
      ? [
          {
            id: "recetas",
            label: "Enlazar recetas",
            href: "/sistema/restaurante?task=config&sub=carta",
            done: skipped.has("recetas") || setup.recipesDone,
            detail: setup.recipesDone
              ? "Cada plato tiene receta"
              : setup.dishes === 0
                ? "Primero carga la carta"
                : setup.unknown > 0
                  ? setup.unknown === 1
                    ? "1 receta que no existe"
                    : `${setup.unknown} recetas que no existen`
                  : setup.unlinked === 1
                    ? "1 plato sin receta"
                    : `${setup.unlinked} platos sin receta`
          },
          {
            id: "costes",
            label: "Poner el coste de los insumos",
            href: "/sistema/restaurante?task=inventario",
            done: skipped.has("costes") || setup.costsDone,
            detail: setup.costsDone
              ? "Cada insumo de la carta tiene coste"
              : setup.missingCost > 0
                ? setup.missingCost === 1
                  ? "1 insumo sin coste"
                  : `${setup.missingCost} insumos sin coste`
                : "Enlaza una receta antes"
          }
        ]
      : []),
    {
      id: "inventario",
      label: "Poner stock",
      href: "/sistema/restaurante?task=inventario",
      done: skipped.has("inventario") || stockReady > 0,
      detail: stockReady > 0 ? `${stockReady} con cantidad` : "Revisa cantidades mínimas",
    },
    {
      id: "venta",
      label: "Primera venta",
      href: "/sistema/restaurante?task=sala",
      done: skipped.has("venta") || orderCount > 0,
      detail: orderCount > 0 ? `${orderCount} pedidos` : "Abre sala y cobra un pedido",
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const derivedComplete = completedCount === steps.length;
  const completed = forced || derivedComplete;

  return {
    title: "Pon en marcha tu negocio",
    completed,
    completedCount,
    total: steps.length,
    businessType: business.type || null,
    steps,
    source: forced ? "marked" : "derived",
  };
}

/**
 * @param {object} config
 * @param {{ markComplete?: boolean; stepId?: string }} body
 */
export function dakinisApplyOnboardingAdvance(config, body = {}) {
  const next = { ...(config && typeof config === "object" ? config : {}) };
  const onboarding = {
    ...(next.onboarding && typeof next.onboarding === "object" ? next.onboarding : {}),
  };
  if (body.markComplete === true) {
    onboarding.completed = true;
    onboarding.completedAt = new Date().toISOString();
  }
  if (typeof body.stepId === "string" && body.stepId.trim()) {
    const skipped = Array.isArray(onboarding.skipped) ? [...onboarding.skipped] : [];
    if (!skipped.includes(body.stepId)) skipped.push(body.stepId.trim());
    onboarding.skipped = skipped;
  }
  next.onboarding = onboarding;
  return next;
}
