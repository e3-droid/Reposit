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

test("children: IOM 2005 EER equations, including growth energy", () => {
  // toddler, 13–35 months: 89×12 − 100 + 20 = 988
  assert.equal(N.childEer({ sex: "male", age: 2, weight: 12, height: 87, activity: "sedentary" }).eer, 988);
  // girl 8 y, sedentary (PA 1.00): 135.3 − 30.8×8 + 1×(10×25.6 + 934×1.28) + 20 = 1360.42
  assert.ok(Math.abs(N.childEer({ sex: "female", age: 8, weight: 25.6, height: 128, activity: "sedentary" }).eer - 1360.42) < 0.01);
  // boy 10 y, "moderate" → IOM "active" (PA 1.26): 88.5 − 619 + 1.26×(854.4 + 1246.14) + 25 = 2141.18
  assert.ok(Math.abs(N.childEer({ sex: "male", age: 10, weight: 32, height: 138, activity: "moderate" }).eer - 2141.18) < 0.01);
});

test("children: no deficit or surplus whatever the goal; child DRIs, fiber AI and sodium", () => {
  const base = { sex: "female", age: 15, weight: 55, height: 163, activity: "light", diet: "omnivore", allergies: [] };
  const lose = N.calcTargets({ ...base, goal: "lose" }), keep = N.calcTargets({ ...base, goal: "maintain" }), gain = N.calcTargets({ ...base, goal: "gain" });
  assert.equal(lose.kcal, keep.kcal);
  assert.equal(gain.kcal, keep.kcal);
  assert.equal(keep.minor, true);
  assert.equal(keep.micros.iron, 15);       // girls 14–18
  assert.equal(keep.micros.calcium, 1300);
  assert.equal(keep.fiber, 26);             // AI girls 14–18
  assert.equal(keep.protein, Math.round(0.85 * 55));
  const tod = N.calcTargets({ ...base, sex: "male", age: 2, weight: 12, height: 87, goal: "maintain" });
  assert.equal(tod.micros.calcium, 700);
  assert.equal(tod.micros.iron, 7);
  assert.equal(tod.sodiumMax, 1200);
  assert.equal(tod.fiber, 19);
  assert.ok(Math.abs(tod.protein - 13) <= 1); // 1.05 g/kg
  // adults unchanged: 18 is an adult (Mifflin), still on the 14–18 micronutrient band
  const adult18 = N.calcTargets({ ...base, age: 18, goal: "lose" });
  assert.equal(adult18.method, "adult");
  assert.equal(adult18.micros.iron, 15);
});

test("diets: Jain and sattvic exclusions, avoid groups and hand-picked foods", () => {
  const base = { sex: "female", age: 34, weight: 58, height: 160, activity: "light", goal: "maintain", allergies: [], likes: [] };
  const has = (id, tags, avoid) => N.foodAllowed(CORE_FOODS.find((f) => f.id === id), tags, avoid);
  const jain = N.excludedTags({ ...base, diet: "jain" });
  for (const id of [3820, 3798, 3459, 3626, 3762, 3812, 4544, 1561, 805, 1298]) assert.equal(has(id, jain), false, `jain allows ${id}`);
  for (const id of [15, 3663, 3612, 1669, 2721, 1843]) assert.equal(has(id, jain), true, `jain blocks ${id}`); // milk, tomato, broccoli, lentils, rice, peanuts
  const sattvic = N.excludedTags({ ...base, diet: "sattvic" });
  assert.equal(has(3820, sattvic), false); // onion
  assert.equal(has(3626, sattvic), true);  // carrot is fine
  const groups = N.excludedTags({ ...base, diet: "omnivore", avoid: ["cruciferous", "nightshade"] });
  assert.equal(has(3612, groups), false); assert.equal(has(3663, groups), false); assert.equal(has(3654, groups), true); // sweet potato isn't a nightshade
  assert.equal(has(3201, N.excludedTags({ ...base, diet: "omnivore" }), new Set([3201])), false); // apple crossed out by hand
  assert.equal(N.calcTargets({ ...base, diet: "jain" }).micros.iron, 32.4);
  const p = { ...base, diet: "jain", avoid: ["cruciferous"], avoidFoods: [3663] };
  for (let i = 0; i < 3; i++) for (const s of suggestions(p, N.calcTargets(p), sumEntries([]), CORE_FOODS, 3)) {
    assert.ok(s.f.id !== 3663 && !s.f.tags.some((t) => jain.has(t) || t === "cruciferous"), s.f.he);
  }
});

test("name-based warnings: garlic/onion found by word, not inside other words", async () => {
  const { conflictTags } = await import("../site/js/foods.js");
  const w = (he, tags) => conflictTags({ he }, new Set(tags));
  assert.deepEqual(w("רוטב שום לסלט, אסם", ["allium"]), ["allium"]);
  assert.deepEqual(w("שעועית ירוקה מבושלת עם שום ושמן זית", ["allium"]), ["allium"]);
  assert.deepEqual(w("שומשום, גרעינים", ["allium"]), []);
  assert.deepEqual(w("גבינה 5% שומן", ["allium"]), []);
  assert.deepEqual(w("עוף בתיבול פלפל שחור", ["nightshade"]), []);
  assert.deepEqual(w("סלט פלפלים קלויים", ["nightshade"]), ["nightshade"]);
  assert.deepEqual(w("לפתן פירות, אפרסק", ["root", "cruciferous"]), []);
  assert.deepEqual(w("דבש תמרים (סילאן)", ["honey"]), []);
  assert.deepEqual(w("שניצל תירס", ["meat"]), []);
  assert.deepEqual(w("קציצות בשר בקר", ["meat"]), ["meat"]);
});
