// Browser flow: basic-foods panel (2 eggs, bread), my protein powder + shake, editing a saved meal
// (change an amount, remove an item, add an item), and deleting a whole meal. Run like vegan-flow.cjs.
const { chromium } = require('playwright');
const path = require('path');
const OUT = process.env.E2E_SHOTS || null;
const BASE = process.env.BASE_URL || 'http://localhost:8888';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
(async () => {
  const { CORE_FOODS } = await import(require('url').pathToFileURL(path.join(__dirname, '../../site/js/core-foods.js')).href);
  const food = (id) => CORE_FOODS.find((f) => f.id === id);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errs.push(m.text()));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE + '/'); await page.waitForSelector('#authForm');
  await page.fill('input[name=name]', 'דנה'); await page.fill('input[name=email]', 'meals@example.com'); await page.fill('input[name=password]', 'meals-pass-1');
  await page.click('button[type=submit]'); await page.waitForSelector('[data-single=sex]');
  await page.click('[data-single=sex][data-val=female]');
  await page.fill('input[name=age]', '30'); await page.fill('input[name=weight]', '60'); await page.fill('input[name=height]', '165');
  await page.click('#next'); await page.click('[data-single=goal][data-val=maintain]'); await page.click('[data-single=activity][data-val=moderate]');
  for (let i = 0; i < 4; i++) await page.click('#next');
  await page.waitForSelector('#wheel svg');
  const totalProtein = async () => +(await page.textContent('.totals .t-p b')).replace(/,/g, '');

  // basic foods: 2 eggs (default), 2 slices white bread
  await page.click('[data-meal=breakfast]');
  await page.click('[data-quick="1564"]'); await page.waitForSelector('#qty');
  ok((await page.inputValue('#qty')) === '2' && (await page.$eval('#unit', (s) => s.options[s.selectedIndex].text)).startsWith('יחידה ('), 'egg defaults to 2 units');
  const eggP = food(1564).per100g.protein * 2 * 50 / 100;
  ok((await page.textContent('#preview')).includes(String(Math.round(eggP * 10) / 10)), `preview shows protein of 2 eggs (${eggP} g)`);
  await page.click('#addItem');
  await page.click('[data-qgroup=bread]'); await page.click('[data-quick="1919"]'); await page.click('#addItem');
  ok((await page.locator('.meal-item').count()) === 2, 'two items in the draft');
  const breadP = food(1919).per100g.protein * 2 * 34 / 100;
  ok(near(await totalProtein(), eggP + breadP, 0.2), `draft protein = eggs + bread (${(eggP + breadP).toFixed(1)})`);

  // change the bread to 1 slice right in the draft
  await page.locator('[data-qty="1"]').fill('1'); await page.locator('[data-qty="1"]').dispatchEvent('change');
  ok(near(await totalProtein(), eggP + breadP / 2, 0.2), 'editing a drafted amount rescales the nutrients');
  await page.click('#saveMeal'); await page.waitForSelector('[data-editmeal=breakfast]');
  if (OUT) await page.screenshot({ path: path.join(OUT, '01-saved.png'), fullPage: true });

  // my protein powder: 80 g protein / 100 g, scoop 30 g → 24 g protein per scoop
  await page.click('[data-add=shake]'); await page.click('[data-meal=snack]');
  await page.click('[data-shake=powder]'); await page.waitForSelector('#powderForm');
  ok(true, 'first tap on protein powder asks for its label values');
  await page.fill('#powderForm input[name=protein]', '80'); await page.fill('#powderForm input[name=carbs]', '6'); await page.fill('#powderForm input[name=fat]', '5');
  if (OUT) await page.screenshot({ path: path.join(OUT, '02-powder.png'), fullPage: true });
  await page.click('#powderForm button'); await page.waitForSelector('[data-srm]');
  await page.click('[data-shake="3225"]'); await page.click('[data-shake="15"]');
  const shakeP = 24 + food(3225).per100g.protein * 72 / 100 + food(15).per100g.protein * 240 / 100;
  ok(near(await totalProtein(), shakeP, 0.2), `shake protein = scoop 24 g + banana + milk (${shakeP.toFixed(1)})`);
  if (OUT) await page.screenshot({ path: path.join(OUT, '03-shake.png'), fullPage: true });
  await page.click('#shakeAdd'); await page.waitForSelector('#saveMeal');
  await page.click('#saveMeal'); await page.waitForTimeout(400);
  ok((await page.locator('.log-meal').last().textContent()).includes('אבקת חלבון') && (await page.locator('.log-meal').last().textContent()).includes('בננה'), 'shake saved with its ingredients listed');

  // edit breakfast: remove the egg, add a banana, change bread back to 2 slices
  await page.click('[data-editmeal=breakfast]'); await page.waitForSelector('#cancelEdit');
  ok((await page.locator('.meal-item').count()) === 2 && (await page.textContent('#addCard h2')).includes('עריכת'), 'edit loads the saved meal');
  await page.click('[data-rm="0"]');
  await page.locator('[data-qty="0"]').fill('2'); await page.locator('[data-qty="0"]').dispatchEvent('change');
  await page.click('[data-qgroup=fruit]'); await page.click('[data-quick="3225"]'); await page.click('#addItem');
  if (OUT) await page.screenshot({ path: path.join(OUT, '04-editing.png'), fullPage: true });
  await page.click('#saveMeal'); await page.waitForTimeout(400);
  const bf = await page.locator('.log-meal').first().textContent();
  ok(!bf.includes('ביצה') && bf.includes('לחם לבן') && bf.includes('בננה') && bf.includes('2 פרוסה'), 'breakfast now: 2 slices bread + banana, no egg');
  ok((await page.locator('[data-editmeal]').count()) === 2, 'snack (shake) untouched');

  // reload → persisted; then delete the whole snack meal
  await page.reload(); await page.waitForSelector('#wheel svg');
  ok((await page.locator('.log-meal').first().textContent()).includes('בננה'), 'edit persisted after reload');
  await page.click('[data-delmeal=snack]'); await page.waitForTimeout(400);
  ok((await page.locator('[data-editmeal]').count()) === 1, 'whole meal deleted');
  ok(errs.length === 0, 'no console errors ' + JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
