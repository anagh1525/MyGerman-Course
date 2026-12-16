// Public course overview: roadmap, structure and method, generated from the course itself at build
// time (src/generated/course-map.json, see scripts/build-course.mjs). Titles and topics only: no
// exercises, answers or lesson content. The sample lessons are playable at /course.
//
// The page is the same for everyone, except the buttons and access notes: elements marked
// data-for="guest pending full" are shown only to visitors (not signed in), accounts waiting for
// approval, or approved accounts. Until sign-in is known, none of them is shown.
import map from '../generated/course-map.json';
import { esc } from '../lib/dom.js';
import { routeHtml } from '../lib/levels.js';
import { ICONS } from '../lib/shell.js';
import { firebaseReady } from '../firebase/config.js';
import { currentUser } from '../firebase/auth.js';

const $ = (id) => document.getElementById(id);
const samples = new Set(map.sampleLessons);
const lessons = map.lessons;
const weeks = [...new Set(lessons.map((l) => l.week))].sort((a, b) => a - b);
const core = lessons.filter((l) => l.kind === 'lesson');
const plan = Object.fromEntries(map.weeks.map((w) => [w.week, w]));
const sampleRange = `Lessons ${lessons.find((l) => samples.has(l.id)).num}–${[...lessons].reverse().find((l) => samples.has(l.id)).num}`;
const signup = '/?signup=1&next=' + encodeURIComponent('/dashboard');
const kindLabel = { revision: 'Revision', exam: 'Exam', review: 'Review day', lesson: '' };

const parts = [
  ['Warm-up', 'Questions on earlier lessons, homework check and fixes for your own mistakes', '3 min'],
  ['Concept', 'One new idea, explained in simple English', '5 min'],
  ['Words and sounds', 'New words with audio, pronunciation rules and flashcards', '5 min'],
  ['Grammar Lab', 'One topic from the grammar track, with exercises', '5 min'],
  ['Role-play', 'A real situation in Germany: an office, a café, a landlord', '5 min'],
  ['Mini-test', '10 questions, scored out of 100', '7 min'],
  ['Notes and homework', 'A short writing task for later the same day', '5 min'],
];
const examParts = [['Vocabulary and grammar', 25], ['Reading', 15], ['Listening', 15], ['Writing', 20], ['Speaking', 25]];

$('main').innerHTML = `
<section class="ro-hero">
  <h1>German for everyday life and work in Germany, one 30-minute lesson a day.</h1>
  <p class="lede">${core.length} lessons over ${weeks.length} weeks, each week closed by a revision and an exam. A full grammar track, audio for every German word, and practice that is rebuilt from your own mistakes.</p>
  <div class="row">
    <a class="btn primary" href="/course" data-for="full" hidden>Continue learning ${ICONS.arrow}</a>
    <a class="btn primary" href="/course" data-for="guest pending disabled" hidden>Try ${sampleRange} free ${ICONS.arrow}</a>
    <a class="btn" href="${signup}" data-for="guest" hidden>Create an account</a>
    <a class="btn" href="/dashboard" data-for="pending disabled full" hidden>Today</a>
  </div>
  <p class="small muted" data-for="guest" hidden>The free lessons need no account. New accounts start with demo access; the full course opens once the course owner approves the account.</p>
  <p class="small muted" data-for="pending" hidden>Your account is waiting for approval. Until then you can use the free lessons; the full course opens by itself once you’re approved.</p>
</section>

<section class="ro-route" aria-labelledby="routeH">
  <h2 id="routeH">From A1 onwards</h2>
  ${routeHtml({ current: 'a1' })}
  <p class="ro-after">The course continues to A2 (about 22 weeks), B1 (about 28 weeks) and B2 (about 34 weeks, the usual target for professional work in Germany), with work-focused German from B1 on. A1 is complete. A2 is being added week by week for approved learners; B1 and B2 come later.</p>
</section>

<section class="ro-rhythm" aria-label="How the course works">
  <div>
    <h2>Every lesson, about 30 minutes</h2>
    <ol class="steps">${parts.map(([t, d, m], i) => `<li><span class="stop tnum" aria-hidden="true">${i + 1}</span><span class="t"><b>${t}</b><span>${d}</span></span><span class="m">${m}</span></li>`).join('')}</ol>
  </div>
  <div>
    <h2>Every week</h2>
    <ol class="steps week">
      <li><span class="stop" aria-hidden="true">1–5</span><span class="t"><b>Days 1–5</b><span>New lessons</span></span></li>
      <li><span class="stop" aria-hidden="true">6</span><span class="t"><b>Day 6: revision</b><span>Across all four skills, built from your mistake log, scored out of 100</span></span></li>
      <li><span class="stop" aria-hidden="true">7</span><span class="t"><b>Day 7: exam</b><span>On that week only. Every attempt is a new version, so a retake really tests you</span></span></li>
    </ol>
    <p class="small muted">The plan counts sessions, not calendar days. Miss a day and you simply continue.</p>
    <h3>Exams are scored like the real ones</h3>
    <div class="examsplit" role="img" aria-label="${examParts.map(([n, v]) => `${n} ${v}`).join(', ')} points">${examParts.map(([n, v]) => `<span style="flex:${v}"><b class="tnum">${v}</b>${n}</span>`).join('')}</div>
    <p class="small muted">Week 19 is an A1 mock exam in the style of Goethe Start Deutsch 1.</p>
  </div>
</section>

<section class="ro-notes" aria-label="Practice and listening">
  <div><h3>Practice that adapts to you</h3>
    <p>Every wrong answer goes into your mistake log with the reason. From Week 3, each lesson’s warm-up, the weekly revisions and the Week 18 review days pick their exercises from that log, so you practise what you actually get wrong.</p>
    <p>Free-text answers and homework are checked by an AI tutor, with built-in rules as a fallback.</p></div>
  <div><h3>Listen, say it, type it</h3>
    <p>Every German word and line has a speaker button with normal and slow speed. The habit for the whole course: listen, say it out loud twice, then type it.</p>
    <p>Your progress, scores, streak and homework are saved to your account and sync across phone, tablet and laptop.</p></div>
</section>

<section class="ro-map" aria-labelledby="mapH">
  <h2 id="mapH">Course map: A1 in ${weeks.length} weeks</h2>
  <p class="muted" data-for="guest pending disabled" hidden>Free sample lessons are marked. Everything else opens with full access, in order, one lesson after the other.</p>
  <p class="muted" data-for="full" hidden>Lessons open in order, one after the other.</p>
  <div id="weeks" class="weekline">${weeks.map((w) => {
    const ls = lessons.filter((l) => l.week === w);
    const p = plan[w] || {};
    const n = ls.filter((l) => l.kind === 'lesson').length;
    return `<details class="ov-week wk-st" ${w === 1 ? 'open' : ''}><summary><span class="stop" aria-hidden="true"></span><span class="wk-n">Week ${w}</span><small>${esc(p.theme || '')}</small></summary><div class="body">
      ${p.grammar ? `<p class="small"><b>Grammar:</b> ${esc(p.grammar)}${p.goal ? ` · <b>Goal:</b> ${esc(p.goal)}` : ''}</p>` : ''}
      <ul>${ls.map((l) => `<li><span class="t">${l.kind === 'lesson'
        ? `<b>Lesson ${l.num}</b> ${esc(l.title)}${l.grammar ? `<small>Grammar Lab: ${esc(l.grammar)}</small>` : ''}`
        : `<b>${esc(l.label)}</b><small>${esc(l.title && l.title !== l.label ? l.title : kindLabel[l.kind])}</small>`}</span>
        ${samples.has(l.id) ? `<a class="chip free" href="/course?lesson=${encodeURIComponent(l.id)}" data-for="guest pending disabled" hidden>Free sample</a>` : '<span class="chip" title="Opens with full access" data-for="guest pending disabled" hidden>Full course</span>'}</li>`).join('')}</ul>
      <p class="small muted">${n ? `${n} lessons` : ''}${ls.some((l) => l.kind === 'revision') ? ', a revision' : ''}${ls.some((l) => l.kind === 'exam') ? ' and an exam' : ''}</p>
    </div></details>`;
  }).join('')}</div>
</section>

<section class="ro-access" data-for="guest pending disabled" hidden aria-labelledby="accessH">
  <h2 id="accessH">Access</h2>
  <div class="compare">
    <div><h3>Free demo</h3><p>${sampleRange} of Week 1, complete with audio, role-plays and the mini-test. No account needed; with an account the demo is also available while you wait for approval.</p><a class="btn" href="/course">Start Lesson 1</a></div>
    <div><h3>Full course</h3><p>All ${core.length} lessons, weekly revisions and exams, review days and the mock exam, with progress saved to your account. Accounts are approved by hand by the course owner.</p>
      <a class="btn primary" href="${signup}" data-for="guest" hidden>Create an account</a>
      <p class="small muted" data-for="pending" hidden><b>Your account is waiting for approval.</b> You don’t need to do anything else.</p></div>
  </div>
</section>
<p class="foot small muted">Deutschkurs · course content © the course owner. Personal use only.</p>`;


// ---------- who is looking: visitor, account waiting for approval, or approved account ----------
function show(who) {
  document.documentElement.dataset.who = who;
  document.querySelectorAll('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(who); });
  // Signed in: the header's first two places become Today and Course, as on every other page.
  const label = (el, text, icon) => { const l = el.querySelector('.lbl'); if (l) l.textContent = text; else el.textContent = text; if (icon) { const svg = el.querySelector('svg'); if (svg) svg.outerHTML = ICONS[icon]; } };
  const nav = document.getElementById('signInLink');
  if (nav && who !== 'guest') { label(nav, 'Today', 'today'); nav.href = '/dashboard'; }
  const free = document.getElementById('freeLessonsLink');
  if (free && who === 'full') label(free, 'Course');
}

async function whoIsHere() {
  if (!firebaseReady) return 'guest';
  const user = await currentUser();
  if (!user) return 'guest';
  // Firestore is loaded only for signed-in visitors, so the public page stays light.
  try {
    const [{ doc, getDoc }, { db }, { accessOf }] = await Promise.all([
      import('firebase/firestore'), import('../firebase/db.js'), import('../firebase/access.js'),
    ]);
    const snap = await getDoc(doc(db, 'users', user.uid));
    return accessOf(snap.exists() ? snap.data() : null); // 'full' | 'pending' | 'disabled'
  } catch {
    return 'pending'; // signed in, access unknown: no sign-up prompts, and the free lessons still work
  }
}

whoIsHere().then(show, () => show('guest'));
