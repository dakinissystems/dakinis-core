import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

process.env.DB_DRIVER = "sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function dakinisWithTempDb(fn) {
  const { dakinisSetSqliteDb } = await import("../src/db/query.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dakinis-setup-"));
  const db = new Database(path.join(dir, "test.db"));
  db.exec(fs.readFileSync(path.join(__dirname, "../src/db/schema.sql"), "utf8"));
  db.prepare(
    `INSERT INTO business (id, slug, name, type, plan, config_json)
     VALUES ('biz_h', 'helado', 'Cop', 'heladeria', 'free', '{}'),
            ('biz_c', 'clinica', 'Clin', 'clinica', 'starter', '{}')`
  ).run();
  db.prepare(
    `INSERT INTO tenant_menu_items (id, business_id, name, active, meta_json)
     VALUES ('dish_1', 'biz_h', 'Helado', 1, '{}')`
  ).run();
  dakinisSetSqliteDb(db);
  try {
    await fn();
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("hospitality onboarding asks for recipes and costs; another business type does not", async () => {
  await dakinisWithTempDb(async () => {
    const { dakinisBuildTenantOnboarding } = await import("../src/api/tenant-onboarding.js");
    const ice = await dakinisBuildTenantOnboarding("biz_h", {}, { type: "heladeria", slug: "helado" });
    const ids = ice.steps.map((step) => step.id);
    assert.ok(ids.includes("recetas"));
    assert.ok(ids.includes("costes"));
    assert.equal(ice.steps.find((step) => step.id === "recetas").done, false);
    assert.equal(ice.steps.find((step) => step.id === "recetas").detail, "1 plato sin receta");
    const clinic = await dakinisBuildTenantOnboarding("biz_c", {}, { type: "clinica", slug: "clinica" });
    assert.equal(clinic.steps.some((step) => step.id === "recetas"), false);
  });
});
