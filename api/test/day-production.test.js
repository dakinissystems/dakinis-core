import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisDayProduction } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const now = new Date(2026, 11, 5, 21, 0, 0);
const today = new Date(2026, 11, 5, 13, 0, 0).toISOString();
const yesterday = new Date(2026, 11, 4, 23, 0, 0).toISOString();

test("day production sums today's yield and leaves an uncounted recipe open", () => {
  const day = dakinisDayProduction(
    [
      {
        createdAt: today,
        outputs: [
          { recipeSlug: "helado", recipeName: "Helado", totalOutput: 10, outputLabel: "u", actualOutput: 7, shortfall: 3 }
        ]
      },
      {
        createdAt: today,
        outputs: [
          { recipeSlug: "helado", recipeName: "Helado", totalOutput: 10, outputLabel: "u", actualOutput: 10, shortfall: 0 }
        ]
      },
      {
        createdAt: today,
        outputs: [{ recipeSlug: "pizza", recipeName: "Pizza", totalOutput: 4, outputLabel: "u" }]
      },
      {
        createdAt: yesterday,
        outputs: [
          { recipeSlug: "helado", recipeName: "Helado", totalOutput: 10, outputLabel: "u", actualOutput: 1, shortfall: 9 }
        ]
      }
    ],
    now
  );
  assert.equal(day.day, "2026-12-05");
  const helado = day.lines.find((line) => line.recipeSlug === "helado");
  assert.equal(helado.planned, 20);
  assert.equal(helado.actual, 17);
  assert.equal(helado.shortfall, 3);
  const pizza = day.lines.find((line) => line.recipeSlug === "pizza");
  assert.equal(pizza.planned, 4);
  assert.equal(pizza.actual, null);
  assert.equal(pizza.shortfall, null);
  assert.equal(day.lines.some((line) => line.shortfall === 9), false);
});

test("day production with no batches is empty", () => {
  const day = dakinisDayProduction([], now);
  assert.deepEqual(day.lines, []);
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-day-prod-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  const insert = db.prepare(
    `INSERT INTO tenant_production_batches (id, business_id, label, plan_json, outputs_json, notes, created_at)
     VALUES (?, 'biz_t', 'Cocina', '[]', ?, '', ?)`
  );
  insert.run(
    "pb_today",
    JSON.stringify([
      { recipeSlug: "helado", recipeName: "Helado", totalOutput: 10, outputLabel: "u", actualOutput: 7, shortfall: 3 }
    ]),
    today
  );
  insert.run(
    "pb_old",
    JSON.stringify([
      { recipeSlug: "helado", recipeName: "Helado", totalOutput: 10, outputLabel: "u", actualOutput: 1, shortfall: 9 }
    ]),
    yesterday
  );
  dakinisSetSqliteDb(db);
  try {
    await fn();
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("the day-production read returns today's batch and yesterday's", async () => {
  await dakinisWithTempDb(async () => {
    const { dakinisHandleRestaurantDayProductionGet } = await import("../src/api/tenant-restaurant.js");
    const res = await dakinisHandleRestaurantDayProductionGet({
      dakinisBusiness: { id: "biz_t", slug: "t", type: "restaurante" }
    });
    const batches = res.body.data.batches;
    assert.equal(batches.length, 2);
    const day = dakinisDayProduction(batches, now);
    assert.equal(day.lines.length, 1);
    assert.equal(day.lines[0].actual, 7);
    assert.equal(day.lines[0].shortfall, 3);
  });
});
