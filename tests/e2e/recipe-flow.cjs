// Browser flow: "my dishes" — build a dish from ingredients by grams, set the cooked weight,
// save it, log 157 g of it and check the nutrients are the proportional share; then edit and delete it.
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = process.env.E2E_SHOTS || null;
const BASE = process.env.BASE_URL || 'http://localhost:8888';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
(async () => {
  const db = JSON.parse(fs.readFileSync(path.join(__dirname, '../../site/data/foods.json'), 'utf8'));
  const pi = db.fields.indexOf('protein'), ki = db.fields.indexOf('kcal');
  const byName = (he) => db.foods.find((f) => f[1] === he);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errs.push(m.text()));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE + '/'); await page.waitForSelector('#authForm');
  await page.fill('input[name=name]', 'סבתא'); await page.fill('input[name=email]', 'recipes@example.com'); await page.fill('input[name=password]', 'recipe-pass-1');
  await page.click('button[type=submit]'); await page.waitForSelector('[data-single=sex]');
  await page.click('[data-single=sex][data-val=female]');
  await page.fill('input[name=age]', '40'); await page.fill('input[name=weight]', '70'); await page.fill('input[name=height]', '160');
  await page.click('#next'); await page.click('[data-single=goal][data-val=maintain]'); await page.click('[data-single=activity][data-val=light]');
  for (let i = 0; i < 4; i++) await page.click('#next');
  await page.waitForSelector('#wheel svg');

  await page.click('[data-add=custom]'); await page.waitForSelector('#rName');
  ok(await page.$('#dishNames option[value="לזניה"]') !== null, 'suggested dish names offered (lasagna…)');
  await page.fill('#rName', 'הקציצות של סבתא');
  const used = [];
  const addIng = async (q, grams) => {
    await page.fill('#foodSearch', ''); await page.focus('#foodSearch'); await page.type('#foodSearch', q);
    await page.waitForSelector('#results button'); await page.waitForTimeout(600); // let the full DB finish loading and re-render
    await page.type('#foodSearch', ' '); await page.waitForSelector('#results button');
    await page.locator('#results button').first().dispatchEvent('mousedown');
    const name = await page.inputValue('#foodSearch');
    await page.waitForSelector('#qty'); await page.selectOption('#unit', ''); await page.fill('#qty', String(grams));
    await page.click('#addItem');
    const row = byName(name); used.push({ name, grams, row });
  };
  await addIng('בשר בקר טחון', 400); await addIng('שמנת', 100); await addIng('גבינה צהובה', 200);
  ok(used.every((u) => u.row), 'ingredients found in the database: ' + used.map((u) => u.name).join(' | '));
  ok(await page.inputValue('#rName') === 'הקציצות של סבתא', 'dish name kept while adding ingredients');
  ok((await page.locator('.meal-item').count()) === 3, 'three ingredients listed');
  const sumP = used.reduce((a, u) => a + u.row[2][pi] * u.grams / 100, 0), sumK = used.reduce((a, u) => a + u.row[2][ki] * u.grams / 100, 0);
  // cooked weight: 600 g of ingredients → 500 g after cooking
  await page.fill('#rTotal', '500'); await page.locator('#rTotal').dispatchEvent('change');
  const per100P = sumP * 100 / 500;
  ok(near(+(await page.textContent('.totals .t-p b')), per100P, 0.15), `per-100 g preview uses the cooked weight (${per100P.toFixed(1)} g protein)`);
  await page.fill('#rUnitG', '60'); await page.locator('#rUnitG').dispatchEvent('change');
  if (OUT) await page.screenshot({ path: path.join(OUT, 'r1-builder.png'), fullPage: true });
  await page.click('#rSave'); await page.waitForSelector('[data-qgroup=mine]');
  ok(await page.isVisible('[data-qgroup=mine].on'), 'after saving, the "שלי" quick group opens');

  // log 157 g
  await page.click('[data-meal=dinner]');
  await page.locator('[data-quick^="c_"]').first().click(); await page.waitForSelector('#qty');
  ok((await page.$eval('#unit', (s) => s.options[s.selectedIndex].text)).startsWith('מנה (60'), 'dish defaults to one portion of 60 g');
  await page.selectOption('#unit', ''); await page.fill('#qty', '157'); await page.locator('#qty').dispatchEvent('input');
  await page.click('#addItem'); await page.click('#saveMeal'); await page.waitForTimeout(400);
  const ateP = sumP * 157 / 500, ateK = sumK * 157 / 500;
  const loggedP = async () => +(await page.locator('.log-meal .log-entry', { hasText: 'קציצות' }).first().textContent()).match(/ח (\d+)/)[1];
  const mealK = async () => +(await page.locator('.log-meal h3 .num').first().textContent()).replace(/[^\d]/g, '');
  ok((await page.locator('.log-meal .log-entry', { hasText: 'קציצות' }).first().textContent()).includes('157'), 'logged as 157 g');
  ok(near(await loggedP(), ateP, 1), `157 g of the dish = ${ateP.toFixed(1)} g protein (logged ${await loggedP()})`);
  ok(near(await mealK(), ateK, 2), `157 g of the dish = ${Math.round(ateK)} kcal (logged ${await mealK()})`);
  if (OUT) await page.screenshot({ path: path.join(OUT, 'r2-logged.png'), fullPage: true });

  // search finds it too
  await page.fill('#foodSearch', 'קציצות של סבתא'); await page.waitForSelector('#results button');
  ok((await page.textContent('#results button')).includes('שלי'), 'the dish shows up in search, marked "שלי"');

  // edit: change cooked weight to 600 g → per-100 drops
  await page.click('[data-add=custom]'); await page.click('[data-cmode=recipe]'); await page.waitForSelector('[data-redit]');
  await page.click('[data-redit]'); await page.waitForSelector('#rTotal');
  ok(await page.inputValue('#rName') === 'הקציצות של סבתא' && (await page.locator('.meal-item').count()) === 3 && await page.inputValue('#rTotal') === '500', 'editing loads name, ingredients and weight');
  await page.fill('#rTotal', '600'); await page.locator('#rTotal').dispatchEvent('change');
  await page.click('#rSave'); await page.waitForSelector('[data-qgroup=mine]');
  await page.click('[data-add=custom]'); await page.waitForSelector('[data-redit]');
  ok((await page.locator('[data-redit]').count()) === 1 && (await page.textContent('.log-entry')).includes('600'), 'edit saved in place (one dish, now 600 g)');
  ok(near(await loggedP(), ateP, 1), 'editing the dish does not change what was already logged');

  await page.click('[data-rdel]'); await page.waitForTimeout(400);
  ok((await page.locator('[data-redit]').count()) === 0, 'dish deleted');
  ok(near(await loggedP(), ateP, 1), 'deleting the dish keeps the logged meal');
  console.log(errs.length ? 'ERRORS ' + errs.join(' | ') : 'PASS no page errors'); if (errs.length) process.exitCode = 1;
  await b.close();
})();
