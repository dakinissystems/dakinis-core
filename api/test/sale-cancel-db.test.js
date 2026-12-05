import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-sale-cancel-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  db.prepare(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES ('stk_pan', 'biz_t', 'pan', 'Pan', 'u', 99, 0),
            ('stk_cho', 'biz_t', 'chorizo', 'Chorizo', 'u', 99, 0)`
  ).run();
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function dakinisSeedDeduct(db, rows) {
  const insert = db.prepare(
    `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
     VALUES (?, 'biz_t', ?, ?, 'venta', ?)`
  );
  for (const row of rows) insert.run(row.id, row.stockItemId, row.delta, row.referenceId);
}

test("a cancel before the kitchen restores each line once and a second pass does not", async () => {
  await dakinisWithTempDb(async (db) => {
    dakinisSeedDeduct(db, [
      { id: "sm_pan", stockItemId: "stk_pan", delta: -1, referenceId: "SaleDeduct:ord_1" },
      { id: "sm_cho", stockItemId: "stk_cho", delta: -2, referenceId: "SaleDeduct:ord_1" }
    ]);
    const { dakinisApplySaleRestoreForOrder } = await import("../src/modules/hospitality/InventoryService.js");
    const first = await dakinisApplySaleRestoreForOrder({ businessId: "biz_t", orderId: "ord_1", from: "nueva" });
    assert.equal(first.action, "restore");
    assert.equal(first.restored.length, 2);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 100);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_cho'`).get().quantity, 101);
    const again = await dakinisApplySaleRestoreForOrder({ businessId: "biz_t", orderId: "ord_1", from: "nueva" });
    assert.equal(again.reason, "already_restored");
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 100);
    const refs = db
      .prepare(`SELECT reference_id FROM tenant_stock_movements WHERE reason = 'venta-anulada' ORDER BY reference_id`)
      .all()
      .map((row) => row.reference_id);
    assert.deepEqual(refs, ["SaleRestore:ord_1:sm_cho", "SaleRestore:ord_1:sm_pan"]);
  });
});

test("a retry finishes only the line that was not restored", async () => {
  await dakinisWithTempDb(async (db) => {
    dakinisSeedDeduct(db, [
      { id: "sm_pan", stockItemId: "stk_pan", delta: -1, referenceId: "SaleDeduct:ord_2" },
      { id: "sm_cho", stockItemId: "stk_cho", delta: -2, referenceId: "SaleDeduct:ord_2" }
    ]);
    db.prepare(
      `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
       VALUES ('sm_back', 'biz_t', 'stk_pan', 1, 'venta-anulada', 'SaleRestore:ord_2:sm_pan')`
    ).run();
    db.prepare(`UPDATE tenant_stock_items SET quantity = 100 WHERE id = 'stk_pan'`).run();
    const { dakinisApplySaleRestoreForOrder } = await import("../src/modules/hospitality/InventoryService.js");
    const retry = await dakinisApplySaleRestoreForOrder({ businessId: "biz_t", orderId: "ord_2", from: "nueva" });
    assert.equal(retry.action, "restore");
    assert.deepEqual(
      retry.restored.map((line) => line.movementId),
      ["sm_cho"]
    );
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 100);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_cho'`).get().quantity, 101);
  });
});

test("a cancel after the kitchen reclassifies the sale as waste and does not move stock", async () => {
  await dakinisWithTempDb(async (db) => {
    dakinisSeedDeduct(db, [
      { id: "sm_pan", stockItemId: "stk_pan", delta: -1, referenceId: "SaleDeduct:ord_3" }
    ]);
    const { dakinisApplySaleRestoreForOrder } = await import("../src/modules/hospitality/InventoryService.js");
    const cooked = await dakinisApplySaleRestoreForOrder({ businessId: "biz_t", orderId: "ord_3", from: "cocina" });
    assert.equal(cooked.action, "reclassify");
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 99);
    assert.equal(db.prepare(`SELECT reason FROM tenant_stock_movements WHERE id = 'sm_pan'`).get().reason, "merma");
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM tenant_stock_movements`).get().n, 1);
    const again = await dakinisApplySaleRestoreForOrder({ businessId: "biz_t", orderId: "ord_3", from: "lista" });
    assert.equal(again.reason, "already_reclassified");
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 99);
  });
});

test("a cancelled order cannot be charged again", async () => {
  await dakinisWithTempDb(async (db) => {
    db.prepare(
      `INSERT INTO tenant_records (id, business_id, entity, payload)
       VALUES ('ord_4', 'biz_t', 'restaurant_order', ?)`
    ).run(JSON.stringify({ status: "cancelada", total: 7.5 }));
    const { dakinisOrdersPatch } = await import("../src/modules/hospitality/OrderService.js");
    const result = await dakinisOrdersPatch("biz_t", "ord_4", { status: "entregada", paid: true });
    assert.equal(result.error.status, 409);
    assert.equal(result.error.code, "ORDER_CANCELLED");
    const payload = JSON.parse(db.prepare(`SELECT payload FROM tenant_records WHERE id = 'ord_4'`).get().payload);
    assert.equal(payload.status, "cancelada");
  });
});
