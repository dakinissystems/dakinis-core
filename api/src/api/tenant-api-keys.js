import { randomBytes } from "node:crypto";
import { dakinisQueryAll, dakinisQueryOne, dakinisRun } from "../db/query.js";
import { dakinisAuditLog } from "../lib/audit-log.js";
import { dakinisRequireTenantJwtAdmin } from "./tenant-users.js";
import { dakinisRequireSensitiveStepUp } from "./platform-reauth.js";
import { dakinisJsonError, dakinisJsonSuccess } from "./responses.js";

const ROLES = new Set(["full-access", "read-only"]);

function dakinisParseJson(rawBody) {
  try {
    return JSON.parse(rawBody || "{}");
  } catch {
    return null;
  }
}

function dakinisKeyPrefix(keyValue) {
  const s = String(keyValue || "");
  if (s.length <= 12) return s;
  return `${s.slice(0, 12)}…`;
}

function dakinisNewTenantApiKey() {
  return `dak_tk_${randomBytes(24).toString("base64url")}`;
}

function dakinisMeta(req) {
  return { businessId: req.dakinisBusiness.id, businessSlug: req.dakinisBusiness.slug };
}

/** GET /api/tenant/api-keys — list prefixes (no secrets). */
export async function dakinisHandleTenantApiKeysGet(req) {
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const rows = await dakinisQueryAll(
    `SELECT key_value, role FROM tenant_api_keys WHERE business_id = ? ORDER BY role, key_value`,
    [req.dakinisBusiness.id]
  );

  return dakinisJsonSuccess(
    {
      keys: rows.map((r) => ({
        keyPrefix: dakinisKeyPrefix(r.key_value),
        role: r.role
      }))
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

/** POST /api/tenant/api-keys — create; returns plaintext once. Requires step-up. */
export async function dakinisHandleTenantApiKeysPost(req, rawBody) {
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const body = dakinisParseJson(rawBody);
  if (body === null) return dakinisJsonError(400, "INVALID_JSON", "JSON invalido");

  const stepUp = await dakinisRequireSensitiveStepUp(req, body);
  if (stepUp) return stepUp;

  const roleRaw = typeof body.role === "string" ? body.role.trim().toLowerCase() : "read-only";
  const role = ROLES.has(roleRaw) ? roleRaw : null;
  if (!role) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "role debe ser full-access o read-only");
  }

  const keyValue = dakinisNewTenantApiKey();
  await dakinisRun(`INSERT INTO tenant_api_keys (key_value, business_id, role) VALUES (?, ?, ?)`, [
    keyValue,
    req.dakinisBusiness.id,
    role
  ]);

  try {
    await dakinisAuditLog({
      action: "tenant_api_key.create",
      actorUserId: req.dakinisAuth.userId,
      businessId: req.dakinisBusiness.id,
      metadata: { role, keyPrefix: dakinisKeyPrefix(keyValue) }
    });
  } catch {
    /* audit best-effort */
  }

  const ok = dakinisJsonSuccess(
    {
      keyValue,
      keyPrefix: dakinisKeyPrefix(keyValue),
      role,
      warning: "Guarda la clave ahora; no se vuelve a mostrar completa"
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
  ok.status = 201;
  return ok;
}

/** DELETE /api/tenant/api-keys — revoke by keyValue (body or query). Requires step-up. */
export async function dakinisHandleTenantApiKeysDelete(req, rawBody) {
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const body = dakinisParseJson(rawBody) || {};
  const stepUp = await dakinisRequireSensitiveStepUp(req, body);
  if (stepUp) return stepUp;

  const fromQuery =
    typeof req.url === "string"
      ? new URL(req.url, "http://localhost").searchParams.get("keyValue")
      : null;
  const keyValue = String(body.keyValue || fromQuery || "").trim();
  if (!keyValue) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "keyValue es obligatorio");
  }

  const row = await dakinisQueryOne(
    `SELECT key_value, role FROM tenant_api_keys WHERE key_value = ? AND business_id = ?`,
    [keyValue, req.dakinisBusiness.id]
  );
  if (!row) {
    return dakinisJsonError(404, "NOT_FOUND", "API key no encontrada en este negocio");
  }

  await dakinisRun(`DELETE FROM tenant_api_keys WHERE key_value = ? AND business_id = ?`, [
    keyValue,
    req.dakinisBusiness.id
  ]);

  try {
    await dakinisAuditLog({
      action: "tenant_api_key.revoke",
      actorUserId: req.dakinisAuth.userId,
      businessId: req.dakinisBusiness.id,
      metadata: { role: row.role, keyPrefix: dakinisKeyPrefix(keyValue) }
    });
  } catch {
    /* audit best-effort */
  }

  return dakinisJsonSuccess(
    { revoked: true, keyPrefix: dakinisKeyPrefix(keyValue), role: row.role },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}
