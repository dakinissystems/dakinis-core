import test from "node:test";
import assert from "node:assert/strict";
import { dakinisReorderFromMovements } from "@dakinis/shared/catalog/restaurant-kitchen.js";

test("reorder states the daily average of the sales already counted", () => {
  const now = Date.parse("2026-12-05T16:00:00Z");
  const hints = dakinisReorderFromMovements(
    [{ id: "stk_harina", quantity: 200, minQuantity: 500 }],
    [
      { stockItemId: "stk_harina", delta: -300, reason: "venta", createdAt: "2026-12-04T10:00:00Z" },
      { stockItemId: "stk_harina", delta: -100, reason: "venta", createdAt: "2026-11-01 10:00:00" }
    ],
    { now }
  );
  assert.equal(hints.stk_harina.sold, 300);
  assert.equal(hints.stk_harina.daily, 42.857);
  assert.equal(hints.stk_harina.windowDays, 7);
  assert.equal(hints.stk_harina.suggested, 300);
});
