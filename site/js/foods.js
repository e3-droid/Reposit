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
 * Warnings for a food the person may not eat: allergies, diet (meat, fish, eggs, dairy, honey) and
 * the plant groups they avoid (onion/garlic, root vegetables, crucifers, nightshades, mushrooms).
 * Core foods carry hand-checked tags. For the other ~4,400 foods it is a keyword check on the name,
 * which can miss hidden ingredients — so the UI words it as "may contain — check".
 */
// A Hebrew word, optionally with a one-letter prefix (ו/ה/ב/ל/מ), not inside a longer word —
// so "שום" (garlic) matches "ושום" but not "שומשום" or "שומן".
const word = (w) => new RegExp(`(^|[^א-ת])[והבלמ]?${w}($|[^א-ת])`);
const KEYWORDS = {
  peanut: ["בוטנ", "במבה"],
  treenut: ["אגוז", "שקד", "קשיו", "פקאן", "פיסטוק", "לוז", "מקדמיה", "ברזיל", "נוגט", "מרציפן", "פרלין"],
  dairy: ["חלב", "גבינ", "יוגורט", "שמנת", "חמאה", "קוטג", "לבן", "ריקוטה", "מוצרלה", "מי גבינה", "וויי", "whey", "פודינג", "גלידה", "שוקו"],
  lactose: ["חלב", "גבינ", "יוגורט", "שמנת", "קוטג", "לבן", "ריקוטה", "מוצרלה", "מי גבינה", "פודינג", "גלידה", "שוקו"],
  egg: ["ביצ", "חביתה", "מיונז", "שקשוקה", "פשטיד", "מרנג"],
  fish: ["דג ", "דג,", "דגים", "טונה", "סלמון", "סרדין", "אמנון", "בקלה", "מוסר", "דניס", "הרינג", "מקרל", "אנשובי", "לוקוס", "בורי"],
  shellfish: ["שרימפס", "קלמרי", "סרטן", "לובסטר", "צדפ", "פירות ים", "תמנון"],
  soy: ["סויה", "טופו", "אדממה", "טמפה", "מיסו"],
  gluten: ["חיטה", "קמח", "לחם", "פיתה", "לחמני", "פסטה", "אטריות", "ספגטי", "קוסקוס", "בורגול", "פתיתים", "שעורה", "שיפון", "כוסמין", "סולת", "עוגה", "עוגיות", "בורקס", "בצק", "פירורי לחם", "שניצל", "ביסלי", "קרקר", "בייגל", "פיצה", "שיבולת שועל", "גריסי"],
  sesame: ["שומשום", "טחינה", "חלבה", "חומוס עם טחינה"],
  meat: ["בשר", "עוף", "הודו", "בקר", "כבש", "עגל", "קבב", "נקניק", "המבורגר", "שווארמה", "פרגית", "כבד", "סלמי", "פסטרמה", "שניצל", "קורנדביף", "שוק עוף", "כנפיים", "ג'לטין"],
  honey: [word("דבש")],
  animal: ["ג'לטין"],
  allium: [word("בצל"), word("בצלים"), word("שום"), "כרישה", "עירית", "שאלוט"],
  root: [/תפוח(י)? אדמה/, "בטטה", word("גזר"), word("סלק"), "צנון", word("לפת"), "זנגביל", "ג'ינג'ר", "כרפס", "צ'יפס", word("פירה"), word("בצל"), word("בצלים"), word("שום"), "כרישה"],
  cruciferous: ["כרוב", "ברוקולי", "קייל", "צנון", word("לפת"), "קולורבי", "ארוגולה", "רוקט", "חרדל", "חזרת", "וסאבי"],
  nightshade: ["עגבני", "רסק", "קטשופ", "חציל", "פלפל", "פפריקה", "צ'ילי", /תפוח(י)? אדמה/, "צ'יפס", word("פירה"), "שקשוקה", "מטבוחה", "גוג'י"],
  mushroom: ["פטרי", "שמפיניון", "פורטובלו", "שיטאקי"],
};
// Name fragments that look like a keyword but aren't the thing.
const NOT = {
  soy: ["שמן סויה"],
  dairy: ["חלב סויה", "חלב שקדים", "חלב קוקוס", "חלב אורז", "חלב שיבולת", "חלב אם", "משקה סויה"],
  lactose: ["חלב סויה", "חלב שקדים", "חלב קוקוס", "חלב אורז", "חלב שיבולת"],
  gluten: ["ללא גלוטן"],
  meat: ["צמחי", "טבעוני", "תחליף בשר", "סויה", "שניצל תירס", "שניצל ירקות"],
  honey: ["דבש תמרים", "דבש ענבים", "סילאן"],
  nightshade: ["פלפל שחור", "פלפל לבן", "פלפל אנגלי", "פלפל ורוד"],
};
const LABEL = {
  peanut: "בוטנים", treenut: "אגוזים", dairy: "חלב", lactose: "לקטוז", egg: "ביצים", fish: "דגים", shellfish: "פירות ים",
  soy: "סויה", gluten: "גלוטן", sesame: "שומשום", meat: "בשר", honey: "דבש", animal: "רכיב מן החי",
  allium: "בצל/שום", root: "ירק שורש", cruciferous: "מצליבים", nightshade: "סולניים", mushroom: "פטריות",
};

function nameHas(name, tag) {
  let n = " " + name.toLowerCase() + " ";
  if (tag === "gluten" && n.includes("ללא גלוטן")) return false;
  for (const ex of NOT[tag] || []) n = n.split(ex).join(" ");
  return (KEYWORDS[tag] || []).some((w) => (typeof w === "string" ? n.includes(w) : w.test(n)));
}

/** Tags this food (probably) has, out of the given set of tags to watch for. */
export function conflictTags(food, watch) {
  if (!watch.size) return [];
  if (food.core && !food.custom && food.tags) return food.tags.filter((t) => watch.has(t));
  const out = [];
  for (const t of watch) {
    if (t === "animal") { // vegan: anything from the "animal" families, by name
      for (const a of ["meat", "fish", "shellfish", "dairy", "egg", "honey", "animal"]) if (!out.includes(a) && nameHas(food.he, a)) out.push(a);
      continue;
    }
    if (!out.includes(t) && nameHas(food.he, t)) out.push(t);
  }
  return out;
}

/** Hebrew labels of everything about this food that clashes with the profile (allergies, diet, avoided groups). */
export function foodWarnings(food, profile, excludedTags) {
  const labels = conflictTags(food, excludedTags).map((t) => LABEL[t] || t);
  return [...new Set(labels)];
}

/** Allergy-only variant, kept for callers that only know the allergy list. */
const ALLERGY_TAG = { peanut: "peanut", treenut: "treenut", milk: "dairy", lactose: "lactose", egg: "egg", fish: "fish", shellfish: "shellfish", soy: "soy", gluten: "gluten", sesame: "sesame" };
export function allergyHints(food, allergies) {
  if (!allergies || !allergies.length) return [];
  const tags = conflictTags(food, new Set(allergies.map((a) => ALLERGY_TAG[a])));
  return tags.map((t) => (t === "dairy" ? "חלב" : LABEL[t]));
}
