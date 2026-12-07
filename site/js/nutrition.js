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
 * Dietary Reference Intakes (RDA, or AI where no RDA exists) from the National Academies of
 * Sciences, Engineering, and Medicine (NASEM) DRI summary tables, as republished by the NIH Office
 * of Dietary Supplements fact sheets. Potassium: NASEM 2019 AIs.
 * Bands: 1–3, 4–8, 9–13, 14–18, 19–30, 31–50, 51–70, 71+ (ages 1–8 are the same for both sexes).
 * Not covered: infants under 1, pregnancy and lactation (the app tells the user so).
 */
function band(age) {
  if (age <= 3) return 0;
  if (age <= 8) return 1;
  if (age <= 13) return 2;
  if (age <= 18) return 3;
  if (age <= 30) return 4;
  if (age <= 50) return 5;
  if (age <= 70) return 6;
  return 7;
}
//               [1-3, 4-8, 9-13, 14-18, 19-30, 31-50, 51-70, 71+]
const DRI = {
  male: {
    vitA: [300, 400, 600, 900, 900, 900, 900, 900], vitC: [15, 25, 45, 75, 90, 90, 90, 90],
    vitD: [15, 15, 15, 15, 15, 15, 15, 20], vitE: [6, 7, 11, 15, 15, 15, 15, 15],
    vitK: [30, 55, 60, 75, 120, 120, 120, 120], b1: [0.5, 0.6, 0.9, 1.2, 1.2, 1.2, 1.2, 1.2],
    b2: [0.5, 0.6, 0.9, 1.3, 1.3, 1.3, 1.3, 1.3], b3: [6, 8, 12, 16, 16, 16, 16, 16],
    b6: [0.5, 0.6, 1.0, 1.3, 1.3, 1.3, 1.7, 1.7], folate: [150, 200, 300, 400, 400, 400, 400, 400],
    b12: [0.9, 1.2, 1.8, 2.4, 2.4, 2.4, 2.4, 2.4],
    calcium: [700, 1000, 1300, 1300, 1000, 1000, 1000, 1200], iron: [7, 10, 8, 11, 8, 8, 8, 8],
    magnesium: [80, 130, 240, 410, 400, 420, 420, 420], zinc: [3, 5, 8, 11, 11, 11, 11, 11],
    potassium: [2000, 2300, 2500, 3000, 3400, 3400, 3400, 3400],
  },
  female: {
    vitA: [300, 400, 600, 700, 700, 700, 700, 700], vitC: [15, 25, 45, 65, 75, 75, 75, 75],
    vitD: [15, 15, 15, 15, 15, 15, 15, 20], vitE: [6, 7, 11, 15, 15, 15, 15, 15],
    vitK: [30, 55, 60, 75, 90, 90, 90, 90], b1: [0.5, 0.6, 0.9, 1.0, 1.1, 1.1, 1.1, 1.1],
    b2: [0.5, 0.6, 0.9, 1.0, 1.1, 1.1, 1.1, 1.1], b3: [6, 8, 12, 14, 14, 14, 14, 14],
    b6: [0.5, 0.6, 1.0, 1.2, 1.3, 1.3, 1.5, 1.5], folate: [150, 200, 300, 400, 400, 400, 400, 400],
    b12: [0.9, 1.2, 1.8, 2.4, 2.4, 2.4, 2.4, 2.4],
    calcium: [700, 1000, 1300, 1300, 1000, 1000, 1200, 1200], iron: [7, 10, 8, 15, 18, 18, 8, 8],
    magnesium: [80, 130, 240, 360, 310, 320, 320, 320], zinc: [3, 5, 8, 9, 8, 8, 8, 8],
    potassium: [2000, 2300, 2300, 2300, 2600, 2600, 2600, 2600],
  },
};
// Sodium Chronic Disease Risk Reduction intake (NASEM 2019), by age.
const sodiumCdrr = (age) => (age <= 3 ? 1200 : age <= 8 ? 1500 : age <= 13 ? 1800 : 2300);

// factor: adult TDEE multiplier on BMR. pa: the IOM 2005 physical-activity coefficient category
// used for ages 3–18 (sedentary / low active / active / very active).
const ACTIVITY = {
  sedentary: { he: "יושבני (כמעט בלי פעילות)", factor: 1.2, pa: 0 },
  light: { he: "קל (1–3 אימונים בשבוע)", factor: 1.375, pa: 1 },
  moderate: { he: "בינוני (3–5 אימונים בשבוע)", factor: 1.55, pa: 2 },
  active: { he: "גבוה (6–7 אימונים בשבוע)", factor: 1.725, pa: 3 },
  very: { he: "גבוה מאוד (עבודה פיזית + אימונים)", factor: 1.9, pa: 3 },
};
// IOM 2005 PA coefficients, ages 3–18: [sedentary, low active, active, very active]
const PA_CHILD = { male: [1.00, 1.13, 1.26, 1.42], female: [1.00, 1.16, 1.31, 1.56] };
const ADULT_AGE = 18;

const GOALS = {
  lose: { he: "ירידה במשקל", icon: "⬇️" },
  maintain: { he: "שמירה על המשקל", icon: "⚖️" },
  gain: { he: "עלייה במשקל", icon: "⬆️" },
  muscle: { he: "עלייה במסת שריר", icon: "💪" },
};

// veg: counts as vegetarian for the iron ×1.8 rule (NASEM).
// Jain: lacto-vegetarian; no eggs, honey, anything that grows underground (incl. onion, garlic,
// potato, carrot, beet), and no mushrooms. Sattvic (common Hindu practice): lacto-vegetarian,
// no eggs, onion, garlic or mushrooms. Practice varies by family and community — the extra
// "foods I don't eat" options cover the differences.
const DIETS = {
  omnivore: { he: "אוכל הכול", excludes: [] },
  pescatarian: { he: "פסקטריאני (דגים, בלי בשר)", excludes: ["meat"] },
  vegetarian: { he: "צמחוני (בלי בשר ובלי דגים)", excludes: ["meat", "fish", "shellfish"], veg: true },
  lacto_vegetarian: { he: "צמחוני בלי ביצים (לקטו-צמחוני)", excludes: ["meat", "fish", "shellfish", "egg"], veg: true },
  vegan: { he: "טבעוני", excludes: ["meat", "fish", "shellfish", "dairy", "egg", "animal"], veg: true },
  sattvic: { he: "סאטווי (צמחוני בלי ביצים, בצל, שום ופטריות)", excludes: ["meat", "fish", "shellfish", "egg", "allium", "mushroom"], veg: true },
  jain: { he: "ג'יין (צמחוני בלי ביצים, דבש, פטריות וכל מה שגדל מתחת לאדמה — כולל בצל, שום, תפוח אדמה וגזר)", excludes: ["meat", "fish", "shellfish", "egg", "honey", "root", "allium", "mushroom"], veg: true },
};

// Groups of plant foods a person can choose to leave out, on top of any diet.
const AVOID = {
  allium: { he: "בצל ושום", sub: "גם כרישה ובצל ירוק", tag: "allium" },
  root: { he: "ירקות שורש", sub: "כל מה שגדל מתחת לאדמה: תפוח אדמה, גזר, סלק, בצל, שום", tag: "root" },
  cruciferous: { he: "מצליבים", sub: "כרוב, ברוקולי, כרובית, צנון, לפת", tag: "cruciferous" },
  nightshade: { he: "סולניים", sub: "עגבנייה, פלפל, חציל, תפוח אדמה", tag: "nightshade" },
  mushroom: { he: "פטריות", sub: "", tag: "mushroom" },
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
  vegetables: "ירקות", fruits: "פירות", nuts: "אגוזים וזרעים", fats: "שמנים", sweets: "ממתיקים", snacks: "חטיפים",
};

// ---------- Energy ----------
// Mifflin-St Jeor (1990). Judged the most accurate predictive equation for adults by
// the Academy of Nutrition and Dietetics evidence review (Frankenfield et al., 2005).
function bmr(p) {
  const base = 10 * p.weight + 6.25 * p.height - 5 * p.age;
  return p.sex === "male" ? base + 5 : base - 161;
}

/*
 * Estimated Energy Requirement for children (IOM 2005, DRI for Energy, Carbohydrate, Fiber, Fat,
 * Fatty Acids, Cholesterol, Protein, and Amino Acids, ch. 5). Includes the energy deposited by growth
 * (+20 kcal at 1–8 years, +25 at 9–18). Ages 1–2: EER = 89×weight − 100 + 20 (13–35 months).
 */
function childEer(p) {
  const hM = p.height / 100;
  if (p.age < 3) return { eer: 89 * p.weight - 100 + 20, method: "toddler" };
  const pa = PA_CHILD[p.sex][ACTIVITY[p.activity].pa];
  const growth = p.age <= 8 ? 20 : 25;
  const eer = p.sex === "male"
    ? 88.5 - 61.9 * p.age + pa * (26.7 * p.weight + 903 * hM) + growth
    : 135.3 - 30.8 * p.age + pa * (10.0 * p.weight + 934 * hM) + growth;
  return { eer, method: "child", pa, growth };
}

function calcTargets(p) {
  const minor = p.age < ADULT_AGE;
  if (minor) return calcChildTargets(p);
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

  return {
    method: "adult", minor: false,
    bmr: Math.round(B), tdee: Math.round(tdee), kcal, protein, fat, carbs, fiber,
    sodiumMax: sodiumCdrr(p.age),
    micros: microTargets(p), bmi: Math.round(bmi * 10) / 10, proteinPerKg, notes,
    split: split(protein, carbs, fat),
  };
}

/*
 * Ages 1–17. Energy = EER, with no deficit or surplus whatever the goal: growing children should not
 * follow calorie-restricted or weight-gain diets without a clinician (AAP, Golden et al., Pediatrics 2016).
 * Protein = RDA in g/kg (NASEM): 1.05 (1–3 y), 0.95 (4–13 y), 0.85 (14–18 y).
 * Fat = middle of the AMDR: 35% (1–3 y, AMDR 30–40%), 30% (4–18 y, AMDR 25–35%).
 * Fiber = NASEM AI by age/sex. Carbohydrate = the remainder (available carbs, as in Tzameret).
 */
function calcChildTargets(p) {
  const notes = ["מתחת לגיל 18 היעד הוא לפי צורכי הגדילה, בלי גירעון או עודף. ירידה או עלייה במשקל בילדים ובני נוער — רק בליווי רופא/ת ילדים או דיאטנ/ית."];
  const E = childEer(p);
  const kcal = Math.round(E.eer / 10) * 10;
  const proteinPerKg = p.age <= 3 ? 1.05 : p.age <= 13 ? 0.95 : 0.85;
  const protein = Math.round(proteinPerKg * p.weight);
  const fat = Math.round((kcal * (p.age <= 3 ? 0.35 : 0.30)) / 9);
  // Fiber: NASEM Adequate Intake by age and sex (for children the published AI, not 14 g/1000 kcal).
  const fiber = p.age <= 3 ? 19 : p.age <= 8 ? 25 : p.age <= 13 ? (p.sex === "male" ? 31 : 26) : (p.sex === "male" ? 38 : 26);
  let carbs = Math.round((kcal - protein * 4 - fat * 9 - fiber * 2) / 4);
  if (carbs < 130) notes.push("הפחמימות מתחת ל-130 גרם (המינימום המומלץ של NASEM מגיל שנה) — מומלץ להתייעץ עם דיאטנ/ית.");
  carbs = Math.max(carbs, 0);
  const hM = p.height / 100;
  return {
    method: E.method, minor: true, pa: E.pa, growth: E.growth,
    bmr: null, tdee: Math.round(E.eer), kcal, protein, fat, carbs, fiber,
    sodiumMax: sodiumCdrr(p.age),
    micros: microTargets(p), bmi: Math.round((p.weight / (hM * hM)) * 10) / 10, proteinPerKg, notes,
    split: split(protein, carbs, fat),
  };
}

function microTargets(p) {
  const micros = {};
  const b = band(p.age);
  for (const m of MICROS) {
    let v = DRI[p.sex][m.key][b];
    // NASEM: iron requirement for vegetarians/vegans is 1.8× due to lower bioavailability of non-heme iron.
    if (m.key === "iron" && DIETS[p.diet] && DIETS[p.diet].veg) v = Math.round(v * 1.8 * 10) / 10;
    micros[m.key] = v;
  }
  return micros;
}

// share of the wheel: each macro's calories as a fraction of macro calories (sums to 1)
function split(protein, carbs, fat) {
  const p = protein * 4, c = carbs * 4, f = fat * 9, t = p + c + f;
  return { protein: p / t, carbs: c / t, fat: f / t };
}

// ---------- Food helpers ----------
function excludedTags(profile) {
  const tags = new Set(DIETS[profile.diet].excludes);
  for (const a of profile.allergies || []) ALLERGIES[a].excludes.forEach((t) => tags.add(t));
  for (const g of profile.avoid || []) if (AVOID[g]) tags.add(AVOID[g].tag);
  return tags;
}
/** avoidFoods: optional Set of core-food ids the person said they don't eat. */
function foodAllowed(food, tags, avoidFoods) {
  if (avoidFoods && avoidFoods.has(food.id)) return false;
  return !food.tags.some((t) => tags.has(t));
}
function scaleFood(food, grams) {
  const out = {};
  const f = grams / 100;
  for (const k in food.per100g) out[k] = food.per100g[k] * f;
  return out;
}

export const NUTRITION = {
  MICROS, DRI, ACTIVITY, GOALS, DIETS, AVOID, ALLERGIES, CATEGORIES, ADULT_AGE, PA_CHILD,
  bmr, childEer, calcTargets, excludedTags, foodAllowed, scaleFood,
};
export default NUTRITION;
