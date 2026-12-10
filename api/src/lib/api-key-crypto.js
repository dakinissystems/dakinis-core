import { createHash } from "node:crypto";

export function dakinisHashApiKey(raw) {
  return createHash("sha256").update(String(raw || ""), "utf8").digest("hex");
}

export function dakinisApiKeyPrefix(raw) {
  const s = String(raw || "");
  if (s.length <= 12) return s;
  return `${s.slice(0, 12)}…`;
}

/** Valor almacenado en key_value cuando la clave ya está hasheada (no sirve como secreto). */
export function dakinisApiKeyStorageRef(keyHash) {
  return `hashed:${String(keyHash || "").slice(0, 32)}`;
}

export function dakinisIsHashedApiKeyRow(row) {
  const value = String(row?.key_value || "");
  return Boolean(row?.key_hash) && value.startsWith("hashed:");
}

/** DEV-H1-LEGACY: clasifica sin exponer el secreto. */
export function dakinisClassifyApiKeyRow(row) {
  if (dakinisIsHashedApiKeyRow(row)) return "hashed";
  if (row?.key_hash) return "hashed_partial"; // hash presente pero key_value aún no es ref
  return "legacy_cleartext";
}

/**
 * @param {Array<{ key_value?: string, key_hash?: string }>} rows
 * @returns {{ total: number, hashed: number, hashedPartial: number, legacyCleartext: number }}
 */
export function dakinisApiKeyLegacyStats(rows) {
  const stats = { total: 0, hashed: 0, hashedPartial: 0, legacyCleartext: 0 };
  for (const row of rows || []) {
    stats.total += 1;
    const kind = dakinisClassifyApiKeyRow(row);
    if (kind === "hashed") stats.hashed += 1;
    else if (kind === "hashed_partial") stats.hashedPartial += 1;
    else stats.legacyCleartext += 1;
  }
  return stats;
}
