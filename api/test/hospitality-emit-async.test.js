import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dakinisHospitalityEmitAsync,
  dakinisHospitalityOn
} from "../src/modules/hospitality/events/index.js";

describe("dakinisHospitalityEmitAsync", () => {
  it("awaits async listeners before resolving", async () => {
    let done = false;
    const off = dakinisHospitalityOn("OrderSummary", async () => {
      await new Promise((r) => setTimeout(r, 20));
      done = true;
    });
    try {
      await dakinisHospitalityEmitAsync("OrderSummary", {
        businessId: "biz_test",
        count: 1,
        eventId: `OrderSummary:test:${Date.now()}`
      });
      assert.equal(done, true);
    } finally {
      off();
    }
  });
});
