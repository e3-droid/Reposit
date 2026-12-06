(function () {
  "use strict";
  const N = window.NUTRITION;
  const FOODS = window.FOODS;
  const FOOD_BY_ID = Object.fromEntries(FOODS.map((f) => [f.id, f]));
  const app = document.getElementById("app");
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const r0 = (x) => Math.round(x);
  const r1 = (x) => Math.round(x * 10) / 10;

  const MEALS = { breakfast: "ארוחת בוקר", lunch: "ארוחת צהריים", dinner: "ארוחת ערב", snack: "נשנושים" };
  // Raw-weight items and pure sugar are for logging only, not for suggestions.
  const NO_SUGGEST = new Set([171077, 171796, 171287, 169655, 169640]);
  const MAX_PORTION = { meat: 250, fish: 250, eggs: 150, dairy: 250, plant_protein: 250, legumes: 250, grains: 250, vegetables: 300, fruits: 250, nuts: 40, fats: 15, sweets: 20 };

  // ---------- state ----------
  let view = "today";
  let day = todayStr();
  let mealDraft = [];
  let mealType = guessMeal();
  let onbStep = 0;
  let onbData = null;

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

  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), 2200);
  }

  // ---------- routing ----------
  function route() {
    const user = Store.current();
    const hash = location.hash.replace("#", "") || "today";
    $("#topbar").hidden = !user || !user.profile;
    if (!user) return renderAuth();
    if (!user.profile || hash === "onboarding") return renderOnboarding(user);
    view = ["today", "profile", "sources"].includes(hash) ? hash : "today";
    $$("[data-nav]").forEach((a) => a.classList.toggle("active", a.dataset.nav === view));
    if (view === "profile") return renderProfile(user);
    if (view === "sources") return renderSources();
    renderToday(user);
  }
  window.addEventListener("hashchange", route);
  $("#logout").addEventListener("click", () => { Store.logout(); location.hash = ""; route(); });

  // ---------- auth ----------
  function renderAuth(mode = "signup") {
    app.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-hero">
          <div class="brand" style="margin-bottom:28px"><span class="brand-mark"></span>מאזן</div>
          <h1>יודעים בדיוק<br>מה נכנס לצלחת.</h1>
          <p>יעד יומי מותאם אישית לחלבון, פחמימות, שומן, סיבים, ויטמינים ומינרלים — לפי המשקל, הגובה, הגיל והמטרה שלך. כל הערכים מבוססים על מאגר משרד החקלאות האמריקאי (USDA) והמלצות האקדמיה הלאומית למדעים.</p>
        </div>
        <div class="card auth-card">
          <div class="tabs">
            <button data-mode="signup" class="${mode === "signup" ? "on" : ""}">הרשמה</button>
            <button data-mode="login" class="${mode === "login" ? "on" : ""}">כניסה</button>
          </div>
          <form id="authForm" novalidate>
            ${mode === "signup" ? `<label class="field">שם<input type="text" name="name" required autocomplete="name"></label>` : ""}
            <label class="field">אימייל<input type="email" name="email" required autocomplete="email"></label>
            <label class="field">סיסמה<input type="password" name="password" required minlength="6" autocomplete="${mode === "signup" ? "new-password" : "current-password"}"></label>
            <div class="error" id="authErr"></div>
            <button class="btn" type="submit">${mode === "signup" ? "יצירת חשבון" : "כניסה"}</button>
            <div class="note">גרסת בסיס: הנתונים נשמרים במכשיר הזה בלבד. סנכרון בין מכשירים יתווסף בשלב הבא.</div>
          </form>
        </div>
      </div>`;
    $$(".tabs button").forEach((b) => b.addEventListener("click", () => renderAuth(b.dataset.mode)));
    $("#authForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const err = $("#authErr");
      const email = String(fd.get("email") || ""), pw = String(fd.get("password") || "");
      if (!/^\S+@\S+\.\S+$/.test(email)) return (err.textContent = "כתובת אימייל לא תקינה");
      if (pw.length < 6) return (err.textContent = "סיסמה של 6 תווים לפחות");
      try {
        if (mode === "signup") {
          const name = String(fd.get("name") || "").trim();
          if (!name) return (err.textContent = "נא למלא שם");
          await Store.signup(name, email, pw);
        } else await Store.login(email, pw);
        route();
      } catch (ex) { err.textContent = ex.message; }
    });
  }

  // ---------- onboarding ----------
  const ONB_STEPS = ["body", "goal", "diet", "likes"];
  function renderOnboarding(user) {
    if (!onbData) onbData = Object.assign({ sex: "", age: "", weight: "", height: "", activity: "", goal: "", diet: "omnivore", allergies: [], likes: [] }, user.profile || {});
    const step = ONB_STEPS[onbStep];
    const d = onbData;
    let body = "";
    if (step === "body") {
      body = `
        <h1>נעים להכיר, ${esc(user.name)}</h1>
        <p class="muted" style="margin-top:6px">כדי לחשב את היעדים היומיים שלך צריך כמה נתונים בסיסיים.</p>
        <div class="section-label">מין ביולוגי <span class="subtle">(משפיע על חילוף החומרים ועל ההמלצות לוויטמינים)</span></div>
        <div class="choice-grid">
          ${choice("sex", "male", "זכר", "", d.sex)}${choice("sex", "female", "נקבה", "", d.sex)}
        </div>
        <div class="form-grid" style="margin-top:18px">
          <label class="field">גיל<div class="unit-input"><input type="number" name="age" min="18" max="100" value="${esc(d.age)}"><span>שנים</span></div></label>
          <label class="field">משקל<div class="unit-input"><input type="number" name="weight" min="35" max="300" step="0.1" value="${esc(d.weight)}"><span>ק"ג</span></div></label>
          <label class="field">גובה<div class="unit-input"><input type="number" name="height" min="120" max="230" value="${esc(d.height)}"><span>ס"מ</span></div></label>
        </div>
        <div class="note warn" style="margin-top:18px">החישובים מיועדים למבוגרים (18+). לא מתאים להריון, הנקה או מצב רפואי — במקרים אלה יש להתייעץ עם דיאטנ/ית.</div>`;
    } else if (step === "goal") {
      body = `
        <h1>מה המטרה שלך?</h1>
        <div class="choice-grid" style="margin-top:18px">
          ${Object.entries(N.GOALS).map(([k, g]) => choice("goal", k, g.icon + " " + g.he, goalHint(k), d.goal)).join("")}
        </div>
        <div class="section-label">רמת פעילות</div>
        <div class="choice-grid">
          ${Object.entries(N.ACTIVITY).map(([k, a]) => choice("activity", k, a.he.split(" (")[0], a.he.includes("(") ? a.he.split(" (")[1].replace(")", "") : "", d.activity)).join("")}
        </div>`;
    } else if (step === "diet") {
      body = `
        <h1>סגנון תזונה ואלרגיות</h1>
        <div class="section-label">סגנון תזונה</div>
        <div class="choice-grid">
          ${Object.entries(N.DIETS).map(([k, x]) => choice("diet", k, x.he.split(" (")[0], x.he.includes("(") ? x.he.split(" (")[1].replace(")", "") : "", d.diet)).join("")}
        </div>
        <div class="section-label">אלרגיות ורגישויות <span class="subtle">(אפשר לבחור כמה)</span></div>
        <div class="chips">
          ${Object.entries(N.ALLERGIES).map(([k, a]) => `<button type="button" class="chip ${d.allergies.includes(k) ? "on" : ""}" data-multi="allergies" data-val="${k}">${a.he}</button>`).join("")}
        </div>
        <p class="subtle" style="margin-top:12px">מזונות שלא מתאימים לך לא יוצעו לך בהמלצות.</p>`;
    } else {
      const tags = N.excludedTags(d);
      const allowed = FOODS.filter((f) => N.foodAllowed(f, tags) && !NO_SUGGEST.has(f.id));
      const byCat = {};
      allowed.forEach((f) => (byCat[f.cat] = byCat[f.cat] || []).push(f));
      body = `
        <h1>מה את/ה אוהב/ת לאכול?</h1>
        <p class="muted" style="margin-top:6px">ההמלצות היומיות יעדיפו את המזונות שבחרת. אפשר לשנות בכל זמן.</p>
        ${Object.entries(N.CATEGORIES).filter(([c]) => byCat[c]).map(([c, label]) => `
          <div class="section-label">${label}</div>
          <div class="chips">${byCat[c].map((f) => `<button type="button" class="chip ${d.likes.includes(f.id) ? "on" : ""}" data-multi="likes" data-val="${f.id}">${esc(f.he)}</button>`).join("")}</div>`).join("")}`;
    }
    app.innerHTML = `
      <div class="onb">
        <div class="brand"><span class="brand-mark"></span>מאזן</div>
        <div class="steps">${ONB_STEPS.map((_, i) => `<i class="${i <= onbStep ? "on" : ""}"></i>`).join("")}</div>
        <div class="card" style="padding:30px">
          ${body}
          <div class="error" id="onbErr" style="margin-top:12px"></div>
          <div class="onb-actions">
            <button class="btn secondary" id="back" ${onbStep === 0 ? "style=visibility:hidden" : ""}>חזרה</button>
            <button class="btn" id="next">${onbStep === ONB_STEPS.length - 1 ? "סיום וחישוב היעדים" : "המשך"}</button>
          </div>
        </div>
      </div>`;

    $$("[data-single]").forEach((b) => b.addEventListener("click", () => { d[b.dataset.single] = b.dataset.val; renderOnboarding(user); }));
    $$("[data-multi]").forEach((b) => b.addEventListener("click", () => {
      const arr = d[b.dataset.multi];
      const v = b.dataset.multi === "likes" ? Number(b.dataset.val) : b.dataset.val;
      const i = arr.indexOf(v); i >= 0 ? arr.splice(i, 1) : arr.push(v);
      b.classList.toggle("on");
    }));
    $$("input[type=number]").forEach((inp) => inp.addEventListener("input", () => (d[inp.name] = inp.value)));
    $("#back").addEventListener("click", () => { onbStep--; renderOnboarding(user); });
    $("#next").addEventListener("click", () => {
      const err = validateStep(step, d);
      if (err) return ($("#onbErr").textContent = err);
      if (onbStep < ONB_STEPS.length - 1) { onbStep++; return renderOnboarding(user); }
      const profile = { sex: d.sex, age: +d.age, weight: +d.weight, height: +d.height, activity: d.activity, goal: d.goal, diet: d.diet, allergies: d.allergies, likes: d.likes };
      Store.update((u) => (u.profile = profile));
      onbData = null; onbStep = 0;
      location.hash = "today"; route();
    });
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
      if (!(d.age >= 18 && d.age <= 100)) return "גיל בין 18 ל-100";
      if (!(d.weight >= 35 && d.weight <= 300)) return "משקל בין 35 ל-300 ק\"ג";
      if (!(d.height >= 120 && d.height <= 230)) return "גובה בין 120 ל-230 ס\"מ";
    }
    if (step === "goal") { if (!d.goal) return "נא לבחור מטרה"; if (!d.activity) return "נא לבחור רמת פעילות"; }
    return "";
  }

  // ---------- totals ----------
  function sumEntries(entries) {
    const t = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 0 };
    N.MICROS.forEach((m) => (t[m.key] = 0));
    for (const e of entries) for (const k in e.n) if (k in t) t[k] += e.n[k];
    return t;
  }
  function microAvg(totals, targets) {
    const ps = N.MICROS.map((m) => Math.min(totals[m.key] / targets.micros[m.key], 1));
    return ps.reduce((a, b) => a + b, 0) / ps.length;
  }

  // ---------- today ----------
  function renderToday(user) {
    const p = user.profile;
    const T = N.calcTargets(p);
    const entries = Store.entries(day);
    const S = sumEntries(entries);
    const vit = microAvg(S, T);

    app.innerHTML = `
      <div class="day-head">
        <div>
          <h1>${dayLabel(day) === "היום" ? `היי ${esc(user.name)} 👋` : dayLabel(day)}</h1>
          <p class="muted">${N.GOALS[p.goal].he} · יעד יומי ${T.kcal.toLocaleString()} קק"ל</p>
        </div>
        <div class="day-nav">
          <button id="prevDay" aria-label="יום קודם">›</button>
          <span>${dayLabel(day)}</span>
          <button id="nextDay" aria-label="יום הבא" ${day >= todayStr() ? "disabled style=opacity:.3" : ""}>‹</button>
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
            <p class="subtle" style="margin-top:14px">נתרן: ${r0(S.sodium).toLocaleString()} / ${T.sodiumMax.toLocaleString()} מ"ג (תקרה מומלצת)</p>
          </div>
        </div>
        <div class="stack">
          <div class="card" id="addCard"></div>
          <div class="card">
            <div class="card-head"><h2>מה אכלתי ${dayLabel(day) === "היום" ? "היום" : ""}</h2><span class="subtle num">${r0(S.kcal).toLocaleString()} קק"ל</span></div>
            ${renderLog(entries)}
          </div>
        </div>
      </div>`;

    Wheel.render($("#wheel"), {
      slices: [
        { share: T.split.protein, pct: S.protein / T.protein, color: "var(--protein)", grey: "var(--grey-protein)" },
        { share: T.split.carbs, pct: S.carbs / T.carbs, color: "var(--carbs)", grey: "var(--grey-carbs)" },
        { share: T.split.fat, pct: S.fat / T.fat, color: "var(--fat)", grey: "var(--grey-fat)" },
      ],
      vitPct: vit,
      centerBig: r0(S.kcal).toLocaleString(),
      centerSmall: `מתוך ${T.kcal.toLocaleString()} קק"ל`,
    });
    $("#prevDay").addEventListener("click", () => { day = shiftDay(day, -1); route(); });
    $("#nextDay").addEventListener("click", () => { if (day < todayStr()) { day = shiftDay(day, 1); route(); } });
    $$("[data-del]").forEach((b) => b.addEventListener("click", () => { Store.removeEntry(day, b.dataset.del); route(); }));
    $$("[data-sugg]").forEach((b) => b.addEventListener("click", () => {
      const [id, g] = b.dataset.sugg.split(":").map(Number);
      Store.addEntries(day, [foodEntry(FOOD_BY_ID[id], g, guessMeal())]);
      toast("נוסף ליומן"); route();
    }));
    renderAddCard(user);
    checkReminder(user, T, S);
  }

  function legendRow(name, color, val, target, unit) {
    const pct = target ? val / target : 0;
    const u = unit === "%" ? "%" : " ג׳";
    const shown = unit === "%" ? `<b class="num">${r0(val)}%</b>` : `<b class="num">${r0(val)}</b> / ${r0(target)}${u}`;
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
      return `<div class="log-meal"><h3><span>${label}</span><span class="num">${r0(kc)} קק"ל</span></h3>
        ${list.map((e) => `<div class="log-entry">
          <span>${esc(e.name)}${e.grams ? ` <span class="subtle num">${e.grams} ג׳</span>` : ""}</span>
          <span class="subtle num">ח ${r0(e.n.protein)} · פ ${r0(e.n.carbs)} · ש ${r0(e.n.fat)}</span>
          <button class="icon-btn" data-del="${e.id}" aria-label="מחיקה">×</button>
        </div>`).join("")}</div>`;
    }).join("");
  }

  function foodEntry(food, grams, meal) {
    return { id: Math.random().toString(36).slice(2), meal, type: "food", foodId: food.id, name: food.he, grams, n: N.scaleFood(food, grams) };
  }

  // ---------- add food card ----------
  let addMode = "food";
  function renderAddCard(user) {
    const card = $("#addCard");
    const totals = sumEntries(mealDraft);
    card.innerHTML = `
      <div class="card-head"><h2>הוספת אוכל</h2></div>
      <div class="tabs">
        <button data-add="food" class="${addMode === "food" ? "on" : ""}">מה אכלתי</button>
        <button data-add="quick" class="${addMode === "quick" ? "on" : ""}">הוספה מהירה (גרמים)</button>
      </div>
      <div class="meal-select">${Object.entries(MEALS).map(([k, l]) => `<button class="chip ${mealType === k ? "on" : ""}" data-meal="${k}">${l}</button>`).join("")}</div>
      ${addMode === "food" ? `
        <div class="add-row">
          <label class="field">מזון<div class="search-wrap"><input type="search" id="foodSearch" placeholder="חיפוש: אורז, חזה עוף, טופו..." autocomplete="off"><div class="results" id="results" hidden></div></div></label>
          <label class="field">כמות<div class="unit-input"><input type="number" id="grams" min="1" value="100"><span>גרם</span></div></label>
          <button class="btn" id="addItem" disabled>הוספה</button>
        </div>
        ${mealDraft.length ? `
          <div class="meal-items">${mealDraft.map((e, i) => `<div class="meal-item">
            <span>${esc(e.name)} <span class="subtle num">${e.grams} ג׳</span></span>
            <span class="macro-mini num">${r0(e.n.kcal)} קק"ל · ח ${r1(e.n.protein)} · פ ${r1(e.n.carbs)} · ש ${r1(e.n.fat)}</span>
            <button class="icon-btn" data-rm="${i}">×</button></div>`).join("")}</div>
          <div class="totals num"><span class="t-k">סה"כ <b>${r0(totals.kcal)}</b> קק"ל</span><span class="t-p">חלבון <b>${r1(totals.protein)}</b> ג׳</span><span class="t-c">פחמימות <b>${r1(totals.carbs)}</b> ג׳</span><span class="t-f">שומן <b>${r1(totals.fat)}</b> ג׳</span><span>סיבים <b>${r1(totals.fiber)}</b> ג׳</span></div>
          <button class="btn" id="saveMeal" style="width:100%">שמירת הארוחה ביומן</button>` : `<p class="subtle" style="margin-top:12px">אפשר להוסיף כמה מזונות לאותה ארוחה — הערכים מחושבים לפי 100 גרם מתוך מאגר USDA.</p>`}
      ` : `
        <div class="quick-grid">
          <label class="field"><span class="t-p">חלבון</span><div class="unit-input"><input type="number" id="qP" min="0" placeholder="0"><span>גרם</span></div></label>
          <label class="field"><span class="t-c">פחמימות</span><div class="unit-input"><input type="number" id="qC" min="0" placeholder="0"><span>גרם</span></div></label>
          <label class="field"><span class="t-f">שומן</span><div class="unit-input"><input type="number" id="qF" min="0" placeholder="0"><span>גרם</span></div></label>
        </div>
        <label class="field" style="margin-bottom:12px">תיאור (לא חובה)<input type="text" id="qName" placeholder="למשל: שייק חלבון"></label>
        <p class="subtle" id="qKcal" style="margin-bottom:12px">0 קק"ל (חלבון ופחמימה 4 קק"ל לגרם, שומן 9)</p>
        <button class="btn" id="quickAdd" style="width:100%">הוספה</button>`}
    `;
    $$("[data-add]", card).forEach((b) => b.addEventListener("click", () => { addMode = b.dataset.add; renderAddCard(user); }));
    $$("[data-meal]", card).forEach((b) => b.addEventListener("click", () => { mealType = b.dataset.meal; renderAddCard(user); }));

    if (addMode === "quick") {
      const calc = () => {
        const p = +$("#qP").value || 0, c = +$("#qC").value || 0, f = +$("#qF").value || 0;
        $("#qKcal").textContent = `${r0(p * 4 + c * 4 + f * 9)} קק"ל (חלבון ופחמימה 4 קק"ל לגרם, שומן 9)`;
        return { p, c, f };
      };
      ["#qP", "#qC", "#qF"].forEach((s) => $(s).addEventListener("input", calc));
      $("#quickAdd").addEventListener("click", () => {
        const { p, c, f } = calc();
        if (p + c + f <= 0) return toast("נא להזין לפחות ערך אחד");
        const name = $("#qName").value.trim() || "הוספה מהירה";
        Store.addEntries(day, [{ id: Math.random().toString(36).slice(2), meal: mealType, type: "quick", name, n: { kcal: p * 4 + c * 4 + f * 9, protein: p, carbs: c, fat: f } }]);
        toast("נוסף ליומן"); route();
      });
      return;
    }

    let selected = null, hl = -1, matches = [];
    const input = $("#foodSearch"), results = $("#results"), addBtn = $("#addItem"), grams = $("#grams");
    const showResults = () => {
      const q = input.value.trim();
      selected = null; addBtn.disabled = true;
      if (!q) { results.hidden = true; return; }
      matches = FOODS.filter((f) => f.he.includes(q) || f.en.toLowerCase().includes(q.toLowerCase())).slice(0, 12);
      hl = -1;
      results.innerHTML = matches.length
        ? matches.map((f, i) => `<button type="button" data-i="${i}"><span>${esc(f.he)}</span><small class="num">${r0(f.per100g.kcal)} קק"ל · ${r1(f.per100g.protein)} ג׳ חלבון ל-100 ג׳</small></button>`).join("")
        : `<div class="empty">לא נמצא במאגר — אפשר להשתמש ב"הוספה מהירה"</div>`;
      results.hidden = false;
      $$("button", results).forEach((b) => b.addEventListener("mousedown", (e) => { e.preventDefault(); pick(matches[+b.dataset.i]); }));
    };
    const pick = (f) => { selected = f; input.value = f.he; results.hidden = true; addBtn.disabled = false; grams.focus(); grams.select(); };
    input.addEventListener("input", showResults);
    input.addEventListener("blur", () => setTimeout(() => (results.hidden = true), 100));
    input.addEventListener("keydown", (e) => {
      if (results.hidden || !matches.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault(); hl = (hl + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
        $$("button", results).forEach((b, i) => b.classList.toggle("hl", i === hl));
      } else if (e.key === "Enter") { e.preventDefault(); pick(matches[Math.max(hl, 0)]); }
    });
    const add = () => {
      const g = +grams.value;
      if (!selected || !(g > 0)) return;
      mealDraft.push(foodEntry(selected, g, mealType));
      renderAddCard(user); $("#foodSearch").focus();
    };
    addBtn.addEventListener("click", add);
    grams.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); });
    $$("[data-rm]", card).forEach((b) => b.addEventListener("click", () => { mealDraft.splice(+b.dataset.rm, 1); renderAddCard(user); }));
    const save = $("#saveMeal");
    if (save) save.addEventListener("click", () => {
      Store.addEntries(day, mealDraft.map((e) => Object.assign(e, { meal: mealType })));
      mealDraft = []; toast("הארוחה נשמרה"); route();
    });
  }

  // ---------- alerts & suggestions ----------
  function gaps(T, S) {
    return [
      { key: "protein", he: "חלבון", left: T.protein - S.protein, target: T.protein },
      { key: "carbs", he: "פחמימות", left: T.carbs - S.carbs, target: T.carbs },
      { key: "fat", he: "שומן", left: T.fat - S.fat, target: T.fat },
      { key: "fiber", he: "סיבים", left: T.fiber - S.fiber, target: T.fiber },
    ];
  }

  function suggestions(profile, T, S) {
    const tags = N.excludedTags(profile);
    const kcalLeft = T.kcal - S.kcal;
    const pool = FOODS.filter((f) => N.foodAllowed(f, tags) && !NO_SUGGEST.has(f.id));
    const likes = new Set(profile.likes || []);
    const out = [];
    const used = new Set();
    // Macros first (largest relative gap first), fiber last.
    const open = gaps(T, S).filter((g) => g.left / g.target > 0.15)
      .sort((a, b) => (a.key === "fiber") - (b.key === "fiber") || b.left / b.target - a.left / a.target);
    for (const g of open) {
      if (out.length >= 3 || kcalLeft < 80) break;
      // density = grams of the missing nutrient per 100 kcal; favourites get a 1.5× boost
      const ranked = pool
        .filter((f) => !used.has(f.id) && (f.per100g[g.key] || 0) > 0 && f.per100g.kcal > 0)
        .map((f) => ({ f, score: ((f.per100g[g.key] || 0) / f.per100g.kcal) * (likes.has(f.id) ? 1.5 : 1) }))
        .sort((a, b) => b.score - a.score);
      for (const { f } of ranked) {
        let grams = (g.left / f.per100g[g.key]) * 100;
        grams = Math.min(grams, MAX_PORTION[f.cat] || 200, (kcalLeft / f.per100g.kcal) * 100);
        const step = grams < 60 ? 5 : 10;
        grams = Math.round(grams / step) * step;
        if (grams < 15) continue;
        const n = N.scaleFood(f, grams);
        out.push({ f, grams, n, gap: g, liked: likes.has(f.id) });
        used.add(f.id);
        break;
      }
    }
    // One micronutrient suggestion for the lowest vitamin/mineral, if calories allow.
    if (kcalLeft >= 80) {
      const low = N.MICROS.map((m) => ({ m, pct: S[m.key] / T.micros[m.key] })).sort((a, b) => a.pct - b.pct)[0];
      if (low.pct < 0.6) {
        const best = pool.filter((f) => !used.has(f.id) && f.per100g[low.m.key] > 0)
          .map((f) => ({ f, score: (f.per100g[low.m.key] / f.per100g.kcal) * (likes.has(f.id) ? 1.5 : 1) }))
          .sort((a, b) => b.score - a.score)[0];
        if (best) {
          const f = best.f;
          let grams = Math.min(MAX_PORTION[f.cat] || 200, (kcalLeft / f.per100g.kcal) * 100, 150);
          grams = Math.round(grams / 10) * 10;
          if (grams >= 15) out.push({ f, grams, n: N.scaleFood(f, grams), micro: low.m, liked: likes.has(f.id) });
        }
      }
    }
    return out;
  }

  function renderAlerts(T, S, entries) {
    const user = Store.current();
    const sugg = suggestions(user.profile, T, S);
    const open = gaps(T, S).filter((g) => g.left / g.target > 0.15 && g.key !== "fiber");
    let html = `<div class="card-head"><h2>מה חסר והצעות</h2></div>`;
    if (!entries.length) html += `<div class="alert">🍽️ <div>עוד לא נרשם אוכל היום. היעד שלך: <b>${T.protein} ג׳ חלבון</b>, <b>${T.carbs} ג׳ פחמימות</b>, <b>${T.fat} ג׳ שומן</b>.</div></div>`;
    else if (open.length) html += `<div class="alert">⚠️ <div>חסרים לך עוד ${open.map((g) => `<b>${r0(g.left)} ג׳ ${g.he}</b>`).join(", ")} כדי להגיע ליעד.</div></div>`;
    else html += `<div class="alert ok">✅ <div>הגעת ליעדי המאקרו של היום. כל הכבוד!</div></div>`;
    if (T.kcal - S.kcal < -150) html += `<div class="alert">📈 <div>עברת את יעד הקלוריות ב-${r0(S.kcal - T.kcal)} קק"ל.</div></div>`;
    if (sugg.length) {
      html += sugg.map((s) => `<div class="sugg">
        <div><b>${s.grams} ג׳ ${esc(s.f.he)}</b>${s.liked ? `<span class="tag">אהוב עליך</span>` : ""}
          <div class="why num">${s.micro ? `משלים ${s.micro.he} (${r0((s.n[s.micro.key] / T.micros[s.micro.key]) * 100)}% מהיעד)` : `משלים ${r0(s.n[s.gap.key])} ג׳ ${s.gap.he}`} · ${r0(s.n.kcal)} קק"ל</div></div>
        <button class="btn small secondary" data-sugg="${s.f.id}:${s.grams}">הוספה</button></div>`).join("");
    }
    return html;
  }

  // ---------- reminders (browser notifications while the site is open) ----------
  let reminderTimer = null;
  function checkReminder(user, T, S) {
    clearInterval(reminderTimer);
    const tick = () => {
      const u = Store.current();
      if (!u || !u.settings.notify || day !== todayStr()) return;
      const [h, m] = u.settings.reminderTime.split(":").map(Number);
      const now = new Date();
      if (now.getHours() * 60 + now.getMinutes() < h * 60 + m) return;
      const key = "maazan:notified:" + u.email + ":" + todayStr();
      if (localStorage.getItem(key)) return;
      const S2 = sumEntries(Store.entries(todayStr()));
      const open = gaps(T, S2).filter((g) => g.left / g.target > 0.2 && g.key !== "fiber");
      if (!open.length) return;
      localStorage.setItem(key, "1");
      const msg = "חסרים לך עוד " + open.map((g) => r0(g.left) + " ג׳ " + g.he).join(", ");
      if ("Notification" in window && Notification.permission === "granted") new Notification("מאזן — תזכורת יומית", { body: msg });
      else toast(msg);
    };
    tick();
    reminderTimer = setInterval(tick, 60000);
  }

  // ---------- profile ----------
  function renderProfile(user) {
    const p = user.profile;
    const T = N.calcTargets(p);
    const s = user.settings;
    app.innerHTML = `
      <div class="day-head"><h1>הפרופיל שלי</h1><button class="btn secondary" id="editProfile">עריכת הנתונים</button></div>
      <div class="grid dash">
        <div class="stack">
          <div class="card">
            <div class="card-head"><h2>הנתונים שלך</h2></div>
            <dl class="kv">
              <dt>מין</dt><dd>${p.sex === "male" ? "זכר" : "נקבה"}</dd>
              <dt>גיל</dt><dd>${p.age}</dd>
              <dt>משקל</dt><dd>${p.weight} ק"ג</dd>
              <dt>גובה</dt><dd>${p.height} ס"מ</dd>
              <dt>BMI</dt><dd>${T.bmi}</dd>
              <dt>פעילות</dt><dd>${N.ACTIVITY[p.activity].he}</dd>
              <dt>מטרה</dt><dd>${N.GOALS[p.goal].he}</dd>
              <dt>תזונה</dt><dd>${N.DIETS[p.diet].he}</dd>
              <dt>אלרגיות</dt><dd>${p.allergies.length ? p.allergies.map((a) => N.ALLERGIES[a].he).join(", ") : "אין"}</dd>
            </dl>
          </div>
          <div class="card">
            <div class="card-head"><h2>תזכורות</h2></div>
            <label class="field" style="flex-direction:row;align-items:center;gap:10px;margin-bottom:12px"><input type="checkbox" id="notify" ${s.notify ? "checked" : ""}> לשלוח לי התראה אם לא הגעתי ליעד</label>
            <label class="field">שעת בדיקה<input type="time" id="remTime" value="${s.reminderTime}"></label>
            <p class="subtle" style="margin-top:10px">בגרסת הבסיס ההתראה נשלחת כשהאתר פתוח בדפדפן. התראות גם כשהאתר סגור דורשות שרת — זה בשלב הבא.</p>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h2>איך חושבו היעדים שלך</h2></div>
          <div class="explain">
            <p><b>1. קצב חילוף חומרים במנוחה (BMR): ${T.bmr.toLocaleString()} קק"ל</b><br>
            נוסחת Mifflin-St Jeor: <code>10×${p.weight} + 6.25×${p.height} − 5×${p.age} ${p.sex === "male" ? "+ 5" : "− 161"}</code></p><br>
            <p><b>2. הוצאה יומית (TDEE): ${T.tdee.toLocaleString()} קק"ל</b><br>
            BMR × מקדם פעילות ${N.ACTIVITY[p.activity].factor}</p><br>
            <p><b>3. יעד לפי המטרה: ${T.kcal.toLocaleString()} קק"ל</b><br>
            ${{ lose: "גירעון של 500 קק\"ל (המלצת NIH לירידה של כחצי ק\"ג בשבוע)", maintain: "ללא שינוי", gain: "עודף של 500 קק\"ל", muscle: "עודף של 10% (מסקירת Iraki et al. 2019)" }[p.goal]}</p><br>
            <p><b>4. חלבון: ${T.protein} ג׳</b> (${T.proteinPerKg} ג׳ לק"ג) · <b>שומן: ${T.fat} ג׳</b> (${r0(T.split.fat * 100)}% מהקלוריות) · <b>פחמימות: ${T.carbs} ג׳</b> (היתרה) · <b>סיבים: ${T.fiber} ג׳</b> (14 ג׳ לכל 1000 קק"ל)</p><br>
            <p><b>5. ויטמינים ומינרלים</b> לפי טבלאות ה-DRI של האקדמיה הלאומית למדעים בארה"ב, לפי גיל ומין${p.diet === "vegetarian" || p.diet === "vegan" ? " (ברזל × 1.8 לצמחונים/טבעונים)" : ""}.</p>
            ${T.notes.map((n) => `<div class="note warn" style="margin-top:12px">${n}</div>`).join("")}
            <p style="margin-top:14px"><a href="#sources">לרשימת המקורות המלאה ←</a></p>
          </div>
        </div>
      </div>`;
    $("#editProfile").addEventListener("click", () => { onbData = null; onbStep = 0; location.hash = "onboarding"; });
    $("#notify").addEventListener("change", async (e) => {
      if (e.target.checked && "Notification" in window && Notification.permission === "default") await Notification.requestPermission();
      Store.update((u) => (u.settings.notify = e.target.checked));
    });
    $("#remTime").addEventListener("change", (e) => Store.update((u) => (u.settings.reminderTime = e.target.value)));
  }

  // ---------- sources ----------
  function renderSources() {
    app.innerHTML = `
      <div class="day-head"><h1>מקורות הנתונים</h1></div>
      <div class="card"><ol class="sources">
        <li><b>ערכים תזונתיים של מזונות</b> — USDA FoodData Central, SR Legacy (משרד החקלאות האמריקאי). כל מזון במאגר מקושר למזהה FDC שלו. <a href="https://fdc.nal.usda.gov/" target="_blank" rel="noopener">fdc.nal.usda.gov</a></li>
        <li><b>ויטמינים ומינרלים (RDA/AI)</b> — National Academies of Sciences, Engineering, and Medicine, Dietary Reference Intakes; כפי שמפורסמים בדפי העובדות של NIH Office of Dietary Supplements. <a href="https://ods.od.nih.gov/HealthInformation/nutrientrecommendations.aspx" target="_blank" rel="noopener">ods.od.nih.gov</a></li>
        <li><b>טווחי מאקרו (AMDR), סיבים ופחמימה מינימלית</b> — NASEM, Dietary Reference Intakes for Energy, Carbohydrate, Fiber, Fat, Fatty Acids, Cholesterol, Protein, and Amino Acids (2005). <a href="https://nap.nationalacademies.org/catalog/10490" target="_blank" rel="noopener">nap.nationalacademies.org</a></li>
        <li><b>אשלגן ונתרן</b> — NASEM, Dietary Reference Intakes for Sodium and Potassium (2019). <a href="https://nap.nationalacademies.org/catalog/25353" target="_blank" rel="noopener">nap.nationalacademies.org</a></li>
        <li><b>נוסחת BMR</b> — Mifflin MD, St Jeor ST et al. Am J Clin Nutr. 1990;51(2):241-7. נמצאה המדויקת ביותר במבוגרים: Frankenfield D et al. J Am Diet Assoc. 2005;105(5):775-89.</li>
        <li><b>גירעון קלורי ומינימום קלוריות</b> — NIH NHLBI, Clinical Guidelines on the Identification, Evaluation, and Treatment of Overweight and Obesity in Adults.</li>
        <li><b>חלבון לספורטאים</b> — Thomas DT, Erdman KA, Burke LM. ACSM/AND/Dietitians of Canada Joint Position: Nutrition and Athletic Performance. 2016. · Jäger R et al. ISSN Position Stand: Protein and Exercise. 2017.</li>
        <li><b>חלבון לבניית שריר</b> — Morton RW et al. Br J Sports Med. 2018;52(6):376-384 (מטא-אנליזה).</li>
        <li><b>עודף קלורי לבניית שריר</b> — Iraki J et al. Sports (Basel). 2019;7(7):154.</li>
      </ol>
      <div class="note warn" style="margin-top:12px">מקדמי הפעילות (1.2–1.9) הם הערכה מקובלת ולא מדידה. ההוצאה האמיתית שונה מאדם לאדם ב-±10% ויותר — כדאי לעקוב אחרי המשקל 2–3 שבועות ולכוונן.</div>
      <div class="note" style="margin-top:12px">לחלק מהמזונות חסרים ב-USDA נתונים על ויטמינים מסוימים — במקרה כזה הם לא נספרים, ולכן סך הוויטמינים המוצג הוא הערכה מינימלית.</div>
      </div>`;
  }

  route();
})();
