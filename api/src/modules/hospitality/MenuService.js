import { randomUUID } from "node:crypto";
import { dakinisSqlInsertIgnore } from "../../db/dialect.js";
import { dakinisQueryAll, dakinisQueryOne, dakinisRun } from "../../db/query.js";
import { dakinisSlugFromName } from "@dakinis/shared/catalog/stock-barcodes.js";
import {
  dakinisDishFoodCostFields,
  dakinisMenuMetaRecipeSlug,
  dakinisMenuIsSoldOut,
  dakinisRecipeYieldLink,
  dakinisStockUnitCostsFromConfig
} from "@dakinis/shared/catalog/restaurant-kitchen.js";
import { DAKINIS_HOSPITALITY_EVENTS, dakinisHospitalityEmit } from "./events.js";
import { dakinisIsMissingRelation } from "./sql-errors.js";

function dakinisNewId(prefix) {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

async function dakinisLoadConfig(businessId) {
  const biz = await dakinisQueryOne(`SELECT config_json FROM business WHERE id = ?`, [businessId]);
  try {
    return JSON.parse(biz?.config_json || "{}");
  } catch {
    return {};
  }
}

async function dakinisSaveConfig(businessId, config) {
  await dakinisRun(`UPDATE business SET config_json = ? WHERE id = ?`, [JSON.stringify(config), businessId]);
}

function dakinisEurToCents(priceEur) {
  const n = Number(priceEur);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

function dakinisCentsToEur(cents) {
  return Math.round(Number(cents) || 0) / 100;
}

async function dakinisAnnotateMenuFoodCost(businessId, items) {
  if (!items.some((item) => item.recipeSlug)) return items;
  let recipes = [];
  try {
    const rows = await dakinisQueryAll(
      `SELECT slug, name, lines_json FROM tenant_recipes WHERE business_id = ?`,
      [businessId]
    );
    recipes = rows.map((row) => {
      let lines = [];
      try {
        lines = JSON.parse(row.lines_json || "[]");
      } catch {
        lines = [];
      }
      return { slug: row.slug, name: row.name, lines };
    });
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
    return items;
  }
  const costs = dakinisStockUnitCostsFromConfig(await dakinisLoadConfig(businessId));
  const nameBySlug = Object.create(null);
  try {
    const stock = await dakinisQueryAll(
      `SELECT slug, name FROM tenant_stock_items WHERE business_id = ?`,
      [businessId]
    );
    for (const row of stock) nameBySlug[row.slug] = row.name;
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
  }
  return items.map((item) => {
    if (!item.recipeSlug) return item;
    const recipe = recipes.find((row) => row.slug === item.recipeSlug);
    return { ...item, ...dakinisDishFoodCostFields(recipe, costs, nameBySlug) };
  });
}

/** Sale-deduct link: dish → recipe via meta_json.recipeSlug. */
function dakinisMenuMetaJsonFromInput(raw = {}, existingMetaJson = "{}") {
  let meta = {};
  try {
    const parsed = JSON.parse(existingMetaJson || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) meta = { ...parsed };
  } catch {
    meta = {};
  }
  if (raw?.recipeSlug !== undefined || (raw?.meta && typeof raw.meta === "object" && raw.meta.recipeSlug !== undefined)) {
    const slug = String(raw?.recipeSlug ?? raw?.meta?.recipeSlug ?? "").trim();
    if (slug) {
      meta.recipeSlug = slug;
      if (raw.yieldAck === true) meta.yieldAck = true;
      else delete meta.yieldAck;
    } else {
      delete meta.recipeSlug;
      delete meta.yieldAck;
    }
  }
  if (raw?.soldOut !== undefined) {
    if (raw.soldOut === true) meta.soldOut = true;
    else delete meta.soldOut;
  }
  return JSON.stringify(meta);
}

/**
 * Import one-shot desde config_json.menu.items → tablas.
 * @param {string} businessId
 */
export async function dakinisEnsureMenuMigrated(businessId) {
  const existing = await dakinisQueryOne(
    `SELECT id FROM tenant_menu_items WHERE business_id = ? LIMIT 1`,
    [businessId]
  );
  if (existing) return { migrated: false, source: "tables" };

  const config = await dakinisLoadConfig(businessId);
  if (config?.hospitality?.migratedMenuAt) {
    return { migrated: false, source: "flag" };
  }

  const items = Array.isArray(config?.menu?.items) ? config.menu.items : [];
  if (!items.length) {
    const hosp = config.hospitality && typeof config.hospitality === "object" ? config.hospitality : {};
    await dakinisSaveConfig(businessId, {
      ...config,
      hospitality: { ...hosp, migratedMenuAt: new Date().toISOString() }
    });
    return { migrated: true, count: 0 };
  }

  const categoryIds = new Map();
  let sort = 0;
  for (const raw of items) {
    const category = String(raw?.category || "Otros").trim() || "Otros";
    if (categoryIds.has(category)) continue;
    const existingCat = await dakinisQueryOne(
      `SELECT id FROM tenant_menu_categories WHERE business_id = ? AND name = ?`,
      [businessId, category]
    );
    if (existingCat?.id) {
      categoryIds.set(category, existingCat.id);
      continue;
    }
    const catId = dakinisNewId("mcat");
    categoryIds.set(category, catId);
    await dakinisRun(
      `INSERT INTO tenant_menu_categories (id, business_id, name, sort_order, active) VALUES (?, ?, ?, ?, 1)`,
      [catId, businessId, category, sort++]
    );
  }

  for (const raw of items) {
    const nameEs = String(raw?.nameEs || raw?.name || "").trim();
    if (!nameEs) continue;
    const category = String(raw?.category || "Otros").trim() || "Otros";
    const id =
      typeof raw?.id === "string" && raw.id.trim()
        ? raw.id.trim()
        : dakinisSlugFromName(nameEs) || dakinisNewId("dish");
    const cents = dakinisEurToCents(raw?.priceEur ?? raw?.price ?? 0) ?? 0;
    await dakinisRun(
      dakinisSqlInsertIgnore("tenant_menu_items", [
        "id",
        "business_id",
        "category_id",
        "name",
        "name_es",
        "description",
        "active",
        "station",
        "meta_json"
      ]),
      [
        id,
        businessId,
        categoryIds.get(category),
        String(raw?.name || nameEs).trim(),
        nameEs,
        String(raw?.description || "").trim(),
        1,
        null,
        "{}"
      ]
    );
    const priceId = dakinisNewId("mprice");
    await dakinisRun(
      dakinisSqlInsertIgnore("tenant_menu_prices", [
        "id",
        "business_id",
        "item_id",
        "channel",
        "price_cents",
        "currency"
      ]),
      [priceId, businessId, id, "salon", cents, "EUR"]
    );
  }

  const hosp = config.hospitality && typeof config.hospitality === "object" ? config.hospitality : {};
  await dakinisSaveConfig(businessId, {
    ...config,
    hospitality: { ...hosp, migratedMenuAt: new Date().toISOString() }
  });
  return { migrated: true, count: items.length };
}

/**
 * Lista menú en shape legacy `{ id, name, nameEs, category, priceEur, description? }[]`
 * @param {string} businessId
 */
function dakinisMenuFromConfig(config) {
  return Array.isArray(config?.menu?.items) ? config.menu.items : [];
}

export async function dakinisMenuListItems(businessId) {
  try {
    await dakinisEnsureMenuMigrated(businessId);
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
    console.warn("[hospitality:menu] tenant_menu_items missing — using config until migration 059");
    return dakinisMenuFromConfig(await dakinisLoadConfig(businessId));
  }

  let rows;
  try {
    rows = await dakinisQueryAll(
    `SELECT i.id, i.name, i.name_es, i.description, i.active, i.meta_json, c.name AS category,
            p.price_cents
     FROM tenant_menu_items i
     LEFT JOIN tenant_menu_categories c ON c.id = i.category_id
     LEFT JOIN tenant_menu_prices p
       ON p.item_id = i.id AND p.business_id = i.business_id AND p.channel = 'salon'
     WHERE i.business_id = ? AND i.active = 1
     ORDER BY c.sort_order ASC, i.name_es ASC`,
    [businessId]
    );
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
    console.warn("[hospitality:menu] tenant_menu_items missing — using config until migration 059");
    return dakinisMenuFromConfig(await dakinisLoadConfig(businessId));
  }

  if (rows.length) {
    const items = rows.map((r) => {
      const item = {
        id: r.id,
        name: r.name,
        nameEs: r.name_es || r.name,
        category: r.category || "Otros",
        priceEur: dakinisCentsToEur(r.price_cents)
      };
      if (r.description) item.description = r.description;
      let meta = {};
      try {
        meta = JSON.parse(r.meta_json || "{}");
      } catch {
        meta = {};
      }
      const recipeSlug = dakinisMenuMetaRecipeSlug(meta);
      if (recipeSlug) item.recipeSlug = recipeSlug;
      if (meta.yieldAck === true) item.yieldAck = true;
      if (dakinisMenuIsSoldOut(meta)) item.soldOut = true;
      return item;
    });
    return dakinisAnnotateMenuFoodCost(businessId, items);
  }

  const config = await dakinisLoadConfig(businessId);
  return dakinisMenuFromConfig(config);
}

function dakinisNormalizeMenuPrice(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

function dakinisUniqueMenuItemId(baseId, existingIds) {
  let id = baseId || dakinisNewId("dish");
  if (!existingIds.has(id)) return id;
  let i = 2;
  while (existingIds.has(`${id}-${i}`)) i += 1;
  return `${id}-${i}`;
}

/**
 * PATCH legacy: { items: [{id, priceEur}], create: [...] }
 * @param {string} businessId
 * @param {object} body
 */
function dakinisRecipeLinksFromMenuBody(body) {
  const links = [];
  const rows = [
    ...(Array.isArray(body?.items) ? body.items : []),
    ...(Array.isArray(body?.create) ? body.create : body?.create ? [body.create] : [])
  ];
  for (const row of rows) {
    if (row?.recipeSlug === undefined && row?.meta?.recipeSlug === undefined) continue;
    const slug = String(row?.recipeSlug ?? row?.meta?.recipeSlug ?? "").trim();
    if (!slug) continue;
    links.push({ slug, yieldAck: row.yieldAck === true });
  }
  return links;
}

async function dakinisRejectUnackedBatchLinks(businessId, body) {
  const links = dakinisRecipeLinksFromMenuBody(body);
  if (!links.length) return null;
  let recipes = [];
  try {
    recipes = await dakinisQueryAll(
      `SELECT slug, name, output_quantity FROM tenant_recipes WHERE business_id = ?`,
      [businessId]
    );
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
    return null;
  }
  const bySlug = new Map(recipes.map((row) => [row.slug, row]));
  for (const link of links) {
    const recipe = bySlug.get(link.slug);
    const plan = dakinisRecipeYieldLink(
      recipe ? { slug: recipe.slug, name: recipe.name, outputQuantity: recipe.output_quantity } : null,
      link.yieldAck
    );
    if (plan.error !== "yield") continue;
    const name = recipe?.name || link.slug;
    const output = recipe?.output_quantity;
    return {
      error: {
        status: 409,
        code: "RECIPE_YIELD",
        message: `«${name}» rinde ${output}. Confirma que este plato vende el lote entero.`
      }
    };
  }
  return null;
}

async function dakinisMenuPatchConfig(businessId, body) {
  const yieldBlock = await dakinisRejectUnackedBatchLinks(businessId, body);
  if (yieldBlock) return yieldBlock;
  const config = await dakinisLoadConfig(businessId);
  const current = dakinisMenuFromConfig(config).map((it) => ({ ...it }));
  const byId = new Map(current.filter((it) => it?.id).map((it) => [it.id, { ...it }]));
  const existingIds = new Set(byId.keys());

  const priceUpdates = Array.isArray(body.items) ? body.items : [];
  for (const patch of priceUpdates) {
    const id = typeof patch?.id === "string" ? patch.id.trim() : "";
    if (!id || !byId.has(id)) continue;
    const row = byId.get(id);
    if (patch.priceEur !== undefined || patch.price !== undefined) {
      const price = dakinisNormalizeMenuPrice(patch.priceEur ?? patch.price);
      if (price === null) {
        return { error: { status: 400, code: "VALIDATION_ERROR", message: `Precio invalido para ${id}` } };
      }
      row.priceEur = price;
    }
    if (patch.recipeSlug !== undefined || patch.meta?.recipeSlug !== undefined) {
      const slug = String(patch.recipeSlug ?? patch.meta?.recipeSlug ?? "").trim();
      if (slug) {
        row.recipeSlug = slug;
        if (patch.yieldAck === true) row.yieldAck = true;
        else delete row.yieldAck;
      } else {
        delete row.recipeSlug;
        delete row.yieldAck;
      }
    }
    if (patch.soldOut !== undefined) {
      if (patch.soldOut === true) row.soldOut = true;
      else delete row.soldOut;
    }
  }

  const createList = Array.isArray(body.create) ? body.create : body.create ? [body.create] : [];
  for (const raw of createList) {
    const nameEs = String(raw?.nameEs || raw?.name || "").trim();
    if (!nameEs) {
      return { error: { status: 400, code: "VALIDATION_ERROR", message: "Cada producto necesita un nombre" } };
    }
    const price = dakinisNormalizeMenuPrice(raw?.priceEur ?? raw?.price ?? 0);
    if (price === null) {
      return { error: { status: 400, code: "VALIDATION_ERROR", message: `Precio invalido para ${nameEs}` } };
    }
    const category = String(raw?.category || "Otros").trim() || "Otros";
    const description = String(raw?.description || "").trim();
    const requestedId =
      typeof raw?.id === "string" && raw.id.trim()
        ? raw.id.trim()
        : dakinisSlugFromName(nameEs) || dakinisNewId("dish");
    const id = dakinisUniqueMenuItemId(requestedId, existingIds);
    existingIds.add(id);
    const item = { id, name: String(raw?.name || nameEs).trim(), nameEs, category, priceEur: price };
    if (description) item.description = description;
    const recipeSlug = String(raw?.recipeSlug ?? raw?.meta?.recipeSlug ?? "").trim();
    if (recipeSlug) {
      item.recipeSlug = recipeSlug;
      if (raw.yieldAck === true) item.yieldAck = true;
    }
    byId.set(id, item);
  }

  const menuRoot = config.menu && typeof config.menu === "object" ? { ...config.menu } : {};
  menuRoot.items = [...byId.values()];
  await dakinisSaveConfig(businessId, { ...config, menu: menuRoot });
  return { menu: menuRoot.items, brand: menuRoot.brand ?? config.brand ?? null };
}

export async function dakinisMenuPatch(businessId, body) {
  try {
    await dakinisEnsureMenuMigrated(businessId);
  } catch (err) {
    if (!dakinisIsMissingRelation(err)) throw err;
    console.warn("[hospitality:menu] tenant_menu_items missing — patching config until migration 059");
    return dakinisMenuPatchConfig(businessId, body);
  }

  const yieldBlock = await dakinisRejectUnackedBatchLinks(businessId, body);
  if (yieldBlock) return yieldBlock;

  const current = await dakinisMenuListItems(businessId);
  const byId = new Map(current.map((it) => [it.id, { ...it }]));
  const existingIds = new Set(byId.keys());

  const priceUpdates = Array.isArray(body.items) ? body.items : [];
  for (const patch of priceUpdates) {
    const id = typeof patch?.id === "string" ? patch.id.trim() : "";
    if (!id || !byId.has(id)) continue;
    if (patch.priceEur !== undefined || patch.price !== undefined) {
      const price = dakinisNormalizeMenuPrice(patch.priceEur ?? patch.price);
      if (price === null) {
        return { error: { status: 400, code: "VALIDATION_ERROR", message: `Precio invalido para ${id}` } };
      }
      const cents = dakinisEurToCents(price);
      const existingPrice = await dakinisQueryOne(
        `SELECT id FROM tenant_menu_prices WHERE business_id = ? AND item_id = ? AND channel = 'salon'`,
        [businessId, id]
      );
      if (existingPrice) {
        await dakinisRun(`UPDATE tenant_menu_prices SET price_cents = ? WHERE id = ?`, [cents, existingPrice.id]);
      } else {
        await dakinisRun(
          `INSERT INTO tenant_menu_prices (id, business_id, item_id, channel, price_cents, currency)
           VALUES (?, ?, ?, 'salon', ?, 'EUR')`,
          [dakinisNewId("mprice"), businessId, id, cents]
        );
      }
      byId.get(id).priceEur = price;
    }
    if (patch.recipeSlug !== undefined || patch.meta?.recipeSlug !== undefined) {
      const existing = await dakinisQueryOne(
        `SELECT meta_json FROM tenant_menu_items WHERE business_id = ? AND id = ?`,
        [businessId, id]
      );
      const metaJson = dakinisMenuMetaJsonFromInput(patch, existing?.meta_json || "{}");
      await dakinisRun(`UPDATE tenant_menu_items SET meta_json = ? WHERE business_id = ? AND id = ?`, [
        metaJson,
        businessId,
        id
      ]);
      const slug = String(patch.recipeSlug ?? patch.meta?.recipeSlug ?? "").trim();
      const row = byId.get(id);
      if (slug) {
        row.recipeSlug = slug;
        if (patch.yieldAck === true) row.yieldAck = true;
        else delete row.yieldAck;
      } else {
        delete row.recipeSlug;
        delete row.yieldAck;
      }
    }
    if (patch.soldOut !== undefined) {
      const existing = await dakinisQueryOne(
        `SELECT meta_json FROM tenant_menu_items WHERE business_id = ? AND id = ?`,
        [businessId, id]
      );
      const metaJson = dakinisMenuMetaJsonFromInput(patch, existing?.meta_json || "{}");
      await dakinisRun(`UPDATE tenant_menu_items SET meta_json = ? WHERE business_id = ? AND id = ?`, [
        metaJson,
        businessId,
        id
      ]);
      if (patch.soldOut === true) byId.get(id).soldOut = true;
      else delete byId.get(id).soldOut;
    }
  }

  const createList = Array.isArray(body.create) ? body.create : body.create ? [body.create] : [];
  for (const raw of createList) {
    const nameEs = String(raw?.nameEs || raw?.name || "").trim();
    if (!nameEs) {
      return { error: { status: 400, code: "VALIDATION_ERROR", message: "Cada producto necesita un nombre" } };
    }
    const price = dakinisNormalizeMenuPrice(raw?.priceEur ?? raw?.price ?? 0);
    if (price === null) {
      return { error: { status: 400, code: "VALIDATION_ERROR", message: `Precio invalido para ${nameEs}` } };
    }
    const category = String(raw?.category || "Otros").trim() || "Otros";
    const description = String(raw?.description || "").trim();
    const requestedId =
      typeof raw?.id === "string" && raw.id.trim()
        ? raw.id.trim()
        : dakinisSlugFromName(nameEs) || dakinisNewId("dish");
    const id = dakinisUniqueMenuItemId(requestedId, existingIds);
    existingIds.add(id);

    let cat = await dakinisQueryOne(
      `SELECT id FROM tenant_menu_categories WHERE business_id = ? AND name = ?`,
      [businessId, category]
    );
    if (!cat) {
      const catId = dakinisNewId("mcat");
      const maxSort = await dakinisQueryOne(
        `SELECT MAX(sort_order) AS m FROM tenant_menu_categories WHERE business_id = ?`,
        [businessId]
      );
      await dakinisRun(
        `INSERT INTO tenant_menu_categories (id, business_id, name, sort_order, active) VALUES (?, ?, ?, ?, 1)`,
        [catId, businessId, category, Number(maxSort?.m || 0) + 1]
      );
      cat = { id: catId };
    }

    const metaJson = dakinisMenuMetaJsonFromInput(raw);
    await dakinisRun(
      `INSERT INTO tenant_menu_items
        (id, business_id, category_id, name, name_es, description, active, station, meta_json)
       VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?)`,
      [id, businessId, cat.id, String(raw?.name || nameEs).trim(), nameEs, description, metaJson]
    );
    await dakinisRun(
      `INSERT INTO tenant_menu_prices (id, business_id, item_id, channel, price_cents, currency)
       VALUES (?, ?, ?, 'salon', ?, 'EUR')`,
      [dakinisNewId("mprice"), businessId, id, dakinisEurToCents(price)]
    );

    const item = { id, name: String(raw?.name || nameEs).trim(), nameEs, category, priceEur: price };
    if (description) item.description = description;
    const recipeSlug = String(raw?.recipeSlug ?? raw?.meta?.recipeSlug ?? "").trim();
    if (recipeSlug) {
      item.recipeSlug = recipeSlug;
      if (raw.yieldAck === true) item.yieldAck = true;
    }
    byId.set(id, item);
  }

  // Mirror to config_json.menu.items for consumers aún en JSON (dual-write suave)
  const config = await dakinisLoadConfig(businessId);
  const menuRoot = config.menu && typeof config.menu === "object" ? { ...config.menu } : {};
  menuRoot.items = [...byId.values()];
  const hosp = config.hospitality && typeof config.hospitality === "object" ? config.hospitality : {};
  await dakinisSaveConfig(businessId, {
    ...config,
    menu: menuRoot,
    hospitality: { ...hosp, migratedMenuAt: hosp.migratedMenuAt || new Date().toISOString() }
  });

  dakinisHospitalityEmit(DAKINIS_HOSPITALITY_EVENTS.MenuUpdated, { businessId });

  return { menu: [...byId.values()], brand: menuRoot.brand ?? config.brand ?? null };
}
