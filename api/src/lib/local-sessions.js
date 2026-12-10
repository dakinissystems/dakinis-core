import { randomUUID } from "node:crypto";
import { dakinisExec, dakinisQueryOne, dakinisRun } from "../db/query.js";

const PREFIX = "corelocal:";
const TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** @type {null | Map<string, { userId: string, expiresAt: string, revokedAt: string | null }>} */
let memory = null;
let ready = false;

export function bindLocalSessions(store) {
  memory = store instanceof Map ? store : null;
  ready = false;
}

export function isCoreLocalSid(sid) {
  return String(sid || "").startsWith(PREFIX);
}

async function ensureTable() {
  if (memory || ready) return;
  await dakinisExec(
    `CREATE TABLE IF NOT EXISTS local_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    )`
  );
  ready = true;
}

export async function openLocalSession(userId) {
  const sid = `${PREFIX}${randomUUID()}`;
  const expiresAt = new Date(Date.now() + TTL_MS).toISOString();
  if (memory) {
    memory.set(sid, { userId: String(userId), expiresAt, revokedAt: null });
    return sid;
  }
  await ensureTable();
  await dakinisRun(
    `INSERT INTO local_sessions (id, user_id, expires_at, revoked_at) VALUES (?, ?, ?, NULL)`,
    [sid, String(userId), expiresAt]
  );
  return sid;
}

export async function localSessionOpen(sid) {
  const id = String(sid || "").trim();
  if (!isCoreLocalSid(id)) return true;
  if (memory) {
    const row = memory.get(id);
    if (!row || row.revokedAt) return false;
    return row.expiresAt > new Date().toISOString();
  }
  try {
    await ensureTable();
    const row = await dakinisQueryOne(
      `SELECT id FROM local_sessions WHERE id = ? AND revoked_at IS NULL AND expires_at > ?`,
      [id, new Date().toISOString()]
    );
    return Boolean(row);
  } catch {
    return false;
  }
}

export async function revokeLocalSession(sid) {
  const id = String(sid || "").trim();
  if (!isCoreLocalSid(id)) return false;
  const revokedAt = new Date().toISOString();
  if (memory) {
    const row = memory.get(id);
    if (!row) return false;
    row.revokedAt = revokedAt;
    return true;
  }
  await ensureTable();
  const result = await dakinisRun(
    `UPDATE local_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`,
    [revokedAt, id]
  );
  return Number(result?.changes || 0) > 0;
}
