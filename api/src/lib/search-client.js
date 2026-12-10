/**
 * Cliente HTTP hacia dakinis-search (Hub Ctrl+K / Knowledge index).
 */

function dakinisSearchBaseUrl() {
  const direct = (process.env.DAKINIS_SEARCH_URL || "").replace(/\/$/, "");
  if (direct) return direct;
  const gateway = (process.env.DAKINIS_GATEWAY_URL || "").replace(/\/$/, "");
  if (gateway) return `${gateway}/search`;
  return "http://dakinis-search.railway.internal:4082";
}

function dakinisSearchServiceHeaders() {
  const headers = { Accept: "application/json" };
  const key =
    process.env.DAKINIS_INTERNAL_SERVICE_KEY ||
    process.env.DAKINIS_INTERNAL_API_KEY ||
    process.env.INTERNAL_API_KEY ||
    "";
  if (key) {
    headers.Authorization = `Bearer ${key}`;
    headers["X-Internal-Api-Key"] = key;
  }
  return headers;
}

/**
 * @param {string} path
 * @param {RequestInit & { actorToken?: string }} [init]
 */
export async function dakinisSearchRequest(path, init = {}) {
  const { actorToken, headers: extraHeaders, ...rest } = init;
  const url = `${dakinisSearchBaseUrl()}${path}`;
  const headers = {
    ...dakinisSearchServiceHeaders(),
    ...(extraHeaders || {}),
  };
  const actor = String(actorToken || "").trim();
  if (actor) {
    headers["X-Dakinis-Actor"] = actor;
  }
  const res = await fetch(url, {
    ...rest,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/**
 * @param {string} q
 * @param {string} [scope="all"]
 * @param {string} [tenantId]
 * @param {{ actorToken?: string }} [opts]
 */
export async function dakinisSearchQuery(q, scope = "all", tenantId, opts = {}) {
  const params = new URLSearchParams({
    q: String(q || ""),
    scope: String(scope || "all"),
  });
  const tenant = String(tenantId || "").trim();
  if (tenant) params.set("tenantId", tenant);
  return dakinisSearchRequest(`/v1/query?${params}`, {
    actorToken: opts.actorToken,
  });
}

export function dakinisSearchConfigured() {
  return Boolean(process.env.DAKINIS_SEARCH_URL || process.env.DAKINIS_GATEWAY_URL);
}

export function dakinisSearchServiceAuthConfigured() {
  return Boolean(
    String(
      process.env.DAKINIS_INTERNAL_SERVICE_KEY ||
        process.env.DAKINIS_INTERNAL_API_KEY ||
        process.env.INTERNAL_API_KEY ||
        ""
    ).trim()
  );
}
