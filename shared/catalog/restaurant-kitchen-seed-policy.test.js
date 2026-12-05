import test from "node:test";
import assert from "node:assert/strict";
import {
  DAKINIS_DUMPLING_HOUSE_SLUG,
  DAKINIS_FERMINA_HOUSE_SLUG,
  DAKINIS_RESTAURANT_DEFAULT_ITEMS,
  DAKINIS_RESTAURANT_DEFAULT_RECIPES,
  dakinisLooksLikeOrphanedDefaultKitchenRecipes,
  dakinisLooksLikeOrphanedZeroDefaultKitchenSeed,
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

test("detecta seed Manu qty=0 huérfano (pre-#45)", () => {
  const orphan = DAKINIS_RESTAURANT_DEFAULT_ITEMS.map((d) => ({ slug: d.slug, quantity: 0 }));
  assert.equal(dakinisLooksLikeOrphanedZeroDefaultKitchenSeed(orphan), true);
  assert.equal(
    dakinisLooksLikeOrphanedZeroDefaultKitchenSeed([{ slug: "harina", quantity: 0 }]),
    false
  );
  assert.equal(
    dakinisLooksLikeOrphanedZeroDefaultKitchenSeed(
      orphan.map((r, i) => (i === 0 ? { ...r, quantity: 1 } : r))
    ),
    false
  );
  assert.equal(
    dakinisLooksLikeOrphanedDefaultKitchenRecipes(
      DAKINIS_RESTAURANT_DEFAULT_RECIPES.map((r) => ({ slug: r.slug }))
    ),
    true
  );
  assert.equal(dakinisLooksLikeOrphanedDefaultKitchenRecipes([{ slug: "pizza-prepizza" }]), false);
});
