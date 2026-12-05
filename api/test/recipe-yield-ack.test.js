import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisInventoryIntegrity, dakinisRecipeYieldLink } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("a batch recipe needs an explicit acknowledgement and a single portion does not", () => {
  assert.equal(dakinisRecipeYieldLink({ outputQuantity: 1 }, false).ok, true);
  assert.equal(dakinisRecipeYieldLink({ outputQuantity: 36 }, false).error, "yield");
  assert.equal(dakinisRecipeYieldLink({ outputQuantity: 36 }, true).acknowledged, true);
  const report = dakinisInventoryIntegrity({
    menuItems: [
      { id: "dish_1", name: "Docena", recipeSlug: "empanadas", yieldAck: true },
      { id: "dish_2", name: "Una", recipeSlug: "empanadas" }
    ],
    recipes: [{ slug: "empanadas", name: "Empanadas", outputQuantity: 36, lines: [] }],
    stockItems: [],
    unitCostBySlug: {}
  });
  assert.equal(report.issues.filter((issue) => issue.code === "yield_check").length, 1);
  assert.equal(report.issues.find((issue) => issue.code === "yield_check").menuId, "dish_2");
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-yield-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  db.prepare(
    `INSERT INTO tenant_recipes (id, business_id, slug, name, output_quantity, lines_json)
     VALUES ('rec_lot', 'biz_t', 'empanadas', 'Empanadas', 36, '[]'),
            ('rec_one', 'biz_t', 'helado', 'Helado', 1, '[]')`
  ).run();
  db.prepare(
    `INSERT INTO tenant_menu_items (id, business_id, name, active, meta_json)
     VALUES ('dish_1', 'biz_t', 'Docena', 1, '{}'),
            ('dish_2', 'biz_t', 'Copa', 1, '{}')`
  ).run();
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("linking a batch recipe is refused until the dish is confirmed as the whole batch", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisMenuPatch } = await import("../src/modules/hospitality/MenuService.js");
    const blocked = await dakinisMenuPatch("biz_t", { items: [{ id: "dish_1", recipeSlug: "empanadas" }] });
    assert.equal(blocked.error.code, "RECIPE_YIELD");
    assert.equal(JSON.parse(db.prepare(`SELECT meta_json FROM tenant_menu_items WHERE id = 'dish_1'`).get().meta_json).recipeSlug, undefined);

    const portion = await dakinisMenuPatch("biz_t", { items: [{ id: "dish_2", recipeSlug: "helado" }] });
    assert.equal(portion.error, undefined);
    assert.equal(portion.menu.find((item) => item.id === "dish_2").recipeSlug, "helado");

    const acked = await dakinisMenuPatch("biz_t", {
      items: [{ id: "dish_1", recipeSlug: "empanadas", yieldAck: true }]
    });
    assert.equal(acked.error, undefined);
    const meta = JSON.parse(db.prepare(`SELECT meta_json FROM tenant_menu_items WHERE id = 'dish_1'`).get().meta_json);
    assert.equal(meta.recipeSlug, "empanadas");
    assert.equal(meta.yieldAck, true);

    const soldOut = await dakinisMenuPatch("biz_t", { items: [{ id: "dish_1", soldOut: true }] });
    assert.equal(soldOut.error, undefined);
    assert.equal(JSON.parse(db.prepare(`SELECT meta_json FROM tenant_menu_items WHERE id = 'dish_1'`).get().meta_json).recipeSlug, "empanadas");
  });
});
