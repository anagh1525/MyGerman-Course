// Public course overview: roadmap, structure and method, generated from the course itself at build
// time (src/generated/course-map.json, see scripts/build-course.mjs). Titles and topics only: no
// exercises, answers or lesson content. The sample lessons are playable at /course.
//
// The page is the same for everyone, except the buttons and access notes: elements marked
// data-for="guest pending full" are shown only to visitors (not signed in), accounts waiting for
// approval, or approved accounts. Until sign-in is known, none of them is shown.
import map from '../generated/course-map.json';
import { esc } from '../lib/dom.js';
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

$('main').innerHTML = `
<section class="ov-hero">
  <p class="eyebrow">Deutschkurs · A1</p>
  <h1>German for everyday life and work in Germany, one 30-minute lesson a day.</h1>
  <p class="lede">${core.length} lessons over ${weeks.length} weeks, each week closed by a revision and an exam. A full grammar track, audio for every German word, and practice that is rebuilt from your own mistakes.</p>
  <div class="row" style="margin-top:18px">
    <a class="btn primary" href="/course" data-for="full" hidden>Continue learning</a>
    <a class="btn primary" href="/course" data-for="guest pending disabled" hidden>Try ${sampleRange} free</a>
    <a class="btn" href="${signup}" data-for="guest" hidden>Create an account</a>
    <a class="btn" href="/dashboard" data-for="pending disabled full" hidden>My dashboard</a>
  </div>
  <p class="small muted" style="margin-top:10px" data-for="guest" hidden>The free lessons need no account. New accounts start with demo access; the full course opens once the course owner approves the account.</p>
  <p class="small muted" style="margin-top:10px" data-for="pending" hidden>Your account is waiting for approval. Until then you can use the free lessons; the full course opens by itself once you’re approved.</p>
</section>

<h2 style="margin-top:34px">How the course works</h2>
<div class="ov-grid">
  <div class="card ov-wide"><h3>Every lesson, about 30 minutes</h3>
    <table class="ov-table"><tbody>
      <tr><td>1 · Warm-up</td><td>Questions on earlier lessons, homework check and fixes for your own mistakes</td></tr>
      <tr><td>2 · Concept</td><td>One new idea, explained in simple English</td></tr>
      <tr><td>3 · Words and sounds</td><td>New words with audio, pronunciation rules and flashcards</td></tr>
      <tr><td>4 · Grammar Lab</td><td>One topic from the grammar track, with exercises</td></tr>
      <tr><td>5 · Role-play</td><td>A real situation in Germany: an office, a café, a landlord</td></tr>
      <tr><td>6 · Mini-test</td><td>10 questions, scored out of 100</td></tr>
      <tr><td>7 · Notes and homework</td><td>A short writing task for later the same day</td></tr>
    </tbody></table></div>
  <div class="card"><h3>Every week</h3>
    <ul class="tidy">
      <li><b>Days 1–5:</b> new lessons</li>
      <li><b>Day 6:</b> revision across all four skills, built from your mistake log, scored out of 100</li>
      <li><b>Day 7:</b> a weekly exam on that week only. Every attempt is a new version, so a retake really tests you</li>
    </ul>
    <p class="small muted">The plan counts sessions, not calendar days. Miss a day and you simply continue.</p>
    <h3>Exams are scored like the real ones</h3>
    <p>Vocabulary and grammar 25 · Reading 15 · Listening 15 · Writing 20 · Speaking 25. Week 19 is an A1 mock exam in the style of Goethe Start Deutsch 1.</p></div>
  <div class="card"><h3>Practice that adapts to you</h3>
    <p>Every wrong answer goes into your mistake log with the reason. From Week 3, each lesson’s warm-up, the weekly revisions and the Week 18 review days pick their exercises from that log, so you practise what you actually get wrong.</p>
    <p>Free-text answers and homework are checked by an AI tutor, with built-in rules as a fallback.</p></div>
  <div class="card"><h3>Listen, say it, type it</h3>
    <p>Every German word and line has a speaker button with normal and slow speed. The habit for the whole course: listen, say it out loud twice, then type it.</p>
    <p>Your progress, scores, streak and homework are saved to your account and sync across phone, tablet and laptop.</p></div>
</div>

<h2 style="margin-top:34px">Course map: A1 in ${weeks.length} weeks</h2>
<p class="muted" data-for="guest pending disabled" hidden>Free sample lessons are marked. Everything else opens with full access, in order, one lesson after the other.</p>
<p class="muted" data-for="full" hidden>Lessons open in order, one after the other.</p>
<div id="weeks">${weeks.map((w) => {
  const ls = lessons.filter((l) => l.week === w);
  const p = plan[w] || {};
  const n = ls.filter((l) => l.kind === 'lesson').length;
  return `<details class="ov-week" ${w === 1 ? 'open' : ''}><summary>Week ${w}<small>${esc(p.theme || '')}</small></summary><div class="body">
    ${p.grammar ? `<p class="small"><b>Grammar:</b> ${esc(p.grammar)}${p.goal ? ` · <b>Goal:</b> ${esc(p.goal)}` : ''}</p>` : ''}
    <ul>${ls.map((l) => `<li><span class="t">${l.kind === 'lesson'
      ? `<b>Lesson ${l.num}</b> · ${esc(l.title)}${l.grammar ? `<small>Grammar Lab: ${esc(l.grammar)}</small>` : ''}`
      : `<b>${esc(l.label)}</b><small>${esc(l.title && l.title !== l.label ? l.title : kindLabel[l.kind])}</small>`}</span>
      ${samples.has(l.id) ? `<a class="chip free" href="/course?lesson=${encodeURIComponent(l.id)}" data-for="guest pending disabled" hidden>Free sample</a>` : '<span class="chip" title="Opens with full access" data-for="guest pending disabled" hidden>Full course</span>'}</li>`).join('')}</ul>
    <p class="small muted" style="margin:8px 0 0">${n ? `${n} lessons` : ''}${ls.some((l) => l.kind === 'revision') ? ', a revision' : ''}${ls.some((l) => l.kind === 'exam') ? ' and an exam' : ''}</p>
  </div></details>`;
}).join('')}</div>

<h2 style="margin-top:34px">After A1</h2>
<p>The course continues to A2 (about 22 weeks), B1 (about 28 weeks) and B2 (about 34 weeks, the usual target for professional work in Germany), with work-focused German from B1 on. A1 is complete. A2 is being added week by week for approved learners; B1 and B2 come later.</p>

<div data-for="guest pending disabled" hidden>
<h2 style="margin-top:34px">Access</h2>
<div class="ov-grid">
  <div class="card"><h3>Free demo</h3><p>${sampleRange} of Week 1, complete with audio, role-plays and the mini-test. No account needed; with an account the demo is also available while you wait for approval.</p><a class="btn" href="/course">Start Lesson 1</a></div>
  <div class="card"><h3>Full course</h3><p>All ${core.length} lessons, weekly revisions and exams, review days and the mock exam, with progress saved to your account. Accounts are approved by hand by the course owner.</p>
    <a class="btn primary" href="${signup}" data-for="guest" hidden>Create an account</a>
    <p class="small muted" data-for="pending" hidden style="margin:0"><b>Your account is waiting for approval.</b> You don’t need to do anything else.</p></div>
</div>
</div>
<p class="small muted" style="margin:30px 0 40px">Deutschkurs · course content © the course owner. Personal use only.</p>`;


// ---------- who is looking: visitor, account waiting for approval, or approved account ----------
function show(who) {
  document.documentElement.dataset.who = who;
  document.querySelectorAll('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(who); });
  const nav = document.getElementById('signInLink');
  if (nav && who !== 'guest') { nav.textContent = 'My dashboard'; nav.href = '/dashboard'; }
  const free = document.getElementById('freeLessonsLink');
  if (free && who === 'full') free.textContent = 'Course';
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
