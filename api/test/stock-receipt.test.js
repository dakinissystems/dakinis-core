import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import {
  dakinisParseReceiptReference,
  dakinisPlanStockReceipt,
  dakinisWeightedAverageCost
} from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("weighted average ignores a zero or negative on-hand balance", () => {
  assert.equal(dakinisWeightedAverageCost({ onHand: 10, average: 1, receivedQty: 10, unitCost: 2 }), 1.5);
  assert.equal(dakinisWeightedAverageCost({ onHand: 0, average: 1, receivedQty: 10, unitCost: 2 }), 2);
  assert.equal(dakinisWeightedAverageCost({ onHand: -4, average: 9, receivedQty: 10, unitCost: 2 }), 2);
  assert.equal(dakinisWeightedAverageCost({ onHand: 10, average: null, receivedQty: 4, unitCost: 3 }), 3);
  assert.equal(dakinisWeightedAverageCost({ onHand: 10, average: 1, receivedQty: 4, unitCost: 0 }), null);
});

test("the average is rounded once, after the full receipt cost is applied", () => {
  const plan = dakinisPlanStockReceipt(
    { quantity: 6, lineCostEur: 2 },
    { unit: "u", quantity: 1, unitCost: 1 }
  );
  assert.equal(plan.ok, true);
  assert.equal(plan.unitCost, 0.3333);
  assert.equal(plan.average, 0.4286);
  assert.equal(
    dakinisWeightedAverageCost({ onHand: 1, average: 1, receivedQty: 6, unitCost: 2 / 6 }),
    0.4286
  );
});

test("a receipt converts within a dimension and requires a pack factor otherwise", () => {
  const kilos = dakinisPlanStockReceipt(
    { quantity: 1, purchaseUnit: "kg", lineCostEur: 2 },
    { unit: "g", quantity: 1000, unitCost: 0.001 }
  );
  assert.equal(kilos.ok, true);
  assert.equal(kilos.stockQty, 1000);
  assert.equal(kilos.unitCost, 0.002);
  assert.equal(kilos.average, 0.0015);

  const pack = dakinisPlanStockReceipt(
    { quantity: 1, purchaseUnit: "caja", factor: 12, lineCostEur: 10 },
    { unit: "u", quantity: 0, unitCost: null }
  );
  assert.equal(pack.ok, true);
  assert.equal(pack.stockQty, 12);
  assert.equal(pack.unitCost, 0.8333);
  assert.equal(pack.average, 0.8333);
  assert.equal(dakinisParseReceiptReference(`Receipt:${pack.unitCost}:${pack.average}:1:caja:12`).factor, 12);

  const missingFactor = dakinisPlanStockReceipt(
    { quantity: 1, purchaseUnit: "caja", lineCostEur: 10 },
    { unit: "u", quantity: 0 }
  );
  assert.equal(missingFactor.ok, false);
  assert.equal(missingFactor.error, "factor");

  const mixed = dakinisPlanStockReceipt(
    { quantity: 1, purchaseUnit: "ml", lineCostEur: 1 },
    { unit: "g", quantity: 0 }
  );
  assert.equal(mixed.error, "factor");
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-receipt-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan, config_json)
     VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter', ?)`
  ).run(JSON.stringify({ stockUnitCosts: { pan: 1 }, note: "keep" }));
  db.prepare(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES ('stk_pan', 'biz_t', 'pan', 'Pan', 'u', 10, 0),
            ('stk_har', 'biz_t', 'harina', 'Harina', 'g', 0, 0)`
  ).run();
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("a priced receipt updates the average once and a quantity-only purchase does not", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisApplyStockPurchase } = await import("../src/api/tenant-restaurant.js");
    const first = await dakinisApplyStockPurchase("biz_t", {
      lines: [{ itemSlug: "pan", quantity: 10, lineCostEur: 20 }]
    });
    assert.equal(first.error, undefined);
    assert.equal(first.applied[0].average, 1.5);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 20);
    const costs = JSON.parse(db.prepare(`SELECT config_json FROM business WHERE id = 'biz_t'`).get().config_json);
    assert.equal(costs.note, "keep");
    assert.equal(costs.stockUnitCosts.pan, 1.5);
    const movement = db.prepare(`SELECT delta, reason, reference_id FROM tenant_stock_movements WHERE stock_item_id = 'stk_pan'`).get();
    assert.equal(movement.delta, 10);
    assert.equal(movement.reason, "compra");
    assert.equal(dakinisParseReceiptReference(movement.reference_id).unitCost, 2);

    const second = await dakinisApplyStockPurchase("biz_t", {
      lines: [
        { itemSlug: "pan", quantity: 10, lineCostEur: 30 },
        { itemSlug: "pan", quantity: 10, lineCostEur: 10 }
      ]
    });
    assert.equal(second.applied[0].average, 2);
    assert.equal(second.applied[1].average, 1.75);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 40);

    const rejected = await dakinisApplyStockPurchase("biz_t", {
      lines: [{ itemSlug: "harina", quantity: 1, purchaseUnit: "caja", lineCostEur: 4 }]
    });
    assert.equal(rejected.error.code, "VALIDATION_ERROR");
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_har'`).get().quantity, 0);
    assert.equal(JSON.parse(db.prepare(`SELECT config_json FROM business WHERE id = 'biz_t'`).get().config_json).stockUnitCosts.pan, 1.75);

    const plain = await dakinisApplyStockPurchase("biz_t", {
      label: "Pedido",
      lines: [{ itemSlug: "harina", quantity: 500 }]
    });
    assert.equal(plain.applied.length, 0);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_har'`).get().quantity, 500);
    assert.equal(JSON.parse(db.prepare(`SELECT config_json FROM business WHERE id = 'biz_t'`).get().config_json).stockUnitCosts.harina, undefined);
  });
});

test("the same receipt key does not receive the goods twice", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisApplyStockPurchase } = await import("../src/api/tenant-restaurant.js");
    const body = {
      receiptKey: "receiptkey01",
      lines: [{ itemSlug: "pan", quantity: 10, lineCostEur: 20 }]
    };
    const first = await dakinisApplyStockPurchase("biz_t", body);
    assert.equal(first.applied[0].average, 1.5);
    const again = await dakinisApplyStockPurchase("biz_t", body);
    assert.deepEqual(again.applied, []);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 20);
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM tenant_stock_movements`).get().n, 1);
    assert.equal(
      JSON.parse(db.prepare(`SELECT config_json FROM business WHERE id = 'biz_t'`).get().config_json).stockUnitCosts.pan,
      1.5
    );
    const bad = await dakinisApplyStockPurchase("biz_t", { receiptKey: "short", lines: body.lines });
    assert.equal(bad.error.status, 400);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 20);
  });
});
