import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { dakinisQueryOne } from "../db/query.js";
import { dakinisGetJwtSecret } from "./auth-tenant.js";
import { getPlatformJwtAudience, getPlatformJwtIssuer } from "./jwt-verify.js";
import { dakinisVerifyPlatformEs256Token } from "./platform-jwks.js";
import { dakinisJsonError } from "./responses.js";

const PURPOSE = "reauth";

function reauthMaxAgeSec() {
  const raw = Number(process.env.JWT_REAUTH_MAX_AGE_SEC || 300);
  return Number.isFinite(raw) && raw > 0 ? raw : 300;
}

export function dakinisReadReauthToken(req, body = {}) {
  const header = req.headers?.["x-reauth-token"];
  const fromHeader = Array.isArray(header) ? header[0] : header;
  return String(fromHeader || body.reauthToken || "").trim();
}

function dakinisReadConfirmPassword(req, body = {}) {
  const header = req.headers?.["x-confirm-password"];
  const fromHeader = Array.isArray(header) ? header[0] : header;
  return String(fromHeader || body.password || body.confirmPassword || "").trim();
}

/** @param {Record<string, unknown>} claims @param {string} platformUserId */
export function dakinisAssertReauthClaims(claims, platformUserId) {
  if (!claims || claims.purpose !== PURPOSE) {
    const err = new Error("reauth_token_invalid");
    err.code = "REAUTH_INVALID";
    throw err;
  }
  if (String(claims.sub) !== String(platformUserId)) {
    const err = new Error("reauth_token_subject_mismatch");
    err.code = "REAUTH_INVALID";
    throw err;
  }
  const at = Number(claims.reauth_at);
  const age = Math.floor(Date.now() / 1000) - at;
  if (!Number.isFinite(at) || at <= 0 || age < 0 || age > reauthMaxAgeSec()) {
    const err = new Error("reauth_token_expired");
    err.code = "REAUTH_EXPIRED";
    throw err;
  }
  return claims;
}

export async function dakinisVerifyPlatformReauthToken(token) {
  if (!token) {
    const err = new Error("reauth_token_required");
    err.code = "REAUTH_REQUIRED";
    throw err;
  }
  const header = jwt.decode(token, { complete: true })?.header;
  try {
    if (header?.alg === "ES256") {
      return await dakinisVerifyPlatformEs256Token(token);
    }
    return jwt.verify(token, dakinisGetJwtSecret(), {
      algorithms: ["HS256"],
      issuer: getPlatformJwtIssuer(),
      audience: getPlatformJwtAudience()
    });
  } catch (e) {
    if (e && e.code) throw e;
    const err = new Error("reauth_token_invalid");
    err.code = "REAUTH_INVALID";
    throw err;
  }
}

/**
 * Step-up for §11.1 sensitive tenant ops.
 * Prefer platform X-Reauth-Token; else local password confirm.
 * @returns {Promise<null | ReturnType<typeof dakinisJsonError>>}
 */
export async function dakinisRequireSensitiveStepUp(req, body = {}) {
  const userId = req.dakinisAuth?.userId || req.user?.id;
  if (!userId) {
    return dakinisJsonError(401, "UNAUTHORIZED", "JWT de usuario requerido");
  }

  const row = await dakinisQueryOne(
    `SELECT id, password_hash, platform_user_id FROM users WHERE id = ? AND business_id = ?`,
    [userId, req.dakinisBusiness.id]
  );
  if (!row) {
    return dakinisJsonError(404, "NOT_FOUND", "Usuario no encontrado");
  }

  const reauthToken = dakinisReadReauthToken(req, body);
  if (reauthToken) {
    if (!row.platform_user_id) {
      return dakinisJsonError(
        403,
        "PLATFORM_LINK_REQUIRED",
        "Vincula la cuenta al IdP de plataforma para usar X-Reauth-Token"
      );
    }
    try {
      const claims = await dakinisVerifyPlatformReauthToken(reauthToken);
      dakinisAssertReauthClaims(claims, row.platform_user_id);
      return null;
    } catch (e) {
      const code = e?.code || "REAUTH_INVALID";
      const status = code === "REAUTH_REQUIRED" ? 401 : 401;
      return dakinisJsonError(status, code, e instanceof Error ? e.message : "reauth_invalid");
    }
  }

  const password = dakinisReadConfirmPassword(req, body);
  if (!password) {
    return dakinisJsonError(401, "REAUTH_REQUIRED", "Falta X-Reauth-Token o contraseña de confirmacion");
  }
  if (!row.password_hash) {
    return dakinisJsonError(400, "REAUTH_PASSWORD_UNAVAILABLE", "Esta cuenta no tiene contraseña local");
  }
  const ok = await bcrypt.compare(password, row.password_hash);
  if (!ok) {
    return dakinisJsonError(401, "REAUTH_FAILED", "Contraseña incorrecta");
  }
  return null;
}

export const DAKINIS_REAUTH_PURPOSE = PURPOSE;
