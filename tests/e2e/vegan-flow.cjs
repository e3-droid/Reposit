// Browser flow: vegan woman with soy+gluten allergy; quick add, past day, delete entry, edit profile,
// change password, delete account — all through the UI, under the production CSP (the dev server applies netlify.toml headers).
// Needs Playwright + Chromium and a running dev server on a fresh data dir:
//   LOCAL_DATA_DIR=/tmp/maazan-e2e npm run dev   then   npm run test:e2e
// Set E2E_SHOTS=/some/dir/ to save screenshots.
const { chromium } = require('playwright');
const path = require('path');
const OUT = process.env.E2E_SHOTS || null;
const BASE = process.env.BASE_URL || 'http://localhost:8888';
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
(async () => {
  const { CORE_FOODS } = await import(require('url').pathToFileURL(path.join(__dirname, '../../site/js/core-foods.js')).href);
  const byName = new Map(CORE_FOODS.map((f) => [f.he, f]));
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => m.type() === 'error' && errs.push('console: ' + m.text()));
  page.on('dialog', (d) => d.accept());

  await page.goto(BASE + '/'); await page.waitForSelector('#authForm');
  await page.fill('input[name=name]', 'מאיה'); await page.fill('input[name=email]', 'maya@example.com'); await page.fill('input[name=password]', 'first-pass-1');
  await page.click('button[type=submit]'); await page.waitForSelector('[data-single=sex]');
  await page.click('[data-single=sex][data-val=female]');
  await page.fill('input[name=age]', '41'); await page.fill('input[name=weight]', '68'); await page.fill('input[name=height]', '162');
  await page.click('#next');
  await page.click('[data-single=goal][data-val=lose]'); await page.click('[data-single=activity][data-val=light]'); await page.click('#next');
  await page.click('[data-single=diet][data-val=vegan]');
  await page.click('[data-multi=allergies][data-val=soy]'); await page.click('[data-multi=allergies][data-val=gluten]');
  await page.click('#next'); await page.click('#next'); // diet → foods I don't eat → likes
  const likeIds = await page.$$eval('[data-multi=likes]', (bs) => bs.map((x) => +x.dataset.val));
  const badLikes = likeIds.map((id) => CORE_FOODS.find((f) => f.id === id)).filter((f) => f.tags.some((t) => ['meat', 'fish', 'shellfish', 'dairy', 'egg', 'animal', 'soy', 'gluten'].includes(t)));
  ok(likeIds.length > 10 && badLikes.length === 0, `likes list (${likeIds.length}) has no animal/soy/gluten foods ${badLikes.map((f) => f.he).join(';')}`);
  if (OUT) await page.screenshot({ path: path.join(OUT, '01-vegan-likes.png'), fullPage: true });
  await page.click('#next'); await page.waitForSelector('#wheel svg');

  // suggestions on an empty day must fit the diet
  const sugg = await page.$$eval('.sugg b', (bs) => bs.map((x) => x.textContent));
  const suggBad = sugg.filter((t) => { const f = [...byName.values()].find((f) => t.includes(f.he.split(',').slice(0, 3).join(',').trim())); return f && f.tags.some((x) => ['meat', 'fish', 'shellfish', 'dairy', 'egg', 'animal', 'soy', 'gluten'].includes(x)); });
  ok(sugg.length > 0 && suggBad.length === 0, `suggestions fit vegan + soy + gluten: ${sugg.join(' | ')}`);
  const target = await page.textContent('.day-head .muted');
  console.log('     target line:', target);
  if (OUT) await page.screenshot({ path: path.join(OUT, '02-today-empty.png'), fullPage: true });

  // quick add today
  await page.click('[data-add=quick]');
  await page.fill('#qP', '25'); await page.fill('#qC', '10'); await page.fill('#qF', '5'); await page.fill('#qName', 'שייק אפונה');
  await page.click('#quickAdd'); await page.waitForSelector('[data-del]');
  ok((await page.textContent('.wheel-center .big')).includes('185'), 'quick add 25/10/5 → 185 kcal');

  // yesterday: add an entry there, then confirm today is untouched
  await page.click('#prevDay'); await page.waitForSelector('#wheel svg');
  ok((await page.textContent('.day-nav span')) === 'אתמול', 'day navigation → yesterday');
  ok((await page.locator('[data-del]').count()) === 0, 'yesterday starts empty');
  await page.click('[data-add=quick]');
  await page.fill('#qC', '50'); await page.click('#quickAdd'); await page.waitForSelector('[data-del]');
  ok((await page.textContent('.wheel-center .big')).includes('200'), 'yesterday quick add 50 g carbs → 200 kcal');
  await page.click('#nextDay'); await page.waitForSelector('#wheel svg');
  ok((await page.textContent('.wheel-center .big')).includes('185'), 'today still 185 kcal');
  ok(await page.locator('#nextDay').isDisabled(), 'cannot navigate into the future');

  // delete today's entry
  await page.click('[data-del]'); await page.waitForTimeout(400);
  ok((await page.locator('[data-del]').count()) === 0 && (await page.textContent('.wheel-center .big')).trim().startsWith('0'), 'entry deleted, wheel back to 0');
  await page.reload(); await page.waitForSelector('#wheel svg');
  ok((await page.locator('[data-del]').count()) === 0, 'deletion persisted after reload');

  // history shows yesterday logged
  await page.goto(BASE + '/#history'); await page.waitForSelector('#chKcal svg');
  ok((await page.locator('#chKcal .ch-bar').count()) === 1, 'history: exactly one logged day (yesterday)');
  if (OUT) await page.screenshot({ path: path.join(OUT, '03-history-mobile.png'), fullPage: true });

  // edit profile: switch goal lose → maintain, target must go up by ~500 (unless the NIH floor applied)
  await page.goto(BASE + '/#profile'); await page.waitForSelector('#editProfile');
  await page.click('#editProfile'); await page.waitForSelector('[data-single=sex]');
  ok((await page.inputValue('input[name=weight]')) === '68', 'edit form is prefilled');
  await page.click('#next'); await page.click('[data-single=goal][data-val=maintain]'); for (let i = 0; i < 4; i++) await page.click('#next');
  await page.waitForSelector('#wheel svg');
  const kcal = (s) => +s.match(/([\d,]+) קק"ל/)[1].replace(/,/g, '');
  const before = kcal(target), after = kcal(await page.textContent('.day-head .muted'));
  ok(after - before === 500 || (before === 1200 && after > 1200), `goal change: ${before} → ${after} kcal`);

  // change password through the UI, then log out and back in with it
  await page.goto(BASE + '/#profile'); await page.waitForSelector('#pwForm');
  await page.fill('#pwForm input[name=current]', 'wrong-one-1'); await page.fill('#pwForm input[name=next]', 'second-pass-2');
  await page.click('#pwForm button'); await page.waitForTimeout(400);
  ok((await page.textContent('#pwErr')).includes('שגויה'), 'wrong current password is rejected: ' + await page.textContent('#pwErr'));
  await page.fill('#pwForm input[name=current]', 'first-pass-1'); await page.click('#pwForm button'); await page.waitForTimeout(500);
  ok((await page.textContent('#pwErr')) === '' && (await page.inputValue('#pwForm input[name=current]')) === '', 'password changed');
  if (OUT) await page.screenshot({ path: path.join(OUT, '04-profile-mobile.png'), fullPage: true });
  await page.click('#logout'); await page.waitForSelector('#authForm');
  await page.click('[data-mode=login]');
  await page.fill('input[name=email]', 'maya@example.com'); await page.fill('input[name=password]', 'first-pass-1');
  await page.click('button[type=submit]'); await page.waitForTimeout(400);
  ok((await page.textContent('#authErr')).length > 0, 'old password no longer works');
  await page.fill('input[name=password]', 'second-pass-2'); await page.click('button[type=submit]'); await page.waitForSelector('#wheel svg');
  ok(true, 'new password works');

  // delete account via UI
  await page.goto(BASE + '/#profile'); await page.waitForSelector('#delForm');
  await page.fill('#delForm input[name=pw]', 'nope-nope-1'); await page.click('#delForm button'); await page.waitForTimeout(400);
  ok((await page.textContent('#delErr')).includes('שגויה'), 'delete with wrong password refused');
  await page.fill('#delForm input[name=pw]', 'second-pass-2'); await page.click('#delForm button'); await page.waitForSelector('#authForm');
  await page.click('[data-mode=login]');
  await page.fill('input[name=email]', 'maya@example.com'); await page.fill('input[name=password]', 'second-pass-2');
  await page.click('button[type=submit]'); await page.waitForTimeout(400);
  ok((await page.textContent('#authErr')).length > 0, 'deleted account can no longer log in');

  // horizontal overflow check on mobile (common RTL bug)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(overflow <= 0, 'no horizontal scroll on the auth page at 390px');

  const unexpected = errs.filter((e) => !/401|403 \(Forbidden\)/.test(e));
  ok(unexpected.length === 0, 'no unexpected console errors ' + JSON.stringify(unexpected));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
