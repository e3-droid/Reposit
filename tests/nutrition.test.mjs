import { test } from "node:test";
import assert from "node:assert/strict";
import { NUTRITION as N } from "../site/js/nutrition.js";
import { suggestions, sumEntries, reminderText, MAX_PORTION } from "../site/js/logic.js";
import { CORE_FOODS } from "../site/js/core-foods.js";

test("Mifflin-St Jeor matches the published equation", () => {
  // 10*70 + 6.25*175 - 5*30 + 5 = 1648.75
  assert.equal(N.bmr({ sex: "male", weight: 70, height: 175, age: 30 }), 1648.75);
  // 10*60 + 6.25*165 - 5*30 - 161 = 1320.25
  assert.equal(N.bmr({ sex: "female", weight: 60, height: 165, age: 30 }), 1320.25);
});

test("targets: macros add up to the calorie target", () => {
  const T = N.calcTargets({ sex: "male", age: 28, weight: 78, height: 178, activity: "moderate", goal: "muscle", diet: "omnivore" });
  const kcal = T.protein * 4 + T.fat * 9 + T.carbs * 4 + T.fiber * 2;
  assert.ok(Math.abs(kcal - T.kcal) < 10, `macros ${kcal} vs ${T.kcal}`);
  assert.ok(Math.abs(T.split.protein + T.split.carbs + T.split.fat - 1) < 1e-9);
});

test("weight-loss target never goes below the NIH floor", () => {
  const T = N.calcTargets({ sex: "female", age: 70, weight: 45, height: 150, activity: "sedentary", goal: "lose", diet: "omnivore" });
  assert.equal(T.kcal, 1200);
});

test("vegetarian iron requirement is 1.8x", () => {
  const base = N.calcTargets({ sex: "female", age: 30, weight: 60, height: 165, activity: "light", goal: "maintain", diet: "omnivore" });
  const veg = N.calcTargets({ sex: "female", age: 30, weight: 60, height: 165, activity: "light", goal: "maintain", diet: "vegetarian" });
  assert.equal(base.micros.iron, 18);
  assert.equal(veg.micros.iron, 32.4);
});

test("suggestions respect diet and allergies", () => {
  const profile = { sex: "male", age: 30, weight: 80, height: 180, activity: "moderate", goal: "muscle", diet: "vegan", allergies: ["soy", "peanut"], likes: [] };
  const T = N.calcTargets(profile);
  const S = sumEntries([]);
  for (let i = 0; i < 5; i++) {
    for (const s of suggestions(profile, T, S, CORE_FOODS, 3)) {
      for (const bad of ["meat", "fish", "shellfish", "dairy", "egg", "animal", "soy", "peanut"]) {
        assert.ok(!s.f.tags.includes(bad), `${s.f.he} has ${bad}`);
      }
    }
  }
});

test("every core food is tagged consistently with its category", () => {
  for (const f of CORE_FOODS) {
    if (f.cat === "meat") assert.ok(f.tags.includes("meat"), f.he);
    if (f.cat === "fish") assert.ok(f.tags.includes("fish") || f.tags.includes("shellfish"), f.he);
    if (f.cat === "eggs") assert.ok(f.tags.includes("egg"), f.he);
    if (f.cat === "dairy") assert.ok(f.tags.includes("dairy"), f.he);
    assert.ok(f.per100g.kcal > 0, f.he);
  }
});

test("reminder text only when meaningfully short", () => {
  const T = { protein: 100, carbs: 200, fat: 60, fiber: 30 };
  assert.equal(reminderText(T, { protein: 95, carbs: 190, fat: 58, fiber: 0 }), null);
  assert.match(reminderText(T, { protein: 40, carbs: 190, fat: 58, fiber: 0 }), /60 ג׳ חלבון/);
});

test("allergen hints flag likely allergens by name, with known exceptions", async () => {
  const { allergyHints } = await import("../site/js/foods.js");
  assert.deepEqual(allergyHints({ he: "חטיף בוטנים, במבה, אסם" }, ["peanut"]), ["בוטנים"]);
  assert.deepEqual(allergyHints({ he: "עוף מטוגן בשמן סויה" }, ["soy"]), []);
  assert.deepEqual(allergyHints({ he: "לחם לבן, ללא גלוטן" }, ["gluten"]), []);
  assert.deepEqual(allergyHints({ he: "משקה סויה" }, ["milk"]), []);
  assert.deepEqual(allergyHints({ he: "ביצה קשה", core: true, tags: ["egg", "animal"] }, ["egg"]), ["ביצים"]);
});

test("suggestions never exceed a food's realistic portion (e.g. one scoop of protein powder)", () => {
  for (const diet of Object.keys(N.DIETS)) for (const goal of Object.keys(N.GOALS)) {
    const p = { sex: "female", age: 41, weight: 68, height: 162, activity: "light", goal, diet, allergies: [], likes: [8547, 8712] };
    const T = N.calcTargets(p);
    for (const s of suggestions(p, T, sumEntries([]), CORE_FOODS, 3)) {
      if (s.f.max) assert.ok(s.grams <= s.f.max, `${s.grams} g ${s.f.he} > ${s.f.max}`);
      if (MAX_PORTION[s.f.cat]) assert.ok(s.grams <= MAX_PORTION[s.f.cat], `${s.grams} g ${s.f.he}`);
      assert.ok(s.grams <= 300, `${s.grams} g ${s.f.he}`);
    }
  }
  assert.equal(CORE_FOODS.find((f) => f.id === 8547).max, 30);
});
