import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisOrderTableMove } from "@dakinis/shared/catalog/restaurant-floor.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("an open order follows the table label when that label is the customer name", () => {
  const named = dakinisOrderTableMove(
    { status: "cocina", table: "Salón 1", customerName: "Ana" },
    "Terraza 2"
  );
  assert.deepEqual(named.patch, { table: "Terraza 2" });
  const labeled = dakinisOrderTableMove(
    { status: "nueva", table: "Salón 1", customerName: "Salón 1" },
    "Terraza 2"
  );
  assert.deepEqual(labeled.patch, { table: "Terraza 2", customerName: "Terraza 2" });
  assert.equal(dakinisOrderTableMove({ status: "entregada", table: "Salón 1" }, "Terraza 2").error, "closed");
  assert.equal(dakinisOrderTableMove({ status: "cocina", table: "Salón 1" }, "Salón 1").skipped, true);
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-table-move-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("moving an open order keeps its status and a delivered order stays put", async () => {
  await dakinisWithTempDb(async (db) => {
    db.prepare(`INSERT INTO tenant_records (id, business_id, entity, payload) VALUES ('ord_open', 'biz_t', 'restaurant_order', ?)`).run(
      JSON.stringify({
        status: "cocina",
        table: "Salón 1",
        customerName: "Salón 1",
        total: 12,
        costSnapshot: { marginEur: 4 }
      })
    );
    db.prepare(`INSERT INTO tenant_records (id, business_id, entity, payload) VALUES ('ord_done', 'biz_t', 'restaurant_order', ?)`).run(
      JSON.stringify({ status: "entregada", table: "Salón 1", customerName: "Ana", total: 9 })
    );
    const { dakinisOrdersPatch } = await import("../src/modules/hospitality/OrderService.js");
    const moved = await dakinisOrdersPatch("biz_t", "ord_open", { table: "Terraza 2" });
    assert.equal(moved.error, undefined);
    assert.equal(moved.order.status, "cocina");
    assert.equal(moved.order.table, "Terraza 2");
    assert.equal(moved.order.customerName, "Terraza 2");
    assert.equal(moved.order.costSnapshot.marginEur, 4);
    const closed = await dakinisOrdersPatch("biz_t", "ord_done", { table: "Terraza 2" });
    assert.equal(closed.error.status, 409);
    assert.equal(closed.error.code, "ORDER_CLOSED");
    const payload = JSON.parse(db.prepare(`SELECT payload FROM tenant_records WHERE id = 'ord_done'`).get().payload);
    assert.equal(payload.table, "Salón 1");
    assert.equal(payload.status, "entregada");
  });
});
