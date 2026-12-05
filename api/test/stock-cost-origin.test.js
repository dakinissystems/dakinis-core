import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { dakinisParseCostChangeReference } from "@dakinis/shared/catalog/restaurant-kitchen.js";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-cost-origin-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan, config_json)
     VALUES ('biz_t', 't', 'Test', 'restaurante', 'starter', ?)`
  ).run(JSON.stringify({ note: "keep" }));
  db.prepare(
    `INSERT INTO tenant_stock_items (id, business_id, slug, name, unit, quantity, min_quantity)
     VALUES ('stk_pan', 'biz_t', 'pan', 'Pan', 'u', 0, 0)`
  ).run();
  dakinisSetSqliteDb(db);
  try {
    await fn(db);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("a first manual cost is an opening and a later one is a correction", async () => {
  await dakinisWithTempDb(async (db) => {
    const { dakinisApplyStockUnitCost, dakinisLoadInventoryIntegrity } = await import("../src/api/tenant-restaurant.js");
    const first = await dakinisApplyStockUnitCost("biz_t", {
      slug: "pan",
      unitCost: 1.5,
      actorEmail: "ana@example.com"
    });
    assert.equal(first.source, "opening_balance");
    assert.equal(db.prepare(`SELECT quantity FROM tenant_stock_items WHERE id = 'stk_pan'`).get().quantity, 0);
    const opening = db.prepare(`SELECT delta, reason, reference_id FROM tenant_stock_movements`).get();
    assert.equal(opening.delta, 0);
    assert.equal(opening.reason, "coste-inicial");
    assert.deepEqual(dakinisParseCostChangeReference(opening.reference_id), {
      source: "opening_balance",
      previous: null,
      next: 1.5,
      actor: "ana@example.com"
    });

    const same = await dakinisApplyStockUnitCost("biz_t", { slug: "pan", unitCost: 1.5 });
    assert.equal(same.unchanged, true);
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM tenant_stock_movements`).get().n, 1);

    const second = await dakinisApplyStockUnitCost("biz_t", { slug: "pan", unitCost: 2 });
    assert.equal(second.source, "manual");
    const correction = db
      .prepare(`SELECT reason, reference_id FROM tenant_stock_movements WHERE reason = 'coste-manual'`)
      .get();
    assert.equal(dakinisParseCostChangeReference(correction.reference_id).previous, 1.5);
    assert.equal(dakinisParseCostChangeReference(correction.reference_id).next, 2);
    assert.equal(
      JSON.parse(db.prepare(`SELECT config_json FROM business WHERE id = 'biz_t'`).get().config_json).note,
      "keep"
    );

    const cleared = await dakinisApplyStockUnitCost("biz_t", { slug: "pan", unitCost: null });
    assert.equal(cleared.source, "manual");
    assert.equal(cleared.unitCost, null);
    const last = db
      .prepare(`SELECT reference_id FROM tenant_stock_movements WHERE reason = 'coste-manual' ORDER BY rowid DESC`)
      .get();
    assert.equal(dakinisParseCostChangeReference(last.reference_id).next, null);

    const integrity = await dakinisLoadInventoryIntegrity(
      "biz_t",
      [{ id: "stk_pan", name: "Pan", slug: "pan", quantity: 0 }],
      [],
      {}
    );
    assert.equal(
      integrity.issues.some((issue) => issue.code === "stock_not_initialized"),
      true
    );
  });
});
