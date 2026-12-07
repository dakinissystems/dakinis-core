import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dakinisBusinessIsWiped } from "../src/api/tenant-lifecycle.js";
import { dakinisIsTenantLifecyclePath } from "../src/modules/tenant-lifecycle/routes.js";

describe("tenant lifecycle helpers", () => {
  it("detects wiped business from config_json", () => {
    assert.equal(dakinisBusinessIsWiped(null), false);
    assert.equal(dakinisBusinessIsWiped({ config_json: "{}" }), false);
    assert.equal(
      dakinisBusinessIsWiped({
        config_json: JSON.stringify({
          lifecycle: { wipedAt: "2026-12-08T00:00:00.000Z", status: "wiped" },
        }),
      }),
      true
    );
  });

  it("matches lifecycle paths", () => {
    assert.equal(dakinisIsTenantLifecyclePath("/api/tenant/lifecycle/export"), true);
    assert.equal(dakinisIsTenantLifecyclePath("/api/tenant/lifecycle/wipe"), true);
    assert.equal(dakinisIsTenantLifecyclePath("/api/v1/tenant/lifecycle/wipe"), true);
    assert.equal(dakinisIsTenantLifecyclePath("/api/tenant/api-keys"), false);
  });
});
