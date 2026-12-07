// Browser flow: Jain diet + "no crucifers" + one food crossed out by hand.
// Checks the onboarding lists, the suggestions and the search warnings. Run like vegan-flow.cjs.
const { chromium } = require('playwright');
const path = require('path');
const OUT = process.env.E2E_SHOTS || null;
const BASE = process.env.BASE_URL || 'http://localhost:8888';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const { CORE_FOODS } = await import(require('url').pathToFileURL(path.join(__dirname, '../../site/js/core-foods.js')).href);
  const BANNED = ['meat', 'fish', 'shellfish', 'egg', 'honey', 'root', 'allium', 'mushroom', 'cruciferous'];
  const TOMATO = 3663;
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errs.push(m.text()));
  await page.goto(BASE + '/'); await page.waitForSelector('#authForm');
  await page.fill('input[name=name]', 'פריה'); await page.fill('input[name=email]', 'jain@example.com'); await page.fill('input[name=password]', 'jain-pass-123');
  await page.click('button[type=submit]'); await page.waitForSelector('[data-single=sex]');
  await page.click('[data-single=sex][data-val=female]');
  await page.fill('input[name=age]', '34'); await page.fill('input[name=weight]', '58'); await page.fill('input[name=height]', '160');
  await page.click('#next');
  await page.click('[data-single=goal][data-val=maintain]'); await page.click('[data-single=activity][data-val=light]'); await page.click('#next');
  await page.click('[data-single=diet][data-val=jain]');
  await page.click('[data-multi=avoid][data-val=cruciferous]');
  if (OUT) await page.screenshot({ path: path.join(OUT, '01-diet.png'), fullPage: true });
  await page.click('#next');
  const listed = await page.$$eval('[data-multi=avoidFoods]', (bs) => bs.map((x) => +x.dataset.val));
  const bad = listed.map((id) => CORE_FOODS.find((f) => f.id === id)).filter((f) => f.tags.some((t) => BANNED.includes(t)));
  ok(listed.length > 20 && bad.length === 0, `"foods I don't eat" lists only allowed foods (${listed.length}) ${bad.map((f) => f.he).join(';')}`);
  await page.click(`[data-multi=avoidFoods][data-val="${TOMATO}"]`);
  ok(await page.locator(`[data-multi=avoidFoods][data-val="${TOMATO}"]`).evaluate((e) => e.classList.contains('on')), 'tomato crossed out');
  if (OUT) await page.screenshot({ path: path.join(OUT, '02-avoid-foods.png'), fullPage: true });
  await page.click('#next');
  const likes = await page.$$eval('[data-multi=likes]', (bs) => bs.map((x) => +x.dataset.val));
  ok(!likes.includes(TOMATO) && likes.length > 10, 'tomato is not offered as a liked food');
  await page.click('#next'); await page.waitForSelector('#wheel svg');
  const sugg = await page.$$eval('[data-sugg]', (bs) => bs.map((x) => +x.dataset.sugg.split(':')[0]));
  const suggBad = sugg.map((id) => CORE_FOODS.find((f) => f.id === id)).filter((f) => f.id === TOMATO || f.tags.some((t) => BANNED.includes(t)));
  ok(sugg.length > 0 && suggBad.length === 0, `suggestions respect Jain + no crucifers + no tomato (${sugg.length})`);
  if (OUT) await page.screenshot({ path: path.join(OUT, '03-today.png'), fullPage: true });

  async function warnFor(q, pick) {
    await page.fill('#foodSearch', q); await page.waitForSelector('#results button');
    await page.locator('#results button', { hasText: pick }).first().dispatchEvent('mousedown');
    await page.waitForSelector('#qty'); await page.waitForTimeout(150);
    return page.locator('.amount-warn').textContent().catch(() => '');
  }
  ok((await warnFor('רוטב שום', 'רוטב שום')).includes('בצל/שום'), 'search: garlic dressing (not a core food) warns by name');
  ok((await warnFor('תפוחי אדמה', 'תפוחי אדמה, מבושלים')).includes('לא מתאים לתזונה'), 'search: potato warns (diet)');
  ok((await warnFor('עגבניה', 'עגבניה, טריה')).includes('סימנת'), 'search: tomato warns (crossed out by hand)');
  ok((await warnFor('שומשום', 'שומשום')) === '', 'search: sesame is not mistaken for garlic');
  ok((await warnFor('חלב 3%', 'חלב 3%')) === '', 'search: milk is fine for Jain');
  if (OUT) await page.screenshot({ path: path.join(OUT, '04-search-warning.png'), fullPage: true });

  await page.goto(BASE + '/#profile'); await page.waitForSelector('.kv');
  const kv = await page.textContent('.kv');
  ok(kv.includes("ג'יין") && kv.includes('מצליבים') && kv.includes('עגבניה'), 'profile shows diet and what is avoided');
  ok((await page.textContent('.explain')).includes('1.8'), 'iron ×1.8 applies to the Jain (vegetarian) diet');
  ok(errs.length === 0, 'no console errors ' + JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
