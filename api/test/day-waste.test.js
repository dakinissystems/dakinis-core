import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisDayWaste } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const now = new Date(2026, 11, 5, 21, 0, 0);
const today = new Date(2026, 11, 5, 13, 0, 0).toISOString();
const yesterday = new Date(2026, 11, 4, 23, 0, 0).toISOString();

test("day waste sums today's merma and ignores a manual outgoing", () => {
  const waste = dakinisDayWaste(
    [
      { stockItemId: "stk_pan", name: "Pan", unit: "u", delta: -2, reason: "merma", createdAt: today, unitCost: 1.5 },
      { stockItemId: "stk_pan", name: "Pan", unit: "u", delta: -1, reason: "merma", createdAt: today, unitCost: 1.5 },
      { stockItemId: "stk_pan", name: "Pan", unit: "u", delta: -9, reason: "salida-manual", createdAt: today, unitCost: 1.5 },
      { stockItemId: "stk_pan", name: "Pan", unit: "u", delta: -4, reason: "merma", createdAt: yesterday, unitCost: 1.5 },
      { stockItemId: "stk_agua", name: "Agua", unit: "u", delta: -1, reason: "merma", createdAt: today, unitCost: null }
    ],
    now
  );
  assert.equal(waste.day, "2026-12-05");
  assert.equal(waste.lines.find((line) => line.stockItemId === "stk_pan").qty, 3);
  assert.equal(waste.lines.find((line) => line.stockItemId === "stk_pan").costEur, 4.5);
  assert.equal(waste.lines.find((line) => line.stockItemId === "stk_agua").costEur, null);
  assert.equal(waste.costEur, null);
});

test("day waste with no rows costs nothing", () => {
  const waste = dakinisDayWaste([], now);
  assert.deepEqual(waste.lines, []);
  assert.equal(waste.costEur, 0);
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-day-waste-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan, config_json) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter', ?)`
  ).run(JSON.stringify({ stockUnitCosts: { pan: 1.5 } }));
  db.prepare(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES ('stk_pan', 'biz_t', 'pan', 'Pan', 'u', 10, 0),
            ('stk_agua', 'biz_t', 'agua', 'Agua', 'u', 10, 0)`
  ).run();
  db.prepare(
    `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, created_at)
     VALUES ('sm_waste', 'biz_t', 'stk_pan', -2, 'merma', ?),
            ('sm_manual', 'biz_t', 'stk_pan', -5, 'salida-manual', ?),
            ('sm_agua', 'biz_t', 'stk_agua', -1, 'merma', ?)`
  ).run(today, today, today);
  dakinisSetSqliteDb(db);
  try {
    await fn();
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("the day-waste read returns merma with the current average and skips a manual outgoing", async () => {
  await dakinisWithTempDb(async () => {
    const { dakinisHandleRestaurantDayWasteGet } = await import("../src/api/tenant-restaurant.js");
    const res = await dakinisHandleRestaurantDayWasteGet({
      dakinisBusiness: { id: "biz_t", slug: "t", type: "restaurante" }
    });
    const movements = res.body.data.movements;
    assert.equal(movements.length, 2);
    const pan = movements.find((row) => row.stockItemId === "stk_pan");
    const agua = movements.find((row) => row.stockItemId === "stk_agua");
    assert.equal(pan.unitCost, 1.5);
    assert.equal(pan.reason, "merma");
    assert.equal(agua.unitCost, null);
    const waste = dakinisDayWaste(movements, now);
    assert.equal(waste.lines.find((line) => line.stockItemId === "stk_pan").qty, 2);
    assert.equal(waste.costEur, null);
  });
});
