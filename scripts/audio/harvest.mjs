// Step 1 of the natural-voice audio: find every German phrase the course can speak, in every level.
//
//   node scripts/audio/harvest.mjs            writes course-audio/phrases.json and public-ids.json
//   node scripts/audio/harvest.mjs --check    writes nothing; lists phrases that have no clip yet
//                                             (exit code 1 if any), e.g. after a course update
//   node scripts/audio/harvest.mjs --report   also writes course-audio/coverage.json: per level, week
//                                             and lesson, how many phrases have a clip (AUDIO_AUDIT.md)
//   --level a1|a2                             only that level (with --check or --report)
//
// Each level's course is opened in headless Chromium and read in several ways (harvest-page.mjs):
// its lesson data and question banks, the rendered page, the course run lesson by lesson with every
// play button pressed, every seeded exam built many times, and the number, price and phone games.
// What it can't know in advance (text the learner types, the AI tutor's corrections) plays with
// the browser voice.
//
// Clips are shared between levels: a phrase that appears in A1 and A2 has one clip. Phrases from the
// A1 sample lessons are public; the rest is served only to approved accounts (api/course-audio.js).
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { openCourse, collectPhrases } from './harvest-page.mjs';
import { COURSES } from '../course-lib.mjs';
import { audioKey, audioId, VOICE, VOICES } from '../../src/lib/audio-key.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(root, 'course-audio', 'phrases.json');
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const CHECK = process.argv.includes('--check'), REPORT = process.argv.includes('--report');
const only = arg('--level');
if (only && !CHECK && !REPORT) throw new Error('--level only works with --check or --report (phrases.json always lists every level)');
const levels = Object.values(COURSES).filter((c) => !only || c.level === only);
// Seeded exams are built this many times to find every price, time and number they can ask about.
const SEEDS = Number(arg('--seeds') || 4000);

const launch = process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {};
const browser = await chromium.launch(launch);
const found = [];
const notes = [];
for (const course of levels) {
  const source = readFileSync(course.source, 'utf8');
  const names = [...new Set([...source.matchAll(/^(?:const|let|var) ([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]))];
  const { page, errors } = await openCourse(browser, root, course.source, course.level);
  const r = await page.evaluate(collectPhrases, { names, seeds: SEEDS, level: course.level });
  await page.close();
  // Tags that aren't lesson ids get the level in front (a1:bank, a2:view-grammar …).
  for (const p of r.phrases) found.push({ ...p, where: p.where.map((w) => (/^A\d-/.test(w) ? w : `${course.level}:${w}`)), level: course.level });
  if (errors.length) notes.push(`[harvest] ${course.label} page errors: ${errors.slice(0, 5).join(' | ')}`);
  if (r.failures.length) notes.push(`[harvest] ${course.label}: ${r.failures.length} steps failed, first: ${r.failures.slice(0, 5).join(' | ')}`);
  r.pieces.forEach((x) => notes.push(`[harvest] ${course.label} ${x.key}: ${x.variants} variants (random), recorded in pieces`));
  console.log(`[harvest] ${course.label}: ${r.phrases.length} phrases`);
}
await browser.close();
notes.forEach((n) => console.warn(n));

// The free sample lessons are public, and so is what the demo shows around them: its tabs
// (the glossary, plan and how-to text ship in the public demo) and the voice-test phrases.
const PUBLIC = new Set([...COURSES.a1.sampleIds, 'a1:ui', 'a1:view-grammar', 'a1:view-plan', 'a1:view-how']);
const byKey = new Map();
for (const f of found) {
  const key = audioKey(f.text);
  const prev = byKey.get(key);
  if (prev) { f.where.forEach((w) => prev.where.includes(w) || prev.where.push(w)); f.how.forEach((h) => prev.how.add(h)); }
  else byKey.set(key, { key, where: [...f.where], how: new Set(f.how) });
}
const phrases = [...byKey.values()].map((p) => ({ id: audioId(VOICE, p.key), key: p.key, where: p.where.sort(), how: [...p.how].sort(), public: p.where.some((w) => PUBLIC.has(w)) }))
  .sort((a, b) => a.key.localeCompare(b.key, 'de'));
const hasClip = (p) => existsSync(join(root, 'course-audio', 'clips', p.id + '.mp3'));

if (REPORT) writeFileSync(join(root, 'course-audio', 'coverage.json'), JSON.stringify(coverage(), null, 1) + '\n');
if (CHECK || REPORT) {
  for (const c of levels) {
    const mine = phrases.filter((p) => p.where.some((w) => w.startsWith(c.label + '-') || w.startsWith(c.level + ':')));
    const missing = mine.filter((p) => !hasClip(p));
    missing.slice(0, 15).forEach((p) => console.log(`  ${c.label} no clip: ${p.key.slice(0, 90)}  [${p.where.slice(0, 3).join(', ')}]`));
    console.log(`[audio] ${c.label}: ${mine.length} phrases, ${mine.length - missing.length} with a clip, ${missing.length} without`
      + (missing.length ? ' (they use the browser voice). See docs/AUDIO.md, "Updating the clips".' : '.'));
    for (const v of VOICES.slice(1)) {
      const n = mine.filter((p) => !existsSync(join(root, 'course-audio', v.dir, audioId(v.voice, p.key) + '.mp3'))).length;
      console.log(`[audio] ${c.label}, voice ${v.name}: ${mine.length - n} with a clip, ${n} without`);
    }
  }
  const missing = phrases.filter((p) => p.where.some((w) => levels.some((c) => w.startsWith(c.label + '-') || w.startsWith(c.level + ':'))) && !hasClip(p));
  process.exit(CHECK && missing.length ? 1 : 0);
}

mkdirSync(dirname(OUT), { recursive: true });
if (new Set(phrases.map((p) => p.id)).size !== phrases.length) throw new Error('clip id collision: change the hash seed');
const chars = phrases.reduce((n, p) => n + p.key.length, 0);
// `id` is the clip id of the default voice; `ids` has the other voices' ids (generate_pocket.py).
const others = VOICES.slice(1);
const withIds = (p) => (others.length ? { ...p, ids: Object.fromEntries(others.map((v) => [v.key, audioId(v.voice, p.key)])) } : p);
writeFileSync(OUT, JSON.stringify({ voice: VOICE, voices: VOICES.map((v) => v.voice), count: phrases.length, phrases: phrases.map(({ how, ...p }) => withIds(p)) }, null, 1) + '\n');
for (const v of VOICES) {
  const ids = phrases.filter((p) => p.public).map((p) => audioId(v.voice, p.key));
  if (new Set(phrases.map((p) => audioId(v.voice, p.key))).size !== phrases.length) throw new Error(`clip id collision for ${v.key}: change the hash seed`);
  writeFileSync(join(root, 'course-audio', v.publicIds), JSON.stringify(ids) + '\n');
}
console.log(`[harvest] ${phrases.length} phrases (${phrases.filter((p) => p.public).length} public), ${chars} characters → ${OUT}`);

/** Per level, week and lesson: phrases and how many have a clip; plus everything still without one. */
function coverage() {
  const rows = new Map(); // where -> { total, clip }
  for (const p of phrases) {
    const ok = hasClip(p);
    for (const w of p.where) {
      const r = rows.get(w) || { total: 0, clip: 0 };
      r.total++; if (ok) r.clip++;
      rows.set(w, r);
    }
  }
  const weekOf = (w) => { const m = /^(A\d)-W(\d+)-/.exec(w); return m ? `${m[1]} Week ${m[2]}` : w.replace(/:.*/, '').toUpperCase() + ' other'; };
  const weeks = {};
  for (const [w, r] of rows) {
    const k = weekOf(w);
    (weeks[k] = weeks[k] || { lessons: {} }).lessons[w] = r;
  }
  return {
    voice: VOICE,
    phrases: phrases.length,
    withClip: phrases.filter(hasClip).length,
    weeks,
    missing: phrases.filter((p) => !hasClip(p)).map((p) => ({ key: p.key, where: p.where, how: p.how })),
  };
}
