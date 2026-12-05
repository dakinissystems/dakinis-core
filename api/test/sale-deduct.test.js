import assert from "node:assert/strict";
import test from "node:test";
import {
  dakinisBuildMenuRecipeMap,
  dakinisNormalizeSaleDeductMode,
  dakinisPreviewSaleDeduct
} from "../src/modules/hospitality/InventoryService.js";

test("saleDeductMode unset defaults to soft (real customers)", () => {
  assert.equal(dakinisNormalizeSaleDeductMode(undefined), "soft");
  assert.equal(dakinisNormalizeSaleDeductMode(""), "soft");
  assert.equal(dakinisNormalizeSaleDeductMode("SOFT"), "soft");
  assert.equal(dakinisNormalizeSaleDeductMode("hard"), "hard");
  assert.equal(dakinisNormalizeSaleDeductMode("off"), "off");
  assert.equal(dakinisNormalizeSaleDeductMode("nope"), "off");
  assert.equal(dakinisNormalizeSaleDeductMode(undefined, { unsetDefault: "off" }), "off");
});

test("menu recipe map reads meta_json.recipeSlug", () => {
  const map = dakinisBuildMenuRecipeMap([
    { id: "dish_a", meta_json: JSON.stringify({ recipeSlug: "choripan-unidad" }) },
    { id: "dish_b", meta_json: "{}" },
    { id: "dish_c", meta: { recipeSlug: "gyozas-pollo" } }
  ]);
  assert.deepEqual(map, {
    dish_a: "choripan-unidad",
    dish_c: "gyozas-pollo"
  });
});

test("preview builds SaleDeduct reference and needed BOM", () => {
  const recipes = [
    {
      slug: "choripan-unidad",
      lines: [
        { itemSlug: "pan-choripan", quantity: 1 },
        { itemSlug: "chorizo", quantity: 1 }
      ]
    }
  ];
  const preview = dakinisPreviewSaleDeduct(
    { id: "ord_1", lines: [{ menuId: "dish_choripan", qty: 2 }] },
    { dish_choripan: "choripan-unidad" },
    recipes
  );
  assert.equal(preview.referenceId, "SaleDeduct:ord_1");
  assert.deepEqual(preview.plan, [{ recipeSlug: "choripan-unidad", batches: 2 }]);
  assert.equal(preview.needed["pan-choripan"], 2);
  assert.equal(preview.needed.chorizo, 2);
});
