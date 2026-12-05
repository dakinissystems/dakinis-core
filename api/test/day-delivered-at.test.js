import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisDayCloseFigures, dakinisDayWindow, dakinisLocalDayBounds, dakinisOrdersInWindow } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const now = new Date(2026, 11, 5, 21, 0, 0);
const today = new Date(2026, 11, 5, 13, 0, 0).toISOString();
const yesterday = new Date(2026, 11, 4, 23, 30, 0).toISOString();

test("an order opened yesterday and delivered today stays in today's window", () => {
  const bounds = dakinisLocalDayBounds(now);
  const day = dakinisDayWindow(bounds.from, bounds.to);
  const kept = dakinisOrdersInWindow(
    [
      { id: "carry", createdAt: yesterday, deliveredAt: today },
      { id: "later", createdAt: today, deliveredAt: bounds.to }
    ],
    day.from,
    day.to,
    2,
    2000
  );
  assert.deepEqual(kept.orders.map((order) => order.id), ["carry"]);
  const figures = dakinisDayCloseFigures(
    [{ id: "carry", status: "entregada", createdAt: yesterday, deliveredAt: today, total: 6 }],
    now
  );
  assert.equal(figures.grandTotal, 6);
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-delivered-at-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  db.prepare(
    `INSERT INTO tenant_records (id, business_id, entity, payload, created_at) VALUES ('ord_k', 'biz_t', 'restaurant_order', ?, ?)`
  ).run(JSON.stringify({ status: "cocina", total: 6, lines: [] }), yesterday);
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("delivering an order stamps the time once", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisOrdersPatch } = await import("../src/modules/hospitality/OrderService.js");
    const delivered = await dakinisOrdersPatch("biz_t", "ord_k", { status: "entregada" });
    assert.equal(delivered.error, undefined);
    assert.equal(delivered.order.status, "entregada");
    const stamped = delivered.order.deliveredAt;
    assert.equal(Number.isNaN(new Date(stamped).getTime()), false);
    const again = await dakinisOrdersPatch("biz_t", "ord_k", { notes: "sin cambio" });
    assert.equal(again.order.deliveredAt, stamped);
    const row = JSON.parse(db.prepare(`SELECT payload FROM tenant_records WHERE id = 'ord_k'`).get().payload);
    assert.equal(row.deliveredAt, stamped);
    assert.equal(row.notes, "sin cambio");
  });
});
