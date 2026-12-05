import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisPrepErrorPlan, dakinisRestaurantSalePlanFromOrderLines } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("a preparation error is only for a kitchen line that has not been paid", () => {
  const open = { status: "cocina", lines: [{ menuId: "dish_1", qty: 1, unitPrice: 5 }] };
  assert.equal(dakinisPrepErrorPlan(open, 0).ok, true);
  assert.equal(dakinisPrepErrorPlan({ ...open, status: "nueva" }, 0).error, "not_started");
  assert.equal(dakinisPrepErrorPlan({ ...open, status: "entregada" }, 0).error, "closed");
  assert.equal(dakinisPrepErrorPlan({ ...open, payment: { method: "tarjeta" } }, 0).error, "closed");
  assert.equal(dakinisPrepErrorPlan({ ...open, lines: [{ ...open.lines[0], prepError: true }] }, 0).skipped, true);
});

test("sale deduct skips a line already marked as a preparation error", () => {
  const plan = dakinisRestaurantSalePlanFromOrderLines(
    [
      { menuId: "dish_1", qty: 1, prepError: true },
      { menuId: "dish_2", qty: 2 }
    ],
    { dish_1: "helado", dish_2: "agua" },
    [{ slug: "helado" }, { slug: "agua" }]
  );
  assert.deepEqual(plan.plan, [{ recipeSlug: "agua", batches: 2 }]);
  assert.equal(plan.skipped[0].reason, "prep_error");
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-prep-error-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  db.prepare(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES ('stk_pan', 'biz_t', 'pan', 'Pan', 'u', 10, 0),
            ('stk_agua', 'biz_t', 'agua', 'Agua', 'u', 10, 0)`
  ).run();
  db.prepare(
    `INSERT INTO tenant_recipes (id, business_id, slug, name, lines_json)
     VALUES ('rec_h', 'biz_t', 'helado', 'Helado', ?),
            ('rec_a', 'biz_t', 'agua', 'Agua', ?)`
  ).run(JSON.stringify([{ itemSlug: "pan", quantity: 2 }]), JSON.stringify([{ itemSlug: "agua", quantity: 1 }]));
  db.prepare(
    `INSERT INTO tenant_menu_items (id, business_id, name, active, meta_json)
     VALUES ('dish_1', 'biz_t', 'Helado', 1, ?),
            ('dish_2', 'biz_t', 'Agua', 1, ?)`
  ).run(JSON.stringify({ recipeSlug: "helado" }), JSON.stringify({ recipeSlug: "agua" }));
  const lines = [
    { menuId: "dish_1", name: "Helado", qty: 1, unitPrice: 5 },
    { menuId: "dish_2", name: "Agua", qty: 1, unitPrice: 2 }
  ];
  db.prepare(`INSERT INTO tenant_records (id, business_id, entity, payload) VALUES ('ord_k', 'biz_t', 'restaurant_order', ?)`).run(
    JSON.stringify({ status: "cocina", lines, subtotal: 7, tax: 0, total: 7 })
  );
  db.prepare(`INSERT INTO tenant_records (id, business_id, entity, payload) VALUES ('ord_new', 'biz_t', 'restaurant_order', ?)`).run(
    JSON.stringify({ status: "nueva", lines, subtotal: 7, tax: 0, total: 7 })
  );
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("a kitchen prep error drops the line from the bill, wastes the recipe once, and the sale skips it", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisOrdersPatch } = await import("../src/modules/hospitality/OrderService.js");
    const { dakinisApplySaleDeductForOrder } = await import("../src/modules/hospitality/InventoryService.js");
    const first = await dakinisOrdersPatch("biz_t", "ord_k", { prepErrorLine: 0 });
    assert.equal(first.error, undefined);
    assert.equal(first.order.total, 2);
    assert.equal(first.order.lines[0].prepError, true);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 8);
    assert.equal(
      db.prepare(`SELECT COUNT(*) AS n FROM tenant_stock_movements WHERE reason = 'merma'`).get().n,
      1
    );

    const again = await dakinisOrdersPatch("biz_t", "ord_k", { prepErrorLine: 0 });
    assert.equal(again.skipped, true);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 8);

    const tooSoon = await dakinisOrdersPatch("biz_t", "ord_new", { prepErrorLine: 0 });
    assert.equal(tooSoon.error.code, "PREP_NOT_STARTED");

    db.prepare(`UPDATE tenant_records SET payload = ? WHERE id = 'ord_k'`).run(
      JSON.stringify({ ...first.order, status: "entregada" })
    );
    const paid = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_k" });
    assert.equal(paid.ok, true);
    assert.deepEqual(paid.applied, [{ slug: "agua", qty: 1 }]);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 8);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_agua'`).get().quantity, 9);
  });
});
