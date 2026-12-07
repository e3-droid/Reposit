/* Shared between the browser and the server (reminder job). No DOM access here. */
import { NUTRITION as N } from "./nutrition.js";

export const MAX_PORTION = { meat: 250, fish: 250, eggs: 150, dairy: 250, plant_protein: 250, legumes: 250, grains: 250, vegetables: 300, fruits: 250, nuts: 40, fats: 15, sweets: 20 };
export const NUTRIENT_KEYS = ["kcal", "protein", "carbs", "fat", "fiber", "sugar", "satFat", "sodium", ...N.MICROS.map((m) => m.key)];

export function sumEntries(entries) {
  const t = Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, 0]));
  for (const e of entries || []) for (const k in e.n) if (k in t && Number.isFinite(e.n[k])) t[k] += e.n[k];
  return t;
}

export function microAvg(totals, targets) {
  const ps = N.MICROS.map((m) => Math.min(totals[m.key] / targets.micros[m.key], 1));
  return ps.reduce((a, b) => a + b, 0) / ps.length;
}

export function gaps(T, S) {
  return [
    { key: "protein", he: "חלבון", left: T.protein - S.protein, target: T.protein },
    { key: "carbs", he: "פחמימות", left: T.carbs - S.carbs, target: T.carbs },
    { key: "fat", he: "שומן", left: T.fat - S.fat, target: T.fat },
    { key: "fiber", he: "סיבים", left: T.fiber - S.fiber, target: T.fiber },
  ];
}

/**
 * Suggest portions of foods (from the hand-tagged core list) that close the largest gaps.
 * Respects diet + allergies, prefers foods the user likes, never exceeds the calories left.
 */
export function suggestions(profile, T, S, coreFoods, max = 3) {
  const tags = N.excludedTags(profile);
  const kcalLeft = T.kcal - S.kcal;
  const avoidFoods = new Set(profile.avoidFoods || []);
  const pool = coreFoods.filter((f) => f.suggest && N.foodAllowed(f, tags, avoidFoods));
  const likes = new Set(profile.likes || []);
  const out = [];
  const used = new Set();
  const open = gaps(T, S).filter((g) => g.left / g.target > 0.15)
    .sort((a, b) => (a.key === "fiber") - (b.key === "fiber") || b.left / b.target - a.left / a.target);
  for (const g of open) {
    if (out.length >= max || kcalLeft < 80) break;
    const ranked = pool
      .filter((f) => !used.has(f.id) && (f.per100g[g.key] || 0) > 0 && f.per100g.kcal > 0)
      .map((f) => ({ f, score: (f.per100g[g.key] / f.per100g.kcal) * (likes.has(f.id) ? 1.5 : 1) }))
      .sort((a, b) => b.score - a.score);
    for (const { f } of ranked) {
      let grams = (g.left / f.per100g[g.key]) * 100;
      grams = Math.min(grams, f.max || MAX_PORTION[f.cat] || 200, (kcalLeft / f.per100g.kcal) * 100);
      const step = grams < 60 ? 5 : 10;
      grams = Math.round(grams / step) * step;
      if (grams < 15) continue;
      out.push({ f, grams, n: N.scaleFood(f, grams), gap: g, liked: likes.has(f.id) });
      used.add(f.id);
      break;
    }
  }
  if (kcalLeft >= 80 && out.length < max + 1) {
    const low = N.MICROS.map((m) => ({ m, pct: S[m.key] / T.micros[m.key] })).sort((a, b) => a.pct - b.pct)[0];
    if (low.pct < 0.6) {
      const best = pool.filter((f) => !used.has(f.id) && f.per100g[low.m.key] > 0)
        .map((f) => ({ f, score: (f.per100g[low.m.key] / f.per100g.kcal) * (likes.has(f.id) ? 1.5 : 1) }))
        .sort((a, b) => b.score - a.score)[0];
      if (best) {
        const f = best.f;
        let grams = Math.min(f.max || MAX_PORTION[f.cat] || 200, (kcalLeft / f.per100g.kcal) * 100, 150);
        grams = Math.round(grams / 10) * 10;
        if (grams >= 15) out.push({ f, grams, n: N.scaleFood(f, grams), micro: low.m, liked: likes.has(f.id) });
      }
    }
  }
  return out;
}

/** Text for the daily reminder, or null when the user is on track. */
export function reminderText(T, S) {
  const open = gaps(T, S).filter((g) => g.key !== "fiber" && g.left / g.target > 0.2);
  if (!open.length) return null;
  return "חסרים לך עוד " + open.map((g) => Math.round(g.left) + " ג׳ " + g.he).join(", ");
}
