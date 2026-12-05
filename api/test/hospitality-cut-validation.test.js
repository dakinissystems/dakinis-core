import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import {
  dakinisDayCloseFigures,
  dakinisDayProduction,
  dakinisDayPurchases,
  dakinisDayWaste,
  dakinisLocalDayKey,
  dakinisParseReceiptReference
} from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function dakinisOrder(id, status) {
  const at = new Date().toISOString();
  return JSON.stringify({
    status,
    total: 8,
    subtotal: 8,
    tax: 0,
    createdAt: at,
    deliveredAt: status === "entregada" ? at : undefined,
    lines: [{ menuId: "dish_burger", name: "Burger", qty: 1, unitPrice: 8 }]
  });
}

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-cut-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan, config_json)
     VALUES ('biz_t', 'aislado', 'Aislado', 'restaurante', 'starter', ?)`
  ).run(JSON.stringify({ stockUnitCosts: { pan: 0.4, carne: 1, mix: 0.5 } }));
  db.prepare(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES ('stk_pan', 'biz_t', 'pan', 'Pan', 'u', 20, 0),
            ('stk_carne', 'biz_t', 'carne', 'Carne', 'u', 20, 0),
            ('stk_vaso', 'biz_t', 'vaso', 'Vaso', 'u', 0, 0),
            ('stk_serv', 'biz_t', 'servilleta', 'Servilleta', 'u', 0, 0),
            ('stk_mix', 'biz_t', 'mix', 'Mix', 'u', 10, 0)`
  ).run();
  db.prepare(
    `INSERT INTO tenant_recipes (id, business_id, slug, name, output_quantity, output_label, lines_json)
     VALUES ('rec_b', 'biz_t', 'burger', 'Burger', 1, 'u', ?),
            ('rec_h', 'biz_t', 'helado', 'Helado', 10, 'u', ?)`
  ).run(JSON.stringify([{ itemSlug: "pan", quantity: 1 }, { itemSlug: "carne", quantity: 1 }]), JSON.stringify([{ itemSlug: "mix", quantity: 2 }]));
  db.prepare(
    `INSERT INTO tenant_menu_items (id, business_id, name, meta_json)
     VALUES ('dish_burger', 'biz_t', 'Burger', ?)`
  ).run(JSON.stringify({ recipeSlug: "burger" }));
  const insertOrder = db.prepare(
    `INSERT INTO tenant_records (id, business_id, entity, payload) VALUES (?, 'biz_t', 'restaurant_order', ?)`
  );
  insertOrder.run("ord_sale", dakinisOrder("ord_sale", "entregada"));
  insertOrder.run("ord_before", dakinisOrder("ord_before", "nueva"));
  insertOrder.run("ord_after", dakinisOrder("ord_after", "cocina"));
  insertOrder.run("ord_retry", dakinisOrder("ord_retry", "entregada"));
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function dakinisQty(db, id) {
  return db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = ?`).get(id).quantity;
}

function dakinisCosts(db) {
  return JSON.parse(db.prepare(`SELECT config_json FROM business WHERE id = 'biz_t'`).get().config_json).stockUnitCosts;
}

function dakinisSnapshot(db, id) {
  return JSON.parse(db.prepare(`SELECT payload FROM tenant_records WHERE id = ?`).get(id).payload).costSnapshot;
}

test("one isolated business walks the closed hospitality cut", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisApplySaleDeductForOrder, dakinisApplySaleRestoreForOrder } = await import(
      "../src/modules/hospitality/InventoryService.js"
    );
    const { dakinisApplyStockPurchase, dakinisApplyStockUnitCost, dakinisAdjustStock, dakinisHandleRestaurantProductionPost, dakinisHandleRestaurantCashClosePost, dakinisLoadInventoryIntegrity } =
      await import("../src/api/tenant-restaurant.js");

    const sale = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_sale" });
    assert.equal(sale.ok, true);
    assert.equal(dakinisQty(db, "stk_pan"), 19);
    assert.equal(dakinisQty(db, "stk_carne"), 19);
    assert.equal(dakinisSnapshot(db, "ord_sale").foodCostEur, 1.4);
    assert.equal(dakinisSnapshot(db, "ord_sale").marginEur, 6.6);

    const correction = await dakinisApplyStockUnitCost("biz_t", { slug: "pan", unitCost: 2, actorEmail: "ana@example.com" });
    assert.equal(correction.source, "manual");
    assert.equal(dakinisQty(db, "stk_pan"), 19);
    assert.equal(dakinisSnapshot(db, "ord_sale").marginEur, 6.6);
    assert.equal(dakinisCosts(db).pan, 2);

    const before = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_before" });
    assert.equal(before.ok, true);
    assert.equal(dakinisQty(db, "stk_pan"), 18);
    const restored = await dakinisApplySaleRestoreForOrder({ businessId: "biz_t", orderId: "ord_before", from: "nueva" });
    assert.equal(restored.action, "restore");
    assert.equal(dakinisQty(db, "stk_pan"), 19);
    assert.equal(dakinisQty(db, "stk_carne"), 19);

    const after = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_after" });
    assert.equal(after.ok, true);
    const wasted = await dakinisApplySaleRestoreForOrder({ businessId: "biz_t", orderId: "ord_after", from: "cocina" });
    assert.equal(wasted.action, "reclassify");
    assert.equal(dakinisQty(db, "stk_pan"), 18);
    assert.equal(dakinisQty(db, "stk_carne"), 18);
    assert.equal(
      db.prepare(`SELECT reason FROM tenant_stock_movements WHERE reference_id = 'SaleDeduct:ord_after' LIMIT 1`).get().reason,
      "merma"
    );

    db.prepare(`UPDATE tenant_stock_items SET quantity = 17 WHERE id = 'stk_pan'`).run();
    db.prepare(
      `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
       VALUES ('sm_partial', 'biz_t', 'stk_pan', -1, 'venta', 'SaleDeduct:ord_retry')`
    ).run();
    const retry = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_retry" });
    assert.equal(retry.ok, true);
    assert.deepEqual(retry.applied, [{ slug: "carne", qty: 1 }]);
    assert.equal(dakinisQty(db, "stk_pan"), 17);
    assert.equal(dakinisQty(db, "stk_carne"), 17);
    const again = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_retry" });
    assert.equal(again.reason, "already_applied");
    assert.equal(dakinisSnapshot(db, "ord_retry").marginEur, 5);

    const receipt = await dakinisApplyStockPurchase("biz_t", {
      receiptKey: "receiptkey01",
      lines: [{ itemSlug: "pan", quantity: 6, lineCostEur: 2 }]
    });
    assert.equal(receipt.applied[0].average, 1.5652);
    assert.equal(dakinisQty(db, "stk_pan"), 23);
    assert.equal(dakinisCosts(db).pan, 1.5652);
    const replay = await dakinisApplyStockPurchase("biz_t", {
      receiptKey: "receiptkey01",
      lines: [{ itemSlug: "pan", quantity: 6, lineCostEur: 2 }]
    });
    assert.deepEqual(replay.applied, []);
    assert.equal(dakinisQty(db, "stk_pan"), 23);
    assert.equal(dakinisSnapshot(db, "ord_sale").marginEur, 6.6);

    const pack = await dakinisApplyStockPurchase("biz_t", {
      receiptKey: "receiptkey02",
      lines: [{ itemSlug: "servilleta", quantity: 1, purchaseUnit: "caja", factor: 12, lineCostEur: 10 }]
    });
    assert.equal(pack.applied[0].stockQty, 12);
    assert.equal(pack.applied[0].unitCost, 0.8333);
    assert.equal(dakinisQty(db, "stk_serv"), 12);

    const req = {
      dakinisBusiness: { id: "biz_t", slug: "aislado", type: "restaurante" },
      dakinisAuth: { method: "jwt", role: "admin", userId: "usr_1", email: "caja@example.com" },
      user: { id: "usr_1", role: "admin" }
    };
    const produced = await dakinisHandleRestaurantProductionPost(
      req,
      JSON.stringify({
        plan: [{ recipeSlug: "helado", batches: 1 }],
        actuals: [{ recipeSlug: "helado", actualOutput: 7 }]
      })
    );
    assert.equal(produced.status, 200);
    assert.equal(dakinisQty(db, "stk_mix"), 8);
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM tenant_stock_movements WHERE reason = 'merma' AND stock_item_id = 'stk_mix'`).get().n, 0);
    const outputs = JSON.parse(db.prepare(`SELECT outputs_json FROM tenant_production_batches`).get().outputs_json);
    assert.equal(outputs[0].shortfall, 3);

    const today = new Date().toISOString();
    db.prepare(`UPDATE tenant_stock_movements SET created_at = ?`).run(today);
    db.prepare(`UPDATE tenant_production_batches SET created_at = ?`).run(today);
    const movements = db
      .prepare(
        `SELECT m.stock_item_id, m.delta, m.reason, m.reference_id, m.created_at, i.name, i.unit
           FROM tenant_stock_movements m JOIN tenant_stock_items i ON i.id = m.stock_item_id`
      )
      .all()
      .map((row) => ({
        stockItemId: row.stock_item_id,
        delta: row.delta,
        reason: row.reason,
        referenceId: row.reference_id,
        createdAt: row.created_at,
        name: row.name,
        unit: row.unit,
        unitCost: dakinisCosts(db)[row.stock_item_id === "stk_pan" ? "pan" : row.stock_item_id === "stk_carne" ? "carne" : "mix"]
      }));
    const waste = dakinisDayWaste(movements);
    assert.equal(waste.lines.find((line) => line.stockItemId === "stk_pan").qty, 1);
    assert.equal(waste.lines.find((line) => line.stockItemId === "stk_carne").qty, 1);
    assert.equal(waste.costEur, 2.57);
    const purchases = dakinisDayPurchases(movements);
    assert.equal(purchases.costEur, 12);
    const batches = db
      .prepare(`SELECT outputs_json, created_at FROM tenant_production_batches`)
      .all()
      .map((row) => ({ outputs: JSON.parse(row.outputs_json), createdAt: row.created_at }));
    const production = dakinisDayProduction(batches);
    assert.equal(production.lines[0].planned, 10);
    assert.equal(production.lines[0].actual, 7);
    assert.equal(production.lines[0].shortfall, 3);

    const orders = db
      .prepare(`SELECT id, payload FROM tenant_records WHERE entity = 'restaurant_order'`)
      .all()
      .map((row) => ({ id: row.id, ...JSON.parse(row.payload) }));
    const close = dakinisDayCloseFigures(orders);
    assert.deepEqual(close.closed.map((order) => order.id).sort(), ["ord_retry", "ord_sale"]);
    assert.equal(close.grandTotal, 16);
    assert.equal(close.foodCostEur, 4.4);
    assert.equal(close.marginEur, 11.6);

    const dayKey = dakinisLocalDayKey(new Date());
    const cash = await dakinisHandleRestaurantCashClosePost(
      req,
      JSON.stringify({ expectedCash: 16, countedCash: 16, dateKey: dayKey })
    );
    assert.equal(cash.status, 200);
    assert.equal(db.prepare(`SELECT date_key, counted_cash FROM tenant_restaurant_cash_day`).get().date_key, dayKey);

    const empty = await dakinisLoadInventoryIntegrity(
      "biz_t",
      [{ id: "stk_vaso", name: "Vaso", slug: "vaso", quantity: 0 }],
      [],
      {}
    );
    assert.equal(empty.issues.some((issue) => issue.code === "stock_not_initialized"), true);
    await dakinisApplyStockUnitCost("biz_t", { slug: "vaso", unitCost: 0.2, actorEmail: "ana@example.com" });
    const costOnly = await dakinisLoadInventoryIntegrity(
      "biz_t",
      [{ id: "stk_vaso", name: "Vaso", slug: "vaso", quantity: 0 }],
      [],
      {}
    );
    assert.equal(costOnly.issues.some((issue) => issue.code === "stock_not_initialized"), true);
    await dakinisAdjustStock("biz_t", "stk_vaso", 4, "entrada-manual", "count-vaso");
    const counted = await dakinisLoadInventoryIntegrity(
      "biz_t",
      [{ id: "stk_vaso", name: "Vaso", slug: "vaso", quantity: 4 }],
      [],
      {}
    );
    assert.equal(counted.issues.some((issue) => issue.code === "stock_not_initialized" && issue.slug === "vaso"), false);

    const receiptRow = db
      .prepare(`SELECT reference_id FROM tenant_stock_movements WHERE stock_item_id = 'stk_pan' AND reason = 'compra'`)
      .get();
    assert.equal(dakinisParseReceiptReference(receiptRow.reference_id).unitCost, 0.3333);
  });
});
