import { dakinisWithTransaction } from "../db/query.js";

/**
 * Actualiza un tenant_record con optimistic concurrency y auditoría en la misma transacción.
 * Si INSERT de auditoría falla, hace rollback de la edición.
 *
 * @param {{
 *   businessId: string,
 *   entity: string,
 *   recordId: string,
 *   previousVersion: number,
 *   previousPayload: object,
 *   nextPayload: object,
 *   actorId?: string,
 *   action: string,
 *   requestId?: string
 * }} p
 */
export async function dakinisWriteTenantRecordVersioned(p) {
  const businessId = String(p.businessId || "").trim();
  const entity = String(p.entity || "").trim();
  const recordId = String(p.recordId || "").trim();
  const previousVersion = Number(p.previousVersion);
  const actorId = String(p.actorId || "system").trim() || "system";
  const action = String(p.action || "update").trim() || "update";
  const requestId = p.requestId != null ? String(p.requestId).trim() : null;
  const now = new Date().toISOString();

  if (!businessId || !entity || !recordId || !Number.isFinite(previousVersion)) {
    return {
      error: { status: 400, code: "VALIDATION_ERROR", message: "Falta versión o identificador de la comanda." }
    };
  }

  try {
    return await dakinisWithTransaction(async (tx) => {
      const result = await tx.run(
        `UPDATE tenant_records
         SET payload = ?, updated_at = ?, version = version + 1
         WHERE id = ? AND business_id = ? AND entity = ? AND version = ?`,
        [JSON.stringify(p.nextPayload), now, recordId, businessId, entity, previousVersion]
      );
      const changed = Number(result?.changes || 0);
      if (!changed) {
        const exists = await tx.queryOne(
          `SELECT id, version FROM tenant_records WHERE id = ? AND business_id = ? AND entity = ?`,
          [recordId, businessId, entity]
        );
        if (!exists) {
          return {
            error: { status: 404, code: "NOT_FOUND", message: "Comanda no encontrada" }
          };
        }
        return {
          error: {
            status: 409,
            code: "VERSION_CONFLICT",
            message: "Otro cambio ya guardó esta comanda. Recarga y vuelve a aplicar el tuyo.",
            details: { currentVersion: Number(exists.version) }
          }
        };
      }

      await tx.run(
        `INSERT INTO tenant_record_audit
          (record_id, business_id, entity, actor_id, action, previous_version, new_version, previous_payload, new_payload, request_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          recordId,
          businessId,
          entity,
          actorId,
          action,
          previousVersion,
          previousVersion + 1,
          JSON.stringify(p.previousPayload ?? {}),
          JSON.stringify(p.nextPayload ?? {}),
          requestId
        ]
      );

      return { ok: true, version: previousVersion + 1, updatedAt: now };
    });
  } catch (err) {
    return {
      error: {
        status: 500,
        code: "WRITE_FAILED",
        message: err instanceof Error ? err.message : "No se pudo guardar la comanda"
      }
    };
  }
}
