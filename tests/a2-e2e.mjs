// End-to-end test of the A2 course on the website, against the Firebase emulators (same setup as
// tests/e2e.mjs: emulators, an emulator build and `vite preview` on port 4173). Checks:
//   - /a2 sends guests to sign-in and pending accounts to the A1 demo; the API refuses A2 to them;
//   - an approved account gets the whole A2 course, starting with its open A1 mistakes;
//   - A2 progress is saved in its own documents (lessons/A2-*), A1 progress is not touched;
//   - A1 still loads its own progress only; the dashboard switches between A1 and A2;
//   - a second device gets the A2 progress; export holds both levels; delete removes both.
//
//   npm run test:a2
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:4173';
const FS = 'http://127.0.0.1:8080/v1/projects/demo-deutschkurs/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const RUN = Date.now().toString(36);
const fails = [];
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails.push(msg); };

async function fsDoc(path) {
  const r = await fetch(`${FS}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  return r.ok ? r.json() : null;
}
async function fsList(path) {
  const r = await fetch(`${FS}/${path}?pageSize=500`, { headers: { Authorization: 'Bearer owner' } });
  const j = r.ok ? await r.json() : {};
  return (j.documents || []).map((d) => d.name.split('/').pop());
}
async function adminSet(path, fields) {
  const toVal = (v) => (typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'string' ? { stringValue: v } : { arrayValue: { values: (v || []).map(toVal) } });
  const mask = Object.keys(fields).map((k) => 'updateMask.fieldPaths=' + k).join('&');
  const r = await fetch(`${FS}/${path}?${mask}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, toVal(v)])) }) });
  if (!r.ok) throw new Error('adminSet ' + r.status + ' ' + await r.text());
}
async function signUpRest(email, password) {
  const r = await fetch(`${AUTH}/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  return r.json();
}
const json = (d) => (d && d.fields && d.fields.json ? JSON.parse(d.fields.json.stringValue) : null);
const ready = (pg) => pg.waitForFunction(() => window.__dk && !document.documentElement.classList.contains('dk-pending'), null, { timeout: 25000 });
async function signIn(pg, email, password) {
  await pg.goto(BASE + '/'); await pg.waitForSelector('#authBox:not([hidden])');
  await pg.fill('#email', email); await pg.fill('#password', password);
  await pg.click('#submitBtn');
  await pg.waitForURL(/dashboard/, { timeout: 20000 });
}

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const errs = [];
  // Clip requests may answer 404 for text without a clip (the browser voice plays it); see tests/audio-e2e.mjs.
  const watch = (pg, n) => {
    pg.on('pageerror', (e) => errs.push(n + ' PAGEERR ' + e));
    pg.on('response', (r) => { if (r.status() === 404 && !r.url().includes('/api/course-audio')) errs.push(n + ' 404 ' + r.url()); });
    pg.on('console', (m) => { if (m.type() === 'error' && !/40[0134]|Forbidden|Unauthorized/.test(m.text())) errs.push(n + ' CONSOLE ' + m.text().slice(0, 200)); });
  };
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage(); watch(p, 'p1');

  // ---------- guests and the API ----------
  await p.goto(BASE + '/a2');
  await p.waitForURL((u) => u.pathname === '/' && u.searchParams.get('next') === '/a2', { timeout: 15000 });
  ok(true, 'guest on /a2 is sent to sign-in (next=/a2)');
  ok((await fetch(BASE + '/api/course-app?level=a2')).status === 401, 'API refuses A2 without a token');
  ok(!/A2-W1-L1/.test(await (await fetch(BASE + '/a2')).text()), 'public /a2 page holds no A2 lesson content');

  // ---------- pending account ----------
  const email = `a2-${RUN}@example.com`, pw = 'secret-pass-123';
  const acc = await signUpRest(email, pw);
  const uid = acc.localId;
  await adminSet(`users/${uid}`, { approved: false });
  const pend = await fetch(BASE + '/api/course-app?level=a2', { headers: { Authorization: 'Bearer ' + acc.idToken } });
  ok(pend.status === 403, 'API refuses A2 to a pending account');
  ok((await fetch(BASE + '/api/course-app?level=zz', { headers: { Authorization: 'Bearer ' + acc.idToken } })).status === 403, 'unknown level is refused before anything is sent (pending)');
  await signIn(p, email, pw);
  await p.goto(BASE + '/a2');
  await p.waitForURL((u) => u.pathname === '/a1', { timeout: 15000 }); await ready(p);
  ok(await p.evaluate(() => document.documentElement.dataset.dkAccess) === 'pending', 'pending account on /a2 gets the A1 demo with the pending banner');

  // ---------- approved account with A1 progress and mistakes ----------
  const now = Date.now();
  const a1Mistakes = [
    { at: now - 5000, lesson: 'A1-W1-L2', where: 'mini-test', prompt: 'Wie geht es?', yours: 'gut', correct: 'Gut, danke.', what: 'x', why: 'y', tag: 'capitals' },
    { at: now - 4000, lesson: 'A1-W1-L3', where: 'mini-test', prompt: 'Ich ___ Anna.', yours: 'bin heiße', correct: 'Ich heiße Anna.', what: 'x', why: 'y', tag: 'heisse-vs-bin' },
  ];
  await adminSet(`users/${uid}/state/core`, { json: JSON.stringify({ v: 2, mistakes: a1Mistakes, active: 'A1-W1-L2', updatedAt: now }), updatedAt: now });
  await adminSet(`users/${uid}/lessons/A1-W1-L1`, { json: JSON.stringify({ part: 7, completedAt: now, checks: { p2: 1 }, parts: {} }), updatedAt: now });
  await adminSet(`users/${uid}`, { approved: true });
  const full = await fetch(BASE + '/api/course-app?level=a2', { headers: { Authorization: 'Bearer ' + acc.idToken } });
  const code = await full.text();
  ok(full.status === 200 && /A2-W1-L1/.test(code) && !/id:'A1-W2-L7'/.test(code), 'API sends the A2 course (not A1) to an approved account');
  ok((await fetch(BASE + '/api/course-app?level=zz', { headers: { Authorization: 'Bearer ' + acc.idToken } })).status === 404, 'unknown level: 404');
  const a1api = await fetch(BASE + '/api/course-app', { headers: { Authorization: 'Bearer ' + acc.idToken } });
  ok(a1api.status === 200 && /'A1-W2-L7'/.test(await a1api.text()), 'API without level still sends A1');

  await p.goto(BASE + '/a2'); await ready(p);
  ok(await p.evaluate(() => document.documentElement.dataset.dkAccess) === 'full', 'approved account gets the full A2 course');
  ok(await p.evaluate(() => window.__dk.LESSONS[0].id) === 'A2-W1-L1', 'A2 course starts at A2-W1-L1: ' + await p.evaluate(() => window.__dk.LESSONS.length) + ' items');
  ok(await p.evaluate(() => window.__dk.getState().mistakes.length) === 2, 'A2 starts with the 2 open A1 mistakes');
  ok(await p.evaluate(() => !!document.querySelector('#dk-theme') && !!document.querySelector('.dk-levels a[aria-current="page"][href="/a2"]')), 'A2 page has the site theme and the level switch (A2 current)');

  // Do some A2 work: finish part 2 of Lesson 1 and record a mistake.
  await p.evaluate(() => {
    const dk = window.__dk, s = dk.getState(), st = dk.S('A2-W1-L1');
    st.checks.p2 = 1; st.part = 3;
    s.mistakes.push({ at: Date.now(), lesson: 'A2-W1-L1', where: 'mini-test', prompt: 'p', yours: 'ich bin gegangt', correct: 'Ich bin gegangen.', what: 'x', why: 'y', tag: 'other' });
    dk.setState(Object.assign({}, s, { updatedAt: Date.now() }));
  });
  await p.evaluate(() => { window.__dk.showView('lesson'); window.__dk.openLesson(window.__dk.byId('A2-W1-L1'), true); });
  await p.click('.lesson[data-lesson="A2-W1-L1"] .sheet[data-part="3"] [data-goto="4"]').catch(() => {});
  await p.waitForFunction(() => /Synced/.test(document.getElementById('dkSync').textContent), null, { timeout: 20000 }).catch(() => {});
  await p.waitForTimeout(5500);
  const core2 = json(await fsDoc(`users/${uid}/lessons/A2-core`));
  const l1 = json(await fsDoc(`users/${uid}/lessons/A2-W1-L1`));
  const sum2 = json(await fsDoc(`users/${uid}/lessons/A2-summary`));
  ok(core2 && core2.mistakes.length === 3 && !('lessons' in core2), 'A2 core saved in lessons/A2-core with its mistake log (2 from A1 + 1 new)');
  ok(l1 && l1.checks && l1.checks.p2 === 1, 'A2 lesson saved as lessons/A2-W1-L1');
  ok(sum2 && sum2.current && sum2.current.id.startsWith('A2-') && Array.isArray(sum2.lessons) && sum2.lessons.length > 30, 'A2 summary saved in lessons/A2-summary');
  const a1core = json(await fsDoc(`users/${uid}/state/core`));
  ok(a1core && a1core.mistakes.length === 2 && a1core.updatedAt === now, 'A1 core state untouched by A2');
  const userDoc = await fsDoc(`users/${uid}`);
  const days = (userDoc.fields.activeDays && userDoc.fields.activeDays.arrayValue.values) || [];
  ok(days.length >= 1 && !(userDoc.fields.lessons), 'A2 adds its study days to users/{uid}.activeDays and leaves the A1 summary alone');

  // ---------- course plan: the level cards switch between the A1 and A2 plans ----------
  await p.goto(BASE + '/a2/plan'); await ready(p);
  ok(await p.evaluate(() => !document.getElementById('view-plan').hidden && !!document.querySelector('#view-plan .lvl.here[aria-current="page"]')
    && document.querySelector('#view-plan .lvl.here b').textContent === 'A2'), 'A2 course plan marks A2 as the current level');
  await p.click('#view-plan a.dk-lvl-link[href="/a1/plan"]');
  await p.waitForURL(/\/a1\/plan$/); await ready(p);
  ok(await p.evaluate(() => !document.getElementById('view-plan').hidden && /A1 · Beginner, week by week/.test(document.getElementById('view-plan').textContent)), 'A1 card in the A2 plan opens the A1 course plan');
  await p.click('#view-plan a.dk-lvl-link[href="/a2/plan"]');
  await p.waitForURL(/\/a2\/plan$/); await ready(p);
  ok(await p.evaluate(() => !document.getElementById('view-plan').hidden && /A2 · Elementary, week by week/.test(document.getElementById('view-plan').textContent)), 'A2 card in the A1 plan opens the A2 course plan');
  ok(await p.evaluate(() => !document.querySelector('#view-plan a.dk-lvl-link[href*="b1"]')), 'levels not on the website (B1–C1) are not links');
  ok(await p.evaluate(() => !/done/i.test(document.querySelector('#view-plan a.dk-lvl-link[href="/a1/plan"]').textContent)), 'A2 plan does not call A1 "done" (it can\'t know)');
  ok(await p.title() === 'Deutschkurs · A2', 'A2 tab title is "Deutschkurs · A2"');
  await p.goto(BASE + '/a1/plan'); await ready(p);
  ok(await p.title() === 'Deutschkurs · A1', 'A1 tab title is "Deutschkurs · A1"');

  // ---------- A1 still loads only its own progress ----------
  await p.goto(BASE + '/a1'); await ready(p);
  ok(await p.evaluate(() => window.__dk.LESSONS.length) === 127, 'A1 course still full (127)');
  ok(await p.evaluate(() => !Object.keys(window.__dk.getState().lessons).some((k) => k.startsWith('A2-'))), 'A1 state holds no A2 documents');
  ok(await p.evaluate(() => window.__dk.S('A1-W1-L1').checks.p2 === 1), 'A1 progress loads as before');
  await p.waitForTimeout(5000);
  ok(json(await fsDoc(`users/${uid}/lessons/A2-core`)).mistakes.length === 3, 'A2 documents untouched after A1 saves');

  // ---------- dashboard level switch ----------
  await p.goto(BASE + '/dashboard'); await p.waitForSelector('#dash:not([hidden]) .levels-switch');
  ok(/Your German, A2/.test(await p.textContent('#dash')), 'dashboard opens on A2 once A2 is started');
  ok(await p.evaluate(() => document.getElementById('navCourse').getAttribute('href')) === '/a2', 'top navigation points to the A2 course');
  ok(await p.evaluate(() => /^\/a2\?lesson=A2-/.test(document.querySelector('.resume a.btn').getAttribute('href'))), 'A2 Resume opens /a2?lesson=A2-…');
  await p.click('.levels-switch [data-level="a1"]');
  ok(/Your German, A1/.test(await p.textContent('#dash')), 'switching to A1 shows the A1 dashboard');
  await p.click('.levels-switch [data-level="a2"]');
  ok(/Your German, A2/.test(await p.textContent('#dash')), 'and back to A2');

  // ---------- deep link and second device ----------
  const p2 = await (await b.newContext()).newPage(); watch(p2, 'p2');
  await signIn(p2, email, pw);
  await p2.goto(BASE + '/a2/progress'); await ready(p2);
  ok(await p2.evaluate(() => !document.getElementById('view-progress').hidden), '/a2/progress opens the Progress tab');
  ok(await p2.evaluate(() => window.__dk.S('A2-W1-L1').checks.p2 === 1 && window.__dk.getState().mistakes.length === 3), 'second device gets the A2 progress');
  await p2.goto(BASE + '/a2?lesson=A2-W1-L1'); await ready(p2);
  ok(await p2.evaluate(() => document.querySelector('.lesson:not([hidden])')?.dataset.lesson) === 'A2-W1-L1', 'deep link opens the A2 lesson');

  // ---------- export and delete ----------
  const dl = p.waitForEvent('download', { timeout: 15000 });
  await p.click('[data-export]');
  const data = JSON.parse(await (await (await dl).createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8')));
  ok(data.state && data.state.lessons['A1-W1-L1'] && !Object.keys(data.state.lessons).some((k) => k.startsWith('A2-')), 'export: A1 state without A2 documents');
  ok(data.a2 && data.a2.state && data.a2.state.lessons['A2-W1-L1'] && data.a2.state.mistakes.length === 3, 'export: A2 state under a2');
  p.once('dialog', (d) => d.accept());
  await p.click('[data-delete]');
  await p.waitForTimeout(3000);
  ok((await fsList(`users/${uid}/lessons`)).length === 0 && !(await fsDoc(`users/${uid}/state/core`)), 'delete removes A1 and A2 progress');

  ok(errs.length === 0, 'no page errors: ' + errs.join(' | ').slice(0, 600));
  await b.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASSED');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
