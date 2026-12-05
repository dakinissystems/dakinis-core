import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisProductionActuals } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("production actuals record the shortfall and refuse more than the plan", () => {
  const outputs = [{ recipeSlug: "helado", totalOutput: 10, outputLabel: "u" }];
  const less = dakinisProductionActuals(outputs, [{ recipeSlug: "helado", actualOutput: 7 }]);
  assert.equal(less.outputs[0].shortfall, 3);
  assert.equal(dakinisProductionActuals(outputs, null).outputs[0].actualOutput, undefined);
  assert.equal(dakinisProductionActuals(outputs, [{ recipeSlug: "helado", actualOutput: 11 }]).error, "over");
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-yield-prod-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  db.prepare(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES ('stk_pan', 'biz_t', 'pan', 'Pan', 'u', 100, 0)`
  ).run();
  db.prepare(
    `INSERT INTO tenant_recipes (id, business_id, slug, name, output_quantity, output_label, lines_json)
     VALUES ('rec_h', 'biz_t', 'helado', 'Helado', 10, 'u', ?)`
  ).run(JSON.stringify([{ itemSlug: "pan", quantity: 2 }]));
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("a short production keeps the ingredient deduction and stores how many came out", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisHandleRestaurantProductionPost } = await import("../src/api/tenant-restaurant.js");
    const req = {
      dakinisBusiness: { id: "biz_t", slug: "t", type: "restaurante" },
      dakinisAuth: { method: "jwt", role: "admin" },
      user: { id: "usr_1", role: "admin" }
    };
    const plan = [{ recipeSlug: "helado", batches: 1 }];
    const over = await dakinisHandleRestaurantProductionPost(
      req,
      JSON.stringify({ plan, actuals: [{ recipeSlug: "helado", actualOutput: 11 }] })
    );
    assert.equal(over.status, 409);
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM tenant_production_batches`).get().n, 0);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 100);

    const short = await dakinisHandleRestaurantProductionPost(
      req,
      JSON.stringify({ plan, actuals: [{ recipeSlug: "helado", actualOutput: 7 }] })
    );
    assert.equal(short.status, 200);
    const row = db.prepare(`SELECT outputs_json FROM tenant_production_batches`).get();
    const outputs = JSON.parse(row.outputs_json);
    assert.equal(outputs[0].actualOutput, 7);
    assert.equal(outputs[0].shortfall, 3);
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 98);
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM tenant_stock_movements WHERE reason = 'merma'`).get().n, 0);
  });
});
