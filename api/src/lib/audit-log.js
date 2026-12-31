import { randomUUID } from "node:crypto";
import { dakinisStructuredLog } from "../api/structured-logger.js";
import { dakinisGetDbDriver } from "../db/index.js";
import { dakinisRun } from "../db/query.js";

/**
 * Normaliza un emit interno al shape ADR-018 `DakinisAuditEvent` (DEV-AUDIT-FMT).
 * @param {object} entry
 * @returns {{
 *   actorId: string,
 *   businessId?: string,
 *   action: string,
 *   resourceType: string,
 *   resourceId?: string,
 *   requestId: string,
 *   result: "success" | "failure",
 *   createdAt: string
 * }}
 */
export function toDakinisAuditEvent(entry = {}) {
  const createdAt = entry.createdAt || entry.ts || new Date().toISOString();
  const actorId = String(
    entry.actorId || entry.userId || entry.actorUserId || entry.actor_id || "system"
  ).trim() || "system";
  const businessId = entry.businessId || entry.tenantId || entry.business_id || undefined;
  const requestId = String(entry.requestId || entry.request_id || "").trim() || "unknown";
  const result = entry.result === "failure" || entry.ok === false ? "failure" : "success";
  return {
    actorId,
    ...(businessId ? { businessId: String(businessId) } : {}),
    action: String(entry.action || "unknown"),
    resourceType: String(entry.resourceType || entry.resource_type || "unknown"),
    ...(entry.resourceId || entry.resource_id
      ? { resourceId: String(entry.resourceId || entry.resource_id) }
      : {}),
    requestId,
    result,
    createdAt
  };
}

/**
 * Auditoría — logs JSON + tabla tenant_audit_logs (Postgres).
 * Persiste el payload completo; el shape canónico va en `dakinisEvent` (ADR-018).
 * @param {object} entry
 */
export async function dakinisAuditLog(entry) {
  const dakinisEvent = toDakinisAuditEvent(entry);
  const row = {
    ...entry,
    dakinisEvent,
    ts: dakinisEvent.createdAt
  };
  dakinisStructuredLog({ level: "info", msg: "audit", ...row });

  if (dakinisGetDbDriver() !== "postgres") return;

  try {
    await dakinisRun(
      `INSERT INTO tenant_audit_logs (id, business_id, actor_user_id, action, resource_type, resource_id, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        `aud_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
        dakinisEvent.businessId || entry.tenantId || entry.businessId || null,
        dakinisEvent.actorId === "system" ? entry.userId || entry.actorUserId || null : dakinisEvent.actorId,
        dakinisEvent.action,
        dakinisEvent.resourceType === "unknown" ? entry.resourceType || null : dakinisEvent.resourceType,
        dakinisEvent.resourceId || entry.resourceId || null,
        JSON.stringify(row)
      ]
    );
  } catch (err) {
    console.warn("[audit] persist skipped:", err instanceof Error ? err.message : err);
  }
}
