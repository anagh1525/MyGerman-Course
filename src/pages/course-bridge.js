// Connects the original course to Firebase, and decides between the full course and the demo.
//
// The course already knows how to save to "an account": it asks window.claude.use('db') and
// window.claude.use('user') (see the stub in course.html). This module answers those calls with
// Firestore + Firebase Auth, so the course code and content stay exactly as they were.
//
// Which course runs is decided by the server (api/course-app.js):
//   - approved account   → the full course is fetched with the user's ID token and run; progress
//                          syncs to Firestore as before;
//   - guest, or an account that is pending or disabled → the public demo (sample lessons only),
//                          saved in this browser under its own key, so it never touches the
//                          account's saved progress.
// While the page is open, the access fields are watched live: if the owner revokes access the page
// reloads into the demo; if the owner approves the account, it reloads into the full course.
import { firebaseReady, missingConfig } from '../firebase/config.js';
import { currentUser, onUser, signOut } from '../firebase/auth.js';
import { createProgressStore, loadA1Core } from '../firebase/progress.js';
import { ensureUserDoc, fetchFullCourse, watchAccess } from '../firebase/access.js';
import { buildSummary } from '../lib/summary.js';
import { claimLocalCourseState, localStateKey } from '../lib/local.js';
import { aiTutorEnabled, createTutor } from '../firebase/ai-tutor.js';
import { initCourseAudio } from '../lib/course-audio.js';

const $ = (id) => document.getElementById(id);
const reveal = () => document.documentElement.classList.remove('dk-pending');
const unavailable = (code) => Object.assign(new Error(code), { code });
const resolveBridge = (bridge) => window.__dkResolveBridge && window.__dkResolveBridge(bridge);
const here = () => location.pathname + location.search + location.hash;
// Which course this page is: 'a1' (/course) or 'a2' (/a2). Set by the page (scripts/course-lib.mjs).
const LEVEL = window.__dkLevel || 'a1';
const LS_STATE = localStateKey(LEVEL);
// Mistakes carried from A1 into a new A2 state: the newest ones, so the A2 core stays small.
const A1_CARRY_MAX = 300;

function banner(html) {
  $('dkBannerText').innerHTML = html;
  $('dkBanner').hidden = false;
}

// A bridge with no account: the course falls back to saving in this browser only.
const browserOnly = { use: () => Promise.reject(unavailable('capability_disabled')) };

/** Runs a course script: the public demo by URL, or the full course from the API's text. */
function runScript({ src, code }) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    const url = code != null ? URL.createObjectURL(new Blob([code], { type: 'text/javascript' })) : src;
    s.src = url;
    s.onload = () => { if (code != null) URL.revokeObjectURL(url); resolve(); };
    s.onerror = () => reject(new Error('course script failed to load'));
    document.body.appendChild(s);
  });
}

function applyDeepLink(dk) {
  const params = new URLSearchParams(location.search);
  const id = params.get('lesson');
  if (!id) return;
  const ls = dk.byId(id);
  if (ls && dk.unlocked(ls)) { dk.showView('lesson'); dk.openLesson(ls, true); window.scrollTo(0, 0); }
  params.delete('lesson');
  const q = params.toString();
  history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
}

const loading = (text) => { const el = $('dkLoadingText'); if (el) el.textContent = text; };

/**
 * Puts the account's saved progress in the course's local copy before the course starts, when it
 * is newer. The course then draws everything once with the right progress, instead of drawing the
 * old local copy first and redrawing it all when the account's copy arrives.
 */
function seedLocalCopy(state) {
  if (!state) return;
  try {
    const local = JSON.parse(localStorage.getItem(LS_STATE) || 'null');
    if ((state.updatedAt || 0) > ((local && local.updatedAt) || 0)) localStorage.setItem(LS_STATE, JSON.stringify(state));
  } catch { /* storage full or blocked: the course merges the account copy itself */ }
}

const SAMPLE_TEXT = 'the free sample lessons (Week 1, Lessons 1–3)';
const DEMO_BANNERS = {
  guest: () => `<b>Demo:</b> you are trying ${SAMPLE_TEXT}. Your answers are saved in this browser only. `
    + `<a href="/?next=${encodeURIComponent('/dashboard')}">Create an account or sign in</a> · <a href="/overview">See the full course map</a>`,
  pending: () => `<b>Your account is waiting for approval.</b> Until the course owner approves it, you have demo access: ${SAMPLE_TEXT}. `
    + 'This page switches to the full course by itself once you are approved. <a href="/overview">See the full course map</a>',
  disabled: () => '<b>Full access for this account is turned off.</b> You can still use the sample lessons. Your saved progress is kept in your account. '
    + 'Contact the course owner if you think this is a mistake.',
  error: () => '<b>We couldn’t check your access right now</b> (no connection, or the server is busy), so the sample lessons are shown. '
    + '<a href="">Reload</a> to try again. Your saved progress is safe in your account.',
  noconfig: () => `<b>Firebase is not configured</b>, so only the sample lessons are available and progress is saved in this browser. Missing: ${missingConfig.join(', ')}. See docs/SETUP.md.`,
};

async function startDemo(kind, user) {
  // A2 has no sample lessons: guests sign in first; pending and disabled accounts get the A1 demo,
  // which explains their access. On a server or network error, stay and offer a reload.
  if (LEVEL !== 'a1') {
    if (kind === 'error') {
      banner('<b>We couldn’t check your access right now</b> (no connection, or the server is busy). <a href="">Reload</a> to try again. Your saved progress is safe in your account.');
      resolveBridge(browserOnly); reveal(); return;
    }
    location.replace(kind === 'guest' ? '/?next=' + encodeURIComponent(here()) : '/course');
    return;
  }
  // Natural voice: sample-lesson clips only (they need no account).
  initCourseAudio();
  banner(DEMO_BANNERS[kind]());
  document.documentElement.dataset.dkAccess = kind === 'guest' || kind === 'noconfig' ? 'guest' : kind;
  if (!user) {
    $('dkWho').hidden = true;
    $('dkSignOut').hidden = true;
    const home = $('dkHome');
    const label = home.querySelector('.lbl');
    if (label) label.textContent = 'Sign in'; else home.textContent = 'Sign in';
    home.href = '/?next=' + encodeURIComponent('/dashboard');
  }
  resolveBridge(browserOnly);
  try {
    await runScript({ src: window.__dkDemoSrc });
    if (window.__dk) applyDeepLink(window.__dk);
  } catch (e) {
    banner('<b>The course could not be loaded.</b> Check your connection and <a href="">reload</a>.');
    throw e;
  } finally {
    reveal();
  }
}

async function main() {
  if (!firebaseReady) { $('dkAcct').hidden = true; await startDemo('noconfig', null); return; }

  const user = await currentUser();
  if (!user) { await startDemo('guest', null); return; }
  // The local copy belongs to someone else (shared computer): drop it and start clean.
  claimLocalCourseState(user.uid);

  $('dkWho').textContent = user.displayName || user.email || '';
  let leaving = false;
  $('dkSignOut').addEventListener('click', async () => { leaving = true; await flushNow().catch(() => {}); signOut(); });

  // Everything the page needs is fetched at the same time rather than one after another:
  //   - users/{uid} for new accounts (approved: false), never waited on for long;
  //   - the full course from the API (which checks access);
  //   - the account's saved progress (only used if the course turns out to be the full one).
  loading('Loading your course and your progress…');
  const userDoc = Promise.race([ensureUserDoc(user).catch((e) => console.warn('[deutschkurs] user doc', e)), new Promise((r) => setTimeout(r, 4000))]);
  const store = createProgressStore(user.uid, { level: LEVEL });
  const progress = LEVEL === 'a2' ? store.load().then((r) => withA1Mistakes(r, user.uid)) : store.load();
  progress.catch(() => {}); // handled where it is used
  const [result] = await Promise.all([fetchFullCourse(user, LEVEL), userDoc]);

  // Live access changes: approval → full course; revocation → demo. Also if the account is
  // signed out or disabled in Firebase Authentication (its token can no longer be refreshed).
  const mode = result.access === 'full' ? 'full' : 'demo';
  const reloadInto = async (why) => {
    if (leaving) return; leaving = true;
    console.info('[deutschkurs] access changed:', why);
    await flushNow().catch(() => {});
    location.reload();
  };
  watchAccess(user.uid, (access) => {
    if (mode === 'full' && access !== 'full') reloadInto(access);
    // Not after a server or network error: the account is approved, so that would reload forever.
    if (mode === 'demo' && access === 'full' && result.access !== 'error') reloadInto(access);
  });
  onUser((u) => { if (!u && !leaving) { leaving = true; location.replace('/?next=' + encodeURIComponent(here())); } });

  if (mode === 'demo') { flushNow = () => Promise.resolve(); await startDemo(result.access, user); return; }
  await startFull(user, result.code, store, progress);
}

/**
 * A2 starts with the A1 mistake log, so its revisions and focus topics know what still needs
 * practice. Only when the account has no A2 progress yet and this browser has no A2 copy.
 */
async function withA1Mistakes(loaded, uid) {
  if (loaded.state) return loaded;
  try { if (localStorage.getItem(LS_STATE)) return loaded; } catch { /* storage blocked */ }
  const a1 = await loadA1Core(uid).catch(() => null);
  const mistakes = (a1 && Array.isArray(a1.mistakes) ? a1.mistakes : []).slice(-A1_CARRY_MAX);
  if (!mistakes.length) return loaded;
  return { ...loaded, state: { v: 2, lessons: {}, mistakes, active: null, updatedAt: Date.now() } };
}

// Replaced by the full course's write queue once it runs.
let flushNow = () => Promise.resolve();

async function startFull(user, code, store, progress) {
  document.documentElement.dataset.dkAccess = 'full';
  // Natural voice: every clip, fetched with the account's ID token (checked by /api/course-audio).
  initCourseAudio({ getToken: () => user.getIdToken() });
  let knownDays = [];
  let lastSummaryJson = null;

  const syncEl = $('dkSync');
  const setSync = (t) => { syncEl.textContent = t; };

  // ---------- summary for the dashboard ----------
  const summaryKey = (s) => JSON.stringify([s.current, s.stats, s.lessons, s.activeDays, s.profile]);
  function makeSummary() {
    try {
      const s = buildSummary(window.__dk, user, knownDays);
      knownDays = s.activeDays;
      return s;
    } catch (e) {
      console.warn('[deutschkurs] summary failed', e);
      return null;
    }
  }

  // ---------- coalesced writes (keeps Firestore usage well inside the free tier) ----------
  const MIN_GAP_MS = 4000;
  let pending = null, waiters = [], timer = null, running = false, lastWrite = 0;

  function schedule(delay) {
    if (timer || running) return;
    const wait = delay != null ? delay : Math.max(0, lastWrite + MIN_GAP_MS - Date.now());
    timer = setTimeout(run, wait);
  }
  async function run() {
    timer = null;
    if (!pending) return;
    running = true;
    const state = pending, ws = waiters;
    pending = null; waiters = [];
    setSync(navigator.onLine ? 'Saving…' : 'Offline: will sync when you are back online');
    try {
      const summary = makeSummary();
      await store.save(state, summary);
      if (summary) lastSummaryJson = summaryKey(summary);
      lastWrite = Date.now();
      ws.forEach((w) => w.resolve());
      setSync('Synced');
    } catch (e) {
      console.warn('[deutschkurs] save failed', e);
      ws.forEach((w) => w.reject(e));
      setSync('Not synced yet: saved in this browser');
    } finally {
      running = false;
      if (pending) schedule();
    }
  }
  function queueWrite(state) {
    pending = state;
    setSync('Saving…');
    return new Promise((resolve, reject) => { waiters.push({ resolve, reject }); schedule(); });
  }
  flushNow = function () {
    if (!pending) return Promise.resolve();
    const p = new Promise((resolve, reject) => waiters.push({ resolve, reject }));
    clearTimeout(timer); timer = null; schedule(0);
    return p;
  };
  // Firestore queues writes in IndexedDB, so starting the write on the way out is enough.
  addEventListener('pagehide', () => { flushNow().catch(() => {}); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow().catch(() => {}); });

  // ---------- after the course has merged local and remote progress ----------
  let started = false;
  async function afterConnect() {
    if (started) return; started = true;
    const dk = window.__dk;
    applyDeepLink(dk);

    // Keep the dashboard summary fresh even when nothing new needed saving (first sign-in, import).
    if (!pending) {
      const s = makeSummary();
      if (s && summaryKey(s) !== lastSummaryJson) {
        store.saveSummaryOnly(s).then(() => { lastSummaryJson = summaryKey(s); }).catch(() => {});
      }
    }
    setSync('Synced');

    // Live cross-device sync: another device saved newer progress.
    store.watchRemote(async (remoteUpdatedAt) => {
      const local = dk.getState();
      if (pending || running || !(remoteUpdatedAt > (local.updatedAt || 0))) return;
      try {
        const { state } = await store.load();
        if (state && (state.updatedAt || 0) > (dk.getState().updatedAt || 0)) {
          dk.setState(state);
          setSync('Updated from another device');
        }
      } catch { /* ignore */ }
    });
  }

  // ---------- the storage API the course expects ----------
  // The first read is the one started in main(), alongside the course download.
  let firstLoad = progress;
  const progressDoc = {
    async get() {
      try {
        const loaded = firstLoad || store.load();
        firstLoad = null;
        const { state, summary } = await loaded;
        knownDays = (summary && summary.activeDays) || [];
        lastSummaryJson = summary ? summaryKey(summary) : null;
        // The course finishes merging synchronously after this resolves; then we take over.
        setTimeout(afterConnect, 0);
        return { exists: !!state, data: () => ({ state }) };
      } catch (e) {
        banner('<b>Could not reach your account.</b> Your progress is saved in this browser for now. <a href="">Reload</a> to try again.');
        setTimeout(reveal, 0);
        throw e;
      }
    },
    set(body) { return queueWrite(body && body.state); },
  };

  let tutor = null;
  resolveBridge({
    use(name) {
      if (name === 'db') return Promise.resolve({ doc: () => progressDoc });
      if (name === 'user') return Promise.resolve({ id: async () => user.uid });
      // 'sample' is how the course asks for a teacher to grade free answers and homework. Inside
      // Claude that is Claude; here it is Gemini (see src/firebase/ai-tutor.js). If the tutor is
      // switched off or fails, the course falls back to its built-in checker.
      if (name === 'sample' && aiTutorEnabled) return Promise.resolve(tutor || (tutor = createTutor(user.uid)));
      return Promise.reject(unavailable('capability_disabled'));
    },
  });

  // Start the course with the account's progress already in place (one drawing instead of two).
  await progress.then(({ state }) => seedLocalCopy(state), () => {});
  await runScript({ code });

  // Show the page once the course has loaded your account's progress (or after a short wait).
  const showWhenReady = () => (started ? reveal() : setTimeout(showWhenReady, 50));
  showWhenReady();
  setTimeout(reveal, 6000);
}

main().catch((e) => {
  console.error('[deutschkurs] bridge failed', e);
  resolveBridge(browserOnly);
  reveal();
});
