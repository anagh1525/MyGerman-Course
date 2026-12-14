// Connects the original course to Firebase.
//
// The course already knows how to save to "an account": it asks window.claude.use('db') and
// window.claude.use('user') (see the stub in course.html). This module answers those calls with
// Firestore + Firebase Auth, so the course code and content stay exactly as they were.
import { firebaseReady, missingConfig } from '../firebase/config.js';
import { currentUser, signOut } from '../firebase/auth.js';
import { createProgressStore } from '../firebase/progress.js';
import { buildSummary } from '../lib/summary.js';
import { claimLocalCourseState } from '../lib/local.js';
import { aiTutorEnabled, createTutor } from '../firebase/ai-tutor.js';

const $ = (id) => document.getElementById(id);
const reveal = () => document.documentElement.classList.remove('dk-pending');
const unavailable = (code) => Object.assign(new Error(code), { code });
const resolveBridge = (bridge) => window.__dkResolveBridge && window.__dkResolveBridge(bridge);

function banner(html) {
  $('dkBannerText').innerHTML = html;
  $('dkBanner').hidden = false;
}

// A bridge with no account: the course falls back to saving in this browser only.
const browserOnly = { use: () => Promise.reject(unavailable('capability_disabled')) };

async function main() {
  if (!firebaseReady) {
    banner(`<b>Firebase is not configured</b>, so progress is saved in this browser only. Missing: ${missingConfig.join(', ')}. See docs/SETUP.md.`);
    $('dkAcct').hidden = true;
    resolveBridge(browserOnly);
    reveal();
    return;
  }

  const user = await currentUser();
  if (!user) {
    location.replace('/?next=' + encodeURIComponent(location.pathname + location.search + location.hash));
    return;
  }
  // The local copy belongs to someone else (shared computer): drop it and start clean.
  if (claimLocalCourseState(user.uid)) { location.reload(); return; }

  const store = createProgressStore(user.uid);
  let knownDays = [];
  let lastSummaryJson = null;

  // ---------- account bar ----------
  $('dkWho').textContent = user.displayName || user.email || '';
  const syncEl = $('dkSync');
  const setSync = (t) => { syncEl.textContent = t; };
  $('dkSignOut').addEventListener('click', async () => { await flushNow().catch(() => {}); signOut(); });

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
  function flushNow() {
    if (!pending) return Promise.resolve();
    const p = new Promise((resolve, reject) => waiters.push({ resolve, reject }));
    clearTimeout(timer); timer = null; schedule(0);
    return p;
  }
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

  // ---------- the storage API the course expects ----------
  const progressDoc = {
    async get() {
      try {
        const { state, summary } = await store.load();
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
