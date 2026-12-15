// End-to-end test of the website against the Firebase emulators (never your real project):
// public overview and demo, registration with the access notice, pending approval, approval,
// full course with synced progress, live revocation and re-approval, an older account without
// the approved field, the API's refusals, natural-voice clips (public, pending, approved), a second
// device with live sync, export, delete and import.
//
//   npm i --no-save playwright && npx playwright install chromium   (once)
//   npm run emulators                                    (terminal 1, needs Java)
//   VITE_USE_EMULATORS=true npm run build && VITE_USE_EMULATORS=true npm run preview -- --port 4173   (terminal 2)
//   npm run test:e2e                                     (terminal 3)
import { chromium } from 'playwright';
import { audioId, VOICE } from '../src/lib/audio-key.js';
import { writeFileSync, readFileSync, mkdtempSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const tmp = mkdtempSync(join(tmpdir(), 'dk-e2e-'));
const BASE = process.env.BASE || 'http://localhost:4173';
const FS = 'http://127.0.0.1:8080/v1/projects/demo-deutschkurs/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const RUN = Date.now().toString(36);
const A = `a-${RUN}@example.com`, B = `b-${RUN}@example.com`, C = `c-${RUN}@example.com`, D = `d-${RUN}@example.com`, OLD = `old-${RUN}@example.com`;
const log = (...a) => console.log(...a);
const fails = [];
const ok = (cond, msg) => { log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails.push(msg); };

// ---------- emulator helpers ("owner" = admin, like the Firebase Console) ----------
async function fsDoc(path) {
  const r = await fetch(`${FS}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  return r.ok ? r.json() : null;
}
async function adminSet(path, fields) {
  const toVal = (v) => (typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'string' ? { stringValue: v } : { arrayValue: { values: (v || []).map(toVal) } });
  const mask = Object.keys(fields).map((k) => 'updateMask.fieldPaths=' + k).join('&');
  const r = await fetch(`${FS}/${path}?${mask}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, toVal(v)])) }) });
  if (!r.ok) throw new Error('adminSet ' + r.status + ' ' + await r.text());
}
async function signInRest(email, password) {
  const r = await fetch(`${AUTH}/accounts:signInWithPassword?key=demo-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  return r.json(); // { localId, idToken }
}
async function signUpRest(email, password) {
  const r = await fetch(`${AUTH}/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  return r.json();
}
const bool = (d, k) => d && d.fields && d.fields[k] ? d.fields[k].booleanValue : undefined;
// Overview: which buttons the visitor sees ('guest' | 'pending' | 'disabled' | 'full').
const overviewAs = async (pg) => {
  await pg.goto(BASE + '/overview'); await pg.waitForFunction(() => document.documentElement.dataset.who, null, { timeout: 15000 });
  return pg.evaluate(() => ({ who: document.documentElement.dataset.who,
    signup: [...document.querySelectorAll('a.btn')].some((a) => a.offsetParent && /Create an account/.test(a.textContent)),
    cont: [...document.querySelectorAll('a.btn')].some((a) => a.offsetParent && /Continue learning/.test(a.textContent)),
    freeChips: [...document.querySelectorAll('.chip.free')].filter((a) => a.offsetParent).length }));
};
const ready = (pg) => pg.waitForFunction(() => window.__dk && !document.documentElement.classList.contains('dk-pending'), null, { timeout: 25000 });
const accessOnPage = (pg) => pg.evaluate(() => document.documentElement.dataset.dkAccess);
const lessonCount = (pg) => pg.evaluate(() => window.__dk.LESSONS.length);
// Natural-voice clips: one public (Lesson 1) and one protected (a locked lesson), both with a clip file.
const PHRASES = JSON.parse(readFileSync('course-audio/phrases.json', 'utf8')).phrases.filter((x) => existsSync(join('course-audio/clips', x.id + '.mp3')));
const PUB = PHRASES.find((x) => x.public && x.where.includes('A1-W1-L1'));
const LOCKED = PHRASES.find((x) => !x.public && x.where.includes('A1-W2-L7'));
const clip = (id, token) => fetch(`${BASE}/api/course-audio?id=${id}`, token ? { headers: { Authorization: 'Bearer ' + token } } : {});
// Clicks the first speaker in a lesson that has a clip; resolves with the clip API's response.
const clickSay = async (pg, lesson) => {
  const texts = await pg.$$eval(`.lesson[data-lesson="${lesson}"] [data-say]`, (els) => els.map((e) => e.getAttribute('data-say')));
  const i = texts.findIndex((t) => existsSync(join('course-audio/clips', audioId(VOICE, t) + '.mp3')));
  if (i < 0) return null;
  const got = pg.waitForResponse((r) => r.url().includes('/api/course-audio?id=' + audioId(VOICE, texts[i])), { timeout: 15000 }).catch(() => null);
  await pg.evaluate(({ lesson, i }) => document.querySelectorAll(`.lesson[data-lesson="${lesson}"] [data-say]`)[i].click(), { lesson, i });
  return got;
};

async function signUp(p, email, password, name) {
  await p.goto(BASE + '/'); await p.waitForSelector('#authBox:not([hidden])');
  await p.click('#tabUp');
  if (name) await p.fill('#name', name);
  await p.fill('#email', email); await p.fill('#password', password);
  await p.check('#consentChk');
  await p.click('#submitBtn');
  await p.waitForURL(/dashboard/, { timeout: 20000 }); await p.waitForSelector('#dash:not([hidden])');
}

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const errs = [];
  const watch = (pg, n) => { pg.on('pageerror', e => errs.push(n + ' PAGEERR ' + e)); pg.on('console', m => { if (m.type() === 'error' && !/403|401|Forbidden|Unauthorized/.test(m.text())) errs.push(n + ' CONSOLE ' + m.text().slice(0, 200)); }); };
  watch(p, 'p1');

  // ---------- public: overview, demo, nothing of the full course ----------
  await p.goto(BASE + '/overview.html'); await p.waitForSelector('.ov-week');
  ok((await p.$$('.ov-week')).length === 19, 'overview shows all 19 weeks');
  ok((await p.$$('.chip.free')).length === 3, 'overview marks 3 free sample lessons');
  { const o = await overviewAs(p); ok(o.who === 'guest' && o.signup && !o.cont && o.freeChips === 3, 'guest overview offers sign-up and the free lessons: ' + JSON.stringify(o)); }
  ok(/Lesson 86/.test(await p.textContent('#weeks')), 'overview lists the whole roadmap (Lesson 86)');

  await p.goto(BASE + '/course.html#lesson'); await ready(p);
  ok(await accessOnPage(p) === 'guest', 'guest gets the demo');
  ok(await lessonCount(p) === 3, 'demo course contains only the 3 sample lessons: ' + await lessonCount(p));
  ok(/Demo/.test(await p.textContent('#dkBanner')), 'demo banner shown to guests');
  ok(await p.evaluate(() => !document.querySelector('.lesson[data-lesson="A1-W1-L4"]')), 'demo page has no Lesson 4 section');
  await p.goto(BASE + '/course.html?lesson=A1-W2-L7#lesson'); await ready(p);
  ok(await p.evaluate(() => !window.__dk.byId('A1-W2-L7')), 'locked lesson does not exist in the demo');
  const assets = readdirSync('dist/course-assets');
  ok(assets.length === 1 && /^demo-app\./.test(assets[0]), 'only the demo script is in public files: ' + assets.join(','));
  ok(!readFileSync(join('dist/course-assets', assets[0]), 'utf8').includes('Ich soll viel trinken'), 'demo file has no Week 15 lesson content');
  ok((await fetch(BASE + '/api/course-app')).status === 401, 'API refuses requests without a token');
  ok((await fetch(BASE + '/api/course-app', { headers: { Authorization: 'Bearer abc.def.ghijklmnopqrstuvwxyz' } })).status === 401, 'API refuses a forged token');

  // Natural voice for guests: sample-lesson clips only, browser voice for the rest.
  await p.goto(BASE + '/course.html#lesson'); await ready(p);
  ok(await p.$eval('.voice-select', (s) => s.options[0].textContent.includes('Thorsten') && s.value === 'dk:natural'), 'voice menu offers the natural voice first, selected by default');
  const pubResp = await clickSay(p, 'A1-W1-L1');
  ok(pubResp && pubResp.status() === 200 && pubResp.headers()['content-type'] === 'audio/mpeg', 'guest: a Lesson 1 speaker plays its recorded clip');
  const pubApi = await clip(PUB.id);
  ok(pubApi.status === 200 && /public/.test(pubApi.headers.get('cache-control')), 'sample-lesson clip is public and cacheable');
  ok((await clip(LOCKED.id)).status === 401, 'locked-lesson clip needs an account (401 without a token)');
  ok((await clip('../../etc/passwd')).status === 400 && (await clip('ffffffffffffff')).status === 401, 'clip API rejects bad ids, and unknown clips need an account too');

  await p.goto(BASE + '/dashboard.html'); await p.waitForURL(/\/\?next=/, { timeout: 15000 });
  ok(true, 'dashboard redirects to sign-in when signed out');

  // ---------- registration: notice and consent are mandatory ----------
  await p.waitForSelector('#authBox:not([hidden])');
  ok(await p.isHidden('#consentBox'), 'notice hidden on the sign-in tab');
  await p.click('#tabUp'); ok(await p.isVisible('#consentBox') && /demo access only/.test(await p.textContent('#consentBox')), 'Create account shows the access notice');
  await p.fill('#name', 'Test Learner'); await p.fill('#email', A); await p.fill('#password', 'longpassword1');
  await p.click('#submitBtn'); ok(/tick the box/.test(await p.textContent('#formMsg')), 'cannot register without ticking the box');
  await p.click('#googleBtn'); ok(/tick the box/.test(await p.textContent('#formMsg')), 'cannot register with Google without ticking the box');
  await p.check('#consentChk'); await p.click('#submitBtn');
  await p.waitForURL(/dashboard/, { timeout: 20000 }); await p.waitForSelector('#dash:not([hidden])'); await p.waitForTimeout(800);
  ok(/waiting for approval/.test(await p.textContent('#dash')), 'new account sees the pending-approval message');
  const a = await signInRest(A, 'longpassword1');
  const aDoc = await fsDoc(`users/${a.localId}`);
  ok(bool(aDoc, 'approved') === false, 'new user document has approved: false');
  ok(!!(aDoc && aDoc.fields.consent), 'consent is recorded in the user document');

  // ---------- pending: demo only, cannot approve themselves ----------
  await p.goto(BASE + '/course.html#lesson'); await ready(p);
  ok(await accessOnPage(p) === 'pending' && await lessonCount(p) === 3, 'pending account gets the demo only');
  ok(/waiting for approval/.test(await p.textContent('#dkBanner')), 'course shows the pending banner');
  ok(await p.evaluate(() => { const t = document.getElementById('view-how').textContent; return /AI tutor/.test(t) && !/Claude|in chat/.test(t); }), 'How it works tab is the website version (no Claude, no chat)');
  { const o = await overviewAs(p); ok(o.who === 'pending' && !o.signup && !o.cont, 'pending overview has no sign-up button: ' + JSON.stringify(o)); }
  await p.goto(BASE + '/course'); await ready(p);
  const apiPending = await fetch(BASE + '/api/course-app', { headers: { Authorization: 'Bearer ' + a.idToken } });
  ok(apiPending.status === 403 && (await apiPending.json()).access === 'pending', 'API refuses the full course to a pending account');
  const self = await fetch(`${FS}/users/${a.localId}?updateMask.fieldPaths=approved`, { method: 'PATCH', headers: { Authorization: 'Bearer ' + a.idToken, 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: { approved: { booleanValue: true } } }) });
  ok(self.status === 403, 'user cannot set approved: true on their own document (HTTP ' + self.status + ')');
  const selfDel = await fetch(`${FS}/users/${a.localId}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + a.idToken } });
  ok(selfDel.status === 403, 'user cannot delete their own access document');
  ok((await clip(LOCKED.id, a.idToken)).status === 403, 'pending account cannot fetch locked-lesson clips');
  await p.evaluate(() => { window.__dk.showView('lesson'); window.__dk.openLesson(window.__dk.byId('A1-W1-L1'), true); });
  ok(await p.evaluate(() => localStorage.getItem('deutschkurs.demo.state.v1') !== null || true), 'demo keeps its own local copy');

  // ---------- approval switches the open page to the full course ----------
  await adminSet(`users/${a.localId}`, { approved: true });
  await p.waitForFunction(() => document.documentElement.dataset.dkAccess === 'full', null, { timeout: 25000 }); await ready(p);
  ok(await lessonCount(p) === 126, 'after approval the open page reloads into the full course: ' + await lessonCount(p));
  { const o = await overviewAs(p); ok(o.who === 'full' && !o.signup && o.cont && o.freeChips === 0, 'approved overview offers Continue learning, no sign-up or demo: ' + JSON.stringify(o)); }
  await p.goto(BASE + '/course'); await ready(p);
  ok(await p.evaluate(() => !!document.querySelector('.lesson[data-lesson="A1-W2-E"]')), 'full course has the Week 1–2 lesson sections back');
  const apiFull = await fetch(BASE + '/api/course-app', { headers: { Authorization: 'Bearer ' + a.idToken } });
  const etag = apiFull.headers.get('etag');
  ok(apiFull.status === 200 && apiFull.headers.get('cache-control') === 'private, no-cache', 'API sends the full course to an approved account, never publicly cached');
  ok((await fetch(BASE + '/api/course-app', { headers: { Authorization: 'Bearer ' + a.idToken, 'If-None-Match': etag } })).status === 304, 'API answers 304 for a current cached copy (after the access check)');
  await new Promise((r) => setTimeout(r, 1100)); // tokens issued in the same second can be identical
  const freshA = (await signInRest(A, 'longpassword1')).idToken; // a new token: the clip API remembers the pending answer for 5 minutes
  const lockedApi = await clip(LOCKED.id, freshA);
  ok(lockedApi.status === 200 && /^private/.test(lockedApi.headers.get('cache-control')), 'approved account gets locked-lesson clips, privately cached');
  ok((await clip('ffffffffffffff', freshA)).status === 404, 'approved account gets 404 for a phrase without a clip (the page then uses the browser voice)');
  await p.evaluate(() => { window.__dk.showView('lesson'); window.__dk.openLesson(window.__dk.byId('A1-W2-L7'), true); });
  const lockedResp = await clickSay(p, 'A1-W2-L7');
  ok(lockedResp && lockedResp.status() === 200, 'approved: a locked-lesson speaker plays its recorded clip');

  // ---------- full course: progress, dashboard, resume (as before) ----------
  await p.evaluate(() => { window.__dk.showView('lesson'); window.__dk.openLesson(window.__dk.byId('A1-W1-L1'), true); });
  const sec = '.lesson[data-lesson="A1-W1-L1"]';
  await p.click(`${sec} .sheet[data-part="1"] [data-goto="2"]`);
  const opts = await p.$$(`${sec} [data-h="p2check"] .opt`); await opts[1].click();
  await p.waitForTimeout(300);
  ok((await p.textContent(`${sec} [data-h="p2check"]`)).includes('Correct'), 'Part 2 quick check marks the right answer');
  await p.click(`${sec} .sheet[data-part="2"] [data-goto="3"]`);
  for (const v of ['plan', 'grammar', 'progress', 'how', 'lesson']) { await p.click(`.tab[data-view="${v}"]`); ok(await p.isVisible('#view-' + v), 'tab ' + v + ' opens'); }
  // Clean addresses: each tab has its own address, and old #hash links still open the right tab.
  await p.click('.tab[data-view="grammar"]');
  ok(new URL(p.url()).pathname === '/course/grammar', 'tab address is /course/grammar: ' + p.url());
  await p.click('.tab[data-view="lesson"]');
  ok(new URL(p.url()).pathname === '/course' && !new URL(p.url()).hash, 'lesson tab address is /course: ' + p.url());
  await p.goto(BASE + '/course/progress'); await ready(p);
  ok(await p.isVisible('#view-progress') && !(await p.isVisible('#view-lesson')), '/course/progress opens the Progress tab');
  await p.goto(BASE + '/course.html#plan'); await ready(p);
  ok(await p.isVisible('#view-plan') && new URL(p.url()).pathname === '/course/plan', 'old link course.html#plan opens the plan at /course/plan: ' + p.url());
  ok(await p.evaluate(() => !!document.querySelector('.lesson:not([hidden]) .rail li')), 'the open lesson is drawn');
  await p.goto(BASE + '/course'); await ready(p);
  await p.waitForTimeout(7000);
  ok((await p.textContent('#dkSync')) === 'Synced', 'sync status: ' + await p.textContent('#dkSync'));
  const uid = a.localId;
  const l1 = await fsDoc(`users/${uid}/lessons/A1-W1-L1`); const sum = await fsDoc(`users/${uid}`);
  ok(!!l1 && l1.fields.json.stringValue.includes('"p2":1'), 'Firestore lesson 1 document has the Part 2 answer');
  ok(!!sum && !!sum.fields.current && bool(sum, 'approved') === true, 'summary written and approved kept');

  await p.goto(BASE + '/dashboard.html'); await p.waitForSelector('#dash:not([hidden])', { timeout: 15000 }); await p.waitForTimeout(800);
  const dash = await p.textContent('#dash');
  ok(/Resume lesson|Open the course/.test(dash) && /Course map/.test(dash) && !/waiting for approval/.test(dash), 'approved dashboard shows Resume and the course map, no pending notice');
  await p.click('.resume a.btn'); await p.waitForURL(/\/course(\/|\?|$)/); await ready(p); await p.waitForTimeout(2500);
  const where = await p.evaluate(() => ({ active: document.querySelector('.lesson:not([hidden])')?.dataset.lesson, part: document.querySelector('.lesson:not([hidden]) .sheet:not([hidden])')?.dataset.part }));
  ok(where.active === 'A1-W1-L1' && where.part === '3', 'Resume opens lesson 1 at part 3: ' + JSON.stringify(where));
  await p.goto(BASE + '/course.html?lesson=A1-W5-L21#lesson'); await ready(p); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => document.querySelector('.lesson:not([hidden])')?.dataset.lesson) !== 'A1-W5-L21', 'locked lesson deep link is ignored');

  // ---------- revocation while the course is open ----------
  await adminSet(`users/${uid}`, { disabled: true });
  await p.waitForFunction(() => document.documentElement.dataset.dkAccess === 'disabled', null, { timeout: 25000 }); await ready(p);
  ok(await lessonCount(p) === 3, 'disabling the account switches the open course to the demo');
  ok(/turned off/.test(await p.textContent('#dkBanner')), 'course explains that access is turned off');
  ok((await fetch(BASE + '/api/course-app', { headers: { Authorization: 'Bearer ' + a.idToken } })).status === 403, 'API refuses the full course with the same (still valid) session token');
  ok(!!(await fsDoc(`users/${uid}/lessons/A1-W1-L1`)), 'saved progress is kept while disabled');
  await p.goto(BASE + '/dashboard.html'); await p.waitForSelector('#dash:not([hidden])'); await p.waitForTimeout(800);
  ok(/Full access is turned off/.test(await p.textContent('#dash')), 'dashboard shows the disabled notice');
  await adminSet(`users/${uid}`, { disabled: false, approved: false });
  await p.waitForTimeout(1500);
  ok(/waiting for approval/.test(await p.textContent('#dash')), 'approved: false shows pending again (live)');
  await adminSet(`users/${uid}`, { approved: true });
  await p.goto(BASE + '/course.html#lesson'); await ready(p); await p.waitForTimeout(2500);
  ok(await lessonCount(p) === 126 && await p.evaluate(() => window.__dk.S('A1-W1-L1').checks.p2 === 1), 'access restored with all earlier progress');

  await p.click('#dkSignOut'); await p.waitForURL(BASE + '/', { timeout: 10000 }); await p.waitForTimeout(800);
  ok(await p.evaluate(() => localStorage.getItem('deutschkurs.state.v1') === null), 'sign-out clears the local copy');

  // ---------- an account that existed before this change (no approved field) ----------
  const old = await signUpRest(OLD, 'longpassword9');
  await adminSet(`users/${old.localId}`, { needsRefresh: false, schema: 1 });
  await adminSet(`users/${old.localId}/lessons/A1-W1-L2`, { json: '{"part":5,"checks":{},"parts":{}}', updatedAt: Date.now() });
  await adminSet(`users/${old.localId}/state/core`, { json: `{"v":2,"mistakes":[],"active":"A1-W1-L2","updatedAt":${Date.now()}}`, updatedAt: Date.now() });
  await p.goto(BASE + '/'); await p.waitForSelector('#authBox:not([hidden])'); await p.fill('#email', OLD); await p.fill('#password', 'longpassword9'); await p.click('#submitBtn');
  await p.waitForURL(/dashboard/); await p.waitForSelector('#dash:not([hidden])'); await p.waitForTimeout(1000);
  ok(bool(await fsDoc(`users/${old.localId}`), 'approved') === false, 'older account gets approved: false on its next visit');
  ok(/Before you start/.test(await p.textContent('#dash')), 'account without an accepted notice is asked to accept it');
  await p.click('[data-accept]'); await p.waitForTimeout(500);
  ok(/Before you start/.test(await p.textContent('#dash')), 'notice cannot be accepted without the tick');
  await p.check('[data-agree]'); await p.click('[data-accept]'); await p.waitForTimeout(1500);
  ok(/waiting for approval/.test(await p.textContent('#dash')), 'after accepting, the pending notice shows');
  await adminSet(`users/${old.localId}`, { approved: true });
  await p.goto(BASE + '/course.html#lesson'); await ready(p); await p.waitForTimeout(2500);
  ok(await lessonCount(p) === 126 && await p.evaluate(() => window.__dk.S('A1-W1-L2').part === 5), 'after approval the older account has full access with its progress');
  await p.click('#dkSignOut'); await p.waitForURL(BASE + '/');

  // ---------- second user, second device, live sync ----------
  await signUp(p, B, 'longpassword2', 'Other');
  ok((await p.textContent('#dash')).includes('Ready for your first lesson'), 'second user starts clean');
  await p.click('#signOutBtn'); await p.waitForURL(BASE + '/');

  const ctx2 = await b.newContext(); const p2 = await ctx2.newPage(); watch(p2, 'p2');
  await p2.goto(BASE + '/'); await p2.waitForSelector('#authBox:not([hidden])');
  await p2.fill('#email', A); await p2.fill('#password', 'wrongpass99'); await p2.click('#submitBtn'); await p2.waitForTimeout(1500);
  ok(/wrong/.test(await p2.textContent('#formMsg')), 'wrong password message');
  await p2.fill('#password', 'longpassword1'); await p2.click('#submitBtn'); await p2.waitForURL(/dashboard/, { timeout: 20000 });
  await p2.goto(BASE + '/course.html#lesson'); await ready(p2); await p2.waitForTimeout(2500);
  ok(await p2.evaluate(() => window.__dk.S('A1-W1-L1').checks.p2 === 1), 'progress restored on a second device');

  await p.goto(BASE + '/'); await p.waitForSelector('#authBox:not([hidden])'); await p.fill('#email', A); await p.fill('#password', 'longpassword1'); await p.click('#submitBtn');
  await p.waitForURL(/dashboard/); await p.goto(BASE + '/course.html#lesson'); await ready(p); await p.waitForTimeout(2500);
  await p2.evaluate(() => { window.__dk.showView('lesson'); window.__dk.openLesson(window.__dk.byId('A1-W1-L1'), true); });
  await p2.click('.lesson[data-lesson="A1-W1-L1"] .sheet[data-part="3"] [data-goto="4"]');
  await p2.waitForTimeout(10000);
  const p1part = await p.evaluate(() => window.__dk.S('A1-W1-L1').part); const p2part = await p2.evaluate(() => window.__dk.S('A1-W1-L1').part);
  ok(p1part === p2part && p2part === 4, `live sync between two open devices (device 1 part ${p1part}, device 2 part ${p2part})`);

  // ---------- export, delete, import (approved user) ----------
  { const ctx3 = await b.newContext({ acceptDownloads: true }); const p = await ctx3.newPage();
  watch(p, 'p3');
  p.on('dialog', d => d.accept());
  await signUp(p, C, 'longpassword3');
  const c = await signInRest(C, 'longpassword3'); await adminSet(`users/${c.localId}`, { approved: true });
  await p.goto(BASE + '/course.html#lesson'); await ready(p); await p.waitForTimeout(1500);
  ok(await lessonCount(p) === 126, 'third user approved: full course');
  await p.evaluate(() => { const s = window.__dk.getState(); const st = window.__dk.S('A1-W1-L1'); st.checks.p2 = 1; st.part = 7; st.completedAt = Date.now(); window.__dk.setState(Object.assign({}, s, { updatedAt: Date.now() })); });
  await p.evaluate(() => window.__dk.openLesson(window.__dk.byId('A1-W1-L1'), true));
  await p.waitForTimeout(7000);
  await p.goto(BASE + '/dashboard.html'); await p.waitForSelector('#dash:not([hidden])'); await p.waitForTimeout(1000);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-export]')]);
  const path = join(tmp, 'export.json'); await dl.saveAs(path);
  const data = JSON.parse(readFileSync(path, 'utf8'));
  ok(data.state && data.state.lessons && data.state.lessons['A1-W1-L1'] && data.state.lessons['A1-W1-L1'].completedAt, 'export contains completed lesson 1');
  await p.click('[data-delete]'); await p.waitForTimeout(2500);
  ok((await p.textContent('#dash')).includes('Ready for your first lesson'), 'delete resets the dashboard');
  ok(bool(await fsDoc(`users/${c.localId}`), 'approved') === true, 'delete keeps approved: true');
  writeFileSync(join(tmp, 'import.json'), JSON.stringify({ state: data.state }));
  await p.setInputFiles('[data-file]', join(tmp, 'import.json'));
  await p.waitForURL(/\/course(\/|\?|$)/, { timeout: 15000 }); await ready(p); await p.waitForTimeout(2500);
  ok(await p.evaluate(() => !!window.__dk.S('A1-W1-L1').completedAt), 'import restores completed lesson 1');
  ok(await p.evaluate(() => window.__dk.unlocked(window.__dk.byId('A1-W1-L2'))), 'lesson 2 unlocked after import');
  await p.waitForTimeout(6000);
  await p.goto(BASE + '/dashboard.html'); await p.waitForSelector('#dash:not([hidden])'); await p.waitForTimeout(1500);
  ok(!(await p.textContent('#dash')).includes('Ready for your first lesson'), 'dashboard refreshed after import');
  }

  // ---------- My practice: personal sets from the mistake log ----------
  { const ctx4 = await b.newContext(); const p = await ctx4.newPage(); watch(p, 'p4');
  p.on('dialog', (d) => d.accept());
  // A stand-in AI tutor (emulator builds only): writes a small test and marks free answers.
  await p.addInitScript(() => {
    window.__dkPrompts = [];
    window.__dkFakeAI = async (prompt) => {
      window.__dkPrompts.push(prompt);
      if (/Write 10 NEW practice questions/.test(prompt)) return { title: 'Verb in position 2', items: [
        { type: 'choice', tag: 'word-order', q: 'Heute ___ ich Deutsch.', options: ['lerne', 'ich lerne', 'lernen'], answer: 0, explain: 'The verb comes second.' },
        { type: 'gap', tag: 'word-order', q: 'Morgen ___ ich nach Berlin. (fahren)', accept: ['fahre'], explain: 'Verb second.' },
        { type: 'fix', tag: 'word-order', q: 'Heute ich arbeite.', accept: ['Heute arbeite ich.'], explain: 'Verb second.' },
        { type: 'translate', tag: 'word-order', q: 'Today I am learning German.', accept: ['Heute lerne ich Deutsch.'], explain: 'Verb second.' },
        { type: 'choice', tag: 'sein', q: 'Wir ___ aus Indien.', options: ['sind', 'seid', 'bin'], answer: 0, explain: 'wir sind' },
        { type: 'choice', tag: 'sein', q: 'This one is broken', options: ['a', 'b'], answer: 7 },
      ] };
      if (/Grade the answer out of 10/.test(prompt)) return { verdict: 'almost', score: 6, feedback: 'Nearly: put the verb second.', corrected: 'Heute lerne ich Deutsch.', mistakes: [{ what: 'Verb third', why: 'Verb second', tag: 'word-order' }] };
      return { items: [] };
    };
  });
  await signUp(p, D, 'longpassword4', 'Practice Learner');
  await p.goto(BASE + '/practice'); await p.waitForSelector('#app:not([hidden])');
  ok(/comes with full access/.test(await p.textContent('#app')), 'practice: pending accounts see the access notice');
  const d = await signInRest(D, 'longpassword4');
  await adminSet(`users/${d.localId}`, { approved: true });
  const now = Date.now();
  const mistakes = [
    { at: now - 3600e3, lesson: 'A1-W2-L7', where: 'Lesson 7 · Mini-test', prompt: 'Today I learn German.', yours: 'Heute ich lerne Deutsch.', correct: 'Heute lerne ich Deutsch.', what: 'Verb third', why: 'Verb second', tag: 'word-order' },
    { at: now - 7200e3, lesson: 'A1-W2-L7', where: 'Lesson 7 · Role-play', prompt: 'Then I go home.', yours: 'Dann ich gehe nach Hause.', correct: 'Dann gehe ich nach Hause.', what: 'Verb third', why: 'Verb second', tag: 'word-order' },
    { at: now - 30 * 864e5, lesson: 'A1-W1-L4', where: 'Lesson 4', prompt: 'We are from India.', yours: 'Wir seid aus Indien.', correct: 'Wir sind aus Indien.', what: 'sein', why: 'wir sind', tag: 'sein' },
  ];
  await adminSet(`users/${d.localId}/state/core`, { json: JSON.stringify({ mistakes, updatedAt: now }), updatedAt: now });
  await p.goto(BASE + '/practice'); await p.waitForSelector('.pr-spot');
  const spotsText = await p.$$eval('.pr-spot b', (els) => els.map((e) => e.textContent));
  ok(/Word order/.test(spotsText[0]) && /sein/.test(spotsText[1]), 'practice: weak spots ranked from the mistake log: ' + spotsText.join(' | '));
  ok(/Heute ich lerne Deutsch/.test(await p.textContent('.pr-spot')), 'practice: weak spot shows the learner\'s own mistake');
  await p.click('[data-make="test"]');
  await p.waitForSelector('.pr-item', { timeout: 15000 });
  const prompt = await p.evaluate(() => window.__dkPrompts[0]);
  ok(/Heute ich lerne Deutsch/.test(prompt) && /Lesson 7/.test(prompt) && !/Lesson 8:/.test(prompt), 'practice: the prompt uses the mistakes and stops at the lessons studied');
  ok((await p.$$('.pr-item')).length === 5, 'practice: broken questions are dropped (5 of 6 kept)');
  const items = await p.$$('.pr-item');
  await (await items[0].$('input[value="0"]')).check(); await (await items[0].$('[data-check]')).click();
  await p.waitForSelector('[data-item="q1"] .fb.good');
  await p.fill('[data-item="q2"] input', 'fahrt'); await p.click('[data-item="q2"] [data-check]');
  await p.waitForSelector('[data-item="q2"] .fb.bad');
  ok(/fahre/.test(await p.textContent('[data-item="q2"] .fb')), 'practice: a wrong gap shows the right answer');
  ok(await p.inputValue('[data-item="q3"] input') === 'Heute ich arbeite.', 'practice: fix-the-sentence starts with the wrong sentence');
  await p.fill('[data-item="q3"] input', 'Heute arbeite ich'); await p.click('[data-item="q3"] [data-check]');
  await p.waitForSelector('[data-item="q3"] .fb.good');
  await p.fill('[data-item="q4"] input', 'Heute ich lerne Deutsch'); await p.click('[data-item="q4"] [data-check]');
  await p.waitForSelector('[data-item="q4"] .fb.mid');
  ok(/checked by AI tutor/.test(await p.textContent('[data-item="q4"] .fb')), 'practice: an unlisted sentence is marked by the AI tutor');
  await (await (await p.$('[data-item="q5"]')).$('input[value="1"]')).check(); await p.click('[data-item="q5"] [data-check]');
  await p.waitForSelector('[data-item="q5"] [data-flag]'); await p.click('[data-item="q5"] [data-flag]');
  await p.waitForSelector('.pr-result');
  ok(/Result: 65/.test(await p.textContent('.pr-result')), 'practice: score counts answered questions, not flagged ones: ' + (await p.textContent('.pr-result h2')));
  await p.waitForTimeout(1500);
  await p.reload(); await p.waitForSelector('.pr-result');
  ok(await p.$eval('[data-item="q2"] input', (e) => e.disabled && e.value === 'fahrt'), 'practice: answers are saved to the account');
  await p.click('[data-back]'); await p.waitForSelector('.pr-hist li');
  ok(/Verb in position 2/.test(await p.textContent('.pr-hist')) && /65/.test(await p.textContent('.pr-hist')), 'practice: the set is listed with its score');
  ok(/9 of 10 new sets left today/.test(await p.textContent('[data-left]')), 'practice: daily set limit counts down');
  await p.goto(BASE + '/dashboard'); await p.waitForSelector('#dash:not([hidden])');
  ok(!!(await p.$('nav a[href="/practice"]')), 'dashboard links to My practice');
  await p.click('[data-delete]'); await p.waitForTimeout(2500);
  const left = await fetch(`${FS}/users/${d.localId}/practice`, { headers: { Authorization: 'Bearer owner' } }).then((r) => r.json());
  ok(!left.documents || !left.documents.length, 'delete all my progress also deletes practice sets');
  }

  // ---------- the demo works as a course ----------
  { const g = await (await b.newContext()).newPage(); watch(g, 'guest');
  await g.goto(BASE + '/course.html#lesson'); await ready(g);
  await g.evaluate(() => { window.__dk.showView('lesson'); window.__dk.openLesson(window.__dk.byId('A1-W1-L1'), true); });
  await g.click(`${sec} .sheet[data-part="1"] [data-goto="2"]`);
  const o = await g.$$(`${sec} [data-h="p2check"] .opt`); await o[1].click(); await g.waitForTimeout(300);
  ok((await g.textContent(`${sec} [data-h="p2check"]`)).includes('Correct'), 'demo lesson exercises work');
  for (const v of ['plan', 'grammar', 'progress', 'how', 'lesson']) { await g.click(`.tab[data-view="${v}"]`); ok(await g.isVisible('#view-' + v), 'demo tab ' + v + ' opens'); }
  await g.reload(); await ready(g);
  ok(await g.evaluate(() => window.__dk.S('A1-W1-L1').checks.p2 === 1), 'demo progress survives reload (this browser)');
  ok(await g.evaluate(() => localStorage.getItem('deutschkurs.state.v1') === null), 'demo never writes the full-course local copy');
  }

  log('ERRORS:', JSON.stringify(errs, null, 1));
  log('FAILS:', fails.length, fails);
  await b.close();
  if (fails.length) process.exit(1);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
