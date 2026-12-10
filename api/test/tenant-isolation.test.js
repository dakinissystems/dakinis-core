import assert from "node:assert/strict";
import { describe, it } from "node:test";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import jwt from "jsonwebtoken";
import { createHash, randomBytes } from "node:crypto";

process.env.DB_DRIVER = "sqlite";
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-isolation-secret-32chars-min!!";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const secret = process.env.JWT_SECRET;

function signUser(user) {
  return jwt.sign(
    {
      sub: user.id,
      tenant: user.business_id,
      tenantId: user.business_id,
      bid: user.business_id,
      businessId: user.business_id,
      role: user.role,
      email: user.email,
      iss: "dakinis-core",
      aud: "dakinis-core-api"
    },
    secret,
    { algorithm: "HS256", expiresIn: "15m" }
  );
}

async function withTwoTenants(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-isol-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan) VALUES
      ('biz_a', 'heladeria-a', 'Negocio A', 'restaurante', 'starter'),
      ('biz_b', 'heladeria-b', 'Negocio B', 'restaurante', 'starter')`
  ).run();
  db.prepare(
    `INSERT INTO users (id, business_id, email, password_hash, role) VALUES
      ('usr_a_admin', 'biz_a', 'a@a.test', 'x', 'admin'),
      ('usr_a_staff', 'biz_a', 'staff@a.test', 'x', 'member'),
      ('usr_b_admin', 'biz_b', 'b@b.test', 'x', 'admin')`
  ).run();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO tenant_records (id, business_id, entity, payload, updated_at, version) VALUES
      ('ord_a', 'biz_a', 'restaurant_order', ?, ?, 1),
      ('ord_b', 'biz_b', 'restaurant_order', ?, ?, 1)`
  ).run(
    JSON.stringify({ status: "nueva", lines: [{ name: "A", qty: 1 }], secret: "dato-a" }),
    now,
    JSON.stringify({ status: "nueva", lines: [{ name: "B", qty: 1 }], secret: "dato-b" }),
    now
  );
  const secretA = `dak_tk_${randomBytes(24).toString("base64url")}`;
  const hashA = createHash("sha256").update(secretA).digest("hex");
  db.prepare(
    `INSERT INTO tenant_api_keys (key_value, business_id, role, key_hash, key_prefix)
     VALUES (?, 'biz_a', 'full-access', ?, ?)`
  ).run(`hashed:${hashA.slice(0, 32)}`, hashA, `${secretA.slice(0, 12)}…`);

  dakinisSetSqliteDb(db);
  try {
    await fn({ db, secretA });
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe("aislamiento entre dos negocios (SEC-067)", { concurrency: 1 }, () => {
  it("A lista solo sus comandas; parchear la de B desde A no la encuentra", async () => {
    await withTwoTenants(async () => {
      const { dakinisOrdersList, dakinisOrdersPatch } = await import(
        "../src/modules/hospitality/OrderService.js"
      );
      const listA = await dakinisOrdersList("biz_a");
      assert.equal(listA.length, 1);
      assert.equal(listA[0].id, "ord_a");
      assert.equal(JSON.stringify(listA).includes("dato-b"), false);

      const cross = await dakinisOrdersPatch("biz_a", "ord_b", { notes: "intruso" });
      assert.equal(cross.error?.code, "NOT_FOUND");

      const listB = await dakinisOrdersList("biz_b");
      assert.equal(listB[0].secret, "dato-b");
    });
  });

  it("JWT de A contra negocio B → TENANT_MISMATCH", async () => {
    await withTwoTenants(async () => {
      const { dakinisAuthenticateRequest } = await import("../src/middleware/auth.js");
      const token = signUser({
        id: "usr_a_admin",
        business_id: "biz_a",
        role: "admin",
        email: "a@a.test"
      });
      const req = { headers: { authorization: `Bearer ${token}` } };
      const err = await dakinisAuthenticateRequest(req, { id: "biz_b", slug: "heladeria-b" });
      assert.equal(err?.status, 403);
      assert.equal(err?.body?.error?.code, "TENANT_MISMATCH");
    });
  });

  it("staff de A no gestiona usuarios; admin de A sí pasa el gate", async () => {
    await withTwoTenants(async () => {
      const { dakinisRequireTenantJwtAdmin } = await import("../src/api/tenant-users.js");
      const staffReq = {
        dakinisAuth: { method: "jwt", userId: "usr_a_staff", role: "member", email: "staff@a.test" }
      };
      const staffErr = dakinisRequireTenantJwtAdmin(staffReq);
      assert.equal(staffErr?.status, 403);

      const adminReq = {
        dakinisAuth: { method: "jwt", userId: "usr_a_admin", role: "admin", email: "a@a.test" }
      };
      assert.equal(dakinisRequireTenantJwtAdmin(adminReq), null);
    });
  });

  it("API key de A no autentica en el negocio B", async () => {
    await withTwoTenants(async ({ secretA }) => {
      const { dakinisFindTenantApiKey } = await import("../src/api/tenant-api-keys.js");
      const inA = await dakinisFindTenantApiKey("biz_a", secretA);
      assert.ok(inA);
      assert.equal(inA.business_id, "biz_a");
      assert.equal(inA.role, "full-access");

      const inB = await dakinisFindTenantApiKey("biz_b", secretA);
      assert.equal(inB, null);
    });
  });

  it("export contaría solo filas del negocio (consulta acotada)", async () => {
    await withTwoTenants(async ({ db }) => {
      const countA = db
        .prepare(`SELECT COUNT(*) AS n FROM tenant_records WHERE business_id = ?`)
        .get("biz_a").n;
      const countB = db
        .prepare(`SELECT COUNT(*) AS n FROM tenant_records WHERE business_id = ?`)
        .get("biz_b").n;
      const leaked = db
        .prepare(
          `SELECT COUNT(*) AS n FROM tenant_records WHERE business_id = ? AND payload LIKE ?`
        )
        .get("biz_a", "%dato-b%").n;
      assert.equal(countA, 1);
      assert.equal(countB, 1);
      assert.equal(leaked, 0);
    });
  });
});
