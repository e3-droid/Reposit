import { api } from "./api.js";
import { NUTRITION as N } from "./nutrition.js";
import { sumEntries, microAvg, gaps, suggestions, NUTRIENT_KEYS } from "./logic.js";
import { CORE_FOODS } from "./core-foods.js";
import { loadFullDb, fullDbReady, searchFoods, getFood, scale, setCustomFoods, getCustomFoods, foodWarnings } from "./foods.js";
import { renderWheel } from "./wheel.js";
import { barChart, lineChart } from "./charts.js";
import { QUICK_GROUPS, SHAKE_ITEMS, POWDER } from "./quick-foods.js";

const app = document.getElementById("app");
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const r0 = (x) => Math.round(x);
const r1 = (x) => Math.round(x * 10) / 10;
const fmt = (x) => r0(x).toLocaleString("he-IL");
const uid = () => (crypto.randomUUID ? crypto.randomUUID().slice(0, 12) : Math.random().toString(36).slice(2, 14));

const MEALS = { breakfast: "ארוחת בוקר", lunch: "ארוחת צהריים", dinner: "ארוחת ערב", snack: "נשנושים" };

// ---------- state ----------
let user = null;
let day = todayStr();
const logCache = new Map();
let mealDraft = [];
let mealType = guessMeal();
let addMode = "food";
let onbStep = 0, onbData = null;
let historyDays = 14;
let quickGroup = "protein";
let shakeDraft = [];   // [{ id, label, unitName, qty }]
let customMode = "recipe"; // "recipe" (my dish) | "label" (product from a label)
let recipeDraft = null;    // { id?, name, items: [entry], total: number|null, unitName, unitGrams }
let editing = null;    // { meal, ids:Set, date } while a saved meal is being edited

function todayStr(d = new Date()) {
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
function shiftDay(s, delta) { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + delta); return todayStr(d); }
function dayLabel(s) {
  if (s === todayStr()) return "היום";
  if (s === shiftDay(todayStr(), -1)) return "אתמול";
  return new Date(s + "T12:00:00").toLocaleDateString("he-IL", { weekday: "long", day: "numeric", month: "numeric" });
}
function guessMeal() { const h = new Date().getHours(); return h < 11 ? "breakfast" : h < 16 ? "lunch" : h < 21 ? "dinner" : "snack"; }

function toast(msg, ms = 2400) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), ms);
}
function handleError(e) {
  if (e && e.status === 401) { user = null; route(); return; }
  toast(e && e.message ? e.message : "משהו השתבש", 3500);
}

// ---------- boot & routing ----------
async function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  try { setUser(await api("GET", "me")); } catch (e) { if (e.status !== 401) { app.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; } }
  route();
}
function setUser(u) {
  user = u;
  setCustomFoods(u ? u.customFoods : []);
  if (u) {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && u.settings && u.settings.tz !== tz) api("PATCH", "me", { settings: { tz } }).then((r) => (user.settings = r.settings)).catch(() => {});
  }
}

function route() {
  const hash = location.hash.replace("#", "") || "today";
  $("#topbar").hidden = !user || !user.profile;
  if (!user) return renderAuth();
  if (!user.profile || hash === "onboarding") return renderOnboarding();
  const view = ["today", "history", "profile", "sources"].includes(hash) ? hash : "today";
  $$("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === view));
  window.scrollTo({ top: 0 });
  ({ today: renderToday, history: renderHistory, profile: renderProfile, sources: renderSources })[view]();
}
window.addEventListener("hashchange", route);

// If the app stays open past midnight, "today" moves on: follow it when the user was looking at today.
let lastToday = todayStr();
function checkDayRollover() {
  const now = todayStr();
  if (now === lastToday || mealDraft.length) return; // don't yank the screen while a meal is half-built
  const wasOnToday = day === lastToday;
  lastToday = now;
  mealType = guessMeal();
  if (!wasOnToday) return;
  day = now;
  if (user && user.profile && (location.hash.replace("#", "") || "today") === "today") route();
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkDayRollover(); });
setInterval(checkDayRollover, 60e3);
$("#logout").addEventListener("click", async () => {
  try { await api("POST", "auth/logout", {}); } catch { /* ignore */ }
  user = null; logCache.clear(); location.hash = ""; route();
});

// ---------- auth ----------
function renderAuth(mode = "signup") {
  app.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-hero">
        <div class="brand" style="margin-bottom:28px"><span class="brand-mark"></span>מאזן</div>
        <h1>יודעים בדיוק<br>מה נכנס לצלחת.</h1>
        <p>יעד יומי מותאם אישית לחלבון, פחמימות, שומן, סיבים, ויטמינים ומינרלים — לפי המשקל, הגובה, הגיל והמטרה שלך. מבוסס על מאגר התזונה הלאומי של משרד הבריאות (כ-4,500 מזונות) והמלצות האקדמיה הלאומית למדעים.</p>
      </div>
      <div class="card auth-card">
        <div class="tabs">
          <button data-mode="signup" class="${mode === "signup" ? "on" : ""}">הרשמה</button>
          <button data-mode="login" class="${mode === "login" ? "on" : ""}">כניסה</button>
        </div>
        <form id="authForm" novalidate>
          ${mode === "signup" ? `<label class="field">שם<input type="text" name="name" required autocomplete="name" maxlength="60"></label>` : ""}
          <label class="field">אימייל<input type="email" name="email" required autocomplete="email" dir="ltr"></label>
          <label class="field">סיסמה<input type="password" name="password" required minlength="8" autocomplete="${mode === "signup" ? "new-password" : "current-password"}" dir="ltr"></label>
          <div class="error" id="authErr"></div>
          <button class="btn" type="submit">${mode === "signup" ? "יצירת חשבון" : "כניסה"}</button>
          ${mode === "signup" ? `<p class="subtle">בהרשמה את/ה מאשר/ת שמירה של נתוני הגוף והתזונה שלך לצורך חישוב היעדים. אפשר למחוק את החשבון וכל הנתונים בכל רגע מעמוד הפרופיל. מתחת לגיל 18 — ההרשמה בידיעת הורה.</p>` : ""}
        </form>
      </div>
    </div>`;
  $$(".tabs button").forEach((b) => b.addEventListener("click", () => renderAuth(b.dataset.mode)));
  $("#authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target), err = $("#authErr"), btn = e.target.querySelector("button[type=submit]");
    const email = String(fd.get("email") || "").trim(), password = String(fd.get("password") || "");
    if (!/^\S+@\S+\.\S+$/.test(email)) return (err.textContent = "כתובת אימייל לא תקינה");
    if (password.length < 8) return (err.textContent = "סיסמה של 8 תווים לפחות");
    btn.disabled = true;
    try {
      const u = mode === "signup"
        ? await api("POST", "auth/signup", { name: String(fd.get("name") || "").trim(), email, password })
        : await api("POST", "auth/login", { email, password });
      setUser(u); location.hash = "today"; route();
    } catch (ex) { err.textContent = ex.message; btn.disabled = false; }
  });
}

// ---------- onboarding ----------
const ONB_STEPS = ["body", "goal", "diet", "avoid", "likes"];
function renderOnboarding() {
  if (!onbData) onbData = Object.assign({ sex: "", age: "", weight: "", height: "", activity: "", goal: "", diet: "omnivore", allergies: [], likes: [], avoid: [], avoidFoods: [] },
    user.profile ? JSON.parse(JSON.stringify(user.profile)) : {});
  const d = onbData, step = ONB_STEPS[onbStep];
  let body = "";
  if (step === "body") {
    body = `
      <h1>${user.profile ? "עדכון הנתונים" : `נעים להכיר, ${esc(user.name)}`}</h1>
      <p class="muted" style="margin-top:6px">כדי לחשב את היעדים היומיים שלך צריך כמה נתונים בסיסיים.</p>
      <div class="section-label">מין ביולוגי <span class="subtle">(משפיע על חילוף החומרים ועל ההמלצות לוויטמינים)</span></div>
      <div class="choice-grid">${choice("sex", "male", "זכר", "", d.sex)}${choice("sex", "female", "נקבה", "", d.sex)}</div>
      <div class="form-grid" style="margin-top:18px">
        <label class="field">גיל<div class="unit-input"><input type="number" inputmode="numeric" name="age" min="1" max="100" value="${esc(d.age)}"><span>שנים</span></div></label>
        <label class="field">משקל<div class="unit-input"><input type="number" inputmode="decimal" name="weight" min="5" max="300" step="0.1" value="${esc(d.weight)}"><span>ק"ג</span></div></label>
        <label class="field">גובה<div class="unit-input"><input type="number" inputmode="numeric" name="height" min="60" max="230" value="${esc(d.height)}"><span>ס"מ</span></div></label>
      </div>
      <div class="note warn" style="margin-top:18px">מתאים מגיל שנה. מתחת לגיל 18 החישוב לפי נוסחאות לילדים ונוער, והיעד הוא לפי צורכי הגדילה. לא מתאים לתינוקות מתחת לגיל שנה, להריון, להנקה או למצב רפואי — במקרים אלה יש להתייעץ עם רופא/ה או דיאטנ/ית.</div>`;
  } else if (step === "goal") {
    const sub = (s) => (s.includes("(") ? s.split(" (")[1].replace(")", "") : "");
    const minor = Number(d.age) < N.ADULT_AGE;
    if (minor) d.goal = "maintain";
    body = `
      <h1>${minor ? "רמת פעילות" : "מה המטרה שלך?"}</h1>
      ${minor
        ? `<div class="note" style="margin-top:14px">מתחת לגיל 18 היעד היומי הוא לפי צורכי הגדילה, בלי דיאטה לירידה או לעלייה במשקל — כך ממליצה האקדמיה האמריקאית לרפואת ילדים. לשינוי משקל בגיל הזה כדאי להיעזר ברופא/ת ילדים או דיאטנ/ית.</div>`
        : `<div class="choice-grid" style="margin-top:18px">${Object.entries(N.GOALS).map(([k, g]) => choice("goal", k, g.icon + " " + g.he, goalHint(k), d.goal)).join("")}</div>`}
      <div class="section-label">רמת פעילות</div>
      <div class="choice-grid">${Object.entries(N.ACTIVITY).map(([k, a]) => choice("activity", k, a.he.split(" (")[0], sub(a.he), d.activity)).join("")}</div>`;
  } else if (step === "diet") {
    const sub = (s) => (s.includes("(") ? s.split(" (")[1].replace(")", "") : "");
    body = `
      <h1>סגנון תזונה ואלרגיות</h1>
      <div class="section-label">סגנון תזונה</div>
      <div class="choice-grid">${Object.entries(N.DIETS).map(([k, x]) => choice("diet", k, x.he.split(" (")[0], sub(x.he), d.diet)).join("")}</div>
      <div class="section-label">אלרגיות ורגישויות <span class="subtle">(אפשר לבחור כמה)</span></div>
      <div class="chips">${Object.entries(N.ALLERGIES).map(([k, a]) => `<button type="button" class="chip ${d.allergies.includes(k) ? "on" : ""}" data-multi="allergies" data-val="${k}">${a.he}</button>`).join("")}</div>
      <div class="section-label">צמחים שאני לא אוכל/ת <span class="subtle">(אפשר לבחור כמה, בנוסף לסגנון התזונה)</span></div>
      <div class="choice-grid">${Object.entries(N.AVOID).map(([k, a]) => `<button type="button" class="choice ${d.avoid.includes(k) ? "on" : ""}" data-multi="avoid" data-val="${k}">בלי ${a.he}${a.sub ? `<small>${a.sub}</small>` : ""}</button>`).join("")}</div>
      <p class="subtle" style="margin-top:12px">מזונות שלא מתאימים לך לא יוצעו לך בהמלצות, ובחיפוש תופיע אזהרה. באלרגיה מסכנת חיים — תמיד לבדוק את התווית של המוצר עצמו.</p>`;
  } else if (step === "avoid") {
    const tags = N.excludedTags(d);
    const byCat = {};
    CORE_FOODS.filter((f) => N.foodAllowed(f, tags)).forEach((f) => (byCat[f.cat] = byCat[f.cat] || []).push(f));
    body = `
      <h1>יש משהו שאת/ה לא אוכל/ת?</h1>
      <p class="muted" style="margin-top:6px">לא חובה. מה שתסמנ/י לא יוצע לך, ובחיפוש תופיע אזהרה. אפשר לשנות בכל זמן.</p>
      ${["vegetables", "fruits", "legumes", "grains", "plant_protein", "nuts", "dairy", "eggs", "fish", "meat", "fats", "sweets"].map((c) => [c, N.CATEGORIES[c]]).filter(([c]) => byCat[c]).map(([c, label]) => `
        <div class="section-label">${label}</div>
        <div class="chips">${byCat[c].map((f) => `<button type="button" class="chip avoid ${d.avoidFoods.includes(f.id) ? "on" : ""}" data-multi="avoidFoods" data-val="${f.id}">${esc(shortName(f.he))}</button>`).join("")}</div>`).join("")}`;
  } else {
    const tags = N.excludedTags(d);
    const byCat = {};
    CORE_FOODS.filter((f) => f.suggest && N.foodAllowed(f, tags, new Set(d.avoidFoods))).forEach((f) => (byCat[f.cat] = byCat[f.cat] || []).push(f));
    body = `
      <h1>מה את/ה אוהב/ת לאכול?</h1>
      <p class="muted" style="margin-top:6px">ההמלצות היומיות יעדיפו את המזונות שבחרת. אפשר לשנות בכל זמן.</p>
      ${Object.entries(N.CATEGORIES).filter(([c]) => byCat[c]).map(([c, label]) => `
        <div class="section-label">${label}</div>
        <div class="chips">${byCat[c].map((f) => `<button type="button" class="chip ${d.likes.includes(f.id) ? "on" : ""}" data-multi="likes" data-val="${f.id}">${esc(shortName(f.he))}</button>`).join("")}</div>`).join("")}`;
  }
  app.innerHTML = `
    <div class="onb">
      <div class="brand"><span class="brand-mark"></span>מאזן</div>
      <div class="steps">${ONB_STEPS.map((_, i) => `<i class="${i <= onbStep ? "on" : ""}"></i>`).join("")}</div>
      <div class="card" style="padding:30px">
        ${body}
        <div class="error" id="onbErr" style="margin-top:12px"></div>
        <div class="onb-actions">
          <button class="btn secondary" id="back" ${onbStep === 0 && !user.profile ? "style=visibility:hidden" : ""}>${onbStep === 0 ? "ביטול" : "חזרה"}</button>
          <button class="btn" id="next">${onbStep === ONB_STEPS.length - 1 ? "סיום וחישוב היעדים" : "המשך"}</button>
        </div>
      </div>
    </div>`;
  $$("[data-single]").forEach((b) => b.addEventListener("click", () => { d[b.dataset.single] = b.dataset.val; renderOnboarding(); }));
  $$("[data-multi]").forEach((b) => b.addEventListener("click", () => {
    const arr = d[b.dataset.multi], v = ["likes", "avoidFoods"].includes(b.dataset.multi) ? Number(b.dataset.val) : b.dataset.val;
    const i = arr.indexOf(v); i >= 0 ? arr.splice(i, 1) : arr.push(v);
    b.classList.toggle("on");
  }));
  $$("input[type=number]").forEach((inp) => inp.addEventListener("input", () => (d[inp.name] = inp.value)));
  $("#back").addEventListener("click", () => {
    if (onbStep === 0) { onbData = null; location.hash = "profile"; return; }
    onbStep--; renderOnboarding();
  });
  $("#next").addEventListener("click", async () => {
    const err = validateStep(step, d);
    if (err) return ($("#onbErr").textContent = err);
    if (onbStep < ONB_STEPS.length - 1) { onbStep++; return renderOnboarding(); }
    const profile = { sex: d.sex, age: +d.age, weight: +d.weight, height: +d.height, activity: d.activity, goal: d.goal, diet: d.diet, allergies: d.allergies, likes: d.likes.filter((x) => !d.avoidFoods.includes(x)), avoid: d.avoid, avoidFoods: d.avoidFoods };
    const weightChanged = !user.profile || user.profile.weight !== profile.weight;
    $("#next").disabled = true;
    try {
      setUser(await api("PATCH", "me", { profile }));
      if (weightChanged) await api("PUT", "weights/" + todayStr(), { kg: profile.weight });
      onbData = null; onbStep = 0;
      location.hash = "today"; route();
    } catch (e) { $("#next").disabled = false; $("#onbErr").textContent = e.message; }
  });
}
function goalLabel(p) {
  return p.age < N.ADULT_AGE ? "יעד לפי צורכי גדילה" : N.GOALS[p.goal].he;
}
function energyExplainChild(p, T) {
  const h = (p.height / 100).toFixed(2);
  const formula = T.method === "toddler"
    ? `<code>89×${p.weight} − 100 + 20</code> (גילאי 1–2)`
    : p.sex === "male"
      ? `<code>88.5 − 61.9×${p.age} + ${T.pa.toFixed(2)}×(26.7×${p.weight} + 903×${h}) + ${T.growth}</code>`
      : `<code>135.3 − 30.8×${p.age} + ${T.pa.toFixed(2)}×(10×${p.weight} + 934×${h}) + ${T.growth}</code>`;
  return `
            <p><b>1. צורך אנרגיה משוער (EER) לגיל ${p.age}: ${fmt(T.kcal)} קק"ל</b><br>
            נוסחת IOM 2005 לילדים ונוער, כולל האנרגיה שהגוף משקיע בגדילה: ${formula}${T.method === "toddler" ? "" : `<br>${T.pa.toFixed(2)} = מקדם הפעילות לגיל ולמין`}</p><br>
            <p><b>2. בלי גירעון ובלי עודף</b><br>מתחת לגיל 18 היעד הוא לפי צורכי הגדילה (האקדמיה האמריקאית לרפואת ילדים, 2016).</p><br>`;
}
function choice(field, val, title, sub, cur) {
  return `<button type="button" class="choice ${cur === val ? "on" : ""}" data-single="${field}" data-val="${val}">${title}${sub ? `<small>${sub}</small>` : ""}</button>`;
}
function goalHint(k) {
  return { lose: "גירעון של 500 קק\"ל ביום", maintain: "אכילה לפי ההוצאה היומית", gain: "עודף של 500 קק\"ל ביום", muscle: "עודף מתון + חלבון גבוה" }[k];
}
function validateStep(step, d) {
  if (step === "body") {
    if (!d.sex) return "נא לבחור מין";
    if (!(d.age >= 1 && d.age <= 100)) return "גיל בין 1 ל-100";
    if (!(d.weight >= 5 && d.weight <= 300)) return "משקל בין 5 ל-300 ק\"ג";
    if (!(d.height >= 60 && d.height <= 230)) return "גובה בין 60 ל-230 ס\"מ";
  }
  if (step === "goal") { if (!d.goal) return "נא לבחור מטרה"; if (!d.activity) return "נא לבחור רמת פעילות"; }
  return "";
}
// "בשר עוף, חזה, ללא עצם, צלוי, נאכל ללא עור" → "בשר עוף, חזה, ללא עצם" for chips
const shortName = (s) => s.split(",").slice(0, 3).join(",").trim();

// ---------- log helpers ----------
async function getEntries(date) {
  if (!logCache.has(date)) logCache.set(date, (await api("GET", "log/" + date)).entries);
  return logCache.get(date);
}
async function saveEntries(date, entries) {
  const prev = logCache.get(date);
  logCache.set(date, entries);
  try { await api("PUT", "log/" + date, { entries }); }
  catch (e) { logCache.set(date, prev); handleError(e); throw e; }
}
function foodEntry(food, grams, meal, unit, qty) {
  const e = { id: uid(), meal, type: food.custom ? "custom" : "food", foodId: food.id, name: food.he, grams: r1(grams), n: scale(food, grams) };
  if (unit) { e.unit = unit; e.qty = qty; }
  return e;
}
function rememberRecent(entries) {
  let recent = (user.recent || []).slice();
  for (const e of entries) {
    if (e.foodId === undefined) continue;
    recent = recent.filter((r) => r.foodId !== e.foodId);
    recent.unshift({ foodId: e.foodId, grams: e.grams, ...(e.unit ? { unit: e.unit, qty: e.qty } : {}) });
  }
  user.recent = recent.slice(0, 12);
  api("PATCH", "me", { recent: user.recent }).catch(() => {});
}
const amountText = (e) => (e.unit ? `${r1(e.qty)} ${e.unit} · ${r0(e.grams)} ג׳` : e.grams ? `${r0(e.grams)} ג׳` : "");

// ---------- today ----------
async function renderToday() {
  const p = user.profile;
  const T = N.calcTargets(p);
  app.innerHTML = `<div class="loading">טוען…</div>`;
  let entries;
  try { entries = await getEntries(day); } catch (e) { return handleError(e); }
  loadFullDb().then(() => { if ($("#recentRow")) renderRecent(); }).catch(() => {});
  const S = sumEntries(entries);
  const vit = microAvg(S, T);
  const isToday = day === todayStr();

  app.innerHTML = `
    <div class="day-head">
      <div>
        <h1>${isToday ? `היי ${esc(user.name)} 👋` : dayLabel(day)}</h1>
        <p class="muted">${goalLabel(p)} · יעד יומי ${fmt(T.kcal)} קק"ל</p>
      </div>
      <div class="day-nav">
        <button id="prevDay" aria-label="יום קודם">›</button>
        <span>${dayLabel(day)}</span>
        <button id="nextDay" aria-label="יום הבא" ${isToday ? "disabled style=opacity:.3" : ""}>‹</button>
      </div>
    </div>
    <div class="grid dash">
      <div class="stack">
        <div class="card">
          <div class="wheel-card">
            <div class="wheel" id="wheel"></div>
            <div class="legend">
              ${legendRow("חלבון", "var(--protein)", S.protein, T.protein, "g")}
              ${legendRow("פחמימות", "var(--carbs)", S.carbs, T.carbs, "g")}
              ${legendRow("שומן", "var(--fat)", S.fat, T.fat, "g")}
              ${legendRow("ויטמינים ומינרלים", "var(--vit)", vit * 100, 100, "%")}
              ${legendRow("סיבים תזונתיים", "var(--fiber)", S.fiber, T.fiber, "g")}
            </div>
          </div>
        </div>
        <div class="card" id="alertsCard">${renderAlerts(T, S, entries)}</div>
        <div class="card">
          <div class="card-head"><h2>ויטמינים ומינרלים</h2><span class="subtle">% מהיעד היומי (RDA)</span></div>
          <div class="micro-grid">
            ${N.MICROS.map((m) => {
              const pct = S[m.key] / T.micros[m.key];
              return `<div class="micro"><span>${m.he}</span><span class="num subtle">${fmtMicro(S[m.key])} / ${T.micros[m.key]} ${m.unit}</span><div class="bar"><i style="width:${Math.min(pct, 1) * 100}%"></i></div></div>`;
            }).join("")}
          </div>
          <p class="subtle" style="margin-top:14px">נתרן: ${fmt(S.sodium)} / ${fmt(T.sodiumMax)} מ"ג (תקרה מומלצת)</p>
        </div>
      </div>
      <div class="stack">
        <div class="card" id="addCard"></div>
        <div class="card">
          <div class="card-head"><h2>מה אכלתי ${isToday ? "היום" : ""}</h2><span class="subtle num">${fmt(S.kcal)} קק"ל</span></div>
          ${renderLog(entries)}
        </div>
      </div>
    </div>`;

  renderWheel($("#wheel"), {
    slices: [
      { share: T.split.protein, pct: S.protein / T.protein, color: "var(--protein)", grey: "var(--grey-protein)" },
      { share: T.split.carbs, pct: S.carbs / T.carbs, color: "var(--carbs)", grey: "var(--grey-carbs)" },
      { share: T.split.fat, pct: S.fat / T.fat, color: "var(--fat)", grey: "var(--grey-fat)" },
    ],
    vitPct: vit, centerBig: fmt(S.kcal), centerSmall: `מתוך ${fmt(T.kcal)} קק"ל`,
    label: `התקדמות: ${r0(S.protein)} מתוך ${T.protein} גרם חלבון, ${r0(S.carbs)} מתוך ${T.carbs} גרם פחמימות, ${r0(S.fat)} מתוך ${T.fat} גרם שומן`,
  });
  const leaveEdit = () => { if (editing) { editing = null; mealDraft = []; } };
  $("#prevDay").addEventListener("click", () => { leaveEdit(); day = shiftDay(day, -1); route(); });
  $("#nextDay").addEventListener("click", () => { if (day < todayStr()) { leaveEdit(); day = shiftDay(day, 1); route(); } });
  $$("[data-editmeal]").forEach((b) => b.addEventListener("click", () => {
    const meal = b.dataset.editmeal, list = entries.filter((e) => e.meal === meal);
    if (mealDraft.length && !editing && !confirm("יש ארוחה שלא נשמרה. להחליף אותה בעריכה?")) return;
    editing = { meal, ids: new Set(list.map((e) => e.id)), date: day };
    mealDraft = list.map((e) => JSON.parse(JSON.stringify(e)));
    mealType = meal; addMode = "food";
    renderToday().then(() => $("#addCard").scrollIntoView({ behavior: "smooth", block: "start" }));
  }));
  $$("[data-delmeal]").forEach((b) => b.addEventListener("click", async () => {
    const meal = b.dataset.delmeal;
    if (!confirm(`למחוק את כל ה${MEALS[meal]} מהיומן?`)) return;
    try { await saveEntries(day, entries.filter((e) => e.meal !== meal)); if (editing && editing.meal === meal) { editing = null; mealDraft = []; } toast("הארוחה נמחקה"); route(); } catch { /* handled */ }
  }));
  $$("[data-del]").forEach((b) => b.addEventListener("click", async () => {
    try { await saveEntries(day, entries.filter((e) => e.id !== b.dataset.del)); route(); } catch { /* handled */ }
  }));
  $$("[data-sugg]").forEach((b) => b.addEventListener("click", async () => {
    const [id, g] = b.dataset.sugg.split(":").map(Number);
    const e = foodEntry(getFood(id), g, guessMeal());
    try { await saveEntries(day, entries.concat([e])); rememberRecent([e]); toast("נוסף ליומן"); route(); } catch { /* handled */ }
  }));
  renderAddCard(entries);
}

function legendRow(name, color, val, target, unit) {
  const pct = target ? val / target : 0;
  const shown = unit === "%" ? `<b class="num">${r0(val)}%</b>` : `<b class="num">${r0(val)}</b> / ${r0(target)} ג׳`;
  return `<div class="legend-row">
    <span class="dot" style="background:${color}"></span>
    <span class="name">${name}</span>
    <span class="val num ${pct > 1.1 && unit !== "%" ? "over" : ""}">${shown}</span>
    <div class="bar"><i style="width:${Math.min(pct, 1) * 100}%;background:${color}"></i></div>
  </div>`;
}
function fmtMicro(v) { return v >= 100 ? r0(v) : v >= 10 ? r1(v) : Math.round(v * 100) / 100; }

function renderLog(entries) {
  if (!entries.length) return `<div class="empty">עוד לא נרשם כלום ליום הזה</div>`;
  return Object.entries(MEALS).map(([k, label]) => {
    const list = entries.filter((e) => e.meal === k);
    if (!list.length) return "";
    const kc = list.reduce((a, e) => a + e.n.kcal, 0);
    const isEditing = editing && editing.date === day && editing.meal === k;
    return `<div class="log-meal ${isEditing ? "editing" : ""}"><h3><span>${label}${isEditing ? ` <span class="tag">בעריכה</span>` : ""}</span>
        <span class="meal-actions"><span class="num">${fmt(kc)} קק"ל</span>${isEditing ? "" : `<button class="btn-link small" data-editmeal="${k}">עריכה</button><button class="btn-link small danger-link" data-delmeal="${k}">מחיקה</button>`}</span></h3>
      ${list.map((e) => `<div class="log-entry">
        <span>${esc(e.name)} <span class="subtle num">${esc(amountText(e))}</span>${e.parts ? `<br><span class="subtle small-print">${e.parts.map((p) => `${esc(p.name)} ${r0(p.grams)} ג׳`).join(" · ")}</span>` : ""}</span>
        <span class="subtle num">ח ${r0(e.n.protein || 0)} · פ ${r0(e.n.carbs || 0)} · ש ${r0(e.n.fat || 0)}</span>
        ${isEditing ? "<span></span>" : `<button class="icon-btn" data-del="${esc(e.id)}" aria-label="מחיקה">×</button>`}
      </div>`).join("")}</div>`;
  }).join("");
}

// Change the amount of a drafted item: nutrients (and a shake's parts) scale with grams.
function rescaleEntry(e, newGrams) {
  const f = newGrams / e.grams;
  if (!(f > 0) || !Number.isFinite(f)) return;
  for (const k in e.n) e.n[k] *= f;
  if (e.parts) e.parts.forEach((p) => (p.grams = r1(p.grams * f)));
  if (e.unit) e.qty = r1(e.qty * f * 100) / 100;
  e.grams = r1(newGrams);
}
const myPowder = () => getCustomFoods().find((f) => f.kind === "powder") || null;
const quickFood = (id) => (id === POWDER ? myPowder() : getFood(id));
// The fixed groups, plus "mine" (dishes and products the person created), first when there are any.
function quickGroups() {
  const mine = getCustomFoods().filter((f) => f.kind !== "powder");
  if (!mine.length) return QUICK_GROUPS;
  return [{ key: "mine", he: "שלי", items: mine.map((f) => [f.id, f.he, f.units && f.units[0] ? f.units[0][0] : null, f.units && f.units[0] ? 1 : 100]) }, ...QUICK_GROUPS];
}
function quickAllowed(id) {
  if (id === POWDER || (typeof id === "string" && id.startsWith("c_"))) return true;
  const f = getFood(id), p = user.profile;
  return !!f && N.foodAllowed(f, N.excludedTags(p), new Set(p.avoidFoods || []));
}

// ---------- add food card ----------
function macroLine(n) {
  return `${fmt(n.kcal || 0)} קק"ל · ח ${r1(n.protein || 0)} · פ ${r1(n.carbs || 0)} · ש ${r1(n.fat || 0)}`;
}

function renderAddCard(entries) {
  const card = $("#addCard");
  const totals = sumEntries(mealDraft);
  const tabs = `
    <div class="card-head"><h2>${editing ? `עריכת ${MEALS[editing.meal]}` : "הוספת אוכל"}</h2>${editing ? `<button class="btn-link" id="cancelEdit">ביטול העריכה</button>` : ""}</div>
    <div class="tabs">
      <button data-add="food" class="${addMode === "food" ? "on" : ""}">מה אכלתי</button>
      <button data-add="shake" class="${addMode === "shake" ? "on" : ""}">שייק</button>
      <button data-add="quick" class="${addMode === "quick" ? "on" : ""}">גרמים ישר</button>
      <button data-add="custom" class="${addMode === "custom" ? "on" : ""}">משלי</button>
    </div>
    ${addMode !== "custom" ? `<div class="meal-select">${Object.entries(MEALS).map(([k, l]) => `<button class="chip ${mealType === k ? "on" : ""}" data-meal="${k}">${l}</button>`).join("")}</div>` : ""}`;

  if (addMode === "food") {
    card.innerHTML = tabs + `
      <label class="field">מזון<div class="search-wrap"><input type="search" id="foodSearch" placeholder="חיפוש: קוטג', חזה עוף, פיתה, במבה…" autocomplete="off"><div class="results" id="results" hidden></div></div></label>
      <div id="amountRow" class="amount-row" hidden></div>
      <div class="quick-panel">
        <div class="section-label small">מזונות בסיסיים</div>
        <div class="tabs compact qtabs">${quickGroups().map((g) => `<button data-qgroup="${g.key}" class="${quickGroup === g.key ? "on" : ""}">${g.he}</button>`).join("")}</div>
        <div class="chips">${(quickGroups().find((g) => g.key === quickGroup) || quickGroups()[0]).items.filter(([id]) => quickAllowed(id)).map(([id, label]) => `<button type="button" class="chip" data-quick="${esc(id)}">${esc(label)}</button>`).join("")}</div>
      </div>
      <div id="recentRow"></div>
      ${mealDraft.length ? `
        <div class="meal-items">${mealDraft.map((e, i) => `<div class="meal-item">
          <span>${esc(e.name)}${e.parts ? `<br><span class="subtle small-print">${e.parts.map((p) => esc(p.name)).join(" · ")}</span>` : ""}</span>
          ${e.grams ? `<label class="mini-qty"><input type="number" inputmode="decimal" min="0" step="any" data-qty="${i}" value="${e.unit ? r1(e.qty) : r0(e.grams)}" aria-label="כמות"><span>${esc(e.unit || "ג׳")}</span></label>` : `<span></span>`}
          <button class="icon-btn" data-rm="${i}" aria-label="הסרה">×</button>
          <span class="macro-mini num">${macroLine(e.n)}</span></div>`).join("")}</div>
        <div class="totals num"><span class="t-k">סה"כ <b>${fmt(totals.kcal)}</b> קק"ל</span><span class="t-p">חלבון <b>${r1(totals.protein)}</b> ג׳</span><span class="t-c">פחמימות <b>${r1(totals.carbs)}</b> ג׳</span><span class="t-f">שומן <b>${r1(totals.fat)}</b> ג׳</span><span>סיבים <b>${r1(totals.fiber)}</b> ג׳</span></div>
        <button class="btn" id="saveMeal" style="width:100%">${editing ? "שמירת השינויים" : `שמירת ${MEALS[mealType]} ביומן`}</button>`
      : editing
        ? `<p class="subtle" style="margin-top:12px">הסרת את כל מה שהיה בארוחה. אפשר להוסיף משהו אחר, או:</p><button class="btn danger" id="saveMeal" style="width:100%">מחיקת הארוחה</button>`
        : `<p class="subtle" style="margin-top:12px">אפשר להוסיף כמה מזונות לאותה ארוחה, בגרמים או ביחידות (פרוסה, כוס, יחידה…). מאגר משרד הבריאות, כ-4,500 מזונות.</p>`}`;
    bindCommon(card, entries);
    bindSearch(card, entries);
    renderRecent();
    const save = $("#saveMeal");
    if (save) save.addEventListener("click", async () => {
      const add = mealDraft.map((e) => ({ ...e, meal: mealType }));
      const keep = editing ? entries.filter((e) => !editing.ids.has(e.id)) : entries;
      save.disabled = true;
      try {
        await saveEntries(day, keep.concat(add)); rememberRecent(add.filter((e) => !editing || !editing.ids.has(e.id)));
        toast(editing ? (add.length ? "השינויים נשמרו" : "הארוחה נמחקה") : "הארוחה נשמרה");
        mealDraft = []; editing = null; route();
      } catch { save.disabled = false; }
    });
    $$("[data-rm]", card).forEach((b) => b.addEventListener("click", () => { mealDraft.splice(+b.dataset.rm, 1); renderAddCard(entries); }));
    $$("[data-qty]", card).forEach((inp) => inp.addEventListener("change", () => {
      const e = mealDraft[+inp.dataset.qty], v = +inp.value;
      if (!(v > 0) || v > 10000) { toast("כמות לא תקינה"); inp.value = e.unit ? r1(e.qty) : r0(e.grams); return; }
      rescaleEntry(e, e.unit ? v * (e.grams / e.qty) : v);
      renderAddCard(entries);
    }));
    $$("[data-qgroup]", card).forEach((b) => b.addEventListener("click", () => { quickGroup = b.dataset.qgroup; renderAddCard(entries); }));
    $$("[data-quick]", card).forEach((b) => b.addEventListener("click", () => {
      const raw = b.dataset.quick, id = raw === POWDER || raw.startsWith("c_") ? raw : +raw;
      const item = quickGroups().flatMap((g) => g.items).find((x) => x[0] === id);
      if (id === POWDER && !myPowder()) return powderForm($("#amountRow"), () => renderAddCard(entries));
      openAmount(quickFood(id), { unitName: item[2], qty: item[3], label: item[1], onAdd: (en) => { mealDraft.push(en); renderAddCard(entries); } });
    }));
    return;
  }

  if (addMode === "shake") {
    const items = SHAKE_ITEMS.filter(([id]) => quickAllowed(id));
    const rows = shakeDraft.map((r) => ({ ...r, f: quickFood(r.id) })).filter((r) => r.f);
    const gramsOf = (r) => { const u = (r.f.units || []).find((x) => x[0] === r.unitName); return u ? r.qty * u[1] : r.qty; };
    const tot = sumEntries(rows.map((r) => ({ n: scale(r.f, gramsOf(r)) })));
    card.innerHTML = tabs + `
      <p class="subtle" style="margin-bottom:10px">בוחרים מה נכנס לשייק ובאיזו כמות, והוא נרשם כפריט אחד עם כל הערכים.</p>
      <div class="chips">${items.map(([id, label]) => `<button type="button" class="chip" data-shake="${id}">+ ${esc(label)}</button>`).join("")}</div>
      <div id="amountRow" class="amount-row" hidden></div>
      ${rows.length ? `<div class="meal-items">${rows.map((r, i) => {
        const units = r.f.units || [];
        return `<div class="meal-item">
          <span>${esc(r.label)}${r.id === POWDER ? ` <button type="button" class="btn-link small" data-editpowder>שינוי הערכים</button>` : ""}</span>
          <label class="mini-qty"><input type="number" inputmode="decimal" min="0" step="any" data-sqty="${i}" value="${r.qty}" aria-label="כמות"><select data-sunit="${i}" aria-label="יחידה"><option value="">ג׳</option>${units.map(([n, g]) => `<option value="${esc(n)}" ${n === r.unitName ? "selected" : ""}>${esc(n)} (${r1(g)} ג׳)</option>`).join("")}</select></label>
          <button class="icon-btn" data-srm="${i}" aria-label="הסרה">×</button>
          <span class="macro-mini num">${r0(gramsOf(r))} ג׳ · ${macroLine(scale(r.f, gramsOf(r)))}</span></div>`;
      }).join("")}</div>
      <div class="totals num"><span class="t-k">סה"כ <b>${fmt(tot.kcal)}</b> קק"ל</span><span class="t-p">חלבון <b>${r1(tot.protein)}</b> ג׳</span><span class="t-c">פחמימות <b>${r1(tot.carbs)}</b> ג׳</span><span class="t-f">שומן <b>${r1(tot.fat)}</b> ג׳</span><span>סיבים <b>${r1(tot.fiber)}</b> ג׳</span></div>
      <label class="field" style="margin-bottom:12px">שם<input type="text" id="shakeName" maxlength="80" value="שייק חלבון"></label>
      <button class="btn" id="shakeAdd" style="width:100%">הוספת השייק ל${MEALS[mealType]}</button>`
      : `<p class="subtle" style="margin-top:12px">עוד לא נבחר כלום.</p>`}`;
    bindCommon(card, entries);
    $$("[data-shake]", card).forEach((b) => b.addEventListener("click", () => {
      const id = b.dataset.shake === POWDER ? POWDER : +b.dataset.shake;
      const [, label, unitName, qty] = SHAKE_ITEMS.find((x) => x[0] === id);
      if (id === POWDER && !myPowder()) return powderForm($("#amountRow"), () => { shakeDraft.push({ id, label, unitName, qty }); renderAddCard(entries); });
      shakeDraft.push({ id, label, unitName: (quickFood(id).units || []).some((u) => u[0] === unitName) ? unitName : null, qty: (quickFood(id).units || []).some((u) => u[0] === unitName) ? qty : (unitName ? 100 : qty) });
      renderAddCard(entries);
    }));
    $$("[data-srm]", card).forEach((b) => b.addEventListener("click", () => { shakeDraft.splice(+b.dataset.srm, 1); renderAddCard(entries); }));
    $$("[data-sqty]", card).forEach((inp) => inp.addEventListener("change", () => { const v = +inp.value; if (v > 0 && v <= 10000) shakeDraft[+inp.dataset.sqty].qty = v; renderAddCard(entries); }));
    $$("[data-sunit]", card).forEach((sel) => sel.addEventListener("change", () => {
      const r = shakeDraft[+sel.dataset.sunit]; r.unitName = sel.value || null; r.qty = sel.value ? 1 : 100; renderAddCard(entries);
    }));
    const ep = $("[data-editpowder]", card);
    if (ep) ep.addEventListener("click", () => powderForm($("#amountRow"), () => renderAddCard(entries), myPowder()));
    const addBtn = $("#shakeAdd");
    if (addBtn) addBtn.addEventListener("click", () => {
      const grams = rows.reduce((a, r) => a + gramsOf(r), 0);
      if (!(grams > 0)) return toast("כמות לא תקינה");
      mealDraft.push({ id: uid(), meal: mealType, type: "recipe", name: $("#shakeName").value.trim() || "שייק", grams: r1(grams), n: tot,
        parts: rows.map((r) => ({ name: r.label, grams: r1(gramsOf(r)) })) });
      shakeDraft = []; addMode = "food"; toast("השייק נוסף לארוחה — אפשר לשמור"); renderAddCard(entries);
    });
    return;
  }

  if (addMode === "quick") {
    card.innerHTML = tabs + `
      <div class="quick-grid">
        <label class="field"><span class="t-p">חלבון</span><div class="unit-input"><input type="number" inputmode="decimal" id="qP" min="0" placeholder="0"><span>גרם</span></div></label>
        <label class="field"><span class="t-c">פחמימות</span><div class="unit-input"><input type="number" inputmode="decimal" id="qC" min="0" placeholder="0"><span>גרם</span></div></label>
        <label class="field"><span class="t-f">שומן</span><div class="unit-input"><input type="number" inputmode="decimal" id="qF" min="0" placeholder="0"><span>גרם</span></div></label>
      </div>
      <label class="field" style="margin-bottom:12px">תיאור (לא חובה)<input type="text" id="qName" maxlength="80" placeholder="למשל: שייק חלבון"></label>
      <p class="subtle" id="qKcal" style="margin-bottom:12px">0 קק"ל (חלבון ופחמימה 4 קק"ל לגרם, שומן 9)</p>
      <button class="btn" id="quickAdd" style="width:100%">הוספה</button>`;
    bindCommon(card, entries);
    const calc = () => {
      const p = +$("#qP").value || 0, c = +$("#qC").value || 0, f = +$("#qF").value || 0;
      $("#qKcal").textContent = `${r0(p * 4 + c * 4 + f * 9)} קק"ל (חלבון ופחמימה 4 קק"ל לגרם, שומן 9)`;
      return { p, c, f };
    };
    ["#qP", "#qC", "#qF"].forEach((s) => $(s).addEventListener("input", calc));
    $("#quickAdd").addEventListener("click", async () => {
      const { p, c, f } = calc();
      if (p + c + f <= 0 || [p, c, f].some((v) => v < 0)) return toast("נא להזין ערכים חיוביים");
      const e = { id: uid(), meal: mealType, type: "quick", name: $("#qName").value.trim() || "הוספה מהירה", n: { kcal: p * 4 + c * 4 + f * 9, protein: p, carbs: c, fat: f } };
      try { await saveEntries(day, entries.concat([e])); toast("נוסף ליומן"); route(); } catch { /* handled */ }
    });
    return;
  }

  const subTabs = `<div class="tabs compact" style="margin-bottom:14px">
      <button data-cmode="recipe" class="${customMode === "recipe" ? "on" : ""}">מנה משלי</button>
      <button data-cmode="label" class="${customMode === "label" ? "on" : ""}">מוצר מהתווית</button></div>`;
  if (customMode === "recipe") return renderRecipe(card, entries, tabs + subTabs);

  // custom food from a nutrition label
  const mine = getCustomFoods().filter((f) => f.kind !== "recipe");
  card.innerHTML = tabs + subTabs + `
    <p class="subtle" style="margin-bottom:12px">מוצר שלא נמצא במאגר? מעתיקים מהתווית את הערכים ל-100 גרם, והוא יופיע בחיפוש מעכשיו.</p>
    <form id="customForm" novalidate>
      <label class="field" style="margin-bottom:12px">שם המוצר<input type="text" name="name" maxlength="100" required placeholder="למשל: חטיף חלבון X"></label>
      <div class="quick-grid">
        <label class="field">קלוריות<div class="unit-input"><input type="number" inputmode="decimal" name="kcal" min="0" placeholder="לפי התווית"><span>קק"ל</span></div></label>
        <label class="field"><span class="t-p">חלבון</span><div class="unit-input"><input type="number" inputmode="decimal" name="protein" min="0" required><span>ג׳</span></div></label>
        <label class="field"><span class="t-c">פחמימות</span><div class="unit-input"><input type="number" inputmode="decimal" name="carbs" min="0" required><span>ג׳</span></div></label>
        <label class="field"><span class="t-f">שומן</span><div class="unit-input"><input type="number" inputmode="decimal" name="fat" min="0" required><span>ג׳</span></div></label>
        <label class="field">סיבים<div class="unit-input"><input type="number" inputmode="decimal" name="fiber" min="0" placeholder="0"><span>ג׳</span></div></label>
        <label class="field">נתרן<div class="unit-input"><input type="number" inputmode="decimal" name="sodium" min="0" placeholder="0"><span>מ"ג</span></div></label>
      </div>
      <div class="form-grid" style="margin-bottom:12px">
        <label class="field">שם יחידה (לא חובה)<input type="text" name="unitName" maxlength="40" placeholder="למשל: חטיף"></label>
        <label class="field">משקל יחידה<div class="unit-input"><input type="number" inputmode="decimal" name="unitGrams" min="0"><span>ג׳</span></div></label>
      </div>
      <div class="error" id="customErr"></div>
      <button class="btn" style="width:100%">שמירת המוצר</button>
    </form>
    ${mine.length ? `<div class="section-label">המוצרים שלי</div>${mine.map((f) => `<div class="log-entry"><span>${esc(f.he)}</span><span class="subtle num">${macroLine(f.per100g)} ל-100 ג׳</span><button class="icon-btn" data-delfood="${esc(f.id)}" aria-label="מחיקה">×</button></div>`).join("")}` : ""}`;
  bindCommon(card, entries);
  $("#customForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target), v = (k) => (fd.get(k) === "" ? null : Number(fd.get(k)));
    const name = String(fd.get("name") || "").trim();
    const [p, c, f] = [v("protein"), v("carbs"), v("fat")];
    if (!name) return ($("#customErr").textContent = "נא לתת שם");
    if ([p, c, f].some((x) => x === null || !(x >= 0))) return ($("#customErr").textContent = "נא למלא חלבון, פחמימות ושומן");
    if (p + c + f > 100) return ($("#customErr").textContent = "סכום החלבון, הפחמימות והשומן לא יכול לעבור 100 ג׳ ל-100 ג׳");
    const per100g = { kcal: v("kcal") ?? p * 4 + c * 4 + f * 9, protein: p, carbs: c, fat: f };
    if (v("fiber") !== null) per100g.fiber = v("fiber");
    if (v("sodium") !== null) per100g.sodium = v("sodium");
    const units = fd.get("unitName") && v("unitGrams") > 0 ? [[String(fd.get("unitName")).trim(), v("unitGrams")]] : [];
    try {
      const food = await api("POST", "foods", { name, per100g, units });
      user.customFoods = (user.customFoods || []).concat([food]); setCustomFoods(user.customFoods);
      toast("המוצר נשמר — אפשר לחפש אותו"); addMode = "food"; renderAddCard(entries);
    } catch (e) { $("#customErr").textContent = e.message; }
  });
  $$("[data-delfood]", card).forEach((b) => b.addEventListener("click", async () => {
    try {
      await api("DELETE", "foods/" + b.dataset.delfood);
      user.customFoods = user.customFoods.filter((f) => f.id !== b.dataset.delfood); setCustomFoods(user.customFoods);
      renderAddCard(entries);
    } catch (e) { handleError(e); }
  }));
}

function bindCommon(card, entries) {
  $$("[data-cmode]", card).forEach((b) => b.addEventListener("click", () => { customMode = b.dataset.cmode; renderAddCard(entries); }));
  const ce = $("#cancelEdit", card);
  if (ce) ce.addEventListener("click", () => { editing = null; mealDraft = []; route(); });
  $$("[data-add]", card).forEach((b) => b.addEventListener("click", () => { addMode = b.dataset.add; renderAddCard(entries); }));
  $$("[data-meal]", card).forEach((b) => b.addEventListener("click", () => { mealType = b.dataset.meal; renderAddCard(entries); }));
}

function renderRecent() {
  const row = $("#recentRow");
  if (!row) return;
  const items = (user.recent || []).map((r) => ({ r, f: getFood(r.foodId) })).filter((x) => x.f).slice(0, 8);
  if (!items.length) { row.innerHTML = ""; return; }
  row.innerHTML = `<div class="section-label small">אכלתי לאחרונה</div><div class="chips">${items.map(({ r, f }, i) =>
    `<button class="chip" data-recent="${i}" title="${esc(f.he)}">${esc(shortName(f.he).split(",")[0])} <span class="subtle">${r.unit ? `${r1(r.qty)} ${esc(r.unit)}` : `${r0(r.grams)} ג׳`}</span></button>`).join("")}</div>`;
  $$("[data-recent]", row).forEach((b) => b.addEventListener("click", () => {
    const { r, f } = items[+b.dataset.recent];
    mealDraft.push(foodEntry(f, r.grams, mealType, r.unit, r.qty));
    renderAddCard(logCache.get(day) || []);
  }));
}

function bindSearch(card, entries, onAdd) {
  const input = $("#foodSearch"), results = $("#results"), amountRow = $("#amountRow");
  let matches = [], hl = -1;
  const show = () => {
    const q = input.value.trim();
    amountRow.hidden = true;
    if (!q) { results.hidden = true; return; }
    matches = searchFoods(q);
    hl = -1;
    results.innerHTML = matches.length
      ? matches.map((f, i) => `<button type="button" data-i="${i}"><span>${esc(f.he)}${f.custom ? ` <span class="tag">שלי</span>` : ""}</span><small class="num">${r0(f.per100g.kcal)} קק"ל · ${r1(f.per100g.protein || 0)} ח׳ ל-100 ג׳</small></button>`).join("")
        + (fullDbReady() ? "" : `<div class="empty small">טוען את המאגר המלא…</div>`)
      : `<div class="empty">${fullDbReady() ? `לא נמצא. אפשר להוסיף אותו בלשונית "משלי"` : "טוען את המאגר המלא…"}</div>`;
    results.hidden = false;
    $$("button", results).forEach((b) => b.addEventListener("mousedown", (e) => { e.preventDefault(); pick(matches[+b.dataset.i]); }));
  };
  const pick = (f) => {
    input.value = f.he; results.hidden = true;
    openAmount(f, { onAdd: onAdd || ((en) => { mealDraft.push(en); renderAddCard(entries); $("#foodSearch").focus(); }) });
  };
  input.addEventListener("input", show);
  input.addEventListener("focus", () => { if (!fullDbReady()) loadFullDb().then(() => { if (document.activeElement === input && input.value) show(); }).catch(() => {}); });
  input.addEventListener("blur", () => setTimeout(() => (results.hidden = true), 150));
  input.addEventListener("keydown", (e) => {
    if (results.hidden || !matches.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); hl = (hl + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
      $$("button", results).forEach((b, i) => b.classList.toggle("hl", i === hl));
    } else if (e.key === "Enter") { e.preventDefault(); pick(matches[Math.max(hl, 0)]); }
  });
}

// ---------- my dishes (recipes) ----------
const DISH_NAMES = ["לזניה", "סטייק", "קציצות", "שניצל", "פשטידה", "מרק עוף", "מרק ירקות", "שקשוקה", "חמין", "מג'דרה", "אורז עם עוף", "פסטה ברוטב עגבניות", "פסטה ברוטב שמנת", "עוף בתנור", "סלט", "מוקפץ", "קוסקוס", "עוגה", "פנקייק", "חביתה"];
function recipeTotals(items) {
  const sum = {}, raw = items.reduce((a, e) => a + (e.grams || 0), 0);
  for (const e of items) for (const k of NUTRIENT_KEYS) if (Number.isFinite(e.n[k])) sum[k] = (sum[k] || 0) + e.n[k];
  return { sum, raw };
}
function renderRecipe(card, entries, head) {
  if (!recipeDraft) recipeDraft = { name: "", items: [], total: null, unitName: "", unitGrams: null };
  const R = recipeDraft, { sum, raw } = recipeTotals(R.items), total = R.total || raw;
  const per100 = (k) => (total > 0 ? ((sum[k] || 0) * 100) / total : 0);
  const mine = getCustomFoods().filter((f) => f.kind === "recipe");
  card.innerHTML = head + `
    <p class="subtle" style="margin-bottom:12px">מכניסים את כל מה שנכנס לסיר ואת משקל המנה המוכנה. אחר כך כותבים רק כמה אכלת (למשל 157 ג׳), והערכים מחושבים לבד.</p>
    <label class="field" style="margin-bottom:12px">שם המנה<input type="text" id="rName" maxlength="100" list="dishNames" placeholder="למשל: הקציצות של סבתא" value="${esc(R.name)}"></label>
    <datalist id="dishNames">${DISH_NAMES.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
    <label class="field">מה נכנס למנה<div class="search-wrap"><input type="search" id="foodSearch" placeholder="חיפוש רכיב: בשר טחון, שמנת, גבינה צהובה…" autocomplete="off"><div class="results" id="results" hidden></div></div></label>
    <div id="amountRow" class="amount-row" hidden></div>
    ${R.items.length ? `<div class="meal-items">${R.items.map((e, i) => `<div class="meal-item">
        <span>${esc(e.name)}</span>
        <label class="mini-qty"><input type="number" inputmode="decimal" min="0" step="any" data-rqty="${i}" value="${e.unit ? r1(e.qty) : r0(e.grams)}" aria-label="כמות"><span>${esc(e.unit || "ג׳")}</span></label>
        <button class="icon-btn" data-rrm="${i}" aria-label="הסרה">×</button>
        <span class="macro-mini num">${r0(e.grams)} ג׳ · ${macroLine(e.n)}</span></div>`).join("")}</div>
      <div class="form-grid" style="margin-bottom:12px">
        <label class="field">משקל המנה המוכנה<div class="unit-input"><input type="number" inputmode="decimal" id="rTotal" min="1" placeholder="${r0(raw)}" value="${R.total || ""}"><span>ג׳</span></div></label>
        <label class="field">מנה אחת (לא חובה)<div class="unit-input"><input type="number" inputmode="decimal" id="rUnitG" min="1" placeholder="למשל 60" value="${R.unitGrams || ""}"><span>ג׳</span></div></label>
      </div>
      <p class="subtle small-print" style="margin:-4px 0 12px">בבישול מים מתאדים, אז כדאי לשקול את הסיר המוכן (בלי הסיר עצמו). אם לא — נחשב לפי סכום הרכיבים: ${fmt(raw)} ג׳.</p>
      <div class="totals num"><span>ב-100 ג׳ מהמנה:</span><span class="t-k"><b>${fmt(per100("kcal"))}</b> קק"ל</span><span class="t-p">חלבון <b>${r1(per100("protein"))}</b> ג׳</span><span class="t-c">פחמימות <b>${r1(per100("carbs"))}</b> ג׳</span><span class="t-f">שומן <b>${r1(per100("fat"))}</b> ג׳</span></div>
      <div class="error" id="rErr"></div>
      <div class="row-gap"><button class="btn" id="rSave" style="flex:1">${R.id ? "שמירת השינויים במנה" : "שמירת המנה"}</button>${R.id ? `<button class="btn secondary" id="rNew">מנה חדשה</button>` : ""}</div>`
    : `<p class="subtle" style="margin-top:12px">עוד לא נוספו רכיבים.</p>`}
    ${mine.length ? `<div class="section-label">המנות שלי</div>${mine.map((f) => `<div class="log-entry"><span>${esc(f.he)} <span class="subtle num">${fmt(f.totalGrams)} ג׳</span></span><span class="subtle num">${macroLine(f.per100g)} ל-100 ג׳</span>
        <span class="meal-actions"><button class="btn-link small" data-redit="${esc(f.id)}">עריכה</button><button class="icon-btn" data-rdel="${esc(f.id)}" aria-label="מחיקה">×</button></span></div>`).join("")}` : ""}`;
  bindCommon(card, entries);
  const keepFields = () => {
    R.name = $("#rName").value;
    if ($("#rTotal")) { R.total = +$("#rTotal").value || null; R.unitGrams = +$("#rUnitG").value || null; }
  };
  bindSearch(card, entries, (en) => { keepFields(); R.items.push(en); renderAddCard(entries); $("#foodSearch").focus(); });
  $$("[data-rrm]", card).forEach((b) => b.addEventListener("click", () => { keepFields(); R.items.splice(+b.dataset.rrm, 1); renderAddCard(entries); }));
  $$("[data-rqty]", card).forEach((inp) => inp.addEventListener("change", () => {
    keepFields();
    const e = R.items[+inp.dataset.rqty], v = +inp.value;
    if (v > 0 && v <= 100000) rescaleEntry(e, e.unit ? v * (e.grams / e.qty) : v);
    renderAddCard(entries);
  }));
  ["#rTotal", "#rUnitG"].forEach((sel) => { const el = $(sel); if (el) el.addEventListener("change", () => { keepFields(); renderAddCard(entries); }); });
  const nw = $("#rNew");
  if (nw) nw.addEventListener("click", () => { recipeDraft = null; renderAddCard(entries); });
  const save = $("#rSave");
  if (save) save.addEventListener("click", async () => {
    keepFields();
    const name = R.name.trim(), { sum: S, raw: rawG } = recipeTotals(R.items), tot = R.total || rawG;
    if (!name) return ($("#rErr").textContent = "נא לתת שם למנה");
    if (!(tot > 0)) return ($("#rErr").textContent = "משקל לא תקין");
    if (R.total && R.total > rawG * 3) return ($("#rErr").textContent = "משקל המנה המוכנה גדול פי 3 מהרכיבים — כנראה טעות (אם הוספת מים, הוסף/י אותם כרכיב)");
    const per100g = {};
    for (const k in S) per100g[k] = (S[k] * 100) / tot;
    const body = {
      name, per100g, kind: "recipe", totalGrams: tot,
      units: R.unitGrams ? [["מנה", R.unitGrams]] : [],
      ingredients: R.items.map((e) => ({ name: e.name, grams: e.grams, n: e.n, ...(e.foodId !== undefined ? { foodId: e.foodId } : {}), ...(e.unit ? { unit: e.unit, qty: e.qty } : {}) })),
    };
    save.disabled = true;
    try {
      const food = R.id ? await api("PUT", "foods/" + R.id, body) : await api("POST", "foods", body);
      user.customFoods = (user.customFoods || []).filter((f) => f.id !== food.id).concat([food]); setCustomFoods(user.customFoods);
      recipeDraft = null; addMode = "food"; quickGroup = "mine";
      toast(`"${food.he}" נשמרה — עכשיו אפשר לרשום כמה אכלת`); renderAddCard(entries);
    } catch (e) { save.disabled = false; $("#rErr").textContent = e.message; }
  });
  $$("[data-redit]", card).forEach((b) => b.addEventListener("click", () => {
    const f = getCustomFoods().find((x) => x.id === b.dataset.redit);
    recipeDraft = { id: f.id, name: f.he, total: f.totalGrams, unitName: "מנה", unitGrams: f.units && f.units[0] ? f.units[0][1] : null,
      items: (f.ingredients || []).map((x) => ({ id: uid(), type: "food", ...JSON.parse(JSON.stringify(x)) })) };
    renderAddCard(entries); card.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  $$("[data-rdel]", card).forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("למחוק את המנה? מה שכבר נרשם ביומן נשאר.")) return;
    try {
      await api("DELETE", "foods/" + b.dataset.rdel);
      user.customFoods = user.customFoods.filter((f) => f.id !== b.dataset.rdel); setCustomFoods(user.customFoods);
      if (recipeDraft && recipeDraft.id === b.dataset.rdel) recipeDraft = null;
      renderAddCard(entries);
    } catch (e) { handleError(e); }
  }));
}

/** Amount picker for one food, in #amountRow. opts: { unitName, qty, label, onAdd(entry) } */
function openAmount(f, opts = {}) {
  const amountRow = $("#amountRow");
  const units = f.units || [];
  let ui = units.findIndex((u) => u[0] === opts.unitName);
  const startQty = ui >= 0 ? opts.qty : opts.unitName ? 100 : opts.qty || 100;
  amountRow.hidden = false;
  amountRow.innerHTML = `
    ${opts.label ? `<div class="amount-title"><b>${esc(f.he)}</b>${f.kind === "powder" ? ` <button type="button" class="btn-link small" id="editPowder">שינוי הערכים</button>` : ""}</div>` : ""}
    <label class="field">כמות<input type="number" inputmode="decimal" id="qty" min="0" step="any" value="${startQty}"></label>
    <label class="field">יחידה<select id="unit"><option value="">גרם</option>${units.map(([n, g], i) => `<option value="${i}" ${i === ui ? "selected" : ""}>${esc(n)} (${r1(g)} ג׳)</option>`).join("")}</select></label>
    <button class="btn" id="addItem">הוספה</button>
    <div class="amount-preview subtle num" id="preview"></div>
    ${(() => {
      const p = user.profile;
      if ((p.avoidFoods || []).includes(f.id)) return `<div class="note warn amount-warn">⚠️ סימנת שאת/ה לא אוכל/ת את זה.</div>`;
      const h = foodWarnings(f, p, N.excludedTags(p));
      return h.length ? `<div class="note warn amount-warn">⚠️ ${f.core && !f.custom ? "לא מתאים לתזונה שבחרת" : "לפי שם המזון ייתכן שהוא מכיל"}: ${h.join(", ")}. כדאי לבדוק.</div>` : "";
    })()}`;
  const qty = $("#qty"), unit = $("#unit"), preview = $("#preview");
  const grams = () => (unit.value === "" ? +qty.value : +qty.value * units[+unit.value][1]);
  const upd = () => { const g = grams(); preview.textContent = g > 0 ? `= ${r0(g)} ג׳ · ${macroLine(scale(f, g))}` : ""; };
  unit.addEventListener("change", () => { qty.value = unit.value === "" ? 100 : 1; upd(); });
  qty.addEventListener("input", upd);
  const add = () => {
    const g = grams();
    if (!(g > 0) || g > 10000) return toast("כמות לא תקינה");
    const u = unit.value === "" ? null : units[+unit.value][0];
    amountRow.hidden = true;
    opts.onAdd(foodEntry(f, g, mealType, u, u ? +qty.value : undefined));
  };
  $("#addItem").addEventListener("click", add);
  qty.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); });
  const ep = $("#editPowder");
  if (ep) ep.addEventListener("click", () => powderForm(amountRow, () => openAmount(myPowder(), opts), f));
  upd(); qty.focus(); qty.select();
}

/** Define (or redefine) "my protein powder" from its label, per 100 g. */
function powderForm(el, done, prev = null) {
  const v = (k) => (prev && prev.per100g[k] !== undefined ? r1(prev.per100g[k]) : "");
  const scoop = prev && prev.units && prev.units[0] ? prev.units[0][1] : 30;
  el.hidden = false;
  el.innerHTML = `
    <form id="powderForm" class="powder-form" novalidate>
      <div class="amount-title"><b>אבקת החלבון שלך</b><span class="subtle"> — מעתיקים מהתווית את הערכים ל-100 גרם. מגדירים פעם אחת.</span></div>
      <label class="field">שם<input type="text" name="name" maxlength="100" value="${esc(prev ? prev.he : "אבקת החלבון שלי")}"></label>
      <div class="quick-grid">
        <label class="field"><span class="t-p">חלבון ל-100 ג׳</span><div class="unit-input"><input type="number" inputmode="decimal" name="protein" min="0" max="100" required value="${v("protein")}"><span>ג׳</span></div></label>
        <label class="field"><span class="t-c">פחמימות ל-100 ג׳</span><div class="unit-input"><input type="number" inputmode="decimal" name="carbs" min="0" max="100" placeholder="0" value="${v("carbs")}"><span>ג׳</span></div></label>
        <label class="field"><span class="t-f">שומן ל-100 ג׳</span><div class="unit-input"><input type="number" inputmode="decimal" name="fat" min="0" max="100" placeholder="0" value="${v("fat")}"><span>ג׳</span></div></label>
        <label class="field">קלוריות ל-100 ג׳<div class="unit-input"><input type="number" inputmode="decimal" name="kcal" min="0" placeholder="יחושב" value="${prev ? v("kcal") : ""}"><span>קק"ל</span></div></label>
        <label class="field">משקל סקופ<div class="unit-input"><input type="number" inputmode="decimal" name="scoop" min="1" max="200" value="${scoop}"><span>ג׳</span></div></label>
      </div>
      <div class="error" id="powderErr"></div>
      <button class="btn" style="width:100%">שמירה</button>
    </form>`;
  $("#powderForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target), num = (k) => (fd.get(k) === "" ? null : Number(fd.get(k)));
    const p = num("protein"), c = num("carbs") ?? 0, fat = num("fat") ?? 0, scoopG = num("scoop") ?? 30;
    if (!(p > 0) || p > 100) return ($("#powderErr").textContent = "נא להזין כמה חלבון יש ב-100 גרם (לפי התווית)");
    if (c < 0 || fat < 0 || p + c + fat > 100) return ($("#powderErr").textContent = "סכום החלבון, הפחמימות והשומן לא יכול לעבור 100 ג׳ ל-100 ג׳");
    if (!(scoopG > 0 && scoopG <= 200)) return ($("#powderErr").textContent = "משקל סקופ לא תקין");
    const per100g = { kcal: num("kcal") ?? p * 4 + c * 4 + fat * 9, protein: p, carbs: c, fat };
    try {
      const food = await api("POST", "foods", { name: String(fd.get("name") || "").trim() || "אבקת החלבון שלי", per100g, units: [["סקופ", scoopG]], kind: "powder" });
      let list = (user.customFoods || []).concat([food]);
      if (prev) { await api("DELETE", "foods/" + prev.id).catch(() => {}); list = list.filter((f) => f.id !== prev.id); }
      user.customFoods = list; setCustomFoods(list);
      toast("אבקת החלבון נשמרה"); done();
    } catch (e) { $("#powderErr").textContent = e.message; }
  });
}

// ---------- alerts & suggestions ----------
function renderAlerts(T, S, entries) {
  const sugg = suggestions(user.profile, T, S, CORE_FOODS);
  const open = gaps(T, S).filter((g) => g.left / g.target > 0.15 && g.key !== "fiber");
  let html = `<div class="card-head"><h2>מה חסר והצעות</h2></div>`;
  if (!entries.length) html += `<div class="alert">🍽️ <div>עוד לא נרשם אוכל. היעד: <b>${T.protein} ג׳ חלבון</b>, <b>${T.carbs} ג׳ פחמימות</b>, <b>${T.fat} ג׳ שומן</b>.</div></div>`;
  else if (open.length) html += `<div class="alert">⚠️ <div>חסרים לך עוד ${open.map((g) => `<b>${r0(g.left)} ג׳ ${g.he}</b>`).join(", ")} כדי להגיע ליעד.</div></div>`;
  else html += `<div class="alert ok">✅ <div>הגעת ליעדי המאקרו של היום. כל הכבוד!</div></div>`;
  if (T.kcal - S.kcal < -150) html += `<div class="alert">📈 <div>עברת את יעד הקלוריות ב-${fmt(S.kcal - T.kcal)} קק"ל.</div></div>`;
  html += sugg.map((s) => `<div class="sugg">
    <div><b>${s.grams} ג׳ ${esc(shortName(s.f.he))}</b>${s.liked ? `<span class="tag">אהוב עליך</span>` : ""}
      <div class="why num">${s.micro ? `משלים ${s.micro.he} (${r0((s.n[s.micro.key] / T.micros[s.micro.key]) * 100)}% מהיעד)` : `משלים ${r0(s.n[s.gap.key])} ג׳ ${s.gap.he}`} · ${fmt(s.n.kcal)} קק"ל</div></div>
    <button class="btn small secondary" data-sugg="${s.f.id}:${s.grams}">הוספה</button></div>`).join("");
  return html;
}

// ---------- history ----------
async function renderHistory() {
  const T = N.calcTargets(user.profile);
  app.innerHTML = `<div class="loading">טוען…</div>`;
  let h;
  try { h = await api("GET", `history?days=${historyDays}&to=${todayStr()}`); } catch (e) { return handleError(e); }
  const logged = h.days.filter((d) => d.logged);
  const avg = (k) => (logged.length ? logged.reduce((a, d) => a + d.totals[k], 0) / logged.length : 0);
  const from = h.days[0].date, to = h.days.at(-1).date;
  const ws = h.weights.filter((w) => w.date >= from && w.date <= to);
  const wChange = ws.length >= 2 ? ws.at(-1).kg - ws[0].kg : null;
  app.innerHTML = `
    <div class="day-head">
      <h1>היסטוריה</h1>
      <div class="tabs compact">${[7, 14, 30, 90].map((n) => `<button data-range="${n}" class="${historyDays === n ? "on" : ""}">${n} ימים</button>`).join("")}</div>
    </div>
    <div class="tiles">
      <div class="card tile"><span class="subtle">ממוצע קלוריות ליום</span><b class="num">${logged.length ? fmt(avg("kcal")) : "—"}</b><span class="subtle">יעד ${fmt(T.kcal)}</span></div>
      <div class="card tile"><span class="subtle">ממוצע חלבון ליום</span><b class="num">${logged.length ? r0(avg("protein")) + " ג׳" : "—"}</b><span class="subtle">יעד ${T.protein} ג׳</span></div>
      <div class="card tile"><span class="subtle">ימים מתועדים</span><b class="num">${logged.length} / ${h.days.length}</b><span class="subtle">&nbsp;</span></div>
      <div class="card tile"><span class="subtle">שינוי במשקל</span><b class="num">${wChange === null ? "—" : `<span dir="ltr">${wChange > 0 ? "+" : wChange < 0 ? "−" : ""}${Math.abs(r1(wChange))}</span> ק"ג`}</b><span class="subtle">${ws.length ? `נוכחי ${user.profile.weight} ק"ג` : "אין שקילות בטווח"}</span></div>
    </div>
    <div class="grid dash">
      <div class="stack">
        <div class="card"><div class="card-head"><h2>קלוריות ליום</h2><span class="subtle">הקו המקווקו: היעד הנוכחי</span></div><div id="chKcal"></div></div>
        <div class="card"><div class="card-head"><h2>חלבון ליום (גרם)</h2></div><div id="chProt"></div></div>
      </div>
      <div class="stack">
        <div class="card">
          <div class="card-head"><h2>משקל</h2></div>
          <form id="weighIn" class="weigh-row" novalidate>
            <label class="field">תאריך<input type="date" name="date" value="${todayStr()}" max="${todayStr()}"></label>
            <label class="field">משקל<div class="unit-input"><input type="number" inputmode="decimal" name="kg" step="0.1" min="5" max="300" placeholder="${user.profile.weight}"><span>ק"ג</span></div></label>
            <button class="btn">שמירה</button>
          </form>
          <p class="subtle" style="margin:8px 0 14px">השקילה האחרונה מעדכנת את היעדים היומיים אוטומטית.</p>
          <div id="chWeight">${ws.length ? "" : `<div class="empty">עוד אין שקילות בטווח הזה</div>`}</div>
        </div>
        <details class="card table-view"><summary>הצגה כטבלה</summary>
          <table><thead><tr><th>תאריך</th><th>קק"ל</th><th>חלבון</th><th>פחמימות</th><th>שומן</th><th>סיבים</th></tr></thead><tbody>
          ${h.days.slice().reverse().map((d) => `<tr><td>${d.date.split("-").reverse().slice(0, 2).join(".")}</td>${d.logged ? `<td>${fmt(d.totals.kcal)}</td><td>${r0(d.totals.protein)}</td><td>${r0(d.totals.carbs)}</td><td>${r0(d.totals.fat)}</td><td>${r0(d.totals.fiber)}</td>` : `<td colspan="5" class="subtle">לא נרשם</td>`}</tr>`).join("")}
          </tbody></table></details>
      </div>
    </div>`;
  $$("[data-range]").forEach((b) => b.addEventListener("click", () => { historyDays = +b.dataset.range; renderHistory(); }));
  barChart($("#chKcal"), { days: h.days.map((d) => ({ date: d.date, value: d.logged ? d.totals.kcal : null })), target: T.kcal, color: "#5b6475", unit: "קק\"ל", label: "קלוריות ליום" });
  barChart($("#chProt"), { days: h.days.map((d) => ({ date: d.date, value: d.logged ? d.totals.protein : null })), target: T.protein, color: "var(--protein)", unit: "ג׳ חלבון", label: "חלבון ליום" });
  if (ws.length) lineChart($("#chWeight"), { points: ws, from, to, color: "#16181d", label: "משקל לאורך זמן" });
  $("#weighIn").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target), kg = Number(fd.get("kg")), date = String(fd.get("date"));
    if (!(kg >= 5 && kg <= 300)) return toast("משקל בין 5 ל-300 ק\"ג");
    try { const r = await api("PUT", "weights/" + date, { kg }); user.profile = r.profile; toast("השקילה נשמרה"); renderHistory(); }
    catch (err) { handleError(err); }
  });
}

// ---------- profile ----------
function pushSupport() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    return ios ? "באייפון: קודם מוסיפים את האתר למסך הבית (שיתוף ← \"הוסף למסך הבית\"), פותחים אותו משם, ואז מפעילים כאן." : "הדפדפן הזה לא תומך בהתראות.";
  }
  return null;
}
const b64ToBytes = (b64) => { const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };

async function enablePush() {
  const { key } = await api("GET", "push/key");
  if (!key) throw new Error("ההתראות עוד לא הוגדרו בשרת.");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("לא ניתן אישור להתראות בדפדפן.");
  const reg = await navigator.serviceWorker.ready;
  let sub;
  try {
    sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }));
  } catch {
    throw new Error("הדפדפן לא אישר הרשמה להתראות (למשל בגלישה בסתר). נסו בחלון רגיל, או מהאפליקציה במסך הבית.");
  }
  const r = await api("POST", "push/subscribe", { subscription: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  user.settings = r.settings;
}

function renderProfile() {
  const p = user.profile, T = N.calcTargets(p), s = user.settings, unsupported = pushSupport();
  app.innerHTML = `
    <div class="day-head"><h1>הפרופיל שלי</h1><button class="btn secondary" id="editProfile">עריכת הנתונים</button></div>
    <div class="grid dash">
      <div class="stack">
        <div class="card">
          <div class="card-head"><h2>הנתונים שלך</h2></div>
          <dl class="kv">
            <dt>שם</dt><dd>${esc(user.name)}</dd>
            <dt>אימייל</dt><dd dir="ltr">${esc(user.email)}</dd>
            <dt>מין</dt><dd>${p.sex === "male" ? "זכר" : "נקבה"}</dd>
            <dt>גיל</dt><dd>${p.age}</dd>
            <dt>משקל</dt><dd>${p.weight} ק"ג</dd>
            <dt>גובה</dt><dd>${p.height} ס"מ</dd>
            ${T.minor ? "" : `<dt>BMI</dt><dd>${T.bmi}</dd>`}
            <dt>פעילות</dt><dd>${N.ACTIVITY[p.activity].he}</dd>
            <dt>מטרה</dt><dd>${goalLabel(p)}</dd>
            <dt>תזונה</dt><dd>${N.DIETS[p.diet].he}</dd>
            <dt>אלרגיות</dt><dd>${p.allergies.length ? p.allergies.map((a) => N.ALLERGIES[a].he).join(", ") : "אין"}</dd>
            <dt>לא אוכל/ת</dt><dd>${[...(p.avoid || []).map((a) => N.AVOID[a].he), ...(p.avoidFoods || []).map((id) => { const f = CORE_FOODS.find((x) => x.id === id); return f ? shortName(f.he).split(",")[0] : null; }).filter(Boolean)].join(", ") || "—"}</dd>
          </dl>
        </div>
        <div class="card">
          <div class="card-head"><h2>תזכורת יומית</h2></div>
          <p class="muted" style="margin-bottom:12px">אם עד השעה שבחרת לא הגעת ליעד החלבון, הפחמימות או השומן — תקבל/י התראה לטלפון עם הצעה מה לאכול. גם כשהאתר סגור.</p>
          <label class="field" style="margin-bottom:14px">שעת בדיקה<input type="time" id="remTime" value="${esc(s.reminderTime)}"></label>
          ${unsupported ? `<div class="note warn">${unsupported}</div>` : `
            <div class="row-gap">
              <button class="btn" id="pushOn">${s.notify ? "התראות פעילות ✓ (חיבור מחדש)" : "הפעלת התראות במכשיר הזה"}</button>
              ${s.notify ? `<button class="btn secondary" id="pushTest">התראת בדיקה</button><button class="btn-link" id="pushOff">כיבוי</button>` : ""}
            </div>`}
          <div class="error" id="pushErr" style="margin-top:8px"></div>
        </div>
      </div>
      <div class="stack">
        <div class="card">
          <div class="card-head"><h2>איך חושבו היעדים שלך</h2></div>
          <div class="explain">
            ${T.minor ? energyExplainChild(p, T) : `
            <p><b>1. קצב חילוף חומרים במנוחה (BMR): ${fmt(T.bmr)} קק"ל</b><br>
            נוסחת Mifflin-St Jeor: <code>10×${p.weight} + 6.25×${p.height} − 5×${p.age} ${p.sex === "male" ? "+ 5" : "− 161"}</code></p><br>
            <p><b>2. הוצאה יומית (TDEE): ${fmt(T.tdee)} קק"ל</b><br>BMR × מקדם פעילות ${N.ACTIVITY[p.activity].factor}</p><br>
            <p><b>3. יעד לפי המטרה: ${fmt(T.kcal)} קק"ל</b><br>
            ${{ lose: "גירעון של 500 קק\"ל (המלצת NIH לירידה של כחצי ק\"ג בשבוע)", maintain: "ללא שינוי", gain: "עודף של 500 קק\"ל", muscle: "עודף של 10% (מסקירת Iraki et al. 2019)" }[p.goal]}</p><br>`}
            <p><b>${T.minor ? 3 : 4}. חלבון: ${T.protein} ג׳</b> (${T.proteinPerKg} ג׳ לק"ג${T.minor ? ", ה-RDA לגיל" : ""}) · <b>שומן: ${T.fat} ג׳</b> (${r0((T.fat * 9 / T.kcal) * 100)}% מהקלוריות) · <b>סיבים: ${T.fiber} ג׳</b> (${T.minor ? "הצריכה המומלצת לגיל" : "14 ג׳ לכל 1000 קק\"ל"}) · <b>פחמימות: ${T.carbs} ג׳</b> (היתרה, בלי סיבים — כמו בתוויות בישראל)</p><br>
            <p><b>${T.minor ? 4 : 5}. ויטמינים ומינרלים</b> לפי טבלאות ה-DRI של האקדמיה הלאומית למדעים בארה"ב, לפי גיל ומין${N.DIETS[p.diet].veg ? " (ברזל × 1.8 לצמחונים/טבעונים)" : ""}.</p>
            ${T.notes.map((n) => `<div class="note warn" style="margin-top:12px">${n}</div>`).join("")}
            <p style="margin-top:14px"><a href="#sources">לרשימת המקורות המלאה ←</a></p>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h2>שינוי סיסמה</h2></div>
          <form id="pwForm" class="stack-form" novalidate>
            <input type="text" name="username" autocomplete="username" value="${esc(user.email)}" hidden>
            <label class="field">סיסמה נוכחית<input type="password" name="current" autocomplete="current-password" dir="ltr" required></label>
            <label class="field">סיסמה חדשה (8 תווים לפחות)<input type="password" name="next" autocomplete="new-password" minlength="8" dir="ltr" required></label>
            <button class="btn">שמירת הסיסמה</button>
            <p class="muted small">שינוי הסיסמה מנתק את כל המכשירים האחרים.</p>
          </form>
          <div class="error" id="pwErr"></div>
        </div>
        <div class="card">
          <div class="card-head"><h2>מחיקת החשבון</h2></div>
          <p class="muted" style="margin-bottom:12px">מוחק לצמיתות את החשבון, היומן, השקילות והמוצרים שלך. אי אפשר לשחזר.</p>
          <form id="delForm" class="stack-form" novalidate>
            <label class="field">סיסמה לאישור<input type="password" name="pw" autocomplete="current-password" dir="ltr"></label>
            <button class="btn danger">מחיקה לצמיתות</button>
          </form>
          <div class="error" id="delErr"></div>
        </div>
      </div>
    </div>`;
  $("#editProfile").addEventListener("click", () => { onbData = null; onbStep = 0; location.hash = "onboarding"; });
  $("#remTime").addEventListener("change", async (e) => {
    try { user.settings = (await api("PATCH", "me", { settings: { reminderTime: e.target.value } })).settings; toast("השעה נשמרה"); } catch (err) { handleError(err); }
  });
  const on = $("#pushOn"), test = $("#pushTest"), off = $("#pushOff");
  if (on) on.addEventListener("click", async () => {
    on.disabled = true; $("#pushErr").textContent = "";
    try { await enablePush(); toast("ההתראות הופעלו"); renderProfile(); } catch (e) { $("#pushErr").textContent = e.message; on.disabled = false; }
  });
  if (test) test.addEventListener("click", async () => {
    try { const r = await api("POST", "push/test", {}); toast(r.sent ? "נשלחה התראת בדיקה" : "ההתראה לא נשלחה"); } catch (e) { $("#pushErr").textContent = e.message; }
  });
  if (off) off.addEventListener("click", async () => {
    try { user.settings = (await api("PATCH", "me", { settings: { notify: false } })).settings; renderProfile(); } catch (e) { handleError(e); }
  });
  $("#pwForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), current = String(f.get("current") || ""), next = String(f.get("next") || "");
    $("#pwErr").textContent = "";
    if (!current) return ($("#pwErr").textContent = "נא להזין את הסיסמה הנוכחית");
    if (next.length < 8) return ($("#pwErr").textContent = "הסיסמה החדשה צריכה 8 תווים לפחות");
    try { await api("POST", "auth/password", { current, next }); e.target.reset(); toast("הסיסמה עודכנה"); }
    catch (err) { if (err.status === 401) handleError(err); else $("#pwErr").textContent = err.message; }
  });
  $("#delForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = String(new FormData(e.target).get("pw") || "");
    if (!pw) return ($("#delErr").textContent = "נא להזין סיסמה");
    if (!confirm("למחוק את החשבון וכל הנתונים לצמיתות?")) return;
    try { await api("DELETE", "me", undefined, { "x-confirm-password": pw }); user = null; logCache.clear(); location.hash = ""; route(); toast("החשבון נמחק"); }
    catch (err) { $("#delErr").textContent = err.message; }
  });
}

// ---------- sources ----------
function renderSources() {
  app.innerHTML = `
    <div class="day-head"><h1>מקורות הנתונים</h1></div>
    <div class="card"><ol class="sources">
      <li><b>ערכים תזונתיים של מזונות</b> — מאגר התזונה הלאומי הישראלי (צמרת), משרד הבריאות, כ-4,500 מזונות כולל מוצרים ישראליים ויחידות מידה. <a href="https://data.gov.il/dataset/nutrition-database" target="_blank" rel="noopener">data.gov.il</a></li>
      <li><b>ויטמינים ומינרלים (RDA/AI)</b> — National Academies of Sciences, Engineering, and Medicine, Dietary Reference Intakes; כפי שמפורסמים בדפי העובדות של NIH Office of Dietary Supplements. <a href="https://ods.od.nih.gov/HealthInformation/nutrientrecommendations.aspx" target="_blank" rel="noopener">ods.od.nih.gov</a></li>
      <li><b>טווחי מאקרו (AMDR), סיבים ופחמימה מינימלית</b> — NASEM, Dietary Reference Intakes for Energy, Carbohydrate, Fiber, Fat, Fatty Acids, Cholesterol, Protein, and Amino Acids (2005). <a href="https://nap.nationalacademies.org/catalog/10490" target="_blank" rel="noopener">nap.nationalacademies.org</a></li>
      <li><b>אשלגן ונתרן</b> — NASEM, Dietary Reference Intakes for Sodium and Potassium (2019). <a href="https://nap.nationalacademies.org/catalog/25353" target="_blank" rel="noopener">nap.nationalacademies.org</a></li>
      <li><b>צורך אנרגיה לילדים ונוער (גיל 1–17)</b> — Institute of Medicine. Dietary Reference Intakes for Energy, Carbohydrate, Fiber, Fat, Fatty Acids, Cholesterol, Protein, and Amino Acids. 2005, פרק 5 (נוסחאות EER ומקדמי פעילות). <a href="https://nap.nationalacademies.org/catalog/10490" target="_blank" rel="noopener">nap.nationalacademies.org</a></li>
      <li><b>בלי דיאטות הגבלה לילדים ובני נוער</b> — Golden NH, Schneider M, Wood C; AAP Committee on Nutrition. Preventing Obesity and Eating Disorders in Adolescents. Pediatrics. 2016;138(3):e20161649.</li>
      <li><b>נוסחת BMR (מגיל 18)</b> — Mifflin MD, St Jeor ST et al. Am J Clin Nutr. 1990;51(2):241-7. נמצאה המדויקת ביותר במבוגרים: Frankenfield D et al. J Am Diet Assoc. 2005;105(5):775-89.</li>
      <li><b>גירעון קלורי ומינימום קלוריות</b> — NIH NHLBI, Clinical Guidelines on the Identification, Evaluation, and Treatment of Overweight and Obesity in Adults.</li>
      <li><b>חלבון לספורטאים</b> — Thomas DT, Erdman KA, Burke LM. ACSM/AND/Dietitians of Canada Joint Position: Nutrition and Athletic Performance. 2016. · Jäger R et al. ISSN Position Stand: Protein and Exercise. 2017.</li>
      <li><b>חלבון לבניית שריר</b> — Morton RW et al. Br J Sports Med. 2018;52(6):376-384 (מטא-אנליזה).</li>
      <li><b>עודף קלורי לבניית שריר</b> — Iraki J et al. Sports (Basel). 2019;7(7):154.</li>
      <li><b>אנרגיה מסיבים (2 קק"ל לגרם)</b> — FAO Food and Nutrition Paper 77 (2003); תקנה האירופית 1169/2011.</li>
    </ol>
    <div class="note warn" style="margin-top:12px">מקדמי הפעילות (1.2–1.9) הם הערכה מקובלת ולא מדידה. ההוצאה האמיתית שונה מאדם לאדם ב-±10% ויותר — כדאי לעקוב אחרי המשקל 2–3 שבועות ולכוונן.</div>
    <div class="note" style="margin-top:12px">במאגר הישראלי הפחמימות מדווחות בלי סיבים (כמו בתוויות בישראל), ולכן גם היעד מחושב כך. לחלק מהמזונות חסרים ערכים של ויטמינים מסוימים — הם לא נספרים, ולכן סך הוויטמינים המוצג הוא הערכה מינימלית. חומצה פולית מוצגת כסך הפולאט (המאגר לא מפרסם DFE).</div>
    <div class="note" style="margin-top:12px">תגיות האלרגנים בהמלצות נבדקו ידנית, אבל מתכונים ומוצרים משתנים — באלרגיה מסכנת חיים תמיד לבדוק את התווית.</div>
    </div>`;
}

boot();
