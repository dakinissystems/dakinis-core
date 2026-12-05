import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisSaleCostGaps, dakinisSaleCostSnapshot } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const recipes = [
  {
    slug: "choripan-unidad",
    lines: [
      { itemSlug: "pan", quantity: 1 },
      { itemSlug: "chorizo", quantity: 1 }
    ]
  }
];

test("sale snapshot copies cost and per-batch recipe lines", () => {
  const shot = dakinisSaleCostSnapshot({
    at: "2026-12-05T18:00:00.000Z",
    plan: [{ recipeSlug: "choripan-unidad", batches: 2 }],
    recipes,
    unitCostBySlug: { pan: 0.4, chorizo: 1.25 },
    priceEur: 10
  });
  assert.equal(shot.foodCostEur, 3.3);
  assert.equal(shot.priceEur, 10);
  assert.equal(shot.marginEur, 6.7);
  assert.deepEqual(shot.missing, []);
  assert.deepEqual(shot.lines, [
    { slug: "pan", quantity: 2, unitCost: 0.4, cost: 0.8 },
    { slug: "chorizo", quantity: 2, unitCost: 1.25, cost: 2.5 }
  ]);
  assert.deepEqual(shot.recipes, [
    {
      slug: "choripan-unidad",
      batches: 2,
      lines: [
        { itemSlug: "pan", quantity: 1 },
        { itemSlug: "chorizo", quantity: 1 }
      ]
    }
  ]);
});

test("a missing ingredient or an unmapped line leaves the margin open", () => {
  const missing = dakinisSaleCostSnapshot({
    at: "2026-12-05T18:00:00.000Z",
    plan: [{ recipeSlug: "choripan-unidad", batches: 1 }],
    recipes,
    unitCostBySlug: { pan: 0 },
    priceEur: 8
  });
  assert.equal(missing.foodCostEur, null);
  assert.equal(missing.marginEur, null);
  assert.deepEqual(missing.missing, ["chorizo"]);
  assert.equal(missing.lines[0].unitCost, 0);
  assert.equal(missing.lines[0].cost, 0);

  const partial = dakinisSaleCostSnapshot({
    at: "2026-12-05T18:00:00.000Z",
    plan: [{ recipeSlug: "choripan-unidad", batches: 1 }],
    recipes,
    unitCostBySlug: { pan: 0.4, chorizo: 1.25 },
    priceEur: 8,
    complete: false
  });
  assert.equal(partial.foodCostEur, 1.65);
  assert.equal(partial.marginEur, null);
});

test("a mixed order records each gap and does not close the margin", () => {
  const open = dakinisSaleCostSnapshot({
    at: "2026-12-05T18:00:00.000Z",
    plan: [{ recipeSlug: "choripan-unidad", batches: 1 }],
    recipes,
    unitCostBySlug: { pan: 0.4, chorizo: 1.25 },
    priceEur: 14,
    gaps: dakinisSaleCostGaps({
      unresolved: [{ menuId: "dish_agua", qty: 1 }],
      skipped: [
        { menuId: "dish_extra", qty: 1, reason: "unknown_recipe:gone" },
        { menuId: "dish_burnt", qty: 1, reason: "prep_error" }
      ]
    })
  });
  assert.equal(open.foodCostEur, 1.65);
  assert.equal(open.marginEur, null);
  assert.deepEqual(open.gaps, [
    { reason: "unmapped", menuId: "dish_agua", qty: 1 },
    { reason: "unknown_recipe", menuId: "dish_extra", qty: 1, recipeSlug: "gone" }
  ]);

  const missing = dakinisSaleCostSnapshot({
    at: "2026-12-05T18:00:00.000Z",
    plan: [{ recipeSlug: "choripan-unidad", batches: 1 }],
    recipes,
    unitCostBySlug: { pan: 0.4 },
    priceEur: 14,
    gaps: open.gaps
  });
  assert.equal(missing.foodCostEur, null);
  assert.equal(missing.marginEur, null);
  assert.deepEqual(missing.missing, ["chorizo"]);
  assert.equal(missing.lines.find((line) => line.slug === "pan").cost, 0.4);
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-sale-cost-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan, config_json)
     VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter', ?)`
  ).run(JSON.stringify({ stockUnitCosts: { pan: 0.4, chorizo: 1.25 } }));
  db.prepare(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES ('stk_pan', 'biz_t', 'pan', 'Pan', 'u', 99, 0),
            ('stk_cho', 'biz_t', 'chorizo', 'Chorizo', 'u', 99, 0)`
  ).run();
  db.prepare(
    `INSERT INTO tenant_recipes (id, business_id, slug, name, lines_json)
     VALUES ('rec_1', 'biz_t', 'choripan-unidad', 'Choripán', ?)`
  ).run(JSON.stringify(recipes[0].lines));
  db.prepare(
    `INSERT INTO tenant_menu_items (id, business_id, name, meta_json)
     VALUES ('dish_1', 'biz_t', 'Choripán', ?)`
  ).run(JSON.stringify({ recipeSlug: "choripan-unidad" }));
  db.prepare(
    `INSERT INTO tenant_records (id, business_id, entity, payload)
     VALUES ('ord_1', 'biz_t', 'restaurant_order', ?)`
  ).run(
    JSON.stringify({
      status: "entregada",
      total: 10,
      lines: [{ menuId: "dish_1", name: "Choripán", qty: 2, unitPrice: 5 }]
    })
  );
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function dakinisOrderSnapshot(db) {
  return JSON.parse(db.prepare(`SELECT payload FROM tenant_records WHERE id = 'ord_1'`).get().payload).costSnapshot;
}

test("the first deduct stores the snapshot and a later cost change does not rewrite it", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisApplySaleDeductForOrder, dakinisApplySaleRestoreForOrder } = await import(
      "../src/modules/hospitality/InventoryService.js"
    );
    const first = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_1" });
    assert.equal(first.ok, true);
    assert.equal(first.costSnapshot.marginEur, 6.7);
    const stored = dakinisOrderSnapshot(db);
    assert.equal(stored.foodCostEur, 3.3);
    assert.equal(stored.marginEur, 6.7);
    assert.equal(stored.recipes[0].lines[0].quantity, 1);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 97);

    db.prepare(`UPDATE business SET config_json = ? WHERE id = 'biz_t'`).run(
      JSON.stringify({ stockUnitCosts: { pan: 9, chorizo: 9 } })
    );
    const again = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_1" });
    assert.equal(again.reason, "already_applied");
    assert.equal(dakinisOrderSnapshot(db).marginEur, 6.7);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 97);

    await dakinisApplySaleRestoreForOrder({ businessId: "biz_t", orderId: "ord_1", from: "nueva" });
    assert.equal(dakinisOrderSnapshot(db).marginEur, 6.7);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 99);
  });
});

test("an unmapped line keeps the known food cost and leaves the stored margin open", async () => {
  await dakinisWithTempDb(async (db) => {
    const payload = JSON.parse(db.prepare(`SELECT payload FROM tenant_records WHERE id = 'ord_1'`).get().payload);
    payload.lines.push({ menuId: "dish_agua", name: "Agua", qty: 1, unitPrice: 2 });
    payload.total = 12;
    db.prepare(`UPDATE tenant_records SET payload = ? WHERE id = 'ord_1'`).run(JSON.stringify(payload));
    const { dakinisApplySaleDeductForOrder } = await import("../src/modules/hospitality/InventoryService.js");
    const first = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_1" });
    assert.equal(first.ok, true);
    assert.equal(first.costSnapshot.foodCostEur, 3.3);
    assert.equal(first.costSnapshot.marginEur, null);
    assert.deepEqual(first.costSnapshot.gaps, [{ reason: "unmapped", menuId: "dish_agua", qty: 1 }]);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 97);
    assert.equal(dakinisOrderSnapshot(db).marginEur, null);
  });
});

test("a retry finishes the ingredient that was not deducted", async () => {
  await dakinisWithTempDb(async (db) => {
    db.prepare(`UPDATE tenant_stock_items SET quantity = 97 WHERE id = 'stk_pan'`).run();
    db.prepare(
      `INSERT INTO tenant_stock_movements (id, business_id, stock_item_id, delta, reason, reference_id)
       VALUES ('sm_old', 'biz_t', 'stk_pan', -2, 'venta', 'SaleDeduct:ord_1')`
    ).run();
    const { dakinisApplySaleDeductForOrder } = await import("../src/modules/hospitality/InventoryService.js");
    const retry = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_1" });
    assert.equal(retry.ok, true);
    assert.deepEqual(retry.applied, [{ slug: "chorizo", qty: 2 }]);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 97);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_cho'`).get().quantity, 97);
    const again = await dakinisApplySaleDeductForOrder({ businessId: "biz_t", orderId: "ord_1" });
    assert.equal(again.reason, "already_applied");
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_cho'`).get().quantity, 97);
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM tenant_stock_movements WHERE stock_item_id = 'stk_pan'`).get().n, 1);
    assert.equal(dakinisOrderSnapshot(db).marginEur, 6.7);
  });
});
