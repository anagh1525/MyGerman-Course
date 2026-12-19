// Shared by the build (scripts/build-course.mjs) and the course API (api/course-app.js).
//
// Turns the untouched course export in course-source/deutschkurs.html into:
//   - the page around the course (header, styles, views), with the website's additions;
//   - the full course script, with one helper hook and a few label changes;
//   - the static lesson sections of the page, split into the public sample lessons and the rest.
// Nothing here is published by itself: the build publishes only the demo parts, and the API serves
// the full parts to approved accounts.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const COURSE_SOURCE_URL = new URL('../course-source/deutschkurs.html', import.meta.url);

/** Public sample lessons. They must be the first lessons of the course, in order. */
export const DEMO_LESSON_IDS = ['A1-W1-L1', 'A1-W1-L2', 'A1-W1-L3'];

/**
 * The course levels. Each is its own untouched export in course-source/ with its own page and
 * address. A1 has the public demo; A2 is for approved accounts only (no sample lessons).
 * A2 saves under its own local key and in its own Firestore documents (see src/firebase/progress.js),
 * so the two levels never overwrite each other's progress.
 */
export const COURSES = {
  a1: { level: 'a1', label: 'A1', name: 'Beginner', source: COURSE_SOURCE_URL, base: '/a1', page: 'a1.html', sampleIds: DEMO_LESSON_IDS },
  a2: { level: 'a2', label: 'A2', name: 'Elementary', source: new URL('../course-source/deutschkurs-a2.html', import.meta.url), base: '/a2', page: 'a2.html', sampleIds: [] },
};
export const courseOf = (level) => (Object.hasOwn(COURSES, level) ? COURSES[level] : COURSES.a1);

export const sha = (s, n = 10) => createHash('sha256').update(s).digest('hex').slice(0, n);

class MarkerError extends Error {}

function replaceOnce(haystack, marker, replacement, label, { last = false } = {}) {
  const i = last ? haystack.lastIndexOf(marker) : haystack.indexOf(marker);
  if (i < 0) {
    throw new MarkerError(`[course] Could not find the ${label} marker in course-source/deutschkurs.html.\n`
      + `  Expected to find: ${JSON.stringify(marker.slice(0, 80))}\n`
      + '  The course export may have changed shape. See docs/ARCHITECTURE.md, "Updating the course".');
  }
  return haystack.slice(0, i) + replacement + haystack.slice(i + marker.length);
}

// Head: bridge stub (must run before the course script), icon, module entry.
const headInject = (course) => `<head>
<!-- deutschkurs-web: injected by scripts/build-course.mjs -->
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta name="theme-color" content="#2340B8">
<style>
html.dk-pending body{visibility:hidden}
/* Loading screen: shown while the course, your access and your progress load (the rest of the
   page stays hidden until the course can respond to clicks). */
.dk-loading{display:none}
html.dk-pending .dk-loading{visibility:visible;display:flex;position:fixed;inset:0;z-index:100;flex-direction:column;align-items:center;justify-content:center;gap:14px;font:600 16px/1.4 var(--body,system-ui,sans-serif);color:var(--ink,#172033);text-align:center;padding:24px}
.dk-loading .spin{width:34px;height:34px;border-radius:50%;border:3px solid var(--line,#DCE2EE);border-top-color:var(--blue,#2340B8);animation:dkspin .8s linear infinite}
.dk-loading .slow{font-weight:400;font-size:14px;color:var(--muted,#566079);max-width:420px}
.dk-loading .slow a{color:var(--blue-ink,#1C3396);font-weight:600}
@keyframes dkspin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.dk-loading .spin{animation-duration:2.4s}}
.dk-acct{background:var(--blue-soft,#E8EDFC);border-bottom:1px solid var(--line,#DCE2EE);font:600 13.5px/1.2 var(--body,system-ui,sans-serif);color:var(--ink,#172033)}
.dk-acct .in{max-width:1180px;margin:0 auto;display:flex;align-items:center;gap:6px 14px;flex-wrap:wrap;padding-block:7px}
.dk-acct a,.dk-acct button{color:var(--blue-ink,#1C3396);text-decoration:none;background:none;border:0;font:inherit;cursor:pointer;padding:4px 2px}
.dk-acct a:hover,.dk-acct button:hover{text-decoration:underline}
.dk-acct .dk-levels{display:inline-flex;gap:4px}
.dk-acct .dk-levels a[aria-current="page"]{text-decoration:underline}
.dk-acct .who{margin-left:auto;color:var(--muted,#566079);font-weight:400;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:46vw}
.dk-acct .sync{color:var(--muted,#566079);font-weight:400}
.dk-banner{background:var(--amber-soft,#FFF1D6);color:var(--ink,#172033);border-bottom:1px solid var(--line,#DCE2EE);font:400 14px/1.4 var(--body,system-ui,sans-serif)}
.dk-banner .in{max-width:1180px;margin:0 auto;padding-block:9px}
.dk-banner a{color:var(--blue-ink,#1C3396);font-weight:600}
/* Older browsers (Safari before 16.2, Chrome before 111, Firefox before 113) drop the course's
   color-mix() borders and fills entirely. Give them the nearest theme colour instead. */
@supports not (color:color-mix(in srgb,red 50%,blue)){
.fb.good,.fb.mid,.fb.bad,.msg.me{border-color:var(--line,#DCE2EE)}
.tile{border:1.5px solid var(--line,#DCE2EE)}
.done-card{border:1px solid var(--line,#DCE2EE)}
.sc .meter.g1{background:var(--green,#16784C);opacity:.6}
}
</style>
<script>
/* Bridge stub: the course asks window.claude.use('db'|'user'|'sample') for storage.
   We answer once Firebase has resolved who is signed in (see src/pages/course-bridge.js),
   which also decides whether this visit gets the full course or the demo. */
(function () {
  var root = document.documentElement, resolve;
  root.classList.add('dk-pending');
  var ready = new Promise(function (r) { resolve = r; });
  window.__dkResolveBridge = resolve;
  window.claude = { use: function (name) { return ready.then(function (b) { return b.use(name); }); } };
  // Slow connection: say so on the loading screen, and show the page anyway after 30 s.
  setTimeout(function () { var s = document.getElementById('dkLoadingSlow'); if (s) s.hidden = false; }, 10000);
  setTimeout(function () { root.classList.remove('dk-pending'); }, 30000);
})();
/* Course level: a1 (/a1) or a2 (/a2). The bridge picks the course, its saves and its address by it. */
window.__dkLevel = '${course.level}';
window.__dkBase = '${course.base}';
/* Clean addresses: /a1 is the lesson; /a1/plan, /a1/grammar, /a1/progress and /a1/how are the
   other tabs (same for /a2). Old links (/course, /course/plan, /course.html#progress) are redirected. */
window.__dkViews = ['lesson', 'plan', 'grammar', 'progress', 'how'];
window.__dkInitialView = function () {
  var p = location.pathname.split('/'), h = (location.hash || '').slice(1);
  if ('/' + p[1] === window.__dkBase && window.__dkViews.indexOf(p[2]) > 0) return p[2];
  return window.__dkViews.indexOf(h) >= 0 ? h : 'lesson';
};
window.__dkViewUrl = function (v) {
  return window.__dkBase + (v && v !== 'lesson' ? '/' + v : '') + location.search;
};
</script>
<script type="module" src="/src/pages/course-bridge.js"></script>`;

/**
 * The A1 / A2 switch in the account bar: a visible "Course level" label and each level's name, so
 * it reads as "which course am I in" rather than two bare codes. The current level is marked.
 */
const levelSwitch = (course) => `<span class="dk-levels" role="group" aria-labelledby="dkLevelsLab"><span class="dk-levels-lab" id="dkLevelsLab">Course level</span>${Object.values(COURSES).map((c) => (c.level === course.level
  ? `<a href="${c.base}" aria-current="page" title="You are in ${c.label} ${c.name}">${c.label}<span class="nm"> ${c.name}</span></a>`
  : `<a href="${c.base}" title="Switch to ${c.label} ${c.name}">${c.label}<span class="nm"> ${c.name}</span></a>`)).join('')}</span>`;

const bar = (course) => `<div class="dk-loading" id="dkLoading" role="status" aria-live="polite"><div class="spin" aria-hidden="true"></div><div id="dkLoadingText">Loading your course…</div><div class="slow" id="dkLoadingSlow" hidden>This is taking longer than usual (slow connection?). It will open by itself, or you can <a href="">reload</a>.</div></div>
<div class="dk-acct" id="dkAcct"><div class="in gut"><a href="/dashboard" id="dkHome">&larr; My dashboard</a><a href="/overview">Course overview</a>${levelSwitch(course)}<span class="sync" id="dkSync"></span><span class="who" id="dkWho"></span><button type="button" id="dkSignOut">Sign out</button></div></div>
<div class="dk-banner" id="dkBanner" hidden><div class="in gut" id="dkBannerText"></div></div>
<header class="band">`;

const BOOT = 'Store.connect();\nAI.init();\n})();';

// Speed and addresses. Required: the course still works without them, but loads slower and keeps
// the old #hash addresses, so the build stops if one can't be applied.
//   - Lessons are drawn when they are opened, not all 125 at start-up and after every sync (that
//     took 0.4 s on a fast computer and 2–3 s on a slow one, and the page ignored clicks meanwhile).
//     Each lesson's prepare() still runs for all lessons, because the mistake statistics read it.
//   - Tabs live at /a1/plan etc. instead of #plan (see __dkViewUrl in HEAD_INJECT).
const SCRIPT_PATCHES = [
  ['function renderLesson(ls){\n  if (ls.prepare) { ls.prepare();',
    'function renderLesson(ls){\n  if (ls.root && ls.root.hidden) { if (ls.prepare) ls.prepare(); ls.__dkStale = true; return; }\n  ls.__dkStale = false;\n  if (ls.prepare) { ls.prepare();',
    'lesson renderer'],
  ["  $$('.lesson').forEach(s => s.hidden = s.dataset.lesson !== ls.id);\n",
    "  $$('.lesson').forEach(s => s.hidden = s.dataset.lesson !== ls.id);\n  if (ls.__dkStale) renderLesson(ls);\n",
    'lesson opener'],
  ["  try { history.replaceState(null, '', '#' + v); } catch (e) {}",
    "  try { history.replaceState(null, '', window.__dkViewUrl ? window.__dkViewUrl(v) : '#' + v); } catch (e) {}",
    'tab address'],
  ["\nshowView((location.hash || '#lesson').slice(1));\n",
    "\nshowView(window.__dkInitialView ? window.__dkInitialView() : (location.hash || '#lesson').slice(1));\n",
    'first tab'],
];
const HOOK = `window.__dk = { LESSONS, PARTS, S, byId, wkOf, LBL, officialOf, unlocked, startedL, pickLesson, openLesson, showPart, showView, summaryText, TTS,
  getState: () => state, setState: (s) => { state = migrate(s); Store.saveLocal(); renderAll(); } };
${BOOT}`;

// On the website the free answers are checked by Gemini (src/firebase/ai-tutor.js), not by
// Claude, so the few labels that name the checker say "AI tutor" instead. Cosmetic: if a later
// export words them differently, the build only warns.
// The "How it works" tab, rewritten for learners on the website. The original explains how the
// course runs inside Claude (device voices, Claude checking answers, "tell me in chat"), which
// isn't true here. Cosmetic: if a later export changes the tab, the build only warns.
const HOW_START = '<section class="view" id="view-how" hidden>';
const HOW_TAB = `${HOW_START}
  <p class="eyebrow">How it works</p>
  <h1>How the course works</h1>
  <p class="lede" style="max-width:720px">One short lesson a day. Each lesson takes about 30 minutes and opens after you finish the one before it.</p>
  <div class="cols2" style="margin-top:18px">
    <div class="card"><h3>Your daily lesson</h3>
      <ul class="tidy">
        <li><b>Warm-up:</b> a quick look back at earlier words and your homework</li>
        <li><b>New topic:</b> one new idea, explained in simple English</li>
        <li><b>Words and sounds:</b> new words with audio and flashcards</li>
        <li><b>Grammar Lab:</b> one grammar point with short exercises</li>
        <li><b>Role-play:</b> a real situation, like a café or an office</li>
        <li><b>Mini-test:</b> 10 questions, scored out of 100</li>
        <li><b>Homework:</b> a few sentences to write later that day</li>
      </ul></div>
    <div class="card"><h3>Your week</h3>
      <ul class="tidy">
        <li><b>Days 1–5:</b> a new lesson each day</li>
        <li><b>Day 6:</b> a revision of the week, with every mistake you made that week (and in last week’s exam) to fix</li>
        <li><b>Day 7:</b> a short exam on the week, scored out of 100</li>
      </ul>
      <p>Missed a day? No problem. Just carry on where you stopped.</p></div>
    <div class="card"><h3>Listen and speak</h3>
      <p>Tap any speaker button to hear the German. Use <b>¾×</b> or <b>½×</b> at the top to slow it down.</p>
      <p>Best habit: listen, say it out loud twice, then type it.</p>
      <p>In the weekly revision, <b>Say it out loud</b> lets your browser listen and check your corrected sentence (Chrome, Edge and Safari; allow the microphone when asked).</p></div>
    <div class="card"><h3>Your answers</h3>
      <p>Most answers are checked straight away. Written answers are checked by an AI tutor.</p>
      <p>Every mistake is saved, including homework. Each week’s revision shows them all again with why they were wrong, and you fix each one by typing or saying it. <b>Explain more</b> gives a simpler explanation with extra examples.</p></div>
    <div class="card"><h3>Typing German letters</h3>
      <p>Can’t type ä, ö, ü or ß? Type <b>ae</b>, <b>oe</b>, <b>ue</b> and <b>ss</b> instead. They are always accepted.</p>
      <p class="small muted">On a phone or Mac, press and hold a, o or u to pick ä, ö or ü.</p></div>
    <div class="card"><h3>Your progress</h3>
      <p>Everything saves to your account by itself, so you can continue on your phone, tablet or laptop.</p>
      <p>See your scores and streak in <b>Progress</b>, or on <a href="/dashboard">your dashboard</a>.</p></div>
  </div>
</section>`;

/** Swaps in the website's "How it works" tab. */
function replaceHowTab(html, warnings) {
  const i = html.indexOf(HOW_START), j = i < 0 ? -1 : html.indexOf('</section>', i);
  if (i < 0 || j < 0) { warnings.push('"How it works" tab not found: the original text is shown'); return html; }
  return html.slice(0, i) + HOW_TAB + html.slice(j + '</section>'.length);
}

const LABELS = [
  [", because Claude checks the writing and speaking answers'", ", because the AI tutor checks the writing and speaking answers'"],
  ["toast('Claude is busy right now, so the built-in check was used.')", "toast('The AI tutor is busy or has reached today\\'s limit, so the built-in check was used.')"],
  ["'Your free answers are checked by Claude. It asks your permission the first time.'", "'Your free answers are checked by the AI tutor (Google Gemini).'"],
  ['checked by ${esc(r.by || \'built-in check\')}', 'checked by ${esc(r.by === \'Claude\' ? \'AI tutor\' : (r.by || \'built-in check\'))}'],
  ["'Claude is checking…'", "'The AI tutor is checking…'", 2],
  ["f.by === 'Claude' ? 'checked by Claude' : ", "f.by === 'Claude' ? 'checked by AI tutor' : "],
  // Past the last published lesson, the original asks the learner to "tell me in chat", meaning
  // the Claude chat that writes new weeks. Learners on the website have no such chat, so these
  // say the next part isn't on the website yet. New content is added to the website as usual.
  ['Tell me in chat <b>"Start A2"</b> and I’ll build A2 Week 1 around your final-exam result and your mistake log.',
    'A2 isn’t on the website yet. Your final-exam result and your mistake log stay saved in your account for it.'],
  ['(ask me in chat: "Start Week ${wkOf(l) + 1}")', '(not on the website yet)'],
  ["'A2 (ask me in chat: \"Start A2\")'", "'A2 (not on the website yet)'"],
  ['title="Ask in chat when you finish the last lesson">${ASK(last).label} · ask me in chat</button>',
    'title="Not on the website yet">${ASK(last).label} · coming later</button>'],
  ["Tell me in chat <b>\"${ASK(ls).cmd}\"</b> and I'll add it here, built around your scores and mistakes.",
    "It isn't on the website yet. Your scores and mistakes stay saved for it."],
  ['`${ASK(cur).label}: ask me in chat "${ASK(cur).cmd}".`', '`${ASK(cur).label} (not on the website yet).`'],
];

// Natural voice (src/lib/course-audio.js): the course's one speech function first asks
// window.__dkAudio for a pre-recorded clip of the phrase. With no clip, no natural voice chosen or
// any loading error, the course's own browser speech runs exactly as before (the fallback).
// The first two hooks are required; the rest only add the voice menu entry and lesson prefetch.
const AUDIO_HOOKS = [
  ['  speak(text, opt){\n    opt = opt || {};\n',
    '  speak(text, opt){\n    opt = opt || {};\n    if (window.__dkAudio) { const r = window.__dkAudio.speak(this, text, opt); if (r) return r; }\n', 'speech function', true],
  ['  stop(){ this.seq++; try { speechSynthesis.cancel(); } catch (e) {} this.mark(null); },',
    '  stop(){ this.seq++; if (window.__dkAudio) window.__dkAudio.stop(); try { speechSynthesis.cancel(); } catch (e) {} this.mark(null); },', 'speech stop', true],
  ['function voiceUI(){\n',
    'function voiceUI(){\n  if (window.__dkAudio && window.__dkAudio.voiceUI(TTS, esc)) return;\n', 'voice menu', false],
  ["  if (t.classList && t.classList.contains('voice-select')) {\n",
    "  if (t.classList && t.classList.contains('voice-select')) {\n    if (window.__dkAudio && window.__dkAudio.chooseVoice(t.value)) { voiceUI(); TTS.speak('Hallo! Wie geht es Ihnen?'); return; }\n", 'voice choice', false],
  ['function openLesson(ls, user){\n',
    'function openLesson(ls, user){\n  if (window.__dkAudio) window.__dkAudio.prefetchLesson(ls.id);\n', 'lesson prefetch', false],
];

/** Adds the natural-voice hooks to the course HTML. Used by splitCourse and by the audio scripts. */
export function applyAudioHooks(html, warnings = []) {
  for (const [from, to, label, required] of AUDIO_HOOKS) {
    const n = html.split(from).length - 1;
    if (n === 1) { html = html.replace(from, () => to); continue; }
    if (required) {
      throw new MarkerError(`[course] Could not find the ${label} (found ${n}×) in course-source/deutschkurs.html.\n`
        + '  The natural-voice hook needs it. See docs/AUDIO.md, "Updating the course".');
    }
    warnings.push(`natural voice: ${label} hook not added (found ${n}×); the course still works with fewer options`);
  }
  return html;
}

/**
 * Course plan: the level cards (A1, A2, B1 …) look like buttons, so the levels that are on the
 * website become links to their own course plan (/a1/plan, /a2/plan). The current level stays
 * a plain card marked "you are here"; levels that aren't on the website yet stay plain cards.
 */
const LVL_CARD = /<div class="lvl( here)?"><b>(A1|A2|B1|B2|C1)<\/b><span>([^<]*)<\/span><\/div>/g;
function linkLevelCards(page, course, warnings) {
  const i = page.indexOf('<section class="view" id="view-plan"'), j = i < 0 ? -1 : page.indexOf('</section>', i);
  if (i < 0 || j < 0) { warnings.push('course plan not found: its level cards stay plain'); return page; }
  let n = 0;
  const plan = page.slice(i, j).replace(LVL_CARD, (m, here, code, text) => {
    const c = Object.values(COURSES).find((x) => x.label === code);
    if (!c) return m;
    n++;
    if (c.level === course.level) return `<div class="lvl here" aria-current="page"><b>${code}</b><span>${text}</span></div>`;
    // The course text can't know the learner's progress (the A2 plan called A1 "done" for everyone),
    // so other levels' cards show no status.
    text = text.replace(/\s*·\s*done\b/i, '');
    return `<a class="lvl dk-lvl-link" href="${c.base}/plan"><b>${code}</b><span>${text}</span><span class="dk-lvl-go">See the ${code} plan &rarr;</span></a>`;
  });
  if (!n) warnings.push('course plan level cards not found: they stay plain');
  return page.slice(0, i) + plan + page.slice(j);
}

const LESSON_OPEN =/<section class="lesson" data-lesson="([^"]+)" hidden>/g;
const VIEW_LESSON_END = '\n</section>\n\n<!-- ============================== PLAN';

/**
 * Splits the course export into its parts. Returns
 *   page        the HTML page without the course script (a SCRIPT_SLOT comment marks where it was)
 *               and without the static lesson sections that aren't samples;
 *   script      the full course script, with the helper hook and labels;
 *   lockedHtml  the static lesson sections that aren't samples (they go back in for full access);
 *   warnings    label changes that didn't apply.
 */
export function splitCourse(html, sampleIds = DEMO_LESSON_IDS, level = 'a1') {
  const warnings = [];
  const course = courseOf(level);
  html = replaceOnce(html, '<head>', headInject(course), '<head>');
  // The course export has a bare <html>. Mark the page as English (like the other site pages) so
  // screen readers use an English voice and browsers don't guess the language from the German examples.
  html = html.replace(/<html(?![^>]*\blang=)/i, '<html lang="en"');
  // Same tab title pattern as the other site pages ("Deutschkurs · Sign in"), whatever the export calls itself.
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>Deutschkurs · ${course.label}</title>`);
  html = replaceOnce(html, '<header class="band">', bar(course), 'course header');
  html = replaceOnce(html, BOOT, HOOK, 'course boot', { last: true });
  html = applyAudioHooks(html, warnings);
  for (const [from, to, label] of SCRIPT_PATCHES) {
    const n = html.split(from).length - 1;
    if (n !== 1) {
      throw new MarkerError(`[course] Could not find the ${label} (found ${n}×) in course-source/deutschkurs.html.\n`
        + '  The course export may have changed shape. See docs/ARCHITECTURE.md, "Updating the course".');
    }
    html = html.replace(from, () => to);
  }
  html = replaceHowTab(html, warnings);
  for (const [from, to, times = 1] of LABELS) {
    const n = html.split(from).length - 1;
    if (n !== times) { warnings.push(`label not updated (found ${n}×, expected ${times}×): ${from.slice(0, 70)}`); continue; }
    html = html.split(from).join(to);
  }

  // The course's one big inline script, at the end of the page.
  const OPEN = '\n<script>\n', CLOSE = '</script>';
  const s0 = html.lastIndexOf(OPEN), s1 = html.lastIndexOf(CLOSE);
  if (s0 < 0 || s1 < s0 || !/^\s*<\/body>/.test(html.slice(s1 + CLOSE.length))) {
    throw new MarkerError('[course] Could not find the course script at the end of the page. See docs/ARCHITECTURE.md, "Updating the course".');
  }
  const script = html.slice(s0 + OPEN.length, s1);
  let page = html.slice(0, s0) + '\n<!--SCRIPT_SLOT-->' + html.slice(s1 + CLOSE.length);

  // Static lesson sections (Weeks 1–2 are written out in the page). Keep the samples in the page;
  // the others must be one block at the end of the lesson view so they can be appended back.
  const end = page.indexOf(VIEW_LESSON_END);
  if (end < 0) throw new MarkerError('[course] Could not find the end of the lesson view (the PLAN comment). See docs/ARCHITECTURE.md.');
  const sections = [...page.slice(0, end).matchAll(LESSON_OPEN)].map((m) => ({ id: m[1], start: m.index }));
  const locked = sections.filter((s) => !sampleIds.includes(s.id));
  let lockedHtml = '';
  if (locked.length) {
    const firstLocked = sections.indexOf(locked[0]);
    if (sections.slice(firstLocked).some((s) => sampleIds.includes(s.id))) {
      throw new MarkerError('[course] The sample lessons must come before all other lessons in the page.');
    }
    lockedHtml = page.slice(locked[0].start, end);
    page = page.slice(0, locked[0].start) + page.slice(end);
  }
  page = linkLevelCards(page, course, warnings);
  return { page, script, lockedHtml, warnings };
}

/** The JavaScript the API sends to approved accounts: the other lesson sections, then the full course. */
export function fullPayload(parts) {
  const insert = parts.lockedHtml
    ? `(function(){var v=document.getElementById('view-lesson');if(v)v.insertAdjacentHTML('beforeend',${JSON.stringify(parts.lockedHtml).replace(/<\/script/gi, '<\\/script')});})();\n`
    : '';
  return insert + parts.script;
}

const cached = {};
/** Full payload of one level for the API, built once per server instance from the course source. */
export function loadFullPayload(level = 'a1') {
  const course = courseOf(level);
  if (!cached[course.level]) {
    const body = fullPayload(splitCourse(readFileSync(course.source, 'utf8'), course.sampleIds, course.level));
    cached[course.level] = { body, etag: `"${sha(body, 20)}"` };
  }
  return cached[course.level];
}
