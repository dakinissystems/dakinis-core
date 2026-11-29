/**
 * I-5 / DEV-006C — Panel openOrders must read restaurant_order (not only legacy comanda).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "../src/api/tenant-signals.js"), "utf8");

describe("tenant-signals openOrders source", () => {
  it("queries restaurant_order (OrderService entity) for hospitality", () => {
    assert.match(src, /restaurant_order/);
    assert.match(src, /heladeria/);
    assert.match(src, /dakinisCountOpenRestaurantOrders/);
    assert.doesNotMatch(
      src,
      /if \(businessType === "restaurante"\) \{\s*openOrders = records\.filter/
    );
  });
});
