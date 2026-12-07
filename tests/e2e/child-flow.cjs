// Browser flow: a 10-year-old. Child energy formula, no weight-change goals, growth explanation.
// Run against the dev server on a fresh data dir (see vegan-flow.cjs).
const { chromium } = require('playwright');
const path = require('path');
const OUT = process.env.E2E_SHOTS || null;
const BASE = process.env.BASE_URL || 'http://localhost:8888';
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errs.push(m.text()));
  await page.goto(BASE + '/'); await page.waitForSelector('#authForm');
  await page.fill('input[name=name]', 'נועם'); await page.fill('input[name=email]', 'kid@example.com'); await page.fill('input[name=password]', 'kid-pass-123');
  await page.click('button[type=submit]'); await page.waitForSelector('[data-single=sex]');
  await page.click('[data-single=sex][data-val=male]');
  await page.fill('input[name=age]', '10'); await page.fill('input[name=weight]', '32'); await page.fill('input[name=height]', '138');
  if (OUT) await page.screenshot({ path: path.join(OUT, '01-body.png'), fullPage: true });
  await page.click('#next'); await page.waitForTimeout(300);
  ok((await page.locator('[data-single=goal]').count()) === 0, 'no weight-change goals offered to a 10-year-old');
  ok((await page.textContent('.onb .card')).includes('צורכי הגדילה'), 'growth note shown');
  await page.click('[data-single=activity][data-val=moderate]');
  if (OUT) await page.screenshot({ path: path.join(OUT, '02-goal-minor.png'), fullPage: true });
  for (let i = 0; i < 4; i++) await page.click('#next'); // activity → diet → foods I don't eat → likes → done
  await page.waitForSelector('#wheel svg');
  const head = await page.textContent('.day-head .muted');
  ok(head.includes('יעד לפי צורכי גדילה') && head.includes('2,140'), 'today header: ' + head);
  if (OUT) await page.screenshot({ path: path.join(OUT, '03-today-kid.png'), fullPage: true });
  await page.goto(BASE + '/#profile'); await page.waitForSelector('.explain');
  const ex = await page.textContent('.explain');
  ok(ex.includes('EER') && ex.includes('88.5 − 61.9×10') && !ex.includes('Mifflin'), 'profile explains the child EER formula');
  ok(!(await page.textContent('.kv')).includes('BMI'), 'adult BMI hidden for a child');
  if (OUT) await page.screenshot({ path: path.join(OUT, '04-profile-kid.png'), fullPage: true });
  // grow up: edit to 25 → adult goals come back
  await page.click('#editProfile'); await page.waitForSelector('input[name=age]');
  await page.fill('input[name=age]', '25'); await page.dispatchEvent('input[name=age]', 'input');
  await page.click('#next');
  ok((await page.locator('[data-single=goal]').count()) === 4, 'adult sees all 4 goals again');
  ok(errs.length === 0, 'no console errors ' + JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
