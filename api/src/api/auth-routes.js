import bcrypt from "bcryptjs";
import { authenticator } from "otplib";
import {
  dakinisListModulesForPlan,
  dakinisNormalizeCommercialPlan
} from "@dakinis/shared/catalog/plan-modules.js";
import { resolveTenantCapabilities } from "@dakinis/shared/catalog/product-capabilities.js";
import { dakinisQueryOne } from "../db/query.js";
import { dakinisSignUserToken, dakinisGetJwtSecret } from "./auth-tenant.js";
import { dakinisJsonSuccess, dakinisJsonError } from "./responses.js";
import { dakinisResolveBusinessFromHeader, dakinisBusinessAuthPayload } from "./business-context.js";
import {
  dakinisVerifyPlatformAccessTokenOnly,
  dakinisResolveCoreUserFromPlatformToken,
  dakinisListOperatorTenantsForPlatformUser
} from "./platform-user-bridge.js";
import { dakinisPublishEvent } from "../lib/event-bus.js";
import { authFamilyClosed } from "../lib/auth-family.js";
import { openLocalSession, revokeLocalSession, isCoreLocalSid } from "../lib/local-sessions.js";
import { dakinisVerifyTenantAccessToken } from "./jwt-verify.js";
import { dakinisIsDemoAccountEmail } from "./demo-accounts.js";
export { dakinisHandleAuthBootstrapTenant } from "./auth-bootstrap-tenant.js";

function dakinisParseLoginBody(rawBody) {
  if (!rawBody) return {};
  try {
    return JSON.parse(rawBody);
  } catch {
    return null;
  }
}

function dakinisIsTotpEnabled(user) {
  return Number(user.totp_enabled) === 1 || user.totp_enabled === true;
}

export async function dakinisHandleAuthLogin(rawBody) {
  const body = dakinisParseLoginBody(rawBody);
  if (body === null) {
    return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!email || !password) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "email y password son obligatorios");
  }

  // A6: cuentas demo / *.local no autentican en producción (misma respuesta que credenciales inválidas).
  if (process.env.NODE_ENV === "production" && dakinisIsDemoAccountEmail(email)) {
    return dakinisJsonError(401, "INVALID_CREDENTIALS", "Credenciales invalidas");
  }

  const user = await dakinisQueryOne("SELECT * FROM users WHERE lower(email) = lower(?)", [email]);

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return dakinisJsonError(401, "INVALID_CREDENTIALS", "Credenciales invalidas");
  }

  if (user.role === "platform_admin" && dakinisIsTotpEnabled(user)) {
    const totpToken =
      typeof body.totpCode === "string" ? body.totpCode.trim().replace(/\s+/g, "") : "";
    if (!totpToken) {
      return dakinisJsonError(401, "TOTP_REQUIRED", "Introduce el codigo de autenticacion (TOTP)", {});
    }
    const secret = typeof user.totp_secret === "string" ? user.totp_secret.trim() : "";
    if (!secret) {
      return dakinisJsonError(500, "TOTP_MISCONFIGURED", "TOTP activado pero sin secreto en base de datos");
    }
    const ok = authenticator.verify({ token: totpToken, secret });
    if (!ok) {
      return dakinisJsonError(401, "INVALID_TOTP", "Codigo TOTP invalido");
    }
  }

  const business = await dakinisResolveBusinessFromHeader(user.business_id);
  if (!business) {
    return dakinisJsonError(500, "INTERNAL_ERROR", "Negocio asociado no encontrado");
  }

  let sid;
  try {
    sid = await openLocalSession(user.id);
  } catch {
    return dakinisJsonError(503, "SESSION_UNAVAILABLE", "No se pudo abrir la sesión");
  }
  const token = dakinisSignUserToken(user, { sid });

  const planTier = dakinisNormalizeCommercialPlan(business.plan);
  const modulesEnabled = dakinisListModulesForPlan(planTier);
  const capabilities = resolveTenantCapabilities({
    business: { ...business, planTier, modulesEnabled, type: business.type },
  });

  await dakinisPublishEvent("user.login", {
    userId: user.id,
    tenantId: business.id,
    role: user.role,
    source: "core_local"
  });

  return dakinisJsonSuccess(
    {
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role
      },
      business: {
        ...dakinisBusinessAuthPayload(business),
        planTier,
        modulesEnabled,
        capabilities
      }
    },
    business.type,
    { businessId: business.id, businessSlug: business.slug, planTier }
  );
}

export async function dakinisHandleAuthLogout(req) {
  const header = req?.headers?.authorization;
  const token =
    typeof header === "string" && header.toLowerCase().startsWith("bearer ")
      ? header.slice(7).trim()
      : "";
  if (token) {
    try {
      const payload = dakinisVerifyTenantAccessToken(token, dakinisGetJwtSecret());
      const sid = typeof payload?.sid === "string" ? payload.sid.trim() : "";
      if (isCoreLocalSid(sid)) await revokeLocalSession(sid);
    } catch {
      /* el token ya no verifica; la sesión local no queda abierta */
    }
  }
  return dakinisJsonSuccess({ revoked: true }, "custom");
}

export async function dakinisHandleMe(req) {
  const auth = req.dakinisAuth;
  if (!auth || auth.method !== "jwt") {
    return dakinisJsonError(401, "UNAUTHORIZED", "/api/me requiere Authorization: Bearer (JWT tras login)");
  }

  const user = await dakinisQueryOne(
    "SELECT id, business_id, email, role, created_at FROM users WHERE id = ?",
    [auth.userId]
  );

  if (!user) {
    return dakinisJsonError(404, "NOT_FOUND", "Usuario no encontrado");
  }

  const business = await dakinisResolveBusinessFromHeader(user.business_id);
  if (!business) {
    return dakinisJsonError(404, "NOT_FOUND", "Negocio no encontrado");
  }

  const planTier = dakinisNormalizeCommercialPlan(business.plan);
  const modulesEnabled = dakinisListModulesForPlan(planTier);
  const capabilities = resolveTenantCapabilities({
    business: { ...business, planTier, modulesEnabled, type: business.type },
  });

  return dakinisJsonSuccess(
    {
      user,
      business: {
        ...dakinisBusinessAuthPayload(business),
        planTier,
        modulesEnabled,
        capabilities
      }
    },
    business.type,
    {
      businessId: business.id,
      businessSlug: business.slug,
      planTier
    }
  );
}

/**
 * Negocios que esta identidad del IdP puede operar.
 * No crea usuarios. El exchange sigue siendo el alta.
 */
export async function dakinisHandleAuthTenants(req) {
  const authHeader = req.headers.authorization;
  const token =
    typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
  if (!token) {
    return dakinisJsonError(401, "UNAUTHORIZED", "Authorization: Bearer con JWT del IdP requerido");
  }

  let payload;
  try {
    payload = await dakinisVerifyPlatformAccessTokenOnly(token, dakinisGetJwtSecret());
  } catch {
    return dakinisJsonError(401, "INVALID_TOKEN", "JWT del IdP invalido o expirado");
  }

  if (await authFamilyClosed(token, payload)) {
    return dakinisJsonError(401, "SESSION_REVOKED", "La sesión fue cerrada");
  }

  const sub = String(payload?.sub || "").trim();
  if (!sub) {
    return dakinisJsonError(400, "INVALID_PLATFORM_IDENTITY", "Identidad invalida");
  }

  try {
    const tenants = await dakinisListOperatorTenantsForPlatformUser(sub);
    return dakinisJsonSuccess({ tenants }, "custom");
  } catch (e) {
    return dakinisJsonError(400, "INVALID_PLATFORM_IDENTITY", e instanceof Error ? e.message : "Identidad invalida");
  }
}

/**
 * Intercambia JWT del IdP (`platform/auth`) por sesión core (JWT emitido por core).
 * Body JSON: `businessId` o `businessSlug` (uno obligatorio).
 */
export async function dakinisHandleAuthExchange(req, rawBody) {
  const authHeader = req.headers.authorization;
  const token =
    typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
  if (!token) {
    return dakinisJsonError(401, "UNAUTHORIZED", "Authorization: Bearer con JWT del IdP requerido");
  }

  let body = {};
  try {
    body = rawBody && String(rawBody).trim() ? JSON.parse(rawBody) : {};
  } catch {
    return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");
  }

  const bizRef =
    (typeof body.businessId === "string" && body.businessId.trim()) ||
    (typeof body.businessSlug === "string" && body.businessSlug.trim()) ||
    "";

  if (!bizRef) {
    return dakinisJsonError(
      400,
      "VALIDATION_ERROR",
      "businessId o businessSlug requerido para enlazar el usuario al tenant"
    );
  }

  const business = await dakinisResolveBusinessFromHeader(bizRef);
  if (!business) {
    return dakinisJsonError(404, "UNKNOWN_TENANT", "Negocio no encontrado", { tenantRef: bizRef });
  }

  let payload;
  try {
    payload = await dakinisVerifyPlatformAccessTokenOnly(token, dakinisGetJwtSecret());
  } catch {
    return dakinisJsonError(401, "INVALID_TOKEN", "JWT del IdP invalido o expirado");
  }

  if (await authFamilyClosed(token, payload)) {
    return dakinisJsonError(401, "SESSION_REVOKED", "La sesión fue cerrada");
  }

  let user;
  try {
    user = await dakinisResolveCoreUserFromPlatformToken(payload, business);
  } catch (e) {
    const code = e && e.code;
    if (code === "PLATFORM_USER_TENANT_MISMATCH") {
      return dakinisJsonError(
        403,
        "PLATFORM_USER_TENANT_MISMATCH",
        "El email ya esta vinculado a otro negocio en core"
      );
    }
    if (code === "USER_NOT_PROVISIONED") {
      return dakinisJsonError(
        403,
        "USER_NOT_PROVISIONED",
        "Usuario no provisionado en este tenant. Hace falta ser owner, admin o member del workspace."
      );
    }
    return dakinisJsonError(
      400,
      "INVALID_PLATFORM_IDENTITY",
      e instanceof Error ? e.message : "Identidad invalida"
    );
  }

  const coreJwt = dakinisSignUserToken(user, { sid: payload.sid });
  const planTier = dakinisNormalizeCommercialPlan(business.plan);
  const modulesEnabled = dakinisListModulesForPlan(planTier);
  const capabilities = resolveTenantCapabilities({
    business: { ...business, planTier, modulesEnabled, type: business.type },
  });

  await dakinisPublishEvent("user.login", {
    userId: user.id,
    tenantId: business.id,
    role: user.role,
    source: "platform_idp"
  });

  return dakinisJsonSuccess(
    {
      token: coreJwt,
      user: {
        id: user.id,
        email: user.email,
        role: user.role
      },
      business: {
        ...dakinisBusinessAuthPayload(business),
        planTier,
        modulesEnabled,
        capabilities
      }
    },
    business.type,
    { businessId: business.id, businessSlug: business.slug, planTier }
  );
}
