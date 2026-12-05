import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisCashDateKey, dakinisLocalDayKey } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("the cash day is the local calendar day, and a bad key is refused", () => {
  const justAfterMidnight = new Date(2026, 11, 6, 0, 30, 0);
  assert.equal(dakinisLocalDayKey(justAfterMidnight), "2026-12-06");
  assert.equal(dakinisCashDateKey("2026-12-06"), "2026-12-06");
  assert.equal(dakinisCashDateKey("2026-12-05T23:30:00.000Z"), "");
  if (justAfterMidnight.getTimezoneOffset() !== 0) {
    assert.notEqual(justAfterMidnight.toISOString().slice(0, 10), "2026-12-06");
  }
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-cash-day-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("a cash close is stored on the local day key the client sends", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisHandleRestaurantCashClosePost } = await import("../src/api/tenant-restaurant.js");
    const req = {
      dakinisBusiness: { id: "biz_t", slug: "t", type: "restaurante" },
      dakinisAuth: { method: "jwt", userId: "usr_1", email: "caja@example.com" },
      user: { id: "usr_1", role: "admin" }
    };
    const bad = await dakinisHandleRestaurantCashClosePost(
      req,
      JSON.stringify({ expectedCash: 10, countedCash: 10, dateKey: "2026-12-05T23:30:00.000Z" })
    );
    assert.equal(bad.status, 400);

    const saved = await dakinisHandleRestaurantCashClosePost(
      req,
      JSON.stringify({ expectedCash: 40, countedCash: 40, note: "", dateKey: "2026-12-06" })
    );
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data.close.dateKey, "2026-12-06");
    const row = db.prepare(`SELECT date_key, counted_cash FROM tenant_restaurant_cash_day`).get();
    assert.equal(row.date_key, "2026-12-06");
    assert.equal(row.counted_cash, 40);
  });
});
