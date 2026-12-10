/** Antes de emitir un JWT de Core, pregunta a Auth si la familia sigue abierta. Sin respuesta, queda el aviso de Redis. */

import { dakinisAuthJwksUrl } from "../api/platform-jwks.js";
import { platformSessionRevoked } from "./revoked-sessions.js";

let verifyFetch = globalThis.fetch;

export function bindAuthVerifyFetch(fn) {
  verifyFetch = typeof fn === "function" ? fn : globalThis.fetch;
}

export function dakinisAuthVerifyUrl() {
  const explicit = String(process.env.DAKINIS_AUTH_URL || process.env.AUTH_BASE_URL || "").trim();
  if (explicit) {
    const base = explicit.replace(/\/$/, "");
    if (base.endsWith("/verify")) return base;
    if (base.endsWith("/auth")) return `${base}/verify`;
    return `${base}/auth/verify`;
  }
  const jwks = dakinisAuthJwksUrl();
  const marker = "/.well-known/jwks.json";
  if (!jwks.endsWith(marker)) return "";
  return `${jwks.slice(0, -marker.length)}/verify`;
}

export async function authFamilyClosed(token, payload) {
  if (await platformSessionRevoked(payload)) return true;
  const sid = typeof payload?.sid === "string" ? payload.sid.trim() : "";
  if (!sid || !token) return false;
  const url = dakinisAuthVerifyUrl();
  if (!url) return false;
  try {
    const res = await verifyFetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(800),
    });
    return res.status === 401;
  } catch {
    return false;
  }
}
