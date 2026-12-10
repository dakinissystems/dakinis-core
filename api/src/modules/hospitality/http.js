import { dakinisIsHospitalityBusiness } from "@dakinis/shared/catalog/hospitality.js";
import {
  DAKINIS_FERMINA_HOUSE_SLUG,
  dakinisDayWindow,
  dakinisMenuPatchIsSoldOutOnly
} from "@dakinis/shared/catalog/restaurant-kitchen.js";
import { dakinisQueryOne } from "../../db/query.js";
import { dakinisJsonError, dakinisJsonSuccess } from "../../api/responses.js";
import { dakinisRequireTenantJwt, dakinisRequireTenantJwtAdmin } from "../../api/tenant-supply.js";
import {
  dakinisEnsureHospitalityEventDefaults,
  dakinisEnsureHospitalityHubBridgeReady,
} from "./events.js";
import { dakinisMenuListItems, dakinisMenuPatch } from "./MenuService.js";
import { DAKINIS_MENU_CSV_TEMPLATE, dakinisParseMenuCsv } from "./menu-csv.js";
import { dakinisFloorGet, dakinisFloorPatch, dakinisFloorUpsertSession } from "./FloorService.js";
import {
  dakinisOrdersForWindow,
  dakinisOrdersList,
  dakinisOrdersCreate,
  dakinisOrdersPatch,
  dakinisInvoicesList,
  dakinisInvoicesCreate,
  dakinisSyncOrderSummaryToHub
} from "./OrderService.js";

dakinisEnsureHospitalityEventDefaults();
void dakinisEnsureHospitalityHubBridgeReady();

export function dakinisHospitalityOnly(business) {
  if (!dakinisIsHospitalityBusiness(business?.type)) {
    return dakinisJsonError(403, "FORBIDDEN", "Modulo solo para negocios de hosteleria");
  }
  return null;
}

function dakinisParseJson(rawBody) {
  try {
    return JSON.parse(rawBody || "{}");
  } catch {
    return null;
  }
}

function dakinisMeta(req) {
  return { businessId: req.dakinisBusiness.id, businessSlug: req.dakinisBusiness.slug };
}

export async function dakinisHandleRestaurantMenuGet(req) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;

  const biz = await dakinisQueryOne(`SELECT name, slug, config_json FROM business WHERE id = ?`, [
    req.dakinisBusiness.id
  ]);
  let brand = null;
  try {
    brand = JSON.parse(biz?.config_json || "{}")?.brand ?? null;
  } catch {
    brand = null;
  }
  const menu = await dakinisMenuListItems(req.dakinisBusiness.id);

  return dakinisJsonSuccess(
    {
      venueName: biz?.name,
      slug: biz?.slug,
      brand,
      menu,
      isFermina: biz?.slug === DAKINIS_FERMINA_HOUSE_SLUG
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

export async function dakinisHandleRestaurantMenuPatch(req, rawBody) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const jwtErr = dakinisMenuPatchIsSoldOutOnly(body) ? dakinisRequireTenantJwt(req) : dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const result = await dakinisMenuPatch(req.dakinisBusiness.id, body);
  if (result.error) {
    return dakinisJsonError(result.error.status, result.error.code, result.error.message);
  }

  return dakinisJsonSuccess(
    {
      venueName: req.dakinisBusiness.name,
      slug: req.dakinisBusiness.slug,
      brand: result.brand,
      menu: result.menu
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

/** GET plantilla CSV carta (B10). */
export async function dakinisHandleRestaurantMenuCsvTemplate(req) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;
  return dakinisJsonSuccess(
    {
      csv: DAKINIS_MENU_CSV_TEMPLATE,
      filename: "dakinis-carta-plantilla.csv",
      columns: ["name", "category", "priceEur", "description"],
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

/** POST import CSV → create[] vía MenuService. */
export async function dakinisHandleRestaurantMenuCsvImport(req, rawBody) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");
  const csvText = typeof body.csv === "string" ? body.csv : typeof body.text === "string" ? body.text : "";
  if (!csvText.trim()) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "Falta el CSV (campo csv)");
  }

  const parsed = dakinisParseMenuCsv(csvText);
  if (parsed.errors.length && !parsed.create.length) {
    return dakinisJsonError(400, "VALIDATION_ERROR", parsed.errors.join("; "));
  }

  const result = await dakinisMenuPatch(req.dakinisBusiness.id, { create: parsed.create });
  if (result.error) {
    return dakinisJsonError(result.error.status, result.error.code, result.error.message);
  }

  return dakinisJsonSuccess(
    {
      venueName: req.dakinisBusiness.name,
      slug: req.dakinisBusiness.slug,
      brand: result.brand,
      menu: result.menu,
      imported: parsed.create.length,
      skipped: parsed.skipped,
      warnings: parsed.errors,
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

export async function dakinisHandleRestaurantFloorGet(req) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const floor = await dakinisFloorGet(req.dakinisBusiness.id);
  return dakinisJsonSuccess(floor, req.dakinisBusiness.type, dakinisMeta(req));
}

export async function dakinisHandleRestaurantFloorPatch(req, rawBody) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const floor = await dakinisFloorPatch(req.dakinisBusiness.id, body);
  return dakinisJsonSuccess(floor, req.dakinisBusiness.type, dakinisMeta(req));
}

export async function dakinisHandleRestaurantTableSessionPatch(req, tableId, rawBody) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");
  if (!tableId) return dakinisJsonError(400, "VALIDATION_ERROR", "tableId requerido");

  const floor = await dakinisFloorUpsertSession(req.dakinisBusiness.id, decodeURIComponent(tableId), body);
  return dakinisJsonSuccess(floor, req.dakinisBusiness.type, dakinisMeta(req));
}

export async function dakinisHandleRestaurantDayOrdersGet(req, url) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;
  const window = dakinisDayWindow(url?.searchParams?.get("from"), url?.searchParams?.get("to"));
  if (window.error) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "Indica el día del cierre.");
  }
  const { orders, truncated } = await dakinisOrdersForWindow(req.dakinisBusiness.id, window.from, window.to);
  return dakinisJsonSuccess({ orders, truncated }, req.dakinisBusiness.type, dakinisMeta(req));
}

export async function dakinisHandleRestaurantOrdersList(req) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;

  const orders = await dakinisOrdersList(req.dakinisBusiness.id);
  // Best-effort Hub align — do not await (list is polled; await amplified latency under smoke/429).
  // Patch/create and Panel dashboard still await OrderSummary under the request JWT.
  void dakinisSyncOrderSummaryToHub(req.dakinisBusiness.id).catch((err) => {
    console.warn(
      "[restaurant:orders] hub order summary:",
      err instanceof Error ? err.message : err
    );
  });
  return dakinisJsonSuccess({ orders }, req.dakinisBusiness.type, dakinisMeta(req));
}

export async function dakinisHandleRestaurantOrdersPost(req, rawBody) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const result = await dakinisOrdersCreate(req.dakinisBusiness.id, body, {
    venueName: req.dakinisBusiness.name
  });
  if (result.error) {
    return dakinisJsonError(result.error.status, result.error.code, result.error.message);
  }

  return dakinisJsonSuccess({ order: result.order }, req.dakinisBusiness.type, {
    ...dakinisMeta(req),
    status: 201
  });
}

export async function dakinisHandleRestaurantOrdersPatch(req, orderId, rawBody) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const result = await dakinisOrdersPatch(req.dakinisBusiness.id, orderId, body, {
    actorUserId: req.dakinisAuth?.userId || req.dakinisAuth?.sub || "",
    requestId: req.dakinisRequestId || req.headers?.["x-request-id"] || null
  });
  if (result.error) {
    return dakinisJsonError(
      result.error.status,
      result.error.code,
      result.error.message,
      result.error.details || {}
    );
  }

  return dakinisJsonSuccess({ order: result.order }, req.dakinisBusiness.type, dakinisMeta(req));
}

export async function dakinisHandleRestaurantInvoicesList(req) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;

  const invoices = await dakinisInvoicesList(req.dakinisBusiness.id);
  return dakinisJsonSuccess({ invoices }, req.dakinisBusiness.type, dakinisMeta(req));
}

export async function dakinisHandleRestaurantInvoicesPost(req, rawBody) {
  const gate = dakinisHospitalityOnly(req.dakinisBusiness);
  if (gate) return gate;
  const jwtErr = dakinisRequireTenantJwtAdmin(req);
  if (jwtErr) return jwtErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const result = await dakinisInvoicesCreate(req.dakinisBusiness.id, body, {
    venueName: req.dakinisBusiness.name
  });
  if (result.error) {
    return dakinisJsonError(result.error.status, result.error.code, result.error.message);
  }

  return dakinisJsonSuccess(
    { invoice: result.invoice, fiscal: result.fiscal ?? null },
    req.dakinisBusiness.type,
    {
      ...dakinisMeta(req),
      status: 201
    }
  );
}
