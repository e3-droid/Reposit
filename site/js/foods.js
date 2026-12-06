/*
 * Food lookup. The ~100 hand-tagged core foods are bundled; the full Israeli national database
 * (Tzameret, ~4,500 foods with portion units) is fetched once, on first need.
 */
import { CORE_FOODS } from "./core-foods.js";

const byId = new Map(CORE_FOODS.map((f) => [f.id, { ...f, core: true }]));
let full = null, loading = null, custom = [];

export function setCustomFoods(list) { custom = (list || []).map((f) => ({ ...f, custom: true })); }
export const getCustomFoods = () => custom;

export function loadFullDb() {
  if (full) return Promise.resolve(full);
  if (!loading) {
    loading = fetch("/data/foods.json").then((r) => r.json()).then((d) => {
      full = d.foods.map(([id, he, vals, units]) => {
        const f = byId.get(id);
        if (f) return f; // core food: keep the hand-checked tags
        const per100g = {};
        d.fields.forEach((k, i) => { if (vals[i] !== null) per100g[k] = vals[i]; });
        const food = { id, he, per100g, units, core: false };
        byId.set(id, food);
        return food;
      });
      return full;
    }).catch((e) => { loading = null; throw e; });
  }
  return loading;
}
export const fullDbReady = () => !!full;

export function getFood(id) {
  if (typeof id === "string" && id.startsWith("c_")) return custom.find((f) => f.id === id) || null;
  return byId.get(id) || null;
}

const norm = (s) => s.toLowerCase().replace(/["'׳״`.,()\-/]/g, " ").replace(/\s+/g, " ").trim();
const normCache = new Map();
const nameOf = (f) => { let n = normCache.get(f.id); if (!n) { n = norm(f.he); normCache.set(f.id, n); } return n; };

/** Every query word must appear; custom and everyday foods rank first, then prefix matches, then shorter names. */
export function searchFoods(q, limit = 30) {
  const words = norm(q).split(" ").filter(Boolean);
  if (!words.length) return [];
  const pool = [...custom, ...(full || CORE_FOODS.map((f) => byId.get(f.id)))];
  const out = [];
  for (const f of pool) {
    const n = nameOf(f);
    if (!words.every((w) => n.includes(w))) continue;
    let score = 0;
    if (f.custom) score += 50;
    if (f.core) score += 20;
    if (n.startsWith(words[0])) score += 15;
    if (n.split(" ")[0] === words[0]) score += 10;
    score -= n.length / 10;
    out.push({ f, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.f);
}

export function scale(food, grams) {
  const out = {};
  for (const k in food.per100g) out[k] = (food.per100g[k] * grams) / 100;
  return out;
}

/*
 * Allergen hint for foods outside the hand-tagged core list: a keyword check on the food's name.
 * It can miss things (recipes, hidden ingredients), so the UI words it as "may contain — check".
 */
const ALLERGEN_WORDS = {
  peanut: ["בוטנ", "במבה"],
  treenut: ["אגוז", "שקד", "קשיו", "פקאן", "פיסטוק", "לוז", "מקדמיה", "ברזיל", "נוגט", "מרציפן", "פרלין"],
  milk: ["חלב", "גבינ", "יוגורט", "שמנת", "חמאה", "קוטג", "לבן", "ריקוטה", "מוצרלה", "מי גבינה", "וויי", "whey", "פודינג", "גלידה", "שוקו"],
  lactose: ["חלב", "גבינ", "יוגורט", "שמנת", "קוטג", "לבן", "ריקוטה", "מוצרלה", "מי גבינה", "פודינג", "גלידה", "שוקו"],
  egg: ["ביצ", "חביתה", "מיונז", "שקשוקה", "פשטיד", "מרנג"],
  fish: ["דג ", "דג,", "דגים", "טונה", "סלמון", "סרדין", "אמנון", "בקלה", "מוסר", "דניס", "הרינג", "מקרל", "אנשובי", "לוקוס", "בורי"],
  shellfish: ["שרימפס", "קלמרי", "סרטן", "לובסטר", "צדפ", "פירות ים", "תמנון"],
  soy: ["סויה", "טופו", "אדממה", "טמפה", "מיסו"],
  gluten: ["חיטה", "קמח", "לחם", "פיתה", "לחמני", "פסטה", "אטריות", "ספגטי", "קוסקוס", "בורגול", "פתיתים", "שעורה", "שיפון", "כוסמין", "סולת", "עוגה", "עוגיות", "בורקס", "בצק", "פירורי לחם", "שניצל", "ביסלי", "קרקר", "בייגל", "פיצה", "שיבולת שועל", "גריסי"],
  sesame: ["שומשום", "טחינה", "חלבה", "חומוס עם טחינה"],
};
const ALLERGEN_LABEL = { peanut: "בוטנים", treenut: "אגוזים", milk: "חלב", lactose: "לקטוז", egg: "ביצים", fish: "דגים", shellfish: "פירות ים", soy: "סויה", gluten: "גלוטן", sesame: "שומשום" };
const NOT_ALLERGEN = { soy: ["שמן סויה"], milk: ["חלב סויה", "חלב שקדים", "חלב קוקוס", "חלב אורז", "חלב שיבולת", "חלב אם"], lactose: ["חלב סויה", "חלב שקדים", "חלב קוקוס", "חלב אורז", "חלב שיבולת"], gluten: ["ללא גלוטן"] };

export function allergyHints(food, allergies) {
  if (!allergies || !allergies.length) return [];
  const coreTags = food.core && !food.custom ? (food.tags || null) : null;
  const name = " " + food.he.toLowerCase() + " ";
  const out = [];
  for (const a of allergies) {
    if (coreTags) {
      const map = { milk: "dairy", peanut: "peanut", treenut: "treenut", lactose: "lactose", egg: "egg", fish: "fish", shellfish: "shellfish", soy: "soy", gluten: "gluten", sesame: "sesame" };
      if (coreTags.includes(map[a])) out.push(ALLERGEN_LABEL[a]);
      continue;
    }
    if (a === "gluten" && name.includes("ללא גלוטן")) continue;
    let n = name;
    for (const ex of NOT_ALLERGEN[a] || []) n = n.split(ex).join(" ");
    if ((ALLERGEN_WORDS[a] || []).some((w) => n.includes(w))) out.push(ALLERGEN_LABEL[a]);
  }
  return out;
}
