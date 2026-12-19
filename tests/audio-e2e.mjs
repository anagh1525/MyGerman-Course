// Natural-voice coverage, end to end, against the Firebase emulators (never your real project).
// Checks what a learner actually hears, lesson by lesson:
//   - Week 1, Lesson 2 of A1 as a guest (a free sample lesson) and of A2 as an approved account:
//     every play button resolves to a recorded clip that the API serves, and pressing buttons
//     plays clips, never the browser's own speech;
//   - an A2 two-voice dialogue plays its turns as clips;
//   - a random phone number (A1 Week 2 exam) is played from the clips of its pieces;
//   - a phrase without a clip (text the learner typed) still falls back to the browser voice;
//   - with a second (female) voice: the menu offers both, the chosen voice's clips play, a phrase the
//     female voice has no clip for plays the male clip, and dialogues alternate the two voices.
//
//   npm run emulators                                                      (terminal 1, needs Java)
//   VITE_USE_EMULATORS=true npm run build && npm run preview -- --port 4173   (terminal 2)
//   npm run test:audio                                                     (terminal 3)
import { chromium } from 'playwright';
import { audioKey, audioId, VOICE, VOICES } from '../src/lib/audio-key.js';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const BASE = process.env.BASE || 'http://localhost:4173';
const FS = 'http://127.0.0.1:8080/v1/projects/demo-deutschkurs/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const RUN = Date.now().toString(36);
const fails = [];
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fails.push(msg); };
const hasClip = (t) => existsSync(join('course-audio', 'clips', audioId(VOICE, t) + '.mp3'));
const pieces = (t) => String(t).split(/,\s+|\s*…\s*/).map((p) => audioKey(p).replace(/[.!?]+$/, '').trim()).filter(Boolean);

async function adminSet(path, fields) {
  const toVal = (v) => (typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) });
  const mask = Object.keys(fields).map((k) => 'updateMask.fieldPaths=' + k).join('&');
  const r = await fetch(`${FS}/${path}?${mask}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, toVal(v)])) }) });
  if (!r.ok) throw new Error('adminSet ' + r.status + ' ' + await r.text());
}
async function signUp(email, password) {
  const r = await fetch(`${AUTH}/accounts:signUp?key=demo-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  return r.json();
}
const ready = (pg) => pg.waitForFunction(() => window.__dk && !document.documentElement.classList.contains('dk-pending'), null, { timeout: 30000 });

// Records every utterance the browser's own speech engine is asked to say.
const SPY = () => {
  window.__browserSpeech = [];
  if (window.speechSynthesis) {
    const real = speechSynthesis.speak.bind(speechSynthesis);
    speechSynthesis.speak = (u) => { window.__browserSpeech.push(u.text); try { real(u); } catch (e) { /* headless */ } };
  }
};

/** Every phrase a lesson's play buttons say (all parts), with the dialogue turns split like the course does. */
const lessonPhrases = (pg, id) => pg.evaluate((id) => {
  const dk = window.__dk, ls = dk.byId(id);
  dk.showView('lesson'); dk.openLesson(ls, false);
  const root = document.querySelector(`.lesson[data-lesson="${id}"]`);
  const out = new Set();
  root.querySelectorAll('[data-say]').forEach((el) => {
    const t = el.getAttribute('data-say');
    if (el.hasAttribute('data-dialog')) t.split(/\s+–\s+/).forEach((p) => out.add(p)); else out.add(t);
  });
  return [...out];
}, id);

/** Asks the API for each phrase's clip (or its pieces' clips): returns the phrases it can't serve. */
async function unserved(texts, token) {
  const bad = [];
  for (const t of texts) {
    const ids = hasClip(t) ? [audioId(VOICE, audioKey(t))] : pieces(t).map((p) => audioId(VOICE, p));
    for (const id of ids) {
      const r = await fetch(`${BASE}/api/course-audio?id=${id}`, { method: 'HEAD', headers: token ? { Authorization: 'Bearer ' + token } : {} });
      if (r.status !== 200) { bad.push(`${t} (${r.status})`); break; }
    }
  }
  return bad;
}

/** Presses play buttons one after another and waits for each to finish; returns what the browser voice said. */
const pressAll = (pg, selector, max) => pg.evaluate(async ({ selector, max }) => {
  const els = [...document.querySelectorAll(selector)].slice(0, max);
  for (const el of els) {
    el.click();
    await new Promise((r) => setTimeout(r, 150));
    const t0 = Date.now();
    while (document.querySelector('.playing') && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 100));
  }
  return { pressed: els.length, browser: window.__browserSpeech.slice() };
}, { selector, max });

(async () => {
  const b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(SPY);
  const clipCalls = [];
  const clipUrls = [];
  ctx.on('response', (r) => { if (r.url().includes('/api/course-audio')) { clipCalls.push(r.status()); clipUrls.push({ url: r.url(), status: r.status() }); } });

  // ---------- A1 Week 1 Lesson 2 as a guest (sample lesson) ----------
  const p = await ctx.newPage();
  await p.goto(BASE + '/a1'); await ready(p);
  ok(await p.evaluate(() => document.documentElement.dataset.dkAccess) === 'guest', 'guest gets the A1 demo');
  const a1 = await lessonPhrases(p, 'A1-W1-L2');
  const a1Missing = a1.filter((t) => !hasClip(t) && !pieces(t).every(hasClip));
  ok(a1.length > 30 && a1Missing.length === 0, `A1-W1-L2: all ${a1.length} play buttons have a clip` + (a1Missing.length ? ` (missing: ${a1Missing.slice(0, 5).join(' | ')})` : ''));
  const a1Bad = await unserved(a1, null);
  ok(a1Bad.length === 0, 'A1-W1-L2: the API serves every clip to a guest' + (a1Bad.length ? ` (refused: ${a1Bad.slice(0, 5).join(' | ')})` : ''));
  const before = clipCalls.length;
  const r1 = await pressAll(p, '.lesson[data-lesson="A1-W1-L2"] .sheet:not([hidden]) .spk, .lesson[data-lesson="A1-W1-L2"] .sheet:not([hidden]) .listen-btn', 12);
  ok(r1.pressed > 0 && r1.browser.length === 0, `A1-W1-L2: ${r1.pressed} play buttons played clips, no browser speech` + (r1.browser.length ? ` (browser said: ${r1.browser.slice(0, 3).join(' | ')})` : ''));
  ok(clipCalls.slice(before).every((s) => s === 200), 'A1-W1-L2: every clip request answered 200');
  // The vocabulary part, every word.
  await p.evaluate(() => window.__dk.showPart(window.__dk.byId('A1-W1-L2'), 3, false));
  const r1v = await pressAll(p, '.lesson[data-lesson="A1-W1-L2"] .sheet[data-part="3"] .spk:not(.slow)', 40);
  ok(r1v.browser.length === 0, `A1-W1-L2 words and sounds: ${r1v.pressed} buttons, no browser speech`);

  // A random phone number is played from its pieces' clips.
  const phone = 'Meine Nummer ist null, eins, fünf, eins, vier, sieben, eins, eins, null, acht.';
  ok(!hasClip(phone) && pieces(phone).every(hasClip), 'random phone number: no clip of its own, but every piece has one');
  // Text without any clip (something a learner typed) still falls back to the browser voice.
  const fb = await p.evaluate(async () => {
    window.__browserSpeech.length = 0;
    const T = window.__dk.TTS;
    if (!T) return null;
    await T.speak('Xylofonquatsch zweihundertdreiunddreißigmal gesagt');
    return window.__browserSpeech.slice();
  });
  ok(fb && fb.length === 1, 'text without a clip falls back to the browser voice');

  // ---------- The female voice (when VOICES has a second one) ----------
  const female = VOICES.find((v) => v.kind === 'female');
  if (female) {
    const menu = await p.evaluate(() => [...document.querySelectorAll('.voice-select option')].map((o) => o.value + ' ' + o.textContent));
    ok(menu.some((o) => o.startsWith('dk:natural:' + VOICES[0].key) && o.includes('(male)')) && menu.some((o) => o.startsWith('dk:natural:' + female.key) && o.includes('(female)')),
      `voice menu offers ${VOICES[0].name} (male) and ${female.name} (female)`);
    await p.evaluate((k) => localStorage.setItem('deutschkurs.voice.v1', 'natural:' + k), female.key);
    await p.reload(); await ready(p);
    ok(await p.evaluate(() => document.querySelector('.voice-select') && document.querySelector('.voice-select').value) === 'dk:natural:' + female.key, `${female.name} stays chosen after a reload`);
    const made = new Set(existsSync(join('course-audio', female.dir)) ? readdirSync(join('course-audio', female.dir)).map((f) => f.replace(/\.mp3$/, '')) : []);
    const words = await lessonPhrases(p, 'A1-W1-L2');
    const withFemale = words.filter((t) => made.has(audioId(female.voice, t))).length;
    const n0 = clipUrls.length;
    await p.evaluate(() => window.__dk.showPart(window.__dk.byId('A1-W1-L2'), 3, false));
    const rf = await pressAll(p, '.lesson[data-lesson="A1-W1-L2"] .sheet[data-part="3"] .spk:not(.slow)', 40);
    const calls = clipUrls.slice(n0);
    const femaleOk = calls.filter((c) => c.url.includes(female.api + '?') && c.status === 200).length;
    const maleOk = calls.filter((c) => c.url.includes(VOICES[0].api + '?') && c.status === 200).length;
    ok(rf.browser.length === 0, `${female.name}: ${rf.pressed} buttons, no browser speech`);
    ok(withFemale === 0 || femaleOk > 0, `${female.name}: ${femaleOk} ${female.name} clips played (${withFemale} of ${words.length} phrases have one)`);
    ok(withFemale === words.length || maleOk > 0, `phrases without a ${female.name} clip played ${maleOk} ${VOICES[0].name} clips instead of the browser voice`);
    await p.evaluate(() => localStorage.removeItem('deutschkurs.voice.v1'));
  }

  // ---------- A2 Week 1 Lesson 2 as an approved account ----------
  const email = `audio-${RUN}@example.com`, pw = 'secret-pass-123';
  const acc = await signUp(email, pw);
  await adminSet(`users/${acc.localId}`, { approved: true });
  const p2 = await ctx.newPage();
  await p2.goto(BASE + '/'); await p2.waitForSelector('#authBox:not([hidden])');
  await p2.fill('#email', email); await p2.fill('#password', pw); await p2.click('#submitBtn');
  await p2.waitForURL(/dashboard/, { timeout: 20000 });
  await p2.goto(BASE + '/a2'); await ready(p2);
  ok(await p2.evaluate(() => document.documentElement.dataset.dkAccess) === 'full', 'approved account gets the full A2 course');
  const a2 = await lessonPhrases(p2, 'A2-W1-L2');
  const a2Missing = a2.filter((t) => !hasClip(t) && !pieces(t).every(hasClip));
  ok(a2.length > 30 && a2Missing.length === 0, `A2-W1-L2: all ${a2.length} play buttons have a clip` + (a2Missing.length ? ` (missing: ${a2Missing.slice(0, 5).join(' | ')})` : ''));
  const a2Bad = await unserved(a2, acc.idToken);
  ok(a2Bad.length === 0, 'A2-W1-L2: the API serves every clip to an approved account' + (a2Bad.length ? ` (refused: ${a2Bad.slice(0, 5).join(' | ')})` : ''));
  ok((await unserved(a2.slice(0, 3), null)).length === 3, 'A2 clips are refused without an account');
  await p2.evaluate(() => { window.__browserSpeech.length = 0; window.__dk.showPart(window.__dk.byId('A2-W1-L2'), 3, false); });
  const r2 = await pressAll(p2, '.lesson[data-lesson="A2-W1-L2"] .sheet[data-part="3"] .spk:not(.slow)', 15);
  ok(r2.pressed > 0 && r2.browser.length === 0, `A2-W1-L2: ${r2.pressed} play buttons played clips, no browser speech` + (r2.browser.length ? ` (browser said: ${r2.browser.slice(0, 3).join(' | ')})` : ''));
  // A two-voice dialogue (a revision's long listening) plays as clips, turn by turn.
  const dlg = await p2.evaluate(() => {
    const dk = window.__dk;
    for (const ls of dk.LESSONS) {
      dk.openLesson(ls, false);
      const el = document.querySelector(`.lesson[data-lesson="${ls.id}"] [data-dialog][data-say]`);
      if (el) { const sheet = el.closest('.sheet'); if (sheet) dk.showPart(ls, +sheet.dataset.part, false); el.setAttribute('data-test-dialog', ''); return { id: ls.id, text: el.getAttribute('data-say') }; }
    }
    return null;
  });
  ok(!!dlg, 'found a two-voice dialogue in A2' + (dlg ? ` (${dlg.id})` : ''));
  if (dlg) {
    const turns = dlg.text.split(/\s+–\s+/);
    ok(turns.length > 1 && turns.every(hasClip), `A2 two-voice dialogue: all ${turns.length} turns have a clip`);
    const n0 = clipCalls.length;
    await p2.evaluate(() => { window.__browserSpeech.length = 0; });
    const r3 = await pressAll(p2, '[data-test-dialog]', 1);
    const calls = clipCalls.slice(n0);
    const played = calls.filter((s) => s === 200).length;
    // A 404 is the second voice having no clip of a turn yet: that turn plays the first voice's clip.
    ok(r3.browser.length === 0 && played >= Math.min(turns.length, 3) && calls.every((s) => s === 200 || s === 404), `A2 two-voice dialogue played ${played} clips, no browser speech`);
    if (VOICES.length > 1) ok(clipUrls.slice(n0).some((c) => c.url.includes(VOICES[1].api + '?')), `A2 dialogue asks ${VOICES[1].name} for every second turn`);
  }

  // A random phone number plays from its pieces' clips (approved account: the exam clips are locked).
  const n1 = clipCalls.length;
  const ph = await p2.evaluate(async (t) => { window.__browserSpeech.length = 0; const r = await window.__dk.TTS.speak(t); return { r, browser: window.__browserSpeech.slice() }; }, phone);
  const phCalls = clipCalls.slice(n1);
  const phOk = phCalls.filter((s) => s === 200).length;
  ok(ph.r === true && ph.browser.length === 0 && phOk >= 5 && phCalls.every((s) => s === 200 || s === 404), `random phone number played from ${phOk} piece clips, no browser speech`);

  await b.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nAll audio checks passed.');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
