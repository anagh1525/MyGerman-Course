import { doc, onSnapshot } from 'firebase/firestore';
import { firebaseReady } from '../firebase/config.js';
import { db } from '../firebase/db.js';
import { currentUser, signOut, resendVerification } from '../firebase/auth.js';
import { createProgressStore, watchLevelSummary } from '../firebase/progress.js';
import { computeStreak, dayKey, lastNDays } from '../lib/streak.js';
import { claimLocalCourseState, clearLocalCourseState } from '../lib/local.js';
import { esc, toast, download } from '../lib/dom.js';
import { accessOf, ensureUserDoc, hasConsent, recordConsent } from '../firebase/access.js';
import { ACCESS_NOTICE_HTML, CONSENT_LABEL } from '../lib/consent.js';

const $ = (id) => document.getElementById(id);
// Course levels: A1 at /course, A2 at /a2. A2's progress summary lives in its own document.
const LEVELS = { a1: { label: 'A1', name: 'Beginner', base: '/course' }, a2: { label: 'A2', name: 'Elementary', base: '/a2' } };
const LEVEL_KEY = 'dk.dashLevel';
const baseOf = (id) => (String(id).startsWith('A2-') ? LEVELS.a2.base : LEVELS.a1.base);
const courseLink = (id) => `${baseOf(id)}?lesson=${encodeURIComponent(id)}`;
let chosenLevel = null; // set by the level switch (remembered in this browser)
try { const v = new URLSearchParams(location.search).get('level') || localStorage.getItem(LEVEL_KEY); if (LEVELS[v] && Object.hasOwn(LEVELS, v)) chosenLevel = v; } catch { /* ignore */ }
const scoreCls = (v) => (v >= 80 ? 'ok' : v >= 60 ? 'mid' : 'low');

async function main() {
  if (!firebaseReady) { location.replace('/'); return; }
  const user = await currentUser();
  if (!user) { location.replace('/?next=' + encodeURIComponent('/dashboard')); return; }
  claimLocalCourseState(user.uid);
  $('who').textContent = user.displayName || user.email || 'My dashboard';
  $('signOutBtn').onclick = signOut;
  const store = createProgressStore(user.uid);
  // New accounts get users/{uid} with approved: false (and the notice they accepted, if any).
  await Promise.race([ensureUserDoc(user).catch((e) => console.warn('[deutschkurs] user doc', e)), new Promise((r) => setTimeout(r, 4000))]);

  // Live: the dashboard updates by itself when you study on another device.
  let userData = null, a2 = undefined, a2Watch = null;
  const draw = () => render(user, store, userData, a2);
  window.__dkDashRedraw = draw;
  onSnapshot(doc(db, 'users', user.uid), (snap) => {
    userData = snap.exists() ? snap.data() : null;
    // The A2 summary is only readable as the learner's own document; watch it once access is full.
    if (!a2Watch && accessOf(userData) === 'full') a2Watch = watchLevelSummary(user.uid, 'a2', (x) => { a2 = x; draw(); });
    draw();
  }, (e) => {
    $('loading').hidden = true;
    $('dash').hidden = false;
    $('dash').innerHTML = `<div class="msg bad" style="margin-top:20px">Couldn’t load your progress (${esc(e.code || e.message)}). Check your connection and reload.</div>`;
  });
}

function heatmap(days) {
  // 16 weeks, Monday-first columns, ending with the current week.
  const set = new Set(days), today = dayKey();
  const dow = (new Date().getDay() + 6) % 7; // 0 = Monday
  const cells = lastNDays(16 * 7 - (6 - dow)).concat(Array(6 - dow).fill(null));
  return `<div class="heat" role="img" aria-label="Study days in the last 16 weeks: ${cells.filter((d) => d && set.has(d)).length}">${
    cells.map((d) => `<i class="${d ? (set.has(d) ? 'on' : '') + (d === today ? ' today' : '') : 'future'}" ${d ? `title="${d}${set.has(d) ? ' · studied' : ''}"` : ''}></i>`).join('')
  }</div>`;
}

// Shown to accounts without full access. The server decides access (api/course-app.js); this is
// only the explanation.
function accessCard(access) {
  if (access === 'full') return '';
  if (access === 'disabled') {
    return `<section class="access disabled" aria-labelledby="accessH"><h2 id="accessH">Full access is turned off for this account</h2>
      <p>The course owner has turned off full access. Your saved progress is kept in your account, and you can still use the free sample lessons (Week 1, Lessons 1–3).</p>
      <p class="small muted">If you think this is a mistake, contact the course owner.</p>
      <div class="row"><a class="btn" href="/course">Open the sample lessons</a><a class="btn" href="/overview">Course map</a></div></section>`;
  }
  return `<section class="access pending" aria-labelledby="accessH"><p class="eyebrow">Demo access</p><h2 id="accessH">Your account is waiting for approval</h2>
    <p>Until the course owner approves your account, you can use the free sample lessons: <b>Week 1, Lessons 1–3</b>. Approval is done by hand and is not automatic.</p>
    <p class="small muted">You don’t need to do anything else. Once you’re approved, this page and the course switch to the full course by themselves.</p>
    <div class="row"><a class="btn primary" href="/course">Try the sample lessons</a><a class="btn" href="/overview">See the full course map</a></div></section>`;
}

function consentGate(user, s) {
  const host = $('dash');
  host.innerHTML = `<p class="eyebrow">One more step</p><h1>Before you start</h1>
    <div class="consent" style="max-width:720px;margin-top:16px">${ACCESS_NOTICE_HTML}
      <label class="check"><input type="checkbox" data-agree> <span>${esc(CONSENT_LABEL)}</span></label>
      <div class="row" style="margin-top:14px"><button class="btn primary" type="button" data-accept>Continue</button><button class="btn link" type="button" data-leave>Sign out instead</button></div>
    </div>`;
  host.querySelector('[data-leave]').onclick = signOut;
  host.querySelector('[data-accept]').onclick = async () => {
    if (!host.querySelector('[data-agree]').checked) { toast('Please tick the box to continue.'); return; }
    try { await recordConsent(user.uid); } catch (e) { toast('Could not save that: ' + (e.code || e.message)); }
  };
}

/** The level shown: the learner's choice, else A2 once they have started it, else A1. */
function levelShown(a2) {
  if (chosenLevel) return chosenLevel;
  return a2 && Array.isArray(a2.lessons) && a2.lessons.some((l) => l.started || l.done) ? 'a2' : 'a1';
}

function levelSwitch(level) {
  // A labelled switch ("Course level: A1 Beginner | A2 Elementary"), so it's clear which course
  // the dashboard is showing and that the other one is one click away.
  return `<nav class="levels-switch" aria-labelledby="dashLevelsLab"><span class="lab" id="dashLevelsLab">Course level</span><span class="opts">${Object.entries(LEVELS).map(([k, v]) =>
    `<a href="/dashboard?level=${k}" data-level="${k}"${k === level ? ' aria-current="page"' : ''}><b>${v.label}</b> ${v.name}</a>`).join('')}</span></nav>`;
}

function render(user, store, s0, a2) {
  $('loading').hidden = true;
  const host = $('dash');
  host.hidden = false;
  const access = accessOf(s0);
  document.documentElement.dataset.dkAccess = access;
  // Approved learners see A1 or A2; everyone else sees A1 (A2 has no sample lessons).
  const level = access === 'full' ? levelShown(a2) : 'a1';
  const L = LEVELS[level];
  $('navCourse').href = L.base;
  $('navProgress').href = L.base + '/progress';
  // A2 has its own lesson list, scores and current lesson; study days, profile and access are shared.
  const s = level === 'a2' && s0 ? { ...s0, current: null, stats: {}, lessons: [], needsRefresh: false, ...(a2 || {}) } : s0;
  const switchHtml = access === 'full' ? levelSwitch(level) : '';
  // Accounts created with "Continue with Google" on the sign-in tab haven't seen the notice yet.
  if (access !== 'full' && !hasConsent(s0)) { consentGate(user, s0); return; }
  const accessHtml = accessCard(access);
  const name = (s && s.profile && s.profile.name) || user.displayName || '';
  const first = name.split(' ')[0];
  const unverified = user.providerData.some((p) => p.providerId === 'password') && !user.emailVerified;
  const verifyMsg = unverified ? `<div class="msg info" style="margin-bottom:12px">Please confirm your email address. We sent you a link. <button class="btn link" type="button" data-resend>Send it again</button></div>` : '';

  if (!s || !Array.isArray(s.lessons) || !s.lessons.length) {
    const intro = level === 'a2'
      ? '<h1>Ready for A2?</h1><p class="lede">A2 Lesson 1 takes about 30 minutes. A2 keeps its own lessons, scores and mistake log; it starts with the mistakes still open from A1, so its revisions know what to practise. New weeks are added as they are written.</p>'
      : '<h1>Ready for your first lesson?</h1><p class="lede">Lesson 1 takes about 30 minutes: greetings, your name and saying goodbye. Your dashboard fills in as you go.</p>';
    host.innerHTML = `${verifyMsg}${accessHtml}${switchHtml}
      <p class="eyebrow">Willkommen${first ? ', ' + esc(first) : ''}!</p>
      ${intro}
      <div class="row" style="margin-top:18px"><a class="btn primary" href="${L.base}">Start ${level === 'a2' ? 'A2 ' : ''}Lesson 1</a><a class="btn" href="${L.base}/plan">See the course plan</a></div>
      ${s && s.needsRefresh ? '<p class="small muted" style="margin-top:14px">Imported progress is waiting. Open the course once to update this page.</p>' : ''}
      <div class="cols" style="margin-top:28px"><div></div><div class="stack">${accountCard(user, s)}</div></div>`;
    wire(host, user, store);
    return;
  }

  const st = s.stats || {}, cur = s.current, lessons = s.lessons;
  const streak = computeStreak(s.activeDays || []);
  const pct = cur ? Math.round(((cur.done ? cur.parts : Math.max(0, cur.part - 1)) / cur.parts) * 100) : 0;
  const weeks = [...new Set(lessons.map((l) => l.week))].sort((a, b) => a - b);
  const curWeek = cur ? cur.week : weeks[0];
  const tests = lessons.filter((l) => l.score != null).sort((a, b) => (a.testAt || 0) - (b.testAt || 0)).slice(-8);

  host.innerHTML = `${verifyMsg}${accessHtml}${switchHtml}
  ${s.needsRefresh ? `<div class="msg info" style="margin-bottom:12px">Your imported progress is saved. <a href="${L.base}">Open the course</a> once to refresh these numbers.</div>` : ''}
  <p class="eyebrow">${streak.studiedToday ? 'Gut gemacht heute!' : 'Willkommen zurück'}${first ? ', ' + esc(first) : ''}</p>
  <h1>Your German, ${L.label}</h1>
  <div class="hero">
    <section class="resume" aria-labelledby="resumeH">
      ${bigNumber(cur)}
      <p class="eyebrow">${cur && cur.done ? 'Last lesson finished' : 'Continue where you left off'}</p>
      <h2 id="resumeH">${cur ? `${esc(cur.label)} · ${esc(cur.title)}` : 'Lesson 1'}</h2>
      <div class="meta">${cur ? `Week ${cur.week} · ${cur.done ? 'complete' : `Part ${cur.part} of ${cur.parts}`}` : ''}</div>
      <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Lesson progress"><span style="width:${pct}%"></span></div>
      <a class="btn" href="${cur ? courseLink(cur.id) : L.base}">${cur && cur.done ? 'Open the course' : 'Resume lesson'} →</a>
    </section>
    <section class="card streak" aria-labelledby="streakH">
      <div>
        <p class="eyebrow" id="streakH">Learning streak</p>
        <div class="big">${streak.current}<small>${streak.current === 1 ? 'day' : 'days'}</small></div>
        <p class="small muted" style="margin:6px 0 0">${streak.studiedToday ? 'Today counts. See you tomorrow!' : streak.current ? 'Study today to keep it going.' : 'Do any exercise today to start a streak.'} Longest: <b>${streak.longest}</b>.</p>
      </div>
      ${heatmap(s.activeDays || [])}
    </section>
  </div>

  <div class="tiles">
    <div class="stat"><div class="k">Lessons completed</div><div class="v">${st.coreLessonsCompleted ?? 0}<small> / ${st.coreLessonsTotal ?? '—'}</small></div><div class="s">${st.completed ?? 0} of ${st.totalLessons ?? '—'} incl. revisions and exams</div></div>
    <div class="stat"><div class="k">Average test score</div><div class="v">${st.averageScore ?? '—'}<small> / 100</small></div><div class="s">${st.testsTaken || 0} tests, first attempts</div></div>
    <div class="stat"><div class="k">Latest test</div><div class="v">${st.lastScore ? st.lastScore.score : '—'}<small> / 100</small></div><div class="s">${st.lastScore ? esc(st.lastScore.label) : 'Not taken yet'}</div></div>
    <div class="stat"><div class="k">Days studied</div><div class="v">${streak.totalDays}</div><div class="s">Longest streak ${streak.longest} ${streak.longest === 1 ? 'day' : 'days'}</div></div>
  </div>

  <div class="cols">
    <section aria-labelledby="mapH">
      <h2 id="mapH" style="margin-top:8px">Course map</h2>
      <div class="weeks">${weeks.map((w) => {
        const ls = lessons.filter((l) => l.week === w), done = ls.filter((l) => l.done).length;
        return `<details class="wk" ${w === curWeek ? 'open' : ''}><summary><span>Week ${w}</span><span class="small muted">${done}/${ls.length}</span><span class="wkbar" aria-hidden="true"><span style="width:${Math.round(done / ls.length * 100)}%"></span></span></summary>
          <ul class="ll">${ls.map((l) => `<li>
            <span class="t"><b>${esc(l.label)}</b><span>${esc(l.title)}</span></span>
            <span class="sc">${l.score != null ? `${l.score}` : l.done ? '<span class="chip ok">Done</span>' : cur && l.id === cur.id ? '<span class="chip blue">Now</span>' : ''}</span>
            ${l.unlocked ? `<a class="go" href="${courseLink(l.id)}">${l.done ? 'Review' : l.started ? 'Continue' : 'Start'}</a>` : '<span class="lock">Locked</span>'}
          </li>`).join('')}</ul></details>`;
      }).join('')}</div>
    </section>
    <div class="stack">
      <section class="card" aria-labelledby="scoresH">
        <h2 id="scoresH">Recent test scores</h2>
        ${tests.length ? `<div class="scores">${tests.map((t) => `<div class="srow"><span class="lbl" title="${esc(t.title)}">${esc(t.label)}</span><span class="bar"><span class="${scoreCls(t.score)}" style="width:${t.score}%"></span></span><span class="val">${t.score}</span></div>`).join('')}</div>
          <p class="small muted" style="margin:12px 0 0">First attempt of each test, out of 100. <a href="${L.base}/progress">Skills and mistake log</a></p>` : '<p class="muted">No tests yet. Each lesson ends with a short mini-test.</p>'}
      </section>
      ${accountCard(user, s)}
    </div>
  </div>`;
  wire(host, user, store);
}

function accountCard(user, s) {
  const provider = user.providerData.map((p) => (p.providerId === 'google.com' ? 'Google' : p.providerId === 'password' ? 'Email and password' : p.providerId)).join(', ');
  return `<section class="card acct" aria-labelledby="acctH">
    <h2 id="acctH">Account and data</h2>
    <dl><dt>Signed in as</dt><dd>${esc(user.email || user.displayName || '—')}</dd><dt>Sign-in</dt><dd>${esc(provider)}</dd>
    ${s && s.lastActiveAt && s.lastActiveAt.toDate ? `<dt>Last synced</dt><dd>${esc(s.lastActiveAt.toDate().toLocaleString())}</dd>` : ''}</dl>
    <div class="row"><button class="btn" type="button" data-export>Download my data</button><button class="btn" type="button" data-import>Import progress…</button>
    <input type="file" accept="application/json,.json" data-file hidden></div>
    <div class="row"><button class="btn link" type="button" data-delete style="color:var(--red)">Delete all my progress</button></div>
  </section>`;
}

function wire(host, user, store) {
  const q = (sel) => host.querySelector(sel);
  host.querySelectorAll('[data-level]').forEach((a) => {
    a.onclick = (e) => {
      e.preventDefault();
      chosenLevel = a.dataset.level;
      try { localStorage.setItem(LEVEL_KEY, chosenLevel); } catch { /* ignore */ }
      history.replaceState(null, '', '/dashboard');
      if (window.__dkDashRedraw) window.__dkDashRedraw();
    };
  });
  const resend = q('[data-resend]');
  if (resend) resend.onclick = async () => { try { await resendVerification(); toast('Verification email sent.'); } catch { toast('Could not send it right now. Try again later.'); } };

  q('[data-export]').onclick = async () => {
    try {
      const data = await store.exportAll();
      download(`deutschkurs-progress-${dayKey()}.json`, JSON.stringify(data, null, 2));
    } catch { toast('Export failed. Check your connection.'); }
  };

  const file = q('[data-file]');
  q('[data-import]').onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files && file.files[0];
    file.value = '';
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { toast('That file is too large to be a progress export.'); return; }
    let state, data;
    try {
      data = JSON.parse(await f.text());
      state = data && data.state && typeof data.state === 'object' ? data.state : data;
      if (!state || typeof state !== 'object' || typeof state.lessons !== 'object' || Array.isArray(state.lessons)) throw new Error('shape');
    } catch { toast('This file is not a Deutschkurs progress export.'); return; }
    const n = Object.values(state.lessons).filter((l) => l && l.completedAt).length;
    if (!confirm(`Replace your current progress with this file (${n} completed lessons)? This can’t be undone.`)) return;
    try {
      await store.replaceAll(state);
      // Exports since A2 also hold the A2 progress.
      const a2State = data && data.a2 && data.a2.state;
      if (a2State && typeof a2State === 'object' && a2State.lessons && typeof a2State.lessons === 'object') {
        await createProgressStore(user.uid, { level: 'a2' }).replaceAll(a2State);
      }
      clearLocalCourseState(); claimLocalCourseState(user.uid);
      toast('Progress imported. Opening the course to refresh your dashboard…');
      setTimeout(() => { location.href = '/course'; }, 1200);
    } catch (e) { toast('Import failed: ' + (e.code || e.message)); }
  };

  q('[data-delete]').onclick = async () => {
    if (!confirm('Delete every score, homework answer, mistake and streak day from your account, on all devices? This can’t be undone.')) return;
    try {
      await store.deleteAll();
      clearLocalCourseState(); claimLocalCourseState(user.uid);
      toast('All progress deleted.');
    } catch (e) { toast('Delete failed: ' + (e.code || e.message)); }
  };
}

main();

/** Decorative outline numeral behind the Resume card: the lesson (or week) number, e.g. "07". */
function bigNumber(cur) {
  const m = cur && /\d+/.exec(cur.label || '');
  const n = m ? m[0] : cur ? String(cur.week) : '1';
  return `<span class="resume-num" aria-hidden="true">${esc(n.padStart(2, '0'))}</span>`;
}
