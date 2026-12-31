import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Condición 7 — acción admin sensible queda registrada (sin mock.module; CI usa node --test). */

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("cash-close path calls dakinisAuditLog with restaurant.cash_close", () => {
  const src = fs.readFileSync(path.join(root, "src/api/tenant-restaurant.js"), "utf8");
  assert.match(src, /dakinisAuditLog\(\{[\s\S]*action:\s*"restaurant\.cash_close"/);
  assert.match(src, /resourceType:\s*"cash_close"/);
  assert.match(src, /tenantId:\s*req\.dakinisBusiness\.id/);
  assert.match(src, /userId:\s*actorUserId/);
});

test("audit-log persists to tenant_audit_logs on postgres", () => {
  const src = fs.readFileSync(path.join(root, "src/lib/audit-log.js"), "utf8");
  assert.match(src, /INSERT INTO tenant_audit_logs/);
  assert.match(src, /dakinisGetDbDriver\(\) !== "postgres"/);
  assert.match(src, /toDakinisAuditEvent/);
  assert.match(src, /dakinisEvent/);
  assert.match(src, /entry\.action/);
});

test("toDakinisAuditEvent maps ADR-018 fields", async () => {
  const { toDakinisAuditEvent } = await import("../src/lib/audit-log.js");
  const ev = toDakinisAuditEvent({
    action: "tenant.user_create",
    tenantId: "biz_1",
    userId: "usr_1",
    resourceType: "user",
    resourceId: "usr_2",
    requestId: "req_abc",
    result: "success"
  });
  assert.equal(ev.actorId, "usr_1");
  assert.equal(ev.businessId, "biz_1");
  assert.equal(ev.action, "tenant.user_create");
  assert.equal(ev.resourceType, "user");
  assert.equal(ev.resourceId, "usr_2");
  assert.equal(ev.requestId, "req_abc");
  assert.equal(ev.result, "success");
  assert.match(ev.createdAt, /^\d{4}-\d{2}-\d{2}T/);
});

test("tenant users audit role change and create", () => {
  const src = fs.readFileSync(path.join(root, "src/api/tenant-users.js"), "utf8");
  assert.match(src, /action:\s*"tenant\.user_create"/);
  assert.match(src, /action:\s*roleChanged \? "tenant\.user_role_change" : "tenant\.user_update"/);
});

test("stock adjust paths call inventory.stock_adjust audit", () => {
  const src = fs.readFileSync(path.join(root, "src/api/tenant-restaurant.js"), "utf8");
  const reasons = fs.readFileSync(
    path.join(root, "../shared/catalog/restaurant-kitchen.js"),
    "utf8"
  );
  assert.match(src, /action:\s*"inventory\.stock_adjust"/);
  assert.match(src, /dakinisStockMoveReason/);
  assert.match(reasons, /salida-manual/);
  assert.match(reasons, /"merma"/);
  assert.match(src, /salida-escaneo/);
});
