import assert from "node:assert/strict";
import test from "node:test";
import {
  dakinisMenuMetaRecipeSlug,
  dakinisRestaurantPlanConsumption,
  dakinisRestaurantSalePlanFromOrderLines,
  dakinisRestaurantValidatePlan,
  dakinisSaleDeductReferenceId
} from "./restaurant-kitchen.js";

const recipes = [
  {
    slug: "choripan-unidad",
    outputQuantity: 1,
    lines: [
      { itemSlug: "pan-choripan", quantity: 1 },
      { itemSlug: "chorizo", quantity: 1 }
    ]
  },
  {
    slug: "gyozas-pollo",
    outputQuantity: 8,
    lines: [
      { itemSlug: "harina-trigo", quantity: 0.25 },
      { itemSlug: "pollo", quantity: 0.5 }
    ]
  }
];

test("menu meta recipeSlug is read from meta_json shape", () => {
  assert.equal(dakinisMenuMetaRecipeSlug({ recipeSlug: "choripan-unidad" }), "choripan-unidad");
  assert.equal(dakinisMenuMetaRecipeSlug({ recipeSlug: "  " }), null);
  assert.equal(dakinisMenuMetaRecipeSlug({}), null);
  assert.equal(dakinisMenuMetaRecipeSlug(null), null);
});

test("sale plan: 1 menu unit = 1 recipe batch (not divided by outputQuantity)", () => {
  const map = {
    dish_choripan: "choripan-unidad",
    dish_gyozas_pollo: "gyozas-pollo"
  };
  const { plan, unresolved, skipped } = dakinisRestaurantSalePlanFromOrderLines(
    [
      { menuId: "dish_choripan", qty: 2 },
      { menuId: "dish_gyozas_pollo", qty: 1 },
      { menuId: "dish_agua", qty: 1 }
    ],
    map,
    recipes
  );
  assert.deepEqual(plan, [
    { recipeSlug: "choripan-unidad", batches: 2 },
    { recipeSlug: "gyozas-pollo", batches: 1 }
  ]);
  assert.deepEqual(unresolved, [{ menuId: "dish_agua", qty: 1 }]);
  assert.equal(skipped.length, 0);

  const needed = dakinisRestaurantPlanConsumption(plan, recipes);
  assert.equal(needed["pan-choripan"], 2);
  assert.equal(needed.chorizo, 2);
  assert.equal(needed["harina-trigo"], 0.25);
  assert.equal(needed.pollo, 0.5);
});

test("sale plan merges duplicate menu lines and rejects unknown recipe", () => {
  const { plan, skipped } = dakinisRestaurantSalePlanFromOrderLines(
    [
      { menuId: "a", qty: 1 },
      { menuId: "a", qty: 3 },
      { menuId: "b", qty: 1 }
    ],
    { a: "choripan-unidad", b: "missing-recipe" },
    recipes
  );
  assert.deepEqual(plan, [{ recipeSlug: "choripan-unidad", batches: 4 }]);
  assert.equal(skipped[0].reason, "unknown_recipe:missing-recipe");
});

test("sale deduct does not block pay when stock is short (validate is advisory)", () => {
  const plan = [{ recipeSlug: "choripan-unidad", batches: 1 }];
  const check = dakinisRestaurantValidatePlan(plan, recipes, { "pan-choripan": 0, chorizo: 0 });
  assert.equal(check.ok, false);
  // Spike decision: OrderPaid still completes; deduct mode soft/hard is a flag later.
});

test("SaleDeduct reference id is stable per order", () => {
  assert.equal(dakinisSaleDeductReferenceId("ord_abc"), "SaleDeduct:ord_abc");
  assert.equal(dakinisSaleDeductReferenceId(""), null);
});
