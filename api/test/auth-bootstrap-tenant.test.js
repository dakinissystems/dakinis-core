import test from "node:test";
import assert from "node:assert/strict";
import {
  dakinisParseBootstrapTenantBody,
  dakinisValidateBootstrapTenantFields,
} from "../src/api/auth-bootstrap-tenant.js";

test("bootstrap body parse rejects invalid JSON", () => {
  assert.equal(dakinisParseBootstrapTenantBody("{").ok, false);
  assert.equal(dakinisParseBootstrapTenantBody("[]").ok, false);
  assert.equal(dakinisParseBootstrapTenantBody("").ok, true);
  assert.deepEqual(dakinisParseBootstrapTenantBody('{"name":"A"}').body, { name: "A" });
});

test("bootstrap fields require name and slug", () => {
  const missing = dakinisValidateBootstrapTenantFields({});
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "VALIDATION_ERROR");
});

test("bootstrap fields reject bad slug", () => {
  const bad = dakinisValidateBootstrapTenantFields({ name: "Demo", slug: "Bad Slug!" });
  assert.equal(bad.ok, false);
  assert.match(bad.message, /slug/i);
});

test("bootstrap fields default type to restaurante", () => {
  const ok = dakinisValidateBootstrapTenantFields({ name: "Helado Test", slug: "helado-test" });
  assert.equal(ok.ok, true);
  assert.equal(ok.type, "restaurante");
  assert.equal(ok.plan, "starter");
  assert.equal(ok.slug, "helado-test");
});

test("bootstrap fields reject platform type", () => {
  const bad = dakinisValidateBootstrapTenantFields({
    name: "Plat",
    slug: "plat-x",
    type: "platform",
  });
  assert.equal(bad.ok, false);
});
