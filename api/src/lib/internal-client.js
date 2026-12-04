/**
 * Cliente HTTP hacia dakinis-internal-api (Hub dashboard, eventos, tenant-access).
 */

/** @returns {string} Internal API base without trailing slash */
export function dakinisInternalBaseUrl() {
  const direct = (
    process.env.DAKINIS_INTERNAL_URL ||
    process.env.DAKINIS_INTERNAL_API_URL ||
    process.env.HUB_INTERNAL_URL ||
    ""
  ).replace(/\/$/, "");
  if (direct) return direct;
  const gateway = (process.env.DAKINIS_GATEWAY_URL || "").replace(/\/$/, "");
  if (gateway) return `${gateway}/internal`;
  if (process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID) {
    return "http://dakinis-internal-api.railway.internal:4083";
  }
  return "http://dakinis-internal-api.railway.internal:4083";
}

export function dakinisInternalServiceKey() {
  return String(
    process.env.DAKINIS_INTERNAL_SERVICE_KEY ||
      process.env.DAKINIS_INTERNAL_API_KEY ||
      process.env.INTERNAL_API_KEY ||
      "",
  ).trim();
}

/**
 * @param {string} path
 * @param {RequestInit} [init]
 */
export async function dakinisInternalRequest(path, init = {}) {
  const url = `${dakinisInternalBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
  const key = dakinisInternalServiceKey();
  const headers = {
    Accept: "application/json",
    ...(init.headers || {}),
  };
  if (key) {
    headers.Authorization = `Bearer ${key}`;
    headers["X-Internal-Api-Key"] = key;
  }
  const timeoutMs = Number(process.env.DAKINIS_INTERNAL_TIMEOUT_MS) || 8000;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, headers, signal: ac.signal });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const aborted = err?.name === "AbortError" || /aborted/i.test(message);
    return { ok: false, status: aborted ? 504 : 502, data: { error: aborted ? "internal_timeout" : "internal_fetch_failed", message } };
  } finally {
    clearTimeout(timer);
  }
}

export function dakinisInternalConfigured() {
  return Boolean(
    process.env.DAKINIS_INTERNAL_URL ||
      process.env.DAKINIS_INTERNAL_API_URL ||
      process.env.HUB_INTERNAL_URL ||
      process.env.DAKINIS_GATEWAY_URL ||
      dakinisInternalServiceKey(),
  );
}

/** @param {string} platformUserId UUID IdP */
export async function dakinisFetchHubDashboard(platformUserId) {
  return dakinisInternalRequest(`/hub/dashboard/${encodeURIComponent(platformUserId)}`);
}
