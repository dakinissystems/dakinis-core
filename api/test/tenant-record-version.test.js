import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Database from "better-sqlite3";
import { dakinisSetSqliteDb } from "../src/db/query.js";
import { dakinisWriteTenantRecordVersioned } from "../src/lib/tenant-record-write.js";

describe("versionado de tenant_records", { concurrency: 1 }, () => {
  it("dos ediciones con la misma versión: la segunda recibe VERSION_CONFLICT", async () => {
    const db = new Database(":memory:");
    db.exec(`
      CREATE TABLE tenant_records (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL,
        entity TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        version INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE tenant_record_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        record_id TEXT NOT NULL,
        business_id TEXT NOT NULL,
        entity TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        previous_version INTEGER,
        new_version INTEGER,
        previous_payload TEXT,
        new_payload TEXT,
        request_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO tenant_records (id, business_id, entity, payload, version)
      VALUES ('ord_1', 'biz_1', 'restaurant_order', '{"status":"nueva","lines":[]}', 1);
    `);
    dakinisSetSqliteDb(db);
    process.env.DB_DRIVER = "sqlite";

    const first = await dakinisWriteTenantRecordVersioned({
      businessId: "biz_1",
      entity: "restaurant_order",
      recordId: "ord_1",
      previousVersion: 1,
      previousPayload: { status: "nueva", lines: [] },
      nextPayload: { status: "nueva", lines: [{ name: "A", qty: 1 }] },
      actorId: "usr_a",
      action: "order.edit"
    });
    assert.equal(first.ok, true);
    assert.equal(first.version, 2);

    const second = await dakinisWriteTenantRecordVersioned({
      businessId: "biz_1",
      entity: "restaurant_order",
      recordId: "ord_1",
      previousVersion: 1,
      previousPayload: { status: "nueva", lines: [] },
      nextPayload: { status: "nueva", lines: [{ name: "B", qty: 2 }] },
      actorId: "usr_b",
      action: "order.edit"
    });
    assert.equal(second.error?.code, "VERSION_CONFLICT");

    const row = db.prepare("SELECT version, payload FROM tenant_records WHERE id = ?").get("ord_1");
    assert.equal(row.version, 2);
    assert.equal(JSON.parse(row.payload).lines[0].name, "A");

    const audits = db.prepare("SELECT * FROM tenant_record_audit").all();
    assert.equal(audits.length, 1);
    assert.equal(audits[0].actor_id, "usr_a");
    assert.equal(audits[0].previous_version, 1);
    assert.equal(audits[0].new_version, 2);

    db.close();
  });

  it("si falla el INSERT de auditoría, la edición hace rollback (HOSP-066-ACCEPT)", async () => {
    const db = new Database(":memory:");
    db.exec(`
      CREATE TABLE tenant_records (
        id TEXT PRIMARY KEY,
        business_id TEXT NOT NULL,
        entity TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        version INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE tenant_record_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        record_id TEXT NOT NULL,
        business_id TEXT NOT NULL,
        entity TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        previous_version INTEGER,
        new_version INTEGER,
        previous_payload TEXT,
        new_payload TEXT,
        request_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TRIGGER tenant_record_audit_block_insert
        BEFORE INSERT ON tenant_record_audit
      BEGIN
        SELECT RAISE(ABORT, 'audit blocked');
      END;
      INSERT INTO tenant_records (id, business_id, entity, payload, version)
      VALUES ('ord_2', 'biz_1', 'restaurant_order', '{"status":"nueva"}', 1);
    `);
    dakinisSetSqliteDb(db);
    process.env.DB_DRIVER = "sqlite";

    const failed = await dakinisWriteTenantRecordVersioned({
      businessId: "biz_1",
      entity: "restaurant_order",
      recordId: "ord_2",
      previousVersion: 1,
      previousPayload: { status: "nueva" },
      nextPayload: { status: "cocina" },
      actorId: "usr_a",
      action: "order.edit"
    });
    assert.equal(failed.ok, undefined);
    assert.equal(failed.error?.code, "WRITE_FAILED");

    const row = db.prepare("SELECT version, payload FROM tenant_records WHERE id = ?").get("ord_2");
    assert.equal(row.version, 1);
    assert.equal(JSON.parse(row.payload).status, "nueva");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tenant_record_audit").get().n, 0);

    db.close();
  });
});
