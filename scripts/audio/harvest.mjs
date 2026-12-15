// Step 1 of the natural-voice audio: find every German phrase the course can speak.
//
//   node scripts/audio/harvest.mjs           writes course-audio/phrases.json and public-ids.json
//   node scripts/audio/harvest.mjs --check   writes nothing; lists phrases that have no clip yet
//                                            (exit code 1 if any), e.g. after a course update
//
// The course is opened in headless Chromium (see harvest-page.mjs) and read four ways:
//   1. every [data-say] element in the rendered page (all lessons are rendered at start-up);
//   2. the lesson data: values of the keys the course speaks (say, listen, de, ex, answer, model …);
//   3. the shared question banks (exams and revisions draw from them);
//   4. generated speech: numbers 0–1000, prices, the phone keypad, the article and pick games.
// What it can't know in advance (phone numbers and exam prices made up at random, text the learner
// types) plays
// with the browser voice, as before.
//
// Each phrase records where it was found. Phrases from the sample lessons are public; the rest is
// served only to approved accounts (api/course-audio.js).
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { openCourse } from './harvest-page.mjs';
import { COURSE_SOURCE_URL, DEMO_LESSON_IDS } from '../course-lib.mjs';
import { audioKey, audioId, VOICE } from '../../src/lib/audio-key.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(root, 'course-audio', 'phrases.json');

const source = readFileSync(COURSE_SOURCE_URL, 'utf8');
const names = [...new Set([...source.matchAll(/^(?:const|let|var) ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]))];

const launch = process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {};
const browser = await chromium.launch(launch);
const { page, errors } = await openCourse(browser, root);

const found = await page.evaluate(({ names }) => {
  const ev = window.__hEval;
  const KEYS = new Set(['say', 'listen', 'de', 'ex', 'answer', 'model', 'correct', 'card']);
  const out = new Map(); // text -> Set(where)
  const add = (t, where) => {
    if (typeof t !== 'string') return;
    t = t.replace(/…/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t || t.length > 600 || /[<>{}]|\$\{|https?:/.test(t) || !/[A-Za-zÄÖÜäöüß]/.test(t)) return;
    (out.get(t) || out.set(t, new Set()).get(t)).add(where);
  };
  // Some model answers are English (translation and comprehension tasks); those are never spoken.
  const EN = /\b(the|and|you|your|is|are|what|my|his|her|it|of|to|i|i'm|or|with|this|that|a|an|in|at|on|p\.m|a\.m)\b/gi;
  const DE = /\b(der|die|das|und|ich|du|sie|er|es|wir|ihr|ist|bin|sind|nicht|ein|eine|einen|mit|im|am|zu|auf|aus|von|für|bitte|ja|nein|wie|was|wo)\b/gi;
  const english = (t) => !/[äöüßÄÖÜ]/.test(t) && (t.match(EN) || []).length > (t.match(DE) || []).length;
  const LESSONS = ev('LESSONS');
  const lessonSet = new Set(LESSONS);
  const walk = (o, where, seen = new WeakSet(), self = null, d = 0) => {
    if (!o || typeof o !== 'object' || seen.has(o) || d > 12 || o instanceof Node) return;
    if (lessonSet.has(o) && o !== self) return; // don't wander into other lessons
    seen.add(o);
    for (const k of Object.keys(o)) {
      if (k === 'root') continue;
      let x; try { x = o[k]; } catch (e) { continue; }
      if (typeof x === 'string') { if (KEYS.has(k) && !(k === 'model' && english(x))) add(x, where); }
      else if (x && typeof x === 'object') walk(x, where, seen, self, d + 1);
    }
  };

  // 1. Rendered page.
  document.querySelectorAll('[data-say]').forEach((el) => {
    const sec = el.closest('.lesson[data-lesson]');
    add(el.getAttribute('data-say'), sec ? sec.dataset.lesson : 'page');
  });
  // 2. Lesson data, and the extra games.
  for (const ls of LESSONS) {
    walk(ls, ls.id, new WeakSet(), ls);
    (ls.GG || []).forEach(([w, art]) => add(`${art} ${w}`, ls.id));
    ((ls.PICK && ls.PICK.items) || []).forEach((it) => add(it.say || it.ok, ls.id));
    // Word-order builder (renderWordOrder): each sentence starting with subject, time or place.
    const ORD = [['subj', 'verb', 'time', 'obj', 'place'], ['time', 'verb', 'subj', 'obj', 'place'], ['place', 'verb', 'subj', 'time', 'obj']];
    (ls.WO || []).forEach((w) => ORD.forEach((o) => {
      const parts = o.filter((x) => w[x]).map((x) => w[x]);
      if (parts.length) { parts[0] = parts[0].charAt(0).toUpperCase() + parts[0].slice(1); add(parts.join(' ') + '.', ls.id); }
    }));
  }
  // 3. Shared banks.
  for (const n of names) {
    let v; try { v = ev(n); } catch (e) { continue; }
    if (v && typeof v === 'object' && !lessonSet.has(v) && n !== 'LESSONS') walk(v, 'bank');
  }
  // 4. Generated speech.
  const numWord = ev('numWord'), priceWords = ev('priceWords');
  for (let n = 0; n <= 1000; n++) add(numWord(n), 'gen');
  // The price game (renderPriceGame): 1–39 euros with these cents, or 10–90 cents alone.
  const cents = [0, 10, 20, 30, 40, 49, 50, 60, 70, 80, 90, 95, 99];
  for (let e = 1; e <= 39; e++) for (const c of cents) add(priceWords(e, c), 'gen');
  for (let c = 10; c <= 90; c += 10) add(priceWords(0, c), 'gen');
  try { ev('PAD').forEach((p) => add(p[1], 'gen')); add('zwo', 'gen'); } catch (e) { /* no keypad */ }
  try { ev('NUMS').forEach((p) => add(p[1], 'gen')); } catch (e) { /* no NUMS */ }
  add('Guten Tag!', 'ui'); add('Hallo! Wie geht es Ihnen?', 'ui');
  add('lena Punkt wagner ät firma Punkt de', 'gen'); // phone keypad example (renderPhone)
  return [...out].map(([text, where]) => ({ text, where: [...where].sort() }));
}, { names });

await browser.close();
if (errors.length) console.warn('[harvest] page errors:', errors.slice(0, 5));

const PUBLIC = new Set([...DEMO_LESSON_IDS, 'ui']);
const byKey = new Map();
for (const f of found) {
  const key = audioKey(f.text);
  const prev = byKey.get(key);
  if (prev) f.where.forEach((w) => prev.where.includes(w) || prev.where.push(w));
  else byKey.set(key, { key, where: f.where });
}
const phrases = [...byKey.values()].map((p) => ({ id: audioId(VOICE, p.key), ...p, public: p.where.some((w) => PUBLIC.has(w)) }))
  .sort((a, b) => a.key.localeCompare(b.key, 'de'));
const chars = phrases.reduce((n, p) => n + p.key.length, 0);
if (process.argv.includes('--check')) {
  const missing = phrases.filter((p) => !existsSync(join(root, 'course-audio', 'clips', p.id + '.mp3')));
  missing.slice(0, 20).forEach((p) => console.log(`  no clip: ${p.key.slice(0, 90)}`));
  console.log(`[audio] ${phrases.length} phrases, ${phrases.length - missing.length} with a clip, ${missing.length} without`
    + (missing.length ? ' (they use the browser voice). See docs/AUDIO.md, "Updating the clips".' : '.'));
  process.exit(missing.length ? 1 : 0);
}
mkdirSync(dirname(OUT), { recursive: true });
if (new Set(phrases.map((p) => p.id)).size !== phrases.length) throw new Error('clip id collision: change the hash seed');
writeFileSync(OUT, JSON.stringify({ voice: VOICE, count: phrases.length, phrases }, null, 1) + '\n');
writeFileSync(join(root, 'course-audio', 'public-ids.json'), JSON.stringify(phrases.filter((p) => p.public).map((p) => p.id)) + '\n');
console.log(`[harvest] ${phrases.length} phrases (${phrases.filter((p) => p.public).length} public), ${chars} characters → ${OUT}`);
