import { randomBytes } from "node:crypto";
import { dakinisQueryAll, dakinisQueryOne, dakinisRun } from "../db/query.js";
import { dakinisAuditLog } from "../lib/audit-log.js";
import {
  dakinisApiKeyLegacyStats,
  dakinisApiKeyPrefix,
  dakinisApiKeyStorageRef,
  dakinisHashApiKey,
  dakinisIsHashedApiKeyRow
} from "../lib/api-key-crypto.js";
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

function dakinisNewTenantApiKey() {
  return `dak_tk_${randomBytes(24).toString("base64url")}`;
}

function dakinisMeta(req) {
  return { businessId: req.dakinisBusiness.id, businessSlug: req.dakinisBusiness.slug };
}

function dakinisRowPrefix(row) {
  if (row?.key_prefix) return String(row.key_prefix);
  if (dakinisIsHashedApiKeyRow(row)) return String(row.key_prefix || "dak_tk_…");
  return dakinisApiKeyPrefix(row?.key_value);
}

/**
 * Resuelve la fila por secreto en claro (hash o legacy) o por prefijo.
 */
export async function dakinisFindTenantApiKey(businessId, candidate) {
  const raw = String(candidate || "").trim();
  if (!raw || !businessId) return null;
  const hash = dakinisHashApiKey(raw);
  const byHash = await dakinisQueryOne(
    `SELECT * FROM tenant_api_keys WHERE business_id = ? AND key_hash = ?`,
    [businessId, hash]
  );
  if (byHash) return byHash;

  const byValue = await dakinisQueryOne(
    `SELECT * FROM tenant_api_keys WHERE business_id = ? AND key_value = ?`,
    [businessId, raw]
  );
  if (byValue && !dakinisIsHashedApiKeyRow(byValue)) {
    // Migración perezosa: la próxima vez solo hace falta el hash.
    try {
      await dakinisRun(
        `UPDATE tenant_api_keys
         SET key_hash = ?, key_prefix = ?, key_value = ?
         WHERE business_id = ? AND key_value = ? AND (key_hash IS NULL OR key_hash = '')`,
        [hash, dakinisApiKeyPrefix(raw), dakinisApiKeyStorageRef(hash), businessId, raw]
      );
    } catch {
      /* best-effort */
    }
    return byValue;
  }

  if (raw.endsWith("…") || raw.length <= 16) {
    return dakinisQueryOne(
      `SELECT * FROM tenant_api_keys WHERE business_id = ? AND key_prefix = ?`,
      [businessId, raw]
    );
  }
  return null;
}

/** GET /api/tenant/api-keys — list prefixes (no secrets). */
export async function dakinisHandleTenantApiKeysGet(req) {
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const rows = await dakinisQueryAll(
    `SELECT key_value, key_hash, key_prefix, role FROM tenant_api_keys WHERE business_id = ? ORDER BY role, key_value`,
    [req.dakinisBusiness.id]
  );

  const stats = dakinisApiKeyLegacyStats(rows);
  return dakinisJsonSuccess(
    {
      keys: rows.map((r) => ({
        keyPrefix: dakinisRowPrefix(r),
        role: r.role,
        hashed: dakinisIsHashedApiKeyRow(r) || Boolean(r.key_hash)
      })),
      // DEV-H1-LEGACY: conteos sin secretos (rotación pendiente si legacyCleartext > 0)
      stats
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

  const plaintext = dakinisNewTenantApiKey();
  const keyHash = dakinisHashApiKey(plaintext);
  const keyPrefix = dakinisApiKeyPrefix(plaintext);
  const storageRef = dakinisApiKeyStorageRef(keyHash);

  await dakinisRun(
    `INSERT INTO tenant_api_keys (key_value, business_id, role, key_hash, key_prefix) VALUES (?, ?, ?, ?, ?)`,
    [storageRef, req.dakinisBusiness.id, role, keyHash, keyPrefix]
  );

  try {
    await dakinisAuditLog({
      action: "tenant_api_key.create",
      actorUserId: req.dakinisAuth.userId,
      businessId: req.dakinisBusiness.id,
      metadata: { role, keyPrefix }
    });
  } catch {
    /* audit best-effort */
  }

  return dakinisJsonSuccess(
    {
      keyValue: plaintext,
      keyPrefix,
      role,
      shownOnce: true
    },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}

/** DELETE /api/tenant/api-keys — revoke by secreto, hash ref o prefijo. Requires step-up. */
export async function dakinisHandleTenantApiKeysDelete(req, rawBody) {
  const authErr = dakinisRequireTenantJwtAdmin(req);
  if (authErr) return authErr;

  const body = dakinisParseJson(rawBody) || {};
  const stepUp = await dakinisRequireSensitiveStepUp(req, body);
  if (stepUp) return stepUp;

  const fromQuery =
    typeof req.url === "string"
      ? new URL(req.url, "http://localhost").searchParams.get("keyValue") ||
        new URL(req.url, "http://localhost").searchParams.get("keyPrefix")
      : null;
  const candidate = String(body.keyValue || body.keyPrefix || fromQuery || "").trim();
  if (!candidate) {
    return dakinisJsonError(400, "VALIDATION_ERROR", "keyValue o keyPrefix es obligatorio");
  }

  const row = await dakinisFindTenantApiKey(req.dakinisBusiness.id, candidate);
  if (!row) {
    return dakinisJsonError(404, "NOT_FOUND", "API key no encontrada en este negocio");
  }

  await dakinisRun(`DELETE FROM tenant_api_keys WHERE key_value = ? AND business_id = ?`, [
    row.key_value,
    req.dakinisBusiness.id
  ]);

  const keyPrefix = dakinisRowPrefix(row);
  try {
    await dakinisAuditLog({
      action: "tenant_api_key.revoke",
      actorUserId: req.dakinisAuth.userId,
      businessId: req.dakinisBusiness.id,
      metadata: { role: row.role, keyPrefix }
    });
  } catch {
    /* audit best-effort */
  }

  return dakinisJsonSuccess(
    { revoked: true, keyPrefix, role: row.role },
    req.dakinisBusiness.type,
    dakinisMeta(req)
  );
}
