/**
 * D4-3 — Self-serve create org: IdP Bearer → new Core business + admin user + session.
 */
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import {
  dakinisIsValidBusinessTypeKey,
  dakinisNormalizeBusinessTypeKey,
} from "@dakinis/shared/catalog/business-type-display.js";
import {
  dakinisListModulesForPlan,
  dakinisNormalizeCommercialPlan,
  dakinisParseCommercialPlanForStorage,
} from "@dakinis/shared/catalog/plan-modules.js";
import { resolveTenantCapabilities } from "@dakinis/shared/catalog/product-capabilities.js";
import { dakinisQueryOne, dakinisRun, dakinisWithTransaction } from "../db/query.js";
import { dakinisIsPostgresDriver } from "../db/postgres.js";
import { dakinisPublishEvent } from "../lib/event-bus.js";
import {
  dakinisInternalConfigured,
  dakinisInternalRequest,
  dakinisInternalServiceKey,
} from "../lib/internal-client.js";
import { dakinisSignUserToken, dakinisGetJwtSecret } from "./auth-tenant.js";
import { authFamilyClosed } from "../lib/auth-family.js";
import { dakinisBusinessAuthPayload, dakinisResolveBusinessFromHeader } from "./business-context.js";
import {
  dakinisVerifyPlatformAccessTokenOnly,
} from "./platform-user-bridge.js";
import { dakinisJsonError, dakinisJsonSuccess } from "./responses.js";

const SSO_PASSWORD_PLACEHOLDER = "__dakinis_sso_no_local_login__";
const HUB_DEFAULT_PRODUCTS = ["core"];

/** @param {unknown} rawBody */
export function dakinisParseBootstrapTenantBody(rawBody) {
  if (rawBody === undefined || rawBody === null || String(rawBody).trim() === "") {
    return { ok: true, body: {} };
  }
  try {
    const parsed = JSON.parse(String(rawBody));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "INVALID_JSON" };
    }
    return { ok: true, body: parsed };
  } catch {
    return { ok: false, error: "INVALID_JSON" };
  }
}

/**
 * @param {Record<string, unknown>} body
 * @returns {{ ok: true, name: string, slug: string, type: string, plan: string } | { ok: false, code: string, message: string }}
 */
export function dakinisValidateBootstrapTenantFields(body) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const slug = typeof body.slug === "string" ? body.slug.trim().toLowerCase() : "";
  const type = dakinisNormalizeBusinessTypeKey(
    typeof body.type === "string" && body.type.trim() ? body.type : "restaurante"
  );
  const planParsed = dakinisParseCommercialPlanForStorage(
    typeof body.plan === "string" && body.plan.trim() ? body.plan.trim() : "starter"
  );

  if (!name || !slug) {
    return { ok: false, code: "VALIDATION_ERROR", message: "name y slug son obligatorios" };
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: "slug: solo minusculas, numeros y guiones",
    };
  }
  if (type === "platform" || !dakinisIsValidBusinessTypeKey(type, { allowPlatform: false })) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message:
        "type: usa clinica, peluqueria, restaurante (u hosteleria), inmobiliaria o clave personalizada. No uses platform.",
    };
  }
  if (planParsed === null) {
    return {
      ok: false,
      code: "INVALID_PLAN",
      message: "plan debe ser starter, growth o pro",
    };
  }
  return { ok: true, name, slug, type, plan: planParsed };
}

async function dakinisSyncHubTenantAccess(slug, products) {
  if (!dakinisInternalConfigured() || !dakinisInternalServiceKey()) {
    return;
  }
  try {
    const { ok, status } = await dakinisInternalRequest(
      `/hub/tenant-access/${encodeURIComponent(slug)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ products }),
      }
    );
    if (!ok) {
      console.warn("[auth/bootstrap-tenant] hub tenant sync failed", slug, status);
    }
  } catch (err) {
    console.warn(
      "[auth/bootstrap-tenant] hub tenant sync error",
      slug,
      err instanceof Error ? err.message : err
    );
  }
}

async function dakinisEnsureBootstrapWorkspace({ name, slug, ownerPlatformSub, plan }) {
  if (!dakinisIsPostgresDriver()) return;
  const ownerId = String(ownerPlatformSub || "").trim();
  if (!ownerId) return;
  try {
    await dakinisRun(
      `INSERT INTO meta.workspaces (name, slug, core_tenant_slug, owner_id, plan, status)
       VALUES (?, ?, ?, ?::uuid, ?, 'active')
       ON CONFLICT (slug) DO UPDATE SET
         name = EXCLUDED.name,
         owner_id = coalesce(meta.workspaces.owner_id, EXCLUDED.owner_id),
         core_tenant_slug = EXCLUDED.core_tenant_slug,
         plan = EXCLUDED.plan,
         status = 'active',
         updated_at = now()`,
      [name, slug, slug, ownerId, plan]
    );
    const ws = await dakinisQueryOne(
      `SELECT id FROM meta.workspaces WHERE lower(slug) = lower(?)`,
      [slug]
    );
    if (!ws?.id) return;
    await dakinisRun(
      `INSERT INTO meta.workspace_members (workspace_id, user_id, role, status, accepted_at)
       VALUES (?::uuid, ?::uuid, 'owner', 'active', now())
       ON CONFLICT (workspace_id, user_id) DO UPDATE SET
         role = 'owner',
         status = 'active',
         accepted_at = coalesce(meta.workspace_members.accepted_at, now()),
         updated_at = now()`,
      [ws.id, ownerId]
    );
  } catch (err) {
    const msg = String(err?.message || err || "").toLowerCase();
    if (
      err?.code === "42P01" ||
      err?.code === "22P02" ||
      msg.includes("does not exist") ||
      msg.includes("no such table")
    ) {
      return;
    }
    console.warn("[auth/bootstrap-tenant] workspace ensure failed", err?.message || err);
  }
}

function dakinisSessionSuccess(user, business, sid) {
  const coreJwt = dakinisSignUserToken(user, { sid });
  const planTier = dakinisNormalizeCommercialPlan(business.plan);
  const modulesEnabled = dakinisListModulesForPlan(planTier);
  const capabilities = resolveTenantCapabilities({
    business: { ...business, planTier, modulesEnabled, type: business.type },
  });
  return dakinisJsonSuccess(
    {
      token: coreJwt,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
      business: {
        ...dakinisBusinessAuthPayload(business),
        planTier,
        modulesEnabled,
        capabilities,
      },
    },
    business.type,
    { businessId: business.id, businessSlug: business.slug, planTier }
  );
}

/**
 * POST /api/auth/bootstrap-tenant
 * Bearer IdP JWT + { name, slug, type? }
 */
export async function dakinisHandleAuthBootstrapTenant(req, rawBody) {
  const authHeader = req.headers.authorization;
  const token =
    typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
  if (!token) {
    return dakinisJsonError(401, "UNAUTHORIZED", "Authorization: Bearer con JWT del IdP requerido");
  }

  const parsed = dakinisParseBootstrapTenantBody(rawBody);
  if (!parsed.ok) {
    return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");
  }
  const fields = dakinisValidateBootstrapTenantFields(parsed.body);
  if (!fields.ok) {
    return dakinisJsonError(400, fields.code, fields.message);
  }
  const { name, slug, type, plan } = fields;

  let payload;
  try {
    payload = await dakinisVerifyPlatformAccessTokenOnly(token, dakinisGetJwtSecret());
  } catch {
    return dakinisJsonError(401, "INVALID_TOKEN", "JWT del IdP invalido o expirado");
  }

  if (await authFamilyClosed(token, payload)) {
    return dakinisJsonError(401, "SESSION_REVOKED", "La sesión fue cerrada");
  }

  const platformSub = String(payload?.sub || "").trim();
  const email =
    typeof payload?.email === "string" ? payload.email.toLowerCase().trim() : "";
  if (!platformSub || !email) {
    return dakinisJsonError(400, "INVALID_PLATFORM_IDENTITY", "Identidad invalida");
  }

  const existingBySub = await dakinisQueryOne(
    "SELECT * FROM users WHERE platform_user_id = ?",
    [platformSub]
  );
  const existingByEmail = existingBySub
    ? null
    : await dakinisQueryOne("SELECT * FROM users WHERE lower(email) = lower(?)", [email]);
  const existingUser = existingBySub || existingByEmail;

  if (existingUser) {
    const existingBiz = await dakinisResolveBusinessFromHeader(existingUser.business_id);
    if (existingBiz && String(existingBiz.slug).toLowerCase() === slug) {
      if (!existingUser.platform_user_id) {
        await dakinisRun("UPDATE users SET platform_user_id = ? WHERE id = ?", [
          platformSub,
          existingUser.id,
        ]);
        existingUser.platform_user_id = platformSub;
      }
      await dakinisEnsureBootstrapWorkspace({
        name: existingBiz.name || name,
        slug,
        ownerPlatformSub: platformSub,
        plan: existingBiz.plan || plan,
      });
      await dakinisPublishEvent("user.login", {
        userId: existingUser.id,
        tenantId: existingBiz.id,
        role: existingUser.role,
        source: "bootstrap_tenant_existing",
      });
      return dakinisSessionSuccess(existingUser, existingBiz, payload.sid);
    }
    return dakinisJsonError(
      409,
      "ALREADY_HAS_TENANT",
      "Esta cuenta ya pertenece a otro negocio. Entra con su slug o pide invitación."
    );
  }

  const slugTaken = await dakinisQueryOne(
    "SELECT id, slug FROM business WHERE lower(slug) = lower(?)",
    [slug]
  );
  if (slugTaken) {
    return dakinisJsonError(409, "SLUG_TAKEN", "Ya existe un negocio con ese slug");
  }

  const businessId = `biz_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const userId = `usr_plat_${platformSub.replace(/-/g, "").slice(0, 24) || randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const passwordHash = bcrypt.hashSync(SSO_PASSWORD_PLACEHOLDER, 10);

  await dakinisWithTransaction(async (tx) => {
    await tx.run(
      `INSERT INTO business (id, slug, name, type, plan, config_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [businessId, slug, name, type, plan, JSON.stringify({ hubProducts: HUB_DEFAULT_PRODUCTS })]
    );
    await tx.run(
      `INSERT INTO users (id, business_id, email, password_hash, role, platform_user_id, totp_secret, totp_enabled)
       VALUES (?, ?, ?, ?, 'admin', ?, NULL, ?)`,
      [userId, businessId, email, passwordHash, platformSub, 0]
    );
  });

  const user = await dakinisQueryOne("SELECT * FROM users WHERE id = ?", [userId]);
  const business = await dakinisResolveBusinessFromHeader(businessId);
  if (!user || !business) {
    return dakinisJsonError(500, "INTERNAL_ERROR", "No se pudo materializar el negocio");
  }

  await dakinisEnsureBootstrapWorkspace({
    name,
    slug,
    ownerPlatformSub: platformSub,
    plan,
  });

  await dakinisPublishEvent("tenant.created", {
    tenantId: businessId,
    slug,
    name,
    type,
    plan,
    ownerUserId: userId,
    hubProducts: HUB_DEFAULT_PRODUCTS,
    source: "auth_bootstrap_tenant",
  });
  await dakinisSyncHubTenantAccess(slug, HUB_DEFAULT_PRODUCTS);

  await dakinisPublishEvent("user.login", {
    userId: user.id,
    tenantId: business.id,
    role: user.role,
    source: "bootstrap_tenant",
  });

  return dakinisSessionSuccess(user, business, payload.sid);
}
