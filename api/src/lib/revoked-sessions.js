/** Lee `dakinis:revoked-sid:` (la escribe Internal al recibir session.revoked). Sin Redis, el token sigue hasta exp. */

import { createClient } from "redis";

const KEY = "dakinis:revoked-sid:";
const hits = new Set();

/** @type {import("redis").RedisClientType | null} */
let client = null;

/** @type {null | (() => Promise<{ get: Function } | null>)} */
let override = null;

export function bindRevokedSessionRedis(getter) {
  override = typeof getter === "function" ? getter : null;
  hits.clear();
}

async function defaultRedis() {
  const url = String(process.env.REDIS_URL || "").trim();
  if (!url) return null;
  if (client?.isOpen) return client;
  const next = createClient({ url });
  next.on("error", () => {});
  await next.connect();
  client = next;
  return client;
}

export async function platformSessionRevoked(payload) {
  const sid = typeof payload?.sid === "string" ? payload.sid.trim() : "";
  if (!sid) return false;
  return isRevokedSession(sid);
}

export async function isRevokedSession(sid) {
  const value = String(sid || "").trim();
  if (!value || value.length > 80) return false;
  if (hits.has(value)) return true;
  const getter = override || defaultRedis;
  const redis = await getter().catch(() => null);
  if (!redis || typeof redis.get !== "function") return false;
  const hit = await redis.get(KEY + value).catch(() => null);
  if (!hit) return false;
  hits.add(value);
  return true;
}
