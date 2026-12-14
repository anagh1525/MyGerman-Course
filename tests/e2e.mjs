// End-to-end test of the website: sign-in, course, saving to Firestore, dashboard, resume,
// sign-out, a second user, a second device with live sync, export, delete and import.
// It runs against the Firebase emulators, never your real project:
//
//   npm i --no-save playwright && npx playwright install chromium   (once)
//   npm run emulators                                    (terminal 1, needs Java)
//   VITE_USE_EMULATORS=true npm run build && npm run preview -- --port 4173   (terminal 2)
//   npm run test:e2e                                     (terminal 3)
import { chromium } from 'playwright';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const tmp = mkdtempSync(join(tmpdir(), 'dk-e2e-'));
const BASE = process.env.BASE || 'http://localhost:4173';
const RUN = Date.now().toString(36);
const A = `a-${RUN}@example.com`, B = `b-${RUN}@example.com`;
const log = (...a) => console.log(...a);
const fails = [];
const ok = (cond, msg) => { log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails.push(msg); };
async function fsDoc(path) {
  const r = await fetch(`http://127.0.0.1:8080/v1/projects/demo-deutschkurs/databases/(default)/documents/${path}`, { headers: { Authorization: 'Bearer owner' } });
  return r.ok ? r.json() : null;
}
const ready = (pg) => pg.waitForFunction(() => window.__dk && !document.documentElement.classList.contains('dk-pending'), null, { timeout: 20000 });

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errs = [];
  const watch = (pg, n) => { pg.on('pageerror', e => errs.push(n + ' PAGEERR ' + e)); pg.on('console', m => { if (m.type() === 'error') errs.push(n + ' CONSOLE ' + m.text().slice(0, 200)); }); };
  watch(p, 'p1');

  await p.goto(BASE + '/dashboard.html'); await p.waitForURL(/\/\?next=/, { timeout: 15000 });
  ok(true, 'dashboard redirects to sign-in when signed out');
  await p.goto(BASE + '/course.html?lesson=A1-W1-L2#lesson'); await p.waitForURL(/\/\?next=/, { timeout: 15000 });
  ok(p.url().includes('next=%2Fcourse.html'), 'course redirects to sign-in with next=');
  await p.waitForSelector('#authBox:not([hidden])');
  await p.click('#tabUp'); ok(await p.isVisible('#nameField'), 'Create account tab shows name field');
  await p.fill('#name', 'Test Learner'); await p.fill('#email', A); await p.fill('#password', 'short');
  await p.click('#submitBtn'); ok((await p.textContent('#formMsg')).includes('8 characters'), 'short password rejected');
  await p.fill('#password', 'longpassword1'); await p.click('#submitBtn');
  await p.waitForURL(/course\.html/, { timeout: 20000 });
  ok(true, 'sign-up returns to the course (next=)');
  await ready(p); await p.waitForTimeout(1500);
  ok(/Test Learner|example/.test(await p.textContent('#dkWho')), 'account bar shows user: ' + await p.textContent('#dkWho'));

  await p.evaluate(() => { window.__dk.showView('lesson'); window.__dk.openLesson(window.__dk.byId('A1-W1-L1'), true); });
  const sec = '.lesson[data-lesson="A1-W1-L1"]';
  await p.click(`${sec} .sheet[data-part="1"] [data-goto="2"]`);
  ok(await p.isVisible(`${sec} .sheet[data-part="2"]`), 'Next button shows part 2');
  const opts = await p.$$(`${sec} [data-h="p2check"] .opt`); await opts[1].click();
  await p.waitForTimeout(300);
  ok((await p.textContent(`${sec} [data-h="p2check"]`)).includes('Correct'), 'Part 2 quick check marks the right answer');
  await p.click(`${sec} .sheet[data-part="2"] [data-goto="3"]`);
  for (const v of ['plan', 'grammar', 'progress', 'how', 'lesson']) { await p.click(`.tab[data-view="${v}"]`); ok(await p.isVisible('#view-' + v), 'tab ' + v + ' opens'); }
  await p.waitForTimeout(7000);
  ok((await p.textContent('#dkSync')) === 'Synced', 'sync status: ' + await p.textContent('#dkSync'));
  const uid = await p.evaluate(() => localStorage.getItem('dk.owner'));
  const core = await fsDoc(`users/${uid}/state/core`); const l1 = await fsDoc(`users/${uid}/lessons/A1-W1-L1`); const sum = await fsDoc(`users/${uid}`);
  ok(!!core, 'Firestore core state written');
  ok(!!l1 && l1.fields.json.stringValue.includes('"p2":1'), 'Firestore lesson 1 document has the Part 2 answer');
  ok(!!sum && !!sum.fields.current, 'Firestore dashboard summary written');

  await p.goto(BASE + '/dashboard.html'); await p.waitForSelector('#dash:not([hidden])', { timeout: 15000 }); await p.waitForTimeout(800);
  const dash = await p.textContent('#dash');
  ok(/Resume lesson|Open the course/.test(dash), 'dashboard shows Resume');
  ok(/Course map/.test(dash), 'dashboard shows the course map');
  ok(/Learning streak/.test(dash) && /\b1\s*day/.test(dash), 'dashboard shows a 1-day streak');
  log('dashboard buttons', await p.$$eval('#dash button, #dash a', bs => bs.map(x => x.textContent.trim()).filter(Boolean).slice(0, 30)));
  await p.click('.resume a.btn'); await p.waitForURL(/course\.html/); await ready(p); await p.waitForTimeout(2500);
  const where = await p.evaluate(() => ({ active: document.querySelector('.lesson:not([hidden])')?.dataset.lesson, part: document.querySelector('.lesson:not([hidden]) .sheet:not([hidden])')?.dataset.part, url: location.href }));
  ok(where.active === 'A1-W1-L1' && where.part === '3', 'Resume opens lesson 1 at part 3: ' + JSON.stringify(where));

  await p.goto(BASE + '/course.html?lesson=A1-W5-L21#lesson'); await ready(p); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => document.querySelector('.lesson:not([hidden])')?.dataset.lesson) !== 'A1-W5-L21', 'locked lesson deep link is ignored');
  await p.reload(); await ready(p); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => window.__dk.S('A1-W1-L1').checks.p2 === 1), 'progress survives reload');

  await p.click('#dkSignOut'); await p.waitForURL(BASE + '/', { timeout: 10000 }); await p.waitForTimeout(800);
  ok(await p.evaluate(() => localStorage.getItem('deutschkurs.state.v1') === null), 'sign-out clears the local copy');

  await p.waitForSelector('#authBox:not([hidden])'); await p.click('#tabUp'); await p.fill('#name', 'Other'); await p.fill('#email', B); await p.fill('#password', 'longpassword2'); await p.click('#submitBtn');
  await p.waitForURL(/dashboard/, { timeout: 20000 }); await p.waitForSelector('#dash:not([hidden])');
  ok((await p.textContent('#dash')).includes('Ready for your first lesson'), 'second user starts clean');
  await p.click('#signOutBtn'); await p.waitForURL(BASE + '/');

  const ctx2 = await b.newContext(); const p2 = await ctx2.newPage(); watch(p2, 'p2');
  await p2.goto(BASE + '/'); await p2.waitForSelector('#authBox:not([hidden])');
  await p2.fill('#email', A); await p2.fill('#password', 'wrongpass99'); await p2.click('#submitBtn'); await p2.waitForTimeout(1500);
  ok(/wrong/.test(await p2.textContent('#formMsg')), 'wrong password message: ' + await p2.textContent('#formMsg'));
  await p2.click('#forgotBtn'); await p2.waitForTimeout(1500);
  ok(/reset link/.test(await p2.textContent('#formMsg')), 'password reset message: ' + await p2.textContent('#formMsg'));
  await p2.fill('#password', 'longpassword1'); await p2.click('#submitBtn'); await p2.waitForURL(/dashboard/, { timeout: 20000 });
  await p2.goto(BASE + '/course.html#lesson'); await ready(p2); await p2.waitForTimeout(2500);
  ok(await p2.evaluate(() => window.__dk.S('A1-W1-L1').checks.p2 === 1), 'progress restored on a second device');

  await p.goto(BASE + '/'); await p.waitForSelector('#authBox:not([hidden])'); await p.fill('#email', A); await p.fill('#password', 'longpassword1'); await p.click('#submitBtn');
  await p.waitForURL(/dashboard/); await p.goto(BASE + '/course.html#lesson'); await ready(p); await p.waitForTimeout(2500);
  await p2.evaluate(() => { window.__dk.showView('lesson'); window.__dk.openLesson(window.__dk.byId('A1-W1-L1'), true); });
  await p2.click('.lesson[data-lesson="A1-W1-L1"] .sheet[data-part="3"] [data-goto="4"]');
  await p2.waitForTimeout(10000);
  const p1part = await p.evaluate(() => window.__dk.S('A1-W1-L1').part); const p2part = await p2.evaluate(() => window.__dk.S('A1-W1-L1').part);
  ok(p1part === p2part && p2part === 4, `live sync between two open devices (device 1 part ${p1part}, device 2 part ${p2part}; status "${await p.textContent('#dkSync')}")`);

  // ---------- export, delete, import ----------
  { const fs = { readFileSync, writeFileSync };
  const ctx3 = await b.newContext({ acceptDownloads: true }); const p = await ctx3.newPage();
  watch(p, 'p3');
  p.on('dialog', d => d.accept());
  await p.goto(BASE + '/'); await p.waitForSelector('#authBox:not([hidden])');
  await p.click('#tabUp'); await p.fill('#email', `c-${RUN}@example.com`); await p.fill('#password', 'longpassword3'); await p.click('#submitBtn');
  await p.waitForURL(/dashboard/); await p.goto(BASE + '/course.html#lesson'); await ready(p); await p.waitForTimeout(1500);
  // simulate finishing lesson 1 through the course's own state
  await p.evaluate(() => { const s = window.__dk.getState(); const st = window.__dk.S('A1-W1-L1'); st.checks.p2 = 1; st.part = 7; st.completedAt = Date.now(); window.__dk.setState(Object.assign({}, s, { updatedAt: Date.now() })); });
  await p.evaluate(() => window.__dk.openLesson(window.__dk.byId('A1-W1-L1'), true));
  await p.waitForTimeout(7000);
  await p.goto(BASE + '/dashboard.html'); await p.waitForSelector('#dash:not([hidden])'); await p.waitForTimeout(1000);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-export]')]);
  const path = join(tmp, 'export.json'); await dl.saveAs(path);
  const data = JSON.parse(fs.readFileSync(path, 'utf8'));
  ok(data.state && data.state.lessons && data.state.lessons['A1-W1-L1'] && data.state.lessons['A1-W1-L1'].completedAt, 'export contains completed lesson 1');
  ok(/1\s*<small> \/|Lessons completed/.test(await p.innerHTML('#dash')), 'dashboard stats render');
  // delete
  await p.click('[data-delete]'); await p.waitForTimeout(2500);
  ok((await p.textContent('#dash')).includes('Ready for your first lesson'), 'delete resets the dashboard');
  // import (artifact-style {state} file)
  fs.writeFileSync(join(tmp, 'import.json'), JSON.stringify({ state: data.state }));
  await p.setInputFiles('[data-file]', join(tmp, 'import.json'));
  await p.waitForURL(/course\.html/, { timeout: 15000 }); await ready(p); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => !!window.__dk.S('A1-W1-L1').completedAt), 'import restores completed lesson 1');
  ok(await p.evaluate(() => window.__dk.unlocked(window.__dk.byId('A1-W1-L2'))), 'lesson 2 unlocked after import');
  await p.waitForTimeout(6000);
  await p.goto(BASE + '/dashboard.html'); await p.waitForSelector('#dash:not([hidden])'); await p.waitForTimeout(1500);
  ok(!(await p.textContent('#dash')).includes('Ready for your first lesson') && !(await p.textContent('#dash')).includes('Imported progress is waiting'), 'dashboard refreshed after import');
  }
  log('ERRORS:', JSON.stringify(errs, null, 1));
  log('FAILS:', fails.length, fails);
  await b.close();
  if (fails.length) process.exit(1);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
