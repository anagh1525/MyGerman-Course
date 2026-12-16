// Course content audit: checks that every exercise in course-source/deutschkurs.html (A1) or
// course-source/deutschkurs-a2.html (A2, `npm run audit:course -- a2`) is
// self-consistent and that every lesson part renders. Run it after each course update:
//
//   npm i --no-save playwright && npx playwright install chromium   (once)
//   npm run audit:course
//
// What it checks, for all lessons, revisions and exams (exams in 12 generated versions):
//   - multiple choice: exactly one correct option, no duplicate options;
//   - typed answers, dictations, writing tasks and role-play turns: the model answer gets full
//     marks from the course's own checker (so a learner who types it is never marked wrong);
//   - mini-practice and fix-it items: the model answer is accepted;
//   - sentence builders: the tiles contain every word of the answer;
//   - matching tasks: every answer is one of the options;
//   - vocabulary: every entry has German and English;
//   - every part of every lesson and every view renders without a script error or
//     "undefined", "NaN" or "[object Object]" in the text.
// It exits with code 1 if anything fails.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// `npm run audit:course` checks A1; `npm run audit:course -- a2` checks the A2 course.
const LEVEL = process.argv[2] === 'a2' ? 'a2' : 'a1';
let html = readFileSync(join(root, 'course-source', LEVEL === 'a2' ? 'deutschkurs-a2.html' : 'deutschkurs.html'), 'utf8');
console.log(`Auditing the ${LEVEL.toUpperCase()} course.`);
const BOOT = 'Store.connect();\nAI.init();\n})();';
const at = html.lastIndexOf(BOOT);
if (at < 0) { console.error('Course boot marker not found.'); process.exit(1); }
// Test-only hook: lets the audit reach the course's internal data and functions.
html = html.slice(0, at) + 'window.__A={LESSONS,byId,ev:(s)=>eval(s)};' + html.slice(at);
const file = join(mkdtempSync(join(tmpdir(), 'dk-audit-')), 'course.html');
writeFileSync(file, html);

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('Script error: ' + e));
await page.goto(pathToFileURL(file).href);
await page.waitForFunction(() => window.__A, null, { timeout: 20000 });

const data = await page.evaluate(() => {
  const A = window.__A, ev = A.ev, gradeMini = ev('gradeMini');
  const issues = [], stats = {};
  const add = (where, msg) => issues.push(`${where}: ${msg}`);
  const inc = (k) => { stats[k] = (stats[k] || 0) + 1; };
  const strip = (s) => String(s).replace(/<[^>]*>/g, '');
  const noNote = (s) => String(s).replace(/\s*\([^)]*\)\s*$/, '');
  function mcq(w, q) {
    inc('multiple choice');
    const oks = (q.options || []).filter((o) => o.ok).length;
    if (oks !== 1) add(w, `${oks} correct options: ${strip(q.prompt || '').slice(0, 80)}`);
    const ts = (q.options || []).map((o) => String(o.t || '').trim());
    if (new Set(ts).size !== ts.length) add(w, 'duplicate options: ' + ts.join(' | '));
  }
  function graded(w, q) {
    if (q.type === 'mcq' || q.options) return mcq(w, q);
    if (typeof q.grade !== 'function') return;
    inc('checked answers');
    if (q.model == null) return add(w, 'no model answer');
    let best = null;
    for (const m of [noNote(q.model), String(q.model)]) {
      let r; try { r = q.grade(m); } catch (e) { return add(w, 'checker crashed: ' + e); }
      if (r && (!best || r.score > best.score)) best = r;
    }
    if (best && best.score < 9) add(w, `model answer scores ${best.score}/10: "${strip(q.model)}" (${best.feedback})`);
  }
  function mini(w, it) {
    if (it.type === 'mcq' || it.options) return mcq(w, it);
    if (!it.accept && !it.acceptRe) return typeof it.grade === 'function' ? graded(w, it) : undefined;
    inc('practice items');
    const tries = [it.model, noNote(it.model || ''), String(it.model || '').split(/\s*[·/]\s*/)[0]];
    if (!tries.some((m) => m != null && gradeMini(it, m).ok)) add(w, `model answer not accepted: "${it.model}"`);
  }
  function builder(w, b) {
    inc('sentence builders');
    const pool = b.tiles.slice();
    for (const t of b.answer.split(' ')) { const k = pool.indexOf(t); if (k < 0) return add(w, `tile "${t}" missing for "${b.answer}"`); pool.splice(k, 1); }
  }
  function lesson(ls) {
    const w = ls.id;
    if (ls.P2Q) mcq(w + ' quick check', ls.P2Q);
    (ls.BUILDERS || []).forEach((b) => builder(`${w} builder ${b.id}`, b));
    if (ls.SELQ) { inc('matching tasks'); ls.SELQ.rows.forEach((r) => { if (!ls.SELQ.options.includes(r.ans)) add(w + ' matching', `"${r.ans}" is not an option`); }); }
    [].concat(ls.MINI || [], ls.BASE_MINI || [], ls.STATIC_MINI || []).forEach((g) => (g.items || []).forEach((it) => mini(`${w} practice ${g.id}/${it.id}`, it)));
    (ls.TEST || []).forEach((q) => graded(`${w} test ${q.id}`, q));
    (ls.QBANK || []).forEach((q) => graded(`${w} question bank ${q.id}`, q));
    (ls.CORE || []).forEach((q, i) => q && (q.grade || q.options) && graded(`${w} core ${q.id || i}`, q));
    (ls.RECALL || []).forEach((it, i) => it && it.accept && mini(`${w} recall ${it.id || i}`, it));
    ((ls.RP && ls.RP.turns) || []).forEach((t, i) => {
      if (!t.grade || !t.model) return; inc('role-play turns');
      const r = t.grade(t.model); if (r && r.score < 9) add(`${w} role-play ${i + 1}`, `model answer scores ${r.score}/10: "${t.model}"`);
    });
    (ls.HW || []).forEach((h) => { inc('homework tasks'); if (!h.model && !h.models) add(`${w} homework ${h.id}`, 'no model answer'); });
    (ls.VOCAB || []).forEach((v) => { inc('vocabulary'); if (!v.de || !v.en) add(w + ' vocabulary', 'entry without German or English'); });
  }
  for (const ls of A.LESSONS) {
    try { if (ls.prepare) ls.prepare(ls); } catch (e) { add(ls.id, 'prepare crashed: ' + e); }
    lesson(ls);
    if (ls.build) for (let seed = 1; seed <= 12; seed++) {
      try { (ls.build(seed) || []).forEach((q) => graded(`${ls.id} exam version ${seed} ${q.id}`, q)); } catch (e) { add(ls.id, 'exam build crashed: ' + e); }
    }
  }
  const banks = ev('FBANKS');
  for (const wk in banks) for (const tag in banks[wk]) ((banks[wk][tag] && banks[wk][tag].items) || []).forEach((it) => mini(`fix-it bank ${tag}/${it.id}`, it));

  // Render every part of every lesson, then every view.
  const STATUS = ['ptext', 'pfill', 'autofix', 'drillst', 'copymsg'];
  const BAD = /.{0,40}\b(undefined|NaN|\[object Object\])\b.{0,40}/;
  for (const ls of A.LESSONS) {
    try { ev('showView')('lesson'); ev('openLesson')(ls, false); } catch (e) { add(ls.id, 'cannot open: ' + e); continue; }
    const sec = document.querySelector(`.lesson[data-lesson="${ls.id}"]`);
    if (!sec) { add(ls.id, 'no lesson page'); continue; }
    const parts = sec.querySelectorAll('.sheet[data-part]').length;
    inc('lessons rendered');
    for (let n = 1; n <= parts; n++) {
      try { ev('showPart')(ls, n, false); } catch (e) { add(`${ls.id} part ${n}`, 'cannot show: ' + e); continue; }
      inc('lesson parts rendered');
      const sh = sec.querySelector(`.sheet[data-part="${n}"]`);
      const m = sh && sh.innerText.match(BAD);
      if (m) add(`${ls.id} part ${n}`, `text shows "${m[0].replace(/\n/g, ' ')}"`);
      if (sh) sh.querySelectorAll('[data-h]').forEach((h) => { if (!h.innerHTML.trim() && !STATUS.includes(h.dataset.h) && !(h.dataset.h === 'prevresult' && !ls.prev)) add(`${ls.id} part ${n}`, `empty block ${h.dataset.h}`); });
    }
  }
  for (const v of ['plan', 'grammar', 'progress', 'how']) {
    ev('showView')(v); document.querySelectorAll('details').forEach((d) => { d.open = true; });
    const m = document.getElementById('view-' + v).innerText.match(BAD);
    if (m) add('view ' + v, `text shows "${m[0]}"`);
  }
  return { issues, stats, lessons: A.LESSONS.length };
});
await browser.close();

// Exam versions repeat the same question ids: report each problem once.
const seen = new Set();
const issues = data.issues.filter((s) => { const k = s.replace(/exam version \d+ /, 'exam '); if (seen.has(k)) return false; seen.add(k); return true; });
console.log(`Audited ${data.lessons} lessons, revisions and exams.`);
for (const [k, v] of Object.entries(data.stats)) console.log(`  ${k}: ${v}`);
const all = errors.concat(issues);
if (all.length) { console.log(`\n${all.length} problem(s):`); all.forEach((x) => console.log('  - ' + x)); process.exit(1); }
console.log('\nNo problems found.');
