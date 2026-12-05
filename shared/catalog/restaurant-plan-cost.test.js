import assert from "node:assert/strict";
import test from "node:test";
import {
  dakinisDishFoodCostFields,
  dakinisPutStockUnitCost,
  dakinisReorderFromMovements,
  dakinisStockMoveReason,
  dakinisWasteFromMovements,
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

test("reorder covers the larger of minimum and 7-day sales", () => {
  const now = Date.parse("2026-12-05T16:00:00Z");
  const items = [
    { id: "stk_harina", quantity: 200, minQuantity: 500 },
    { id: "stk_sal", quantity: 40, minQuantity: 10 },
    { id: "stk_agua", quantity: 0, minQuantity: 100 }
  ];
  const hints = dakinisReorderFromMovements(
    items,
    [
      { stockItemId: "stk_harina", delta: -300, reason: "venta", createdAt: "2026-12-04T10:00:00Z" },
      { stockItemId: "stk_harina", delta: -100, reason: "venta", createdAt: "2026-11-01 10:00:00" },
      { stockItemId: "stk_sal", delta: -5, reason: "venta", createdAt: "2026-12-03T10:00:00Z" },
      { stockItemId: "stk_agua", delta: -20, reason: "salida-manual", createdAt: "2026-12-04T10:00:00Z" }
    ],
    { now }
  );
  assert.equal(hints.stk_harina.sold, 300);
  assert.equal(hints.stk_harina.suggested, 300);
  assert.equal(hints.stk_sal, undefined);
  assert.equal(hints.stk_agua, undefined);
});

test("waste is an outgoing reason and sums only merma in the window", () => {
  assert.equal(dakinisStockMoveReason("out", "merma"), "merma");
  assert.equal(dakinisStockMoveReason("out", ""), "salida-manual");
  assert.equal(dakinisStockMoveReason("in", "merma"), null);
  const now = Date.parse("2026-12-05T16:00:00Z");
  const hints = dakinisWasteFromMovements(
    [{ id: "stk_harina" }, { id: "stk_sal" }],
    [
      { stockItemId: "stk_harina", delta: -40, reason: "merma", createdAt: "2026-12-04T10:00:00Z" },
      { stockItemId: "stk_harina", delta: -10, reason: "salida-manual", createdAt: "2026-12-04T11:00:00Z" },
      { stockItemId: "stk_sal", delta: -5, reason: "merma", createdAt: "2026-11-01T10:00:00Z" }
    ],
    { now }
  );
  assert.equal(hints.stk_harina.wasted, 40);
  assert.equal(hints.stk_sal, undefined);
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
