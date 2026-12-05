import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisDayPurchases, dakinisReceiptReference } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const now = new Date(2026, 11, 5, 21, 0, 0);
const today = new Date(2026, 11, 5, 13, 0, 0).toISOString();
const yesterday = new Date(2026, 11, 4, 23, 0, 0).toISOString();

test("day purchases sum today's priced receipts and ignore a manual incoming", () => {
  const priced = dakinisReceiptReference({ unitCost: 2, average: 1.5, purchaseQty: 10, purchaseUnit: "u", factor: 1 });
  const again = dakinisReceiptReference({ unitCost: 3, average: 2, purchaseQty: 10, purchaseUnit: "u", factor: 1 });
  const purchases = dakinisDayPurchases(
    [
      { stockItemId: "stk_pan", name: "Pan", unit: "u", delta: 10, reason: "compra", referenceId: priced, createdAt: today },
      { stockItemId: "stk_pan", name: "Pan", unit: "u", delta: 10, reason: "compra", referenceId: again, createdAt: today },
      { stockItemId: "stk_pan", name: "Pan", unit: "u", delta: 50, reason: "entrada-manual", referenceId: "in_1", createdAt: today },
      { stockItemId: "stk_pan", name: "Pan", unit: "u", delta: 8, reason: "compra", referenceId: priced, createdAt: yesterday }
    ],
    now
  );
  assert.equal(purchases.day, "2026-12-05");
  assert.equal(purchases.lines.length, 1);
  assert.equal(purchases.lines[0].qty, 20);
  assert.equal(purchases.lines[0].costEur, 50);
  assert.equal(purchases.costEur, 50);
});

test("a receipt without a stored price keeps the quantity and blanks the day amount", () => {
  const purchases = dakinisDayPurchases(
    [{ stockItemId: "stk_pan", name: "Pan", unit: "u", delta: 4, reason: "compra", referenceId: "pur_1", createdAt: today }],
    now
  );
  assert.equal(purchases.lines[0].qty, 4);
  assert.equal(purchases.lines[0].costEur, null);
  assert.equal(purchases.costEur, null);
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-day-purchases-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  db.prepare(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES ('stk_pan', 'biz_t', 'pan', 'Pan', 'u', 10, 0)`
  ).run();
  const ref = dakinisReceiptReference({ unitCost: 2, average: 1.5, purchaseQty: 10, purchaseUnit: "u", factor: 1 });
  db.prepare(
    `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id, created_at)
     VALUES ('sm_buy', 'biz_t', 'stk_pan', 10, 'compra', ?, ?),
            ('sm_in', 'biz_t', 'stk_pan', 50, 'entrada-manual', 'in_1', ?)`
  ).run(ref, today, today);
  dakinisSetSqliteDb(db);
  try {
    await fn();
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("the day-purchases read returns a priced receipt and skips a manual incoming", async () => {
  await dakinisWithTempDb(async () => {
    const { dakinisHandleRestaurantDayPurchasesGet } = await import("../src/api/tenant-restaurant.js");
    const res = await dakinisHandleRestaurantDayPurchasesGet({
      dakinisBusiness: { id: "biz_t", slug: "t", type: "restaurante" }
    });
    const movements = res.body.data.movements;
    assert.equal(movements.length, 1);
    assert.equal(movements[0].reason, "compra");
    const purchases = dakinisDayPurchases(movements, now);
    assert.equal(purchases.lines[0].qty, 10);
    assert.equal(purchases.costEur, 20);
  });
});
