import assert from "node:assert/strict";
import test from "node:test";
import {
  dakinisDishFoodCostFields,
  dakinisPutStockUnitCost,
  dakinisRestaurantPlanCost,
  dakinisStockUnitCostsFromConfig
} from "./restaurant-kitchen.js";

const recipes = [
  {
    slug: "choripan-unidad",
    lines: [
      { itemSlug: "pan-choripan", quantity: 1 },
      { itemSlug: "chorizo", quantity: 1 }
    ]
  }
];

test("plan cost sums quantity times unit cost", () => {
  const plan = [{ recipeSlug: "choripan-unidad", batches: 2 }];
  const full = dakinisRestaurantPlanCost(plan, recipes, { "pan-choripan": 0.4, chorizo: 1.25 });
  assert.equal(full.ok, true);
  assert.equal(full.total, 3.3);
  assert.deepEqual(full.missing, []);
});

test("plan cost stays uncalculated when an ingredient has no cost", () => {
  const plan = [{ recipeSlug: "choripan-unidad", batches: 2 }];
  const partial = dakinisRestaurantPlanCost(plan, recipes, { "pan-choripan": 0.4 });
  assert.equal(partial.ok, false);
  assert.equal(partial.total, null);
  assert.deepEqual(partial.missing, ["chorizo"]);
});

test("one menu unit costs one recipe batch", () => {
  const recipe = recipes[0];
  const known = dakinisDishFoodCostFields(recipe, { "pan-choripan": 0.4, chorizo: 1.25 }, { chorizo: "Chorizo" });
  assert.equal(known.foodCostEur, 1.65);
  const partial = dakinisDishFoodCostFields(recipe, { "pan-choripan": 0.4 }, { chorizo: "Chorizo" });
  assert.deepEqual(partial.foodCostMissing, ["Chorizo"]);
  assert.deepEqual(dakinisDishFoodCostFields(null, {}, {}), { recipeUnknown: true });
});

test("zero is a stored cost; negative, blank and unsafe keys are dropped", () => {
  const raw = Object.create(null);
  raw.pan = 0;
  raw.bad = -1;
  raw.blank = "";
  raw["__proto__"] = 4;
  raw.Chorizo = 2;
  const from = dakinisStockUnitCostsFromConfig({ stockUnitCosts: raw });
  assert.equal(from.pan, 0);
  assert.equal(from.bad, undefined);
  assert.equal(from.blank, undefined);
  assert.equal(from.Chorizo, undefined);
  assert.equal(from["__proto__"], undefined);

  const cleared = dakinisPutStockUnitCost(from, "pan", null);
  assert.equal(cleared.pan, undefined);
  const kept = dakinisPutStockUnitCost(from, "pan", 0);
  assert.equal(kept.pan, 0);
});
