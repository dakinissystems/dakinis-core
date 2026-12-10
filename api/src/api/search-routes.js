import { dakinisJsonError, dakinisJsonSuccess } from "./responses.js";
import { dakinisRequireTenantJwt } from "./tenant-supply.js";
import { dakinisCurrentActorToken } from "./request-id.js";
import {
  dakinisSearchQuery,
  dakinisSearchConfigured,
  dakinisSearchServiceAuthConfigured,
} from "../lib/search-client.js";

/** Alinea scopes UI Command Palette con Search API. */
function dakinisMapCmdkScopeToSearch(scope) {
  const map = {
    customers: "clients",
    documents: "documentation",
    orders: "global",
  };
  return map[scope] || scope || "all";
}

function dakinisBearerFromReq(req) {
  const authHeader = req.headers?.authorization;
  if (typeof authHeader !== "string" || !authHeader.toLowerCase().startsWith("bearer ")) {
    return "";
  }
  return authHeader.slice(7).trim();
}

/** Search solo acepta JWT IdP (iss platform-auth), no el JWT de Core. */
function dakinisPlatformActorTokenForSearch(req) {
  const fromHeader = dakinisCurrentActorToken();
  if (fromHeader) return fromHeader;
  const inbound = req?.headers?.["x-dakinis-actor"];
  const headerTok = typeof inbound === "string" ? inbound.trim() : "";
  if (headerTok) return headerTok;
  const bearer = dakinisBearerFromReq(req);
  if (!bearer) return "";
  try {
    const payload = JSON.parse(
      Buffer.from(bearer.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
    );
    const iss = typeof payload?.iss === "string" ? payload.iss : "";
    if (iss === "platform-auth" || iss === (process.env.JWT_ISSUER || "platform-auth")) {
      return bearer;
    }
  } catch {
    /* ignore */
  }
  return "";
}

/**
 * GET /api/search/query?q=&scope=
 * Proxy autenticado hacia Search (Hub Ctrl+K).
 * Envía service key + X-Dakinis-Actor para que Search aplique tenant.
 */
export async function dakinisHandleSearchQuery(req, url) {
  const jwtErr = dakinisRequireTenantJwt(req);
  if (jwtErr) return jwtErr;

  const q = url.searchParams.get("q") || "";
  const scopeRaw = url.searchParams.get("scope") || "all";
  const scope = dakinisMapCmdkScopeToSearch(scopeRaw);
  const tenantId = req.dakinisBusiness?.id || "";

  if (!dakinisSearchConfigured()) {
    return dakinisJsonError(503, "SEARCH_UNAVAILABLE", "Search service not configured");
  }
  if (!dakinisSearchServiceAuthConfigured()) {
    return dakinisJsonError(
      503,
      "SEARCH_SERVICE_AUTH_MISSING",
      "Core no tiene DAKINIS_INTERNAL_SERVICE_KEY para llamar a Search"
    );
  }

  const result = await dakinisSearchQuery(q, scope, tenantId, {
    actorToken: dakinisPlatformActorTokenForSearch(req),
  });
  if (!result.ok) {
    return dakinisJsonError(
      result.status || 502,
      "SEARCH_UPSTREAM_ERROR",
      result.data?.error || "Search query failed"
    );
  }

  const payload = result.data || {};
  return dakinisJsonSuccess(
    {
      query: payload.query ?? q,
      scope: payload.scope ?? scope,
      hits: payload.hits || [],
      total: payload.total ?? (payload.hits || []).length,
      mode: payload.mode || "unknown",
      tenantId: tenantId || null,
    },
    "search"
  );
}
