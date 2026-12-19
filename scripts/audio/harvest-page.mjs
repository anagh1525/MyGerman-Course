// Opens an untouched course export (with the natural-voice hooks) in headless Chromium and returns a
// page where window.__hEval(code) runs code inside the course script, so the audio scripts can
// read its lessons and call its renderers. Used by harvest.mjs only; never part of the site.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { COURSE_SOURCE_URL, applyAudioHooks } from '../course-lib.mjs';

const BOOT = 'Store.connect();\nAI.init();\n})();';

export async function openCourse(browser, root, source = COURSE_SOURCE_URL, level = 'a1') {
  let html = applyAudioHooks(readFileSync(source, 'utf8'));
  const i = html.lastIndexOf(BOOT);
  if (i < 0) throw new Error('course boot marker not found');
  html = html.slice(0, i) + 'window.__hEval = (s) => eval(s);\n' + html.slice(i);
  const dir = join(root, '.scratch');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `harvest-course-${level}.html`);
  writeFileSync(file, html);
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('file://' + file);
  await page.waitForFunction(() => typeof window.__hEval === 'function', null, { timeout: 60000 });
  return { page, errors };
}

/**
 * Runs inside the course page (page.evaluate). Finds every German phrase the course can speak and
 * returns [{ text, where[], how[] }]. Six ways:
 *   data   the lesson data: values of the keys the course speaks (say, listen, de, ex, answer, model …)
 *   bank   the shared question banks (exams and revisions draw from them)
 *   page   every [data-say] element of the rendered page
 *   press  the course itself, run: every lesson is opened part by part and every play button is
 *          pressed, in the lessons and in the Plan, Grammar, How and Progress tabs; what the course's
 *          speech function receives is recorded (this catches text the other ways can't see)
 *   exam   exams built from a random seed (prices, times, numbers): each is built `seeds` times
 *   gen    the course's generators: numbers 0–1000, prices, the phone keypad
 * Dialogues marked for two voices (data-dialog, { dialog: 1 }) are spoken turn by turn, so their
 * turns are recorded, not the whole dialogue.
 * Exam questions with too many variants to record (random phone numbers) are recorded in their
 * comma-separated pieces instead; the player joins those clips (src/lib/course-audio.js).
 */
export async function collectPhrases({ names, seeds = 0, level = 'a1', maxVariants = 1500 }) {
  const ev = window.__hEval;
  const KEYS = new Set(['say', 'listen', 'de', 'ex', 'answer', 'model', 'correct', 'card']);
  const out = new Map(); // text -> { where: Set, how: Set }
  const clean = (t) => String(t).replace(/…/g, ' ').replace(/\s+/g, ' ').trim();
  // The pieces the player joins for text without a clip of its own (piecesOf in src/lib/course-audio.js).
  const splitPieces = (t) => String(t).split(/,\s+|\s*…\s*/).map((p) => clean(p).replace(/[.!?]+$/, '').trim()).filter(Boolean);
  const add = (t, where, how) => {
    if (typeof t !== 'string') return;
    t = clean(t);
    if (!t || t.length > 600 || /[<>{}]|\$\{|https?:/.test(t) || !/[A-Za-zÄÖÜäöüß]/.test(t)) return;
    let e = out.get(t);
    if (!e) out.set(t, (e = { where: new Set(), how: new Set() }));
    e.where.add(where); e.how.add(how);
  };
  const TTS = ev('TTS');
  const hasTurns = typeof TTS.turns === 'function';
  const turns = (t) => (hasTurns ? String(t).split(/\s+–\s+/).filter(Boolean) : [String(t)]);
  const addSaid = (t, where, how, dialog) => (dialog ? turns(t) : [t]).forEach((p) => add(p, where, how));

  // Some model answers are English (translation and comprehension tasks); those are never spoken.
  const EN = /\b(the|and|you|your|is|are|what|my|his|her|it|of|to|i|i'm|or|with|this|that|a|an|in|at|on|p\.m|a\.m)\b/gi;
  const DE = /\b(der|die|das|und|ich|du|sie|er|es|wir|ihr|ist|bin|sind|nicht|ein|eine|einen|mit|im|am|zu|auf|aus|von|für|bitte|ja|nein|wie|was|wo)\b/gi;
  const english = (t) => !/[äöüßÄÖÜ]/.test(t) && (t.match(EN) || []).length > (t.match(DE) || []).length;
  const LESSONS = ev('LESSONS');
  const lessonSet = new Set(LESSONS);
  const walk = (o, where, how, seen = new WeakSet(), self = null, d = 0) => {
    if (!o || typeof o !== 'object' || seen.has(o) || d > 12 || o instanceof Node) return;
    if (lessonSet.has(o) && o !== self) return; // don't wander into other lessons
    seen.add(o);
    for (const k of Object.keys(o)) {
      if (k === 'root') continue;
      let x; try { x = o[k]; } catch (e) { continue; }
      if (typeof x === 'string') {
        if (KEYS.has(k) && !(k === 'model' && english(x))) addSaid(x, where, how, o.dialog && (k === 'listen' || k === 'say'));
      } else if (x && typeof x === 'object') walk(x, where, how, seen, self, d + 1);
    }
  };
  const lessonOf = (el) => { const sec = el.closest('.lesson[data-lesson]'); return sec ? sec.dataset.lesson : 'page'; };

  // data: lesson data, and the extra games.
  for (const ls of LESSONS) {
    walk(ls, ls.id, 'data', new WeakSet(), ls);
    (ls.GG || []).forEach(([w, art]) => add(`${art} ${w}`, ls.id, 'data'));
    ((ls.PICK && ls.PICK.items) || []).forEach((it) => add(it.say || it.ok, ls.id, 'data'));
    // Word-order builder (renderWordOrder): each sentence starting with subject, time or place.
    const ORD = [['subj', 'verb', 'time', 'obj', 'place'], ['time', 'verb', 'subj', 'obj', 'place'], ['place', 'verb', 'subj', 'time', 'obj']];
    (ls.WO || []).forEach((w) => ORD.forEach((o) => {
      const parts = o.filter((x) => w[x]).map((x) => w[x]);
      if (parts.length) { parts[0] = parts[0].charAt(0).toUpperCase() + parts[0].slice(1); add(parts.join(' ') + '.', ls.id, 'data'); }
    }));
  }
  // bank: shared banks.
  for (const n of names) {
    let v; try { v = ev(n); } catch (e) { continue; }
    if (v && typeof v === 'object' && !lessonSet.has(v) && n !== 'LESSONS') walk(v, 'bank', 'bank');
  }
  // page: the rendered page as it is at start-up.
  document.querySelectorAll('[data-say]').forEach((el) => addSaid(el.getAttribute('data-say'), lessonOf(el), 'page', el.hasAttribute('data-dialog')));

  // press: run the course and record what its speech function is asked to say.
  let where = 'page';
  const real = window.__dkAudio;
  // Digits read out one by one ("null, fünf, eins … vier, sieben"): a random phone number from a game.
  // Its pieces are recorded (each digit word), not the number, which changes every time.
  const DIGITS = new Set([...ev('NUMS').slice(0, 10).map((n) => n[1]), 'zwo']);
  const randomDigits = (t) => { const p = splitPieces(t); return p.length > 1 && p.every((x) => DIGITS.has(x)); };
  window.__dkAudio = {
    speak(tts, text) {
      if (randomDigits(text)) splitPieces(text).forEach((p) => add(p, where, 'press-piece'));
      else add(text, where, 'press');
      return Promise.resolve(true);
    },
    stop() {}, voiceUI() { return false; }, chooseVoice() { return false; }, prefetchLesson() {},
  };
  const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0)); };
  const PLAY = /^data-[\w-]*(play|listen)/; // play buttons that make their own text (games, keypad, exam player)
  const press = async (root) => {
    root.querySelectorAll('[data-say]').forEach((el) => { try { el.click(); } catch (e) { /* keep going */ } });
    await settle();
    for (const b of root.querySelectorAll('button')) {
      if (b.disabled || ![...b.attributes].some((a) => PLAY.test(a.name))) continue;
      try { b.click(); } catch (e) { /* keep going */ }
      await settle();
    }
  };
  const failures = [];
  const S = ev('S'), PARTS = ev('PARTS'), openLesson = ev('openLesson'), showPart = ev('showPart'), showView = ev('showView');
  try { showView('lesson'); } catch (e) { /* fine */ }
  for (const ls of LESSONS) {
    where = ls.id;
    try { openLesson(ls, false); } catch (e) { failures.push(`${ls.id} open: ${e.message}`); continue; }
    const n = (PARTS[ls.id] || ls.parts || []).length || 7;
    for (let p = 1; p <= n; p++) { try { showPart(ls, p, false); } catch (e) { failures.push(`${ls.id} part ${p}: ${e.message}`); } }
    const root = document.querySelector(`.lesson[data-lesson="${CSS.escape(ls.id)}"]`);
    if (root) await press(root);
    // Exams: start one so its first question (and play button) is rendered, then press again.
    const start = root && root.querySelector('[data-ex-start]');
    if (start) { try { start.click(); await settle(); await press(root); } catch (e) { failures.push(`${ls.id} exam: ${e.message}`); } }
  }
  // The other tabs. Then the grammar tab again with every lesson reached, because its reference
  // cards list the rules of the lessons you have done (those belong to the lessons, not the tab).
  const views = [['plan', 'view-plan'], ['grammar', 'view-grammar'], ['how', 'view-how'], ['progress', 'view-progress'], ['grammar', 'view-grammar-ref']];
  for (const [v, tag] of views) {
    if (tag === 'view-grammar-ref') LESSONS.forEach((l) => { try { S(l.id).parts[4] = true; } catch (e) { /* revision or exam */ } });
    where = tag;
    try { showView(v); } catch (e) { failures.push(`view ${v}: ${e.message}`); continue; }
    const host = document.getElementById('view-' + v);
    if (host) await press(host);
  }
  try { showView('lesson'); } catch (e) { /* fine */ }
  window.__dkAudio = real;

  // exam: exams built from a seed. Count each question's variants first.
  const variants = new Map(); // `${ls.id}|${q.id}` -> Map(text -> dialog)
  if (seeds) {
    for (const ls of LESSONS) {
      if (typeof ls.build !== 'function') continue;
      for (let seed = 1; seed <= seeds; seed++) {
        let qs; try { qs = ls.build(seed); } catch (e) { failures.push(`${ls.id} build(${seed}): ${e.message}`); break; }
        for (const q of qs || []) {
          for (const k of ['listen', 'say']) {
            if (typeof q[k] !== 'string') continue;
            const key = `${ls.id}|${q.id}|${k}`;
            if (!variants.has(key)) variants.set(key, new Map());
            variants.get(key).set(q[k], !!q.dialog);
          }
        }
      }
    }
  }
  const pieces = [];
  for (const [key, texts] of variants) {
    const lsId = key.split('|')[0];
    if (texts.size <= maxVariants) { texts.forEach((dialog, t) => addSaid(t, lsId, 'exam', dialog)); continue; }
    // Too many to record: record the comma-separated pieces (the player joins them).
    pieces.push({ key, variants: texts.size });
    texts.forEach((dialog, t) => splitPieces(t).forEach((p) => add(p, lsId, 'exam-piece')));
  }

  // gen: generated speech (number, price and phone games).
  const numWord = ev('numWord'), priceWords = ev('priceWords');
  for (let n = 0; n <= 1000; n++) add(numWord(n), 'gen', 'gen');
  // The price game (renderPriceGame): 1–39 euros with these cents, or 10–90 cents alone.
  const cents = [0, 10, 20, 30, 40, 49, 50, 60, 70, 80, 90, 95, 99];
  for (let e = 1; e <= 39; e++) for (const c of cents) add(priceWords(e, c), 'gen', 'gen');
  for (let c = 10; c <= 90; c += 10) add(priceWords(0, c), 'gen', 'gen');
  try { ev('PAD').forEach((p) => add(p[1], 'gen', 'gen')); add('zwo', 'gen', 'gen'); } catch (e) { /* no keypad */ }
  try { ev('NUMS').forEach((p) => add(p[1], 'gen', 'gen')); } catch (e) { /* no NUMS */ }
  add('Guten Tag!', 'ui', 'ui'); add('Hallo! Wie geht es Ihnen?', 'ui', 'ui');
  add('lena Punkt wagner ät firma Punkt de', 'gen', 'gen'); // phone keypad example (renderPhone)

  return {
    level,
    phrases: [...out].map(([text, e]) => ({ text, where: [...e.where].sort(), how: [...e.how].sort() })),
    failures,
    pieces,
  };
}
