// Behaviour test for mistake practice in the weekly revision: "Your mistakes this week" (scope,
// retyping, Explain more, Say it out loud), fixed warm-ups and homework mistakes in the log.
// Uses a stand-in AI tutor and speech recogniser. Run: npm run test:revision (needs Playwright,
// see tests/course-audit.mjs).
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
let html = readFileSync(new URL('../course-source/deutschkurs.html', import.meta.url), 'utf8');
const BOOT = 'Store.connect();\nAI.init();\n})();'; const at = html.lastIndexOf(BOOT);
html = html.slice(0, at) + 'window.__A={LESSONS,byId,ev:(s)=>eval(s)};' + html.slice(at);
const file = join(mkdtempSync(join(tmpdir(), 'dk-rev-')), 'course.html');
writeFileSync(file, html);
const fails = []; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails.push(m); };
const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}); const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
const errs = []; p.on('pageerror', e => errs.push(String(e)));
await p.addInitScript(() => {
  window.claude = { use: async (n) => { if (n !== 'sample') throw Object.assign(new Error('x'), { code: 'capability_disabled' });
    return { json: async (prompt) => { if (/Explain the rule/.test(prompt)) { window.__exCalls = (window.__exCalls||0)+1; window.__exPrompt = prompt; return { explain: 'After a time word the verb comes second.', examples: ['Morgen arbeite ich.', 'Heute spiele ich.'] }; } window.__hwPrompt = prompt; return [{ ok: false, feedback: 'Verb second.', corrected: 'Heute lerne ich Deutsch.', mistakes: [{ what: 'Verb third', why: 'Verb goes second', tag: 'word-order' }] }, { ok: true, feedback: 'Good', corrected: 'x' }, { ok: false, feedback: 'f', corrected: 'Ich bin müde.', mistakes: [{ what: 'w', why: 'y', tag: 'nonsense' }] }]; } }; } };
});
await p.addInitScript(() => { window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { setTimeout(() => { this.onresult && this.onresult({ results: [[{ transcript: window.__say || 'Wir sind' }]] }); this.onend && this.onend(); }, 50); } }; });
await p.goto(pathToFileURL(file).href); await p.waitForFunction(() => window.__A);
// Unlock everything up to Week 3 revision and plant mistakes: week 3 lessons, week 2 exam, week 2 lesson (out of scope).
const r = await p.evaluate(() => {
  const A = window.__A, ev = A.ev, S = ev('S'), state = ev('state');
  const W3R = A.LESSONS.find(l => l.id === 'A1-W3-R'), E2 = A.LESSONS.find(l => l.exam && ev('wkOf')(l) === 2);
  const L11 = A.byId('A1-W3-L11'), L7 = A.byId('A1-W2-L7');
  const now = Date.now();
  state.mistakes.push({ at: now - 5e6, lesson: L11.id, where: 'Lesson 11 · test', prompt: 'Today I learn.', yours: 'Heute ich lerne.', correct: 'Heute lerne ich.', what: 'w', why: 'Verb second', tag: 'word-order' });
  state.mistakes.push({ at: now - 4e6, lesson: L11.id, where: 'Lesson 11 · warm-up', prompt: 'Today I learn.', yours: 'Heute ich lerne.', correct: 'Heute lerne ich.', what: 'w', why: 'Verb second', tag: 'word-order' });
  state.mistakes.push({ at: now - 6e6, lesson: E2.id, where: 'Week 2 exam · Q3', prompt: 'We are…', yours: 'Wir seid', correct: 'Wir sind', what: 'w', why: 'wir sind', tag: 'sein' });
  state.mistakes.push({ at: now - 7e6, lesson: L7.id, where: 'Lesson 7', prompt: 'p', yours: 'zwölfzehn', correct: 'zwölf', what: 'w', why: 'y', tag: 'numbers' });
  state.mistakes.push({ at: now - 3e6, lesson: L11.id, where: 'Lesson 11 · role-play', prompt: 'p', yours: 'same', correct: 'same', what: 'w', why: 'y', tag: 'other' });
  const list = ev('weekMistakes')(W3R);
  return { ids: list.map(m => m.correct), n: list.map(m => m.n), e2: E2.id };
});
ok(JSON.stringify(r.ids) === JSON.stringify(['Wir sind', 'Heute lerne ich.']), 'week 3 revision: this week + last week\'s exam, deduped, no out-of-week or unchanged answers: ' + JSON.stringify(r));
ok(r.n[1] === 2, 'repeated mistake counted twice');
// Render the revision and fix one mistake.
await p.evaluate(() => { const A = window.__A, ev = A.ev; const R = A.byId('A1-W3-R'); ev('renderLesson')(R); ev('showView')('lesson'); ev('openLesson')(R, true); });
const sec = '.lesson[data-lesson="A1-W3-R"]';
await p.waitForSelector(`${sec} [data-h="mymist"] [data-mm]`);
ok(/Your mistakes this week/.test(await p.textContent(`${sec} [data-h="mymist"]`)) && /0 of 2 fixed/.test(await p.textContent(`${sec} [data-mm-count]`)), 'revision shows "Your mistakes this week", 0 of 2 fixed');
ok(/Week 2 exam/.test(await p.textContent(`${sec} [data-h="mymist"]`)), 'last week\'s exam mistake is carried over');
await p.fill(`${sec} [data-mm="1"] [data-mm-in]`, 'Heute ich lerne'); await p.click(`${sec} [data-mm="1"] [data-mm-check]`);
ok(/Not quite/.test(await p.textContent(`${sec} [data-mm="1"]`)), 'wrong retype shows the correct version');
await p.fill(`${sec} [data-mm="1"] [data-mm-in]`, 'heute lerne ich'); await p.click(`${sec} [data-mm="1"] [data-mm-check]`);
ok(/1 of 2 fixed/.test(await p.textContent(`${sec} [data-mm-count]`)) && /Fixed/.test(await p.textContent(`${sec} [data-mm="1"]`)), 'right retype marks it fixed');
const st = await p.evaluate(() => { const ev = window.__A.ev; const e = ev('tagEvents')().filter(x => x.tag === 'word-order'); return e[e.length - 1].ok; });
ok(st === true, 'a fixed mistake counts as a right answer for topic status');
// Review day 1 (Weeks 1–4) includes revision/exam mistakes of those weeks.
ok(await p.evaluate(() => window.__A.ev('weekMistakes')(window.__A.LESSONS.find(l => l.coverWeeks && l.coverWeeks[0] === 1)).length === 3), 'review day 1 collects mistakes from Weeks 1–4 (incl. exams)');
// R1 / R2 hand-written revisions have the section too.
ok(await p.evaluate(() => !!document.querySelector('.lesson[data-lesson="A1-W1-R"] [data-h="mymist"]') && !!document.querySelector('.lesson[data-lesson="A1-W2-R"] [data-h="mymist"]')), 'Week 1 and 2 revisions have the section');
// Lesson warm-ups: no open mistakes, no adaptive fix-it.
const warm = await p.evaluate(() => { const A = window.__A, ev = A.ev; const L = A.byId('A1-W5-L22'); ev('renderLesson')(L);
  return { open: document.body.innerHTML.includes('Your open mistakes'), autofix: !!document.querySelector('[data-h="autofix"]'), fixg: (L.MINI || []).some(g => g.id === 'fix'), part: L.parts[0][0] }; });
ok(!warm.open && !warm.autofix && !warm.fixg && warm.part === 'Warm-up and recall', 'warm-ups have no mistake list or fix-it: ' + JSON.stringify(warm));
// Homework: mistakes logged once, with tags.
const hw = await p.evaluate(async () => {
  const A = window.__A, ev = A.ev, state = ev('state'), L = A.byId('A1-W3-L12');
  await ev('AI').init();
  ev('renderLesson')(L); ev('showView')('lesson'); ev('openLesson')(L, true);
  const host = document.querySelector('.lesson[data-lesson="A1-W3-L12"] [data-h="hw"]');
  host.querySelectorAll('[data-hw]').forEach((t, i) => { t.value = ['Heute ich lerne Deutsch.', 'Gut.', 'Ich bin müd.'][i] || 'x'; });
  const before = state.mistakes.length;
  host.querySelector('[data-hw-save]').click(); await new Promise(r => setTimeout(r, 800));
  const after1 = state.mistakes.length;
  document.querySelector('.lesson[data-lesson="A1-W3-L12"] [data-h="hw"] [data-hw-save]').click(); await new Promise(r => setTimeout(r, 800));
  const added = state.mistakes.slice(before, after1);
  return { n: after1 - before, again: state.mistakes.length - after1, tags: added.map(m => m.tag), where: added.map(m => m.where), prompt: /tag from this list/.test(window.__hwPrompt), inRev: ev('weekMistakes')(A.byId('A1-W3-R')).some(m => /homework/.test(m.where)) };
});
ok(hw.n === 2 && hw.again === 0, 'homework: 2 wrong items logged, not again on update: ' + JSON.stringify(hw));
ok(hw.tags[0] === 'word-order' && hw.tags[1] === 'other' && /homework/.test(hw.where[0]) && hw.prompt, 'homework mistakes carry tags (unknown → other)');
ok(hw.inRev, 'homework mistakes appear in the week\'s revision');
await p.evaluate(() => { const A = window.__A, ev = A.ev; ev('openLesson')(A.byId('A1-W3-R'), true); });
await p.click(`${sec} [data-mm="1"] [data-mm-explain]`); await p.waitForSelector(`${sec} [data-mm="1"] [data-mm-x] .fb`);
ok(/verb comes second/.test(await p.textContent(`${sec} [data-mm="1"] [data-mm-x]`)) && /Morgen arbeite ich/.test(await p.textContent(`${sec} [data-mm="1"] [data-mm-x]`)), 'Explain more shows the AI explanation and examples');
ok(await p.evaluate(() => /Heute ich lerne/.test(window.__exPrompt) && /Heute lerne ich/.test(window.__exPrompt)), 'explain prompt has the mistake and the correct version');
await p.evaluate(() => { const ev = window.__A.ev; ev('renderWeekMistakes')(window.__A.byId('A1-W3-R')); });
ok(/verb comes second/.test(await p.textContent(`${sec} [data-mm="1"] [data-mm-x]`)), 'explanation is kept after re-render');
await p.click(`${sec} [data-mm="1"] [data-mm-explain]`); await p.waitForTimeout(200);
ok(await p.evaluate(() => window.__exCalls === 1), 'a kept explanation is not asked for again');
const sayTry = (txt, wait) => p.evaluate(async ([s, txt, wait]) => { window.__say = txt; const el = [...document.querySelectorAll(s + ' [data-mm]')].find(e => /Wir seid/.test(e.textContent)); el.querySelector('[data-mm-say]').click(); await new Promise(r => setTimeout(r, wait)); return document.querySelector(s + ' [data-h="mymist"]').textContent; }, [sec, txt, wait]);
const t1 = await sayTry('wir seid', 300);
ok(/I heard: wir seid/.test(t1) && /1 of 4 fixed/.test(t1), 'a wrong spoken answer shows what was heard');
const t2 = await sayTry('Wir sind', 1800);
ok(/2 of 4 fixed/.test(t2), 'saying the correct sentence marks it fixed');
await p.evaluate(() => { const A = window.__A, ev = A.ev; const R = A.byId('A1-W3-R'); ev('openLesson')(R, true); });
ok(!errs.length, 'no script errors ' + errs.join(' | '));
await b.close(); console.log('FAILS', fails.length); process.exit(fails.length ? 1 : 0);
