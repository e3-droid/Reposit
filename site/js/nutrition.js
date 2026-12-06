/*
 * Nutrition calculation engine.
 * Every formula and constant here is tied to a published source; see SOURCES (bottom) and /site/sources.html.
 */
// ---------- Micronutrient metadata (labels in Hebrew, units as USDA publishes them) ----------
const MICROS = [
  { key: "vitA", he: "ויטמין A", unit: "מק\"ג", kind: "vitamin" },
  { key: "vitC", he: "ויטמין C", unit: "מ\"ג", kind: "vitamin" },
  { key: "vitD", he: "ויטמין D", unit: "מק\"ג", kind: "vitamin" },
  { key: "vitE", he: "ויטמין E", unit: "מ\"ג", kind: "vitamin" },
  { key: "vitK", he: "ויטמין K", unit: "מק\"ג", kind: "vitamin" },
  { key: "b1", he: "B1 (תיאמין)", unit: "מ\"ג", kind: "vitamin" },
  { key: "b2", he: "B2 (ריבופלבין)", unit: "מ\"ג", kind: "vitamin" },
  { key: "b3", he: "B3 (ניאצין)", unit: "מ\"ג", kind: "vitamin" },
  { key: "b6", he: "ויטמין B6", unit: "מ\"ג", kind: "vitamin" },
  { key: "folate", he: "חומצה פולית", unit: "מק\"ג", kind: "vitamin" },
  { key: "b12", he: "ויטמין B12", unit: "מק\"ג", kind: "vitamin" },
  { key: "calcium", he: "סידן", unit: "מ\"ג", kind: "mineral" },
  { key: "iron", he: "ברזל", unit: "מ\"ג", kind: "mineral" },
  { key: "magnesium", he: "מגנזיום", unit: "מ\"ג", kind: "mineral" },
  { key: "zinc", he: "אבץ", unit: "מ\"ג", kind: "mineral" },
  { key: "potassium", he: "אשלגן", unit: "מ\"ג", kind: "mineral" },
];

/*
 * Dietary Reference Intakes (RDA, or AI where no RDA exists) for adults, from the
 * National Academies of Sciences, Engineering, and Medicine (NASEM) DRI summary tables,
 * as republished by NIH Office of Dietary Supplements fact sheets.
 * Bands: 18 (uses the 14–18 band), 19–30, 31–50, 51–70, 71+.
 * Not covered: pregnancy and lactation (the app tells the user so).
 */
function band(age) {
  if (age <= 18) return 0;
  if (age <= 30) return 1;
  if (age <= 50) return 2;
  if (age <= 70) return 3;
  return 4;
}
//               [14-18, 19-30, 31-50, 51-70, 71+]
const DRI = {
  male: {
    vitA: [900, 900, 900, 900, 900], vitC: [75, 90, 90, 90, 90], vitD: [15, 15, 15, 15, 20],
    vitE: [15, 15, 15, 15, 15], vitK: [75, 120, 120, 120, 120], b1: [1.2, 1.2, 1.2, 1.2, 1.2],
    b2: [1.3, 1.3, 1.3, 1.3, 1.3], b3: [16, 16, 16, 16, 16], b6: [1.3, 1.3, 1.3, 1.7, 1.7],
    folate: [400, 400, 400, 400, 400], b12: [2.4, 2.4, 2.4, 2.4, 2.4],
    calcium: [1300, 1000, 1000, 1000, 1200], iron: [11, 8, 8, 8, 8],
    magnesium: [410, 400, 420, 420, 420], zinc: [11, 11, 11, 11, 11],
    potassium: [3000, 3400, 3400, 3400, 3400],
  },
  female: {
    vitA: [700, 700, 700, 700, 700], vitC: [65, 75, 75, 75, 75], vitD: [15, 15, 15, 15, 20],
    vitE: [15, 15, 15, 15, 15], vitK: [75, 90, 90, 90, 90], b1: [1.0, 1.1, 1.1, 1.1, 1.1],
    b2: [1.0, 1.1, 1.1, 1.1, 1.1], b3: [14, 14, 14, 14, 14], b6: [1.2, 1.3, 1.3, 1.5, 1.5],
    folate: [400, 400, 400, 400, 400], b12: [2.4, 2.4, 2.4, 2.4, 2.4],
    calcium: [1300, 1000, 1000, 1200, 1200], iron: [15, 18, 18, 8, 8],
    magnesium: [360, 310, 320, 320, 320], zinc: [9, 8, 8, 8, 8],
    potassium: [2300, 2600, 2600, 2600, 2600],
  },
};

const ACTIVITY = {
  sedentary: { he: "יושבני (כמעט בלי פעילות)", factor: 1.2 },
  light: { he: "קל (1–3 אימונים בשבוע)", factor: 1.375 },
  moderate: { he: "בינוני (3–5 אימונים בשבוע)", factor: 1.55 },
  active: { he: "גבוה (6–7 אימונים בשבוע)", factor: 1.725 },
  very: { he: "גבוה מאוד (עבודה פיזית + אימונים)", factor: 1.9 },
};

const GOALS = {
  lose: { he: "ירידה במשקל", icon: "⬇️" },
  maintain: { he: "שמירה על המשקל", icon: "⚖️" },
  gain: { he: "עלייה במשקל", icon: "⬆️" },
  muscle: { he: "עלייה במסת שריר", icon: "💪" },
};

const DIETS = {
  omnivore: { he: "אוכל הכול", excludes: [] },
  pescatarian: { he: "פסקטריאני (דגים, בלי בשר)", excludes: ["meat"] },
  vegetarian: { he: "צמחוני (בלי בשר ובלי דגים)", excludes: ["meat", "fish", "shellfish"] },
  vegan: { he: "טבעוני", excludes: ["meat", "fish", "shellfish", "dairy", "egg", "animal"] },
};

const ALLERGIES = {
  peanut: { he: "בוטנים", excludes: ["peanut"] },
  treenut: { he: "אגוזים", excludes: ["treenut"] },
  milk: { he: "חלב (אלרגיה)", excludes: ["dairy"] },
  lactose: { he: "רגישות ללקטוז", excludes: ["lactose"] },
  egg: { he: "ביצים", excludes: ["egg"] },
  fish: { he: "דגים", excludes: ["fish"] },
  shellfish: { he: "פירות ים", excludes: ["shellfish"] },
  soy: { he: "סויה", excludes: ["soy"] },
  gluten: { he: "גלוטן / צליאק", excludes: ["gluten"] },
  sesame: { he: "שומשום", excludes: ["sesame"] },
};

const CATEGORIES = {
  meat: "בשר ועוף", fish: "דגים ופירות ים", eggs: "ביצים", dairy: "מוצרי חלב",
  plant_protein: "חלבון מהצומח", legumes: "קטניות", grains: "דגנים ופחמימות",
  vegetables: "ירקות", fruits: "פירות", nuts: "אגוזים וזרעים", fats: "שמנים", sweets: "ממתיקים",
};

// ---------- Energy ----------
// Mifflin-St Jeor (1990). Judged the most accurate predictive equation for adults by
// the Academy of Nutrition and Dietetics evidence review (Frankenfield et al., 2005).
function bmr(p) {
  const base = 10 * p.weight + 6.25 * p.height - 5 * p.age;
  return p.sex === "male" ? base + 5 : base - 161;
}

function calcTargets(p) {
  const B = bmr(p);
  const tdee = B * ACTIVITY[p.activity].factor;
  const notes = [];

  // Goal adjustment.
  // Weight loss: 500 kcal/day deficit (NIH NHLBI guideline: 500–750 kcal/day for ~0.5 kg/week),
  //   never below 1200 kcal (women) / 1500 kcal (men) — NHLBI lower bounds for unsupervised diets.
  // Weight gain: +500 kcal/day. Lean muscle gain: +10% (Iraki et al., 2019, bodybuilding off-season review).
  let kcal = tdee;
  if (p.goal === "lose") {
    kcal = tdee - 500;
    const floor = p.sex === "male" ? 1500 : 1200;
    if (kcal < floor) { kcal = floor; notes.push("היעד הוגבל למינימום הבטוח (" + floor + " קק\"ל) לפי המלצות NIH."); }
  } else if (p.goal === "gain") kcal = tdee + 500;
  else if (p.goal === "muscle") kcal = tdee * 1.10;
  kcal = Math.round(kcal / 10) * 10;

  // Protein (g per kg). For BMI ≥ 30 we use the weight at BMI 25 as reference, since g/kg
  // recommendations were derived in non-obese populations.
  const hM = p.height / 100;
  const bmi = p.weight / (hM * hM);
  const refWeight = bmi >= 30 ? 25 * hM * hM : p.weight;
  if (bmi >= 30) notes.push("החלבון חושב לפי משקל ייחוס (BMI 25) כי ההמלצות לגרם לק\"ג נבדקו באנשים ללא השמנה.");
  const activeIdx = ["sedentary", "light", "moderate", "active", "very"].indexOf(p.activity);
  const proteinPerKg = {
    // RDA is 0.8 g/kg (NASEM); athletes 1.2–2.0 g/kg (ACSM/AND/DC 2016).
    maintain: [0.8, 1.0, 1.2, 1.4, 1.4][activeIdx],
    // Higher protein preserves lean mass in a deficit (ISSN 2017: 1.4–2.0 g/kg; higher in deficit).
    lose: 1.8,
    gain: 1.4,
    // Gains plateau around 1.6 g/kg, upper CI ~2.2 (Morton et al., 2018 meta-analysis).
    muscle: 1.8,
  }[p.goal];
  const protein = Math.round(proteinPerKg * refWeight);

  // Fat: within the NASEM Acceptable Macronutrient Distribution Range (20–35% of energy).
  const fatPct = p.goal === "lose" || p.goal === "muscle" ? 0.25 : 0.30;
  const fat = Math.round((kcal * fatPct) / 9);

  // Fiber: AI of 14 g per 1000 kcal (NASEM). Fiber supplies ~2 kcal/g (FAO 2003; EU Reg. 1169/2011).
  const fiber = Math.round((kcal / 1000) * 14);

  // Carbs: the remainder, as AVAILABLE carbohydrate (fiber excluded), which is how the Israeli
  // national database (Tzameret) and Israeli labels report carbohydrate.
  // NASEM RDA minimum for (digestible) carbohydrate is 130 g/day.
  let carbs = Math.round((kcal - protein * 4 - fat * 9 - fiber * 2) / 4);
  if (carbs < 130) notes.push("הפחמימות מתחת ל-130 גרם (המינימום המומלץ של NASEM) — מומלץ להתייעץ עם דיאטנ/ית.");
  carbs = Math.max(carbs, 0);

  const micros = {};
  const b = band(p.age);
  for (const m of MICROS) {
    let v = DRI[p.sex][m.key][b];
    // NASEM: iron requirement for vegetarians/vegans is 1.8× due to lower bioavailability of non-heme iron.
    if (m.key === "iron" && (p.diet === "vegetarian" || p.diet === "vegan")) v = Math.round(v * 1.8 * 10) / 10;
    micros[m.key] = v;
  }

  return {
    bmr: Math.round(B), tdee: Math.round(tdee), kcal, protein, fat, carbs, fiber,
    sodiumMax: 2300, // NASEM Chronic Disease Risk Reduction intake (CDRR) for sodium
    micros, bmi: Math.round(bmi * 10) / 10, proteinPerKg, notes,
    // share of the wheel: each macro's calories as a fraction of macro calories (sums to 1)
    split: (() => {
      const p = protein * 4, c = carbs * 4, f = fat * 9, t = p + c + f;
      return { protein: p / t, carbs: c / t, fat: f / t };
    })(),
  };
}

// ---------- Food helpers ----------
function excludedTags(profile) {
  const tags = new Set(DIETS[profile.diet].excludes);
  for (const a of profile.allergies || []) ALLERGIES[a].excludes.forEach((t) => tags.add(t));
  return tags;
}
function foodAllowed(food, tags) {
  return !food.tags.some((t) => tags.has(t));
}
function scaleFood(food, grams) {
  const out = {};
  const f = grams / 100;
  for (const k in food.per100g) out[k] = food.per100g[k] * f;
  return out;
}

export const NUTRITION = {
  MICROS, DRI, ACTIVITY, GOALS, DIETS, ALLERGIES, CATEGORIES,
  bmr, calcTargets, excludedTags, foodAllowed, scaleFood,
};
export default NUTRITION;
