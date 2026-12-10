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
