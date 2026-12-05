import test from "node:test";
import assert from "node:assert/strict";
import {
  dakinisApplyOnboardingAdvance,
  dakinisIsHospitalityType,
  dakinisRestaurantSetupProgress,
  dakinisResolveOnboardingTeamCount,
  dakinisSettingsLookConfigured,
} from "../src/api/tenant-onboarding.js";

test("markComplete marca onboarding.completed", () => {
  const next = dakinisApplyOnboardingAdvance({ settings: { businessName: "A" } }, { markComplete: true });
  assert.equal(next.onboarding.completed, true);
  assert.ok(next.onboarding.completedAt);
});

test("stepId se acumula en skipped", () => {
  const once = dakinisApplyOnboardingAdvance({}, { stepId: "empleados" });
  assert.deepEqual(once.onboarding.skipped, ["empleados"]);
  const twice = dakinisApplyOnboardingAdvance(once, { stepId: "carta" });
  assert.deepEqual(twice.onboarding.skipped, ["empleados", "carta"]);
});

test("team count usa Hub members aunque Core solo tenga el owner", () => {
  assert.equal(dakinisResolveOnboardingTeamCount(1, null), 1);
  assert.equal(dakinisResolveOnboardingTeamCount(1, 1), 1);
  assert.equal(dakinisResolveOnboardingTeamCount(1, 2), 2);
  assert.equal(dakinisResolveOnboardingTeamCount(3, 2), 3);
  assert.equal(dakinisResolveOnboardingTeamCount(0, 0), 1);
});

test("hospitality setup stays open until every dish has a recipe and those ingredients have a cost", () => {
  assert.equal(dakinisIsHospitalityType("heladeria"), true);
  assert.equal(dakinisIsHospitalityType("clinica"), false);
  const open = dakinisRestaurantSetupProgress(
    [
      { active: 1, meta_json: "{}" },
      { active: 1, meta_json: JSON.stringify({ recipeSlug: "helado" }) }
    ],
    [{ slug: "helado", lines_json: JSON.stringify([{ itemSlug: "leche", quantity: 1 }]) }],
    {}
  );
  assert.equal(open.recipesDone, false);
  assert.equal(open.unlinked, 1);
  assert.equal(open.costsDone, false);
  assert.equal(open.missingCost, 1);

  const ready = dakinisRestaurantSetupProgress(
    [{ active: 1, meta_json: JSON.stringify({ recipeSlug: "helado" }) }],
    [{ slug: "helado", lines_json: JSON.stringify([{ itemSlug: "leche", quantity: 1 }]) }],
    { leche: 0.2 }
  );
  assert.equal(ready.recipesDone, true);
  assert.equal(ready.costsDone, true);
  const hidden = dakinisRestaurantSetupProgress(
    [
      { active: 1, meta_json: JSON.stringify({ recipeSlug: "helado" }) },
      { active: 0, meta_json: "{}" }
    ],
    [{ slug: "helado", lines_json: JSON.stringify([{ itemSlug: "leche", quantity: 1 }]) }],
    { leche: 0.2 }
  );
  assert.equal(hidden.recipesDone, true);
});

test("empresa done acepta horario / logo / WhatsApp / sucursales (form real)", () => {
  assert.equal(dakinisSettingsLookConfigured({}), false);
  assert.equal(dakinisSettingsLookConfigured({ settings: { timezone: "Europe/Madrid", currency: "EUR" } }), false);
  assert.equal(dakinisSettingsLookConfigured({ settings: { businessHours: "Lun–Vie 12–16" } }), true);
  assert.equal(dakinisSettingsLookConfigured({ settings: { logoUrl: "https://cdn.example/logo.png" } }), true);
  assert.equal(dakinisSettingsLookConfigured({ settings: { whatsappNumber: "+34600000000" } }), true);
  assert.equal(
    dakinisSettingsLookConfigured({
      branches: [{ id: "br_1", name: "Centro", slug: "centro" }],
    }),
    true
  );
  assert.equal(dakinisSettingsLookConfigured({ settings: { businessName: "Bar Ajena" } }), true);
});
