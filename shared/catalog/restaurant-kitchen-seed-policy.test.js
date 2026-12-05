import test from "node:test";
import assert from "node:assert/strict";
import {
  DAKINIS_DUMPLING_HOUSE_SLUG,
  DAKINIS_FERMINA_HOUSE_SLUG,
  dakinisShouldAutoSeedKitchenStock,
} from "./restaurant-kitchen.js";

test("auto-seed kitchen stock solo para demos conocidos", () => {
  assert.equal(dakinisShouldAutoSeedKitchenStock("restaurante-demo"), true);
  assert.equal(dakinisShouldAutoSeedKitchenStock(DAKINIS_DUMPLING_HOUSE_SLUG), true);
  assert.equal(dakinisShouldAutoSeedKitchenStock(DAKINIS_FERMINA_HOUSE_SLUG), true);
  assert.equal(dakinisShouldAutoSeedKitchenStock("ajena-smoke-bar-d5"), false);
  assert.equal(dakinisShouldAutoSeedKitchenStock("mi-bar-nuevo"), false);
  assert.equal(dakinisShouldAutoSeedKitchenStock(""), false);
  assert.equal(dakinisShouldAutoSeedKitchenStock(null), false);
});
