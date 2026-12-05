import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import {
  dakinisDayCloseFigures,
  dakinisDayWindow,
  dakinisLocalDayBounds,
  dakinisOrdersInWindow
} from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const now = new Date(2026, 11, 5, 21, 0, 0);

test("a close window is one local day, and a full read still inside that day is incomplete", () => {
  const bounds = dakinisLocalDayBounds(now);
  const day = dakinisDayWindow(bounds.from, bounds.to);
  assert.equal(day.error, undefined);
  assert.equal(dakinisDayWindow("2026-01-01T00:00:00.000Z", "2026-03-01T00:00:00.000Z").error, "window");
  const open = dakinisOrdersInWindow([{ createdAt: bounds.from }], day.from, day.to, 2000, 2000);
  assert.equal(open.truncated, true);
  const older = dakinisOrdersInWindow(
    [{ createdAt: new Date(2026, 11, 4, 12, 0, 0).toISOString() }],
    day.from,
    day.to,
    2000,
    2000
  );
  assert.equal(older.truncated, false);
});

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-day-orders-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter')`
  ).run();
  const insert = db.prepare(
    `INSERT INTO tenant_records (id, business_id, entity, payload, created_at) VALUES (?, 'biz_t', 'restaurant_order', ?, ?)`
  );
  const today = new Date(2026, 11, 5, 13, 0, 0).toISOString();
  const yesterday = new Date(2026, 11, 4, 12, 0, 0).toISOString();
  const write = db.transaction(() => {
    for (let i = 0; i < 81; i += 1) {
      insert.run(
        `ord_${i}`,
        JSON.stringify({ status: "entregada", total: 1, paymentMethod: "efectivo", channel: "salon" }),
        today
      );
    }
    insert.run(
      "ord_old",
      JSON.stringify({ status: "entregada", total: 100, paymentMethod: "efectivo", channel: "salon" }),
      yesterday
    );
  });
  write();
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("the day close sees the 81st delivered order that the board list drops", async () => {
  await dakinisWithTempDb(async () => {
    const { dakinisOrdersList } = await import("../src/modules/hospitality/OrderService.js");
    const { dakinisHandleRestaurantDayOrdersGet } = await import("../src/modules/hospitality/http.js");
    const board = await dakinisOrdersList("biz_t");
    assert.equal(board.length, 80);
    assert.equal(dakinisDayCloseFigures(board, now).grandTotal, 80);

    const bounds = dakinisLocalDayBounds(now);
    const url = new URL(
      `http://local.test/api/tenant/restaurant/day-orders?from=${encodeURIComponent(bounds.from)}&to=${encodeURIComponent(bounds.to)}`
    );
    const req = {
      dakinisBusiness: { id: "biz_t", slug: "t", type: "restaurante" },
      user: { id: "usr_1", role: "admin" }
    };
    const res = await dakinisHandleRestaurantDayOrdersGet(req, url);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.truncated, false);
    assert.equal(res.body.data.orders.length, 81);
    assert.equal(dakinisDayCloseFigures(res.body.data.orders, now).grandTotal, 81);

    const wide = new URL(
      "http://local.test/api/tenant/restaurant/day-orders?from=2026-01-01T00:00:00.000Z&to=2026-03-01T00:00:00.000Z"
    );
    const rejected = await dakinisHandleRestaurantDayOrdersGet(req, wide);
    assert.equal(rejected.status, 400);
  });
});
