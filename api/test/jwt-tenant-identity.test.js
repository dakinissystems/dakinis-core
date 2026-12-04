import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dakinisExtractCoreJwtTenantIdentity } from "../src/middleware/auth.js";

describe("dakinisExtractCoreJwtTenantIdentity", () => {
  it("reads tenant / tenantId / bid", () => {
    assert.equal(dakinisExtractCoreJwtTenantIdentity({ tenant: "biz_a" }).tenantId, "biz_a");
    assert.equal(dakinisExtractCoreJwtTenantIdentity({ tenantId: "biz_b" }).tenantId, "biz_b");
    assert.equal(dakinisExtractCoreJwtTenantIdentity({ bid: "biz_c" }).tenantId, "biz_c");
  });

  it("reads legacy businessId claim (prod tokens)", () => {
    const id = dakinisExtractCoreJwtTenantIdentity({
      sub: "usr_1",
      businessId: "biz_9daa6b9b9b304b7f",
      role: "admin",
      email: "a@example.com"
    });
    assert.equal(id.tenantId, "biz_9daa6b9b9b304b7f");
    assert.equal(id.userId, "usr_1");
    assert.equal(id.role, "admin");
  });
});
