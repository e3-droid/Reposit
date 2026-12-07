/*
 * Maazan API — one function, routed by path. All responses are JSON.
 * Auth: scrypt password hashes, random session tokens (stored hashed) in an HttpOnly cookie.
 * CSRF: SameSite=Lax cookie + JSON-only bodies + Origin check on every state-changing request.
 */
import { store } from "../lib/db.mjs";
import {
  sha256, randomId, hashPassword, verifyPassword, createSession, getSession, deleteSession,
  sessionCookie, readCookie, rateLimit, clearRateLimit,
} from "../lib/auth.mjs";
import { NUTRITION as N } from "../../site/js/nutrition.js";
import { NUTRIENT_KEYS } from "../../site/js/logic.js";
import { sendPush, vapidPublicKey } from "../lib/push.mjs";

export const config = { path: "/api/*" };

const MEALS = ["breakfast", "lunch", "dinner", "snack"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

// ---------- validation ----------
const str = (v, max, name) => {
  if (typeof v !== "string" || !v.trim() || v.length > max) fail(400, `שדה לא תקין: ${name}`);
  return v.trim();
};
const numIn = (v, min, max, name) => {
  v = Number(v);
  if (!Number.isFinite(v) || v < min || v > max) fail(400, `ערך לא תקין: ${name}`);
  return v;
};
const isEmail = (e) => typeof e === "string" && e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

function cleanProfile(p) {
  if (!p || typeof p !== "object") fail(400, "פרופיל חסר");
  const out = {
    sex: ["male", "female"].includes(p.sex) ? p.sex : fail(400, "מין לא תקין"),
    age: Math.round(numIn(p.age, 1, 100, "גיל")),
    weight: Math.round(numIn(p.weight, 5, 300, "משקל") * 10) / 10,
    height: Math.round(numIn(p.height, 60, 230, "גובה")),
    activity: p.activity in N.ACTIVITY ? p.activity : fail(400, "רמת פעילות לא תקינה"),
    goal: p.goal in N.GOALS ? p.goal : fail(400, "מטרה לא תקינה"),
    diet: p.diet in N.DIETS ? p.diet : fail(400, "תזונה לא תקינה"),
    allergies: Array.isArray(p.allergies) ? [...new Set(p.allergies.filter((a) => a in N.ALLERGIES))] : [],
    likes: Array.isArray(p.likes) ? [...new Set(p.likes.filter((x) => Number.isInteger(x)))].slice(0, 300) : [],
    avoid: Array.isArray(p.avoid) ? [...new Set(p.avoid.filter((a) => a in N.AVOID))] : [],
    avoidFoods: Array.isArray(p.avoidFoods) ? [...new Set(p.avoidFoods.filter((x) => Number.isInteger(x)))].slice(0, 300) : [],
  };
  if (out.avoidFoods.length) out.likes = out.likes.filter((x) => !out.avoidFoods.includes(x));
  // Under 18 the only goal is growth-appropriate intake (see calcChildTargets).
  if (out.age < N.ADULT_AGE) out.goal = "maintain";
  return out;
}

function cleanNutrients(n) {
  const out = {};
  if (!n || typeof n !== "object") fail(400, "ערכים תזונתיים חסרים");
  for (const k of NUTRIENT_KEYS) {
    if (n[k] === undefined || n[k] === null) continue;
    const v = Number(n[k]);
    if (!Number.isFinite(v) || v < 0 || v > 100000) fail(400, `ערך לא תקין: ${k}`);
    out[k] = Math.round(v * 1000) / 1000;
  }
  if (!("kcal" in out)) fail(400, "חסרות קלוריות");
  return out;
}

function cleanEntry(e) {
  if (!e || typeof e !== "object") fail(400, "רשומה לא תקינה");
  const out = {
    id: typeof e.id === "string" && /^[\w-]{1,40}$/.test(e.id) ? e.id : randomId(8),
    meal: MEALS.includes(e.meal) ? e.meal : "snack",
    type: ["food", "quick", "custom", "recipe"].includes(e.type) ? e.type : "quick",
    name: str(e.name, 160, "שם"),
    n: cleanNutrients(e.n),
  };
  if (e.grams !== undefined) out.grams = Math.round(numIn(e.grams, 0.1, 10000, "כמות") * 10) / 10;
  if (e.foodId !== undefined) out.foodId = typeof e.foodId === "number" ? e.foodId : str(String(e.foodId), 40, "מזון");
  if (e.unit !== undefined) {
    out.unit = str(e.unit, 60, "יחידה");
    out.qty = numIn(e.qty, 0.01, 1000, "כמות יחידות");
  }
  // A mixed item (e.g. a shake): its ingredients, for display. Nutrients are already summed in n.
  if (e.parts !== undefined) {
    if (!Array.isArray(e.parts) || e.parts.length > 20) fail(400, "רכיבים לא תקינים");
    out.parts = e.parts.map((p) => ({ name: str(p && p.name, 100, "רכיב"), grams: Math.round(numIn(p.grams, 0.1, 5000, "כמות רכיב") * 10) / 10 }));
  }
  return out;
}

function cleanSettings(s, prev) {
  const out = { ...prev };
  if (s.reminderTime !== undefined) out.reminderTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(s.reminderTime) ? s.reminderTime : fail(400, "שעה לא תקינה");
  if (s.notify !== undefined) out.notify = !!s.notify;
  if (s.tz !== undefined) {
    try { new Intl.DateTimeFormat("en", { timeZone: s.tz }); out.tz = s.tz; } catch { fail(400, "אזור זמן לא תקין"); }
  }
  return out;
}

/*
 * A person's own food: a product copied from a label, "my protein powder", or a dish (recipe).
 * For a dish, per100g is computed by the client from the ingredients and the finished weight;
 * the ingredients (with their nutrients) are stored so the dish can be edited later.
 */
function cleanCustomFood(body, id) {
  const food = {
    id,
    he: str(body.name, 100, "שם"),
    per100g: cleanNutrients(body.per100g),
    units: Array.isArray(body.units) ? body.units.slice(0, 5).map((u) => [str(u[0], 40, "יחידה"), numIn(u[1], 0.1, 5000, "משקל יחידה")]) : [],
  };
  if (body.kind === "powder") food.kind = "powder";
  if (body.kind === "recipe") {
    food.kind = "recipe";
    if (!Array.isArray(body.ingredients) || !body.ingredients.length || body.ingredients.length > 60) fail(400, "רכיבים לא תקינים");
    food.ingredients = body.ingredients.map((x) => {
      if (!x || typeof x !== "object") fail(400, "רכיב לא תקין");
      const out = { name: str(x.name, 160, "רכיב"), grams: Math.round(numIn(x.grams, 0.1, 100000, "כמות רכיב") * 10) / 10, n: cleanNutrients(x.n) };
      if (x.foodId !== undefined) out.foodId = typeof x.foodId === "number" ? x.foodId : str(String(x.foodId), 40, "מזון");
      if (x.unit !== undefined) { out.unit = str(x.unit, 60, "יחידה"); out.qty = numIn(x.qty, 0.01, 1000, "כמות יחידות"); }
      return out;
    });
    food.totalGrams = Math.round(numIn(body.totalGrams, 1, 200000, "משקל המנה") * 10) / 10;
  }
  return food;
}

function publicUser(u) {
  return { name: u.name, email: u.email, profile: u.profile, settings: u.settings, customFoods: u.customFoods || [], recent: u.recent || [] };
}

// ---------- handlers ----------
async function loadUser(uid) {
  const u = await (await store("users")).get("u/" + uid);
  if (!u) fail(401, "נדרשת התחברות");
  return u;
}
const saveUser = async (u) => (await store("users")).setJSON("u/" + u.uid, u);

async function syncPush(u) {
  // Keep the reminder index (read by the scheduled job) in step with the user's settings.
  const push = await store("push");
  const rec = await push.get(u.uid);
  if (!rec) return;
  rec.notify = !!u.settings.notify;
  rec.reminderTime = u.settings.reminderTime;
  rec.tz = u.settings.tz || rec.tz || "Asia/Jerusalem";
  await push.setJSON(u.uid, rec);
}

async function handle(req, context) {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\/?/, "").replace(/\/+$/, "");
  const method = req.method;
  const secure = url.protocol === "https:";
  const ip = (context && context.ip) || req.headers.get("x-forwarded-for") || "local";

  if (method !== "GET") {
    const origin = req.headers.get("origin");
    let host = null;
    try { host = origin && new URL(origin).host; } catch { /* "null" or garbage */ }
    if (origin && host !== url.host) fail(403, "בקשה ממקור לא מורשה");
    if (method !== "DELETE" && !(req.headers.get("content-type") || "").includes("application/json")) fail(415, "נדרש JSON");
  }
  const body = method === "GET" || method === "DELETE" ? {} : await req.json().catch(() => fail(400, "JSON לא תקין"));

  // --- public routes ---
  if (route === "auth/signup" && method === "POST") {
    if (!(await rateLimit("signup-ip/" + sha256(ip), 20, 3600e3))) fail(429, "יותר מדי ניסיונות. נסו שוב מאוחר יותר.");
    const name = str(body.name, 60, "שם");
    const email = String(body.email || "").trim().toLowerCase();
    if (!isEmail(email)) fail(400, "כתובת אימייל לא תקינה");
    const password = String(body.password || "");
    if (password.length < 8 || password.length > 200) fail(400, "סיסמה של 8 תווים לפחות");
    const users = await store("users");
    const emailKey = "email/" + sha256(email);
    if (await users.get(emailKey)) fail(409, "כבר קיים חשבון עם האימייל הזה");
    const uid = randomId(12);
    const user = {
      uid, email, name, pw: hashPassword(password), created: new Date().toISOString(),
      profile: null, settings: { reminderTime: "20:00", notify: false, tz: "Asia/Jerusalem" }, customFoods: [], recent: [],
    };
    await users.setJSON("u/" + uid, user);
    await users.setJSON(emailKey, { uid });
    const token = await createSession(uid);
    return json(publicUser(user), 201, { "set-cookie": sessionCookie(token, secure) });
  }

  if (route === "auth/login" && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "").slice(0, 200);
    const rlKey = "login/" + sha256(email);
    if (!(await rateLimit(rlKey, 10, 15 * 60e3))) fail(429, "יותר מדי ניסיונות כניסה. נסו שוב בעוד 15 דקות.");
    const users = await store("users");
    const idx = isEmail(email) && (await users.get("email/" + sha256(email)));
    const user = idx && (await users.get("u/" + idx.uid));
    // verifyPassword runs scrypt even with no user, so response time doesn't reveal which emails exist
    if (!verifyPassword(password, user && user.pw) || !user) fail(401, "אימייל או סיסמה שגויים");
    await clearRateLimit(rlKey);
    const token = await createSession(user.uid, user.sessionVer || 0);
    return json(publicUser(user), 200, { "set-cookie": sessionCookie(token, secure) });
  }

  if (route === "auth/logout" && method === "POST") {
    await deleteSession(readCookie(req, "sid"));
    return json({ ok: true }, 200, { "set-cookie": sessionCookie("", secure) });
  }

  if (route === "push/key" && method === "GET") return json({ key: vapidPublicKey() });

  // --- authenticated routes ---
  const sess = await getSession(readCookie(req, "sid"));
  if (!sess) fail(401, "נדרשת התחברות");
  const uid = sess.uid;
  const user = await loadUser(uid);
  if ((sess.ver || 0) !== (user.sessionVer || 0)) fail(401, "נדרשת התחברות");

  if (route === "me" && method === "GET") return json(publicUser(user));

  if (route === "me" && method === "PATCH") {
    if (body.name !== undefined) user.name = str(body.name, 60, "שם");
    if (body.profile !== undefined) user.profile = cleanProfile(body.profile);
    if (body.settings !== undefined) user.settings = cleanSettings(body.settings, user.settings);
    if (body.recent !== undefined) {
      if (!Array.isArray(body.recent)) fail(400, "רשימה לא תקינה");
      user.recent = body.recent.slice(0, 20).filter((r) => r && typeof r === "object").map((r) => ({
        foodId: typeof r.foodId === "number" ? r.foodId : str(String(r.foodId), 40, "מזון"),
        grams: numIn(r.grams, 0.1, 10000, "כמות"),
        ...(r.unit ? { unit: str(r.unit, 60, "יחידה"), qty: numIn(r.qty, 0.01, 1000, "כמות") } : {}),
      }));
    }
    await saveUser(user);
    if (body.settings !== undefined) await syncPush(user);
    return json(publicUser(user));
  }

  if (route === "auth/password" && method === "POST") {
    // Change password. Signs out every other device by bumping sessionVer; this device gets a fresh session.
    if (!(await rateLimit("pw/" + uid, 10, 15 * 60e3))) fail(429, "יותר מדי ניסיונות. נסו שוב בעוד 15 דקות.");
    if (!verifyPassword(String(body.current || "").slice(0, 200), user.pw)) fail(403, "הסיסמה הנוכחית שגויה");
    const next = String(body.next || "");
    if (next.length < 8 || next.length > 200) fail(400, "סיסמה של 8 תווים לפחות");
    user.pw = hashPassword(next);
    user.sessionVer = (user.sessionVer || 0) + 1;
    await saveUser(user);
    await deleteSession(readCookie(req, "sid"));
    await clearRateLimit("pw/" + uid);
    const token = await createSession(uid, user.sessionVer);
    return json({ ok: true }, 200, { "set-cookie": sessionCookie(token, secure) });
  }

  if (route === "me" && method === "DELETE") {
    // Permanently delete the account and all its data. Requires the password.
    if (!(await rateLimit("pw/" + uid, 10, 15 * 60e3))) fail(429, "יותר מדי ניסיונות. נסו שוב בעוד 15 דקות.");
    const pwd = (req.headers.get("x-confirm-password") || "").slice(0, 200);
    if (!verifyPassword(pwd, user.pw)) fail(403, "סיסמה שגויה");
    const logs = await store("logs");
    for (const b of (await logs.list({ prefix: uid + "/" })).blobs) await logs.delete(b.key);
    await (await store("weights")).delete(uid);
    await (await store("push")).delete(uid);
    const users = await store("users");
    await users.delete("email/" + sha256(user.email));
    await users.delete("u/" + uid);
    await deleteSession(readCookie(req, "sid"));
    return json({ ok: true }, 200, { "set-cookie": sessionCookie("", secure) });
  }

  let m;
  if ((m = route.match(/^log\/(\d{4}-\d{2}-\d{2})$/))) {
    const logs = await store("logs");
    const key = uid + "/" + m[1];
    if (method === "GET") return json((await logs.get(key)) || { entries: [] });
    if (method === "PUT") {
      if (!Array.isArray(body.entries) || body.entries.length > 300) fail(400, "רשומות לא תקינות");
      const doc = { entries: body.entries.map(cleanEntry), updated: new Date().toISOString() };
      if (doc.entries.length) await logs.setJSON(key, doc); else await logs.delete(key);
      return json(doc);
    }
  }

  if (route === "history" && method === "GET") {
    const days = Math.min(Math.max(parseInt(url.searchParams.get("days") || "30", 10) || 30, 1), 120);
    const to = url.searchParams.get("to");
    const end = to && DATE_RE.test(to) ? new Date(to + "T12:00:00Z") : new Date();
    const keys = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(end); d.setUTCDate(d.getUTCDate() - i);
      keys.push(d.toISOString().slice(0, 10));
    }
    const logs = await store("logs");
    const docs = await Promise.all(keys.map((k) => logs.get(uid + "/" + k)));
    const out = keys.map((date, i) => {
      const t = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
      for (const e of (docs[i] && docs[i].entries) || []) for (const k in t) t[k] += e.n[k] || 0;
      return { date, logged: !!(docs[i] && docs[i].entries.length), totals: t };
    });
    const weights = (await (await store("weights")).get(uid)) || [];
    return json({ days: out, weights });
  }

  if (route === "weights" && method === "GET") return json((await (await store("weights")).get(uid)) || []);
  if ((m = route.match(/^weights\/(\d{4}-\d{2}-\d{2})$/))) {
    const ws = await store("weights");
    let list = (await ws.get(uid)) || [];
    list = list.filter((w) => w.date !== m[1]);
    if (method === "PUT") list.push({ date: m[1], kg: Math.round(numIn(body.kg, 5, 300, "משקל") * 10) / 10 });
    else if (method !== "DELETE") fail(405, "שיטה לא נתמכת");
    list.sort((a, b) => a.date.localeCompare(b.date));
    list = list.slice(-400);
    await ws.setJSON(uid, list);
    // The latest weigh-in drives the targets.
    if (user.profile && list.length && list[list.length - 1].kg !== user.profile.weight) {
      user.profile.weight = list[list.length - 1].kg;
      await saveUser(user);
    }
    return json({ weights: list, profile: user.profile });
  }

  if (route === "foods" && method === "POST") {
    user.customFoods = user.customFoods || [];
    if (user.customFoods.length >= 300) fail(400, "הגעת למקסימום מזונות אישיים");
    const food = cleanCustomFood(body, "c_" + randomId(6));
    user.customFoods.push(food);
    await saveUser(user);
    return json(food, 201);
  }
  if ((m = route.match(/^foods\/(c_[\w-]+)$/))) {
    if (method === "DELETE") {
      user.customFoods = (user.customFoods || []).filter((f) => f.id !== m[1]);
      await saveUser(user);
      return json({ ok: true });
    }
    if (method === "PUT") { // edit in place (keeps the id, so recent foods keep working)
      const i = (user.customFoods || []).findIndex((f) => f.id === m[1]);
      if (i < 0) fail(404, "לא נמצא");
      user.customFoods[i] = cleanCustomFood(body, m[1]);
      await saveUser(user);
      return json(user.customFoods[i]);
    }
  }

  if (route === "push/subscribe" && method === "POST") {
    const sub = body.subscription;
    if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || !sub.keys) fail(400, "מנוי לא תקין");
    const push = await store("push");
    const rec = (await push.get(uid)) || { uid, subs: [], lastNotified: null };
    rec.subs = rec.subs.filter((s) => s.endpoint !== sub.endpoint).concat([{ endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } }]).slice(-5);
    if (body.tz) user.settings = cleanSettings({ tz: body.tz }, user.settings);
    user.settings.notify = true;
    await saveUser(user);
    Object.assign(rec, { notify: true, reminderTime: user.settings.reminderTime, tz: user.settings.tz });
    await push.setJSON(uid, rec);
    return json({ ok: true, settings: user.settings });
  }
  if (route === "push/test" && method === "POST") {
    const rec = await (await store("push")).get(uid);
    if (!rec || !rec.subs.length) fail(400, "ההתראות לא הופעלו במכשיר הזה");
    const sent = await sendPush(rec, { title: "מאזן", body: "ההתראות עובדות ✓", url: "/#today" });
    return json({ sent });
  }

  fail(404, "לא נמצא");
}

export default async function (req, context) {
  try {
    return await handle(req, context);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "שגיאת שרת" }, 500);
  }
}
