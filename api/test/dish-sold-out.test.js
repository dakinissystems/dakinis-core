import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import {
  dakinisMenuPatchIsSoldOutOnly,
  dakinisSoldOutLineNames
} from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("sold out blocks a new line and a sold-out patch is not a price edit", () => {
  assert.deepEqual(dakinisSoldOutLineNames([{ menuId: "dish_1", name: "Helado", qty: 1 }], ["dish_1"]), ["Helado"]);
  assert.deepEqual(dakinisSoldOutLineNames([{ menuId: "dish_2", qty: 1 }], ["dish_1"]), []);
  assert.equal(dakinisMenuPatchIsSoldOutOnly({ items: [{ id: "dish_1", soldOut: true }] }), true);
  assert.equal(dakinisMenuPatchIsSoldOutOnly({ items: [{ id: "dish_1", soldOut: true, priceEur: 3 }] }), false);
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-sold-out-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan, config_json) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter', '{}')`
  ).run();
  db.prepare(
    `INSERT INTO tenant_menu_items (id, business_id, name, name_es, active, meta_json)
     VALUES ('dish_1', 'biz_t', 'Helado', 'Helado', 1, ?)`
  ).run(JSON.stringify({ recipeSlug: "helado-vainilla" }));
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("a sold-out dish stays on the menu, keeps its recipe, and cannot be ordered until it is back", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisMenuPatch, dakinisMenuListItems } = await import("../src/modules/hospitality/MenuService.js");
    const { dakinisOrdersCreate } = await import("../src/modules/hospitality/OrderService.js");
    const marked = await dakinisMenuPatch("biz_t", { items: [{ id: "dish_1", soldOut: true }] });
    assert.equal(marked.menu[0].soldOut, true);
    assert.equal(marked.menu[0].recipeSlug, "helado-vainilla");
    const meta = JSON.parse(db.prepare(`SELECT meta_json FROM tenant_menu_items WHERE id = 'dish_1'`).get().meta_json);
    assert.equal(meta.soldOut, true);
    assert.equal(meta.recipeSlug, "helado-vainilla");

    const refused = await dakinisOrdersCreate("biz_t", {
      lines: [{ menuId: "dish_1", name: "Helado", qty: 1, unitPrice: 3 }]
    });
    assert.equal(refused.error.code, "DISH_SOLD_OUT");
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM tenant_records WHERE entity = 'restaurant_order'`).get().n, 0);

    await dakinisMenuPatch("biz_t", { items: [{ id: "dish_1", soldOut: false }] });
    const listed = await dakinisMenuListItems("biz_t");
    assert.equal(listed[0].soldOut, undefined);
    assert.equal(listed[0].recipeSlug, "helado-vainilla");
    const created = await dakinisOrdersCreate("biz_t", {
      lines: [{ menuId: "dish_1", name: "Helado", qty: 1, unitPrice: 3 }]
    });
    assert.equal(created.error, undefined);
    assert.equal(created.order.lines[0].menuId, "dish_1");
  });
});
