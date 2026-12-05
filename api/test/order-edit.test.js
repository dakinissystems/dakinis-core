import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisOrderEditPlan } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("a sent order can gain dishes and quantity, and cannot lose a line", () => {
  const order = { status: "cocina", lines: [{ menuId: "dish_1", qty: 1, unitPrice: 5 }] };
  assert.equal(dakinisOrderEditPlan(order, { addLines: [{ menuId: "dish_2", qty: 1 }] }).ok, true);
  assert.equal(dakinisOrderEditPlan(order, { lineQty: [{ index: 0, qty: 0 }] }).error, "decrease");
  assert.equal(dakinisOrderEditPlan({ ...order, status: "entregada" }, { notes: "sin hielo" }).error, "closed");
  assert.equal(dakinisOrderEditPlan({ ...order, costSnapshot: { at: "t" } }, { notes: "sin hielo" }).error, "closed");
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-order-edit-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  db.prepare(
    `INSERT INTO tenant_menu_items (id, business_id, name, active) VALUES ('dish_1', 'biz_t', 'Helado', 1), ('dish_2', 'biz_t', 'Agua', 1), ('dish_off', 'biz_t', 'Tarta', 1)`
  ).run();
  db.prepare(
    `UPDATE tenant_menu_items SET meta_json = ? WHERE id = 'dish_off'`
  ).run(JSON.stringify({ soldOut: true }));
  db.prepare(
    `INSERT INTO tenant_menu_prices (id, business_id, item_id, channel, price_cents)
     VALUES ('pr_2', 'biz_t', 'dish_2', 'salon', 450), ('pr_off', 'biz_t', 'dish_off', 'salon', 300)`
  ).run();
  db.prepare(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES ('stk_pan', 'biz_t', 'pan', 'Pan', 'u', 10, 0)`
  ).run();
  db.prepare(
    `INSERT INTO tenant_recipes (id, business_id, slug, name, lines_json) VALUES ('rec_h', 'biz_t', 'helado', 'Helado', ?)`
  ).run(JSON.stringify([{ itemSlug: "pan", quantity: 1 }]));
  db.prepare(`UPDATE tenant_menu_items SET meta_json = ? WHERE id = 'dish_1'`).run(JSON.stringify({ recipeSlug: "helado" }));
  const lines = [{ menuId: "dish_1", name: "Helado", qty: 1, unitPrice: 5 }];
  db.prepare(`INSERT INTO tenant_records (id, business_id, entity, payload) VALUES ('ord_k', 'biz_t', 'restaurant_order', ?)`).run(
    JSON.stringify({ status: "cocina", channel: "salon", lines, subtotal: 5, tax: 0, total: 5 })
  );
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("editing a kitchen order adds the menu price, refuses a sold-out dish, and the sale uses the new quantity", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisOrdersPatch } = await import("../src/modules/hospitality/OrderService.js");
    const { dakinisApplySaleDeductForOrder } = await import("../src/modules/hospitality/InventoryService.js");
    const added = await dakinisOrdersPatch("biz_t", "ord_k", {
      orderEdit: { addLines: [{ menuId: "dish_2", qty: 1, unitPrice: 99 }], notes: "sin hielo" }
    });
    assert.equal(added.error, undefined);
    assert.equal(added.order.lines[1].unitPrice, 4.5);
    assert.equal(added.order.total, 9.5);
    assert.equal(added.order.notes, "sin hielo");

    const again = await dakinisOrdersPatch("biz_t", "ord_k", { orderEdit: { addLines: [{ menuId: "dish_2", qty: 1 }] } });
    assert.equal(again.order.lines.length, 2);
    assert.equal(again.order.lines[1].qty, 2);

    const soldOut = await dakinisOrdersPatch("biz_t", "ord_k", { orderEdit: { addLines: [{ menuId: "dish_off", qty: 1 }] } });
    assert.equal(soldOut.error.code, "DISH_SOLD_OUT");

    const less = await dakinisOrdersPatch("biz_t", "ord_k", { orderEdit: { lineQty: [{ index: 0, qty: 0 }] } });
    assert.equal(less.error.code, "LINE_LOCKED");

    const more = await dakinisOrdersPatch("biz_t", "ord_k", { orderEdit: { lineQty: [{ index: 0, qty: 2 }] } });
    assert.equal(more.order.lines[0].qty, 2);
    assert.equal(more.order.total, 19);

    db.prepare(`UPDATE tenant_records SET payload = ? WHERE id = 'ord_k'`).run(
      JSON.stringify({ ...more.order, status: "entregada" })
    );
    const closed = await dakinisOrdersPatch("biz_t", "ord_k", { orderEdit: { notes: "tarde" } });
    assert.equal(closed.error.code, "ORDER_CLOSED");

    const paid = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_k" });
    assert.equal(paid.ok, true);
    assert.deepEqual(paid.applied, [{ slug: "pan", qty: 2 }]);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 8);
  });
});
