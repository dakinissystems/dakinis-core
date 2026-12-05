import test from "node:test";
import assert from "node:assert/strict";
import { DAKINIS_DAY_STOCK_LIMIT, dakinisFetchTruncated } from "@dakinis/shared/catalog/restaurant-kitchen.js";

test("a capped read that never leaves the window is incomplete", () => {
  const from = Date.parse("2026-12-05T00:00:00Z");
  const inside = [{ createdAt: "2026-12-05T10:00:00Z" }, { createdAt: "2026-12-05T18:00:00Z" }];
  assert.equal(dakinisFetchTruncated(inside, from, 2), true);
  assert.equal(dakinisFetchTruncated(inside, from, 3), false);
  assert.equal(
    dakinisFetchTruncated([...inside, { createdAt: "2026-12-04T22:00:00Z" }], from, 3),
    false
  );
  assert.equal(DAKINIS_DAY_STOCK_LIMIT, 400);
});
