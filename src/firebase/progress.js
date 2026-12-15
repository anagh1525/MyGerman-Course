// Firestore storage for one learner's progress.
//
// Layout (all under users/{uid}, readable and writable only by that user, see firestore.rules):
//   users/{uid}                      dashboard summary: profile, current lesson, scores, streak days
//   users/{uid}/state/core           course state without lessons (mistake log, active lesson, ...)
//   users/{uid}/lessons/{lessonId}   one document per lesson (parts, flashcards, tests, homework)
//   users/{uid}/practice/{setId}     My practice sets (src/firebase/practice-store.js); included in
//                                    export and "delete all my progress"
//
// Sharding by lesson keeps every document far below Firestore's 1 MiB limit for the whole
// course, and each save only writes the lessons that actually changed.
import {
  doc, collection, getDoc, getDocs, writeBatch, onSnapshot, serverTimestamp, deleteField,
} from 'firebase/firestore';
import { db } from './db.js';

const SCHEMA = 1;
const MAX_BATCH = 450; // Firestore allows 500 writes per batch.
const SUMMARY_FIELDS = ['current', 'stats', 'lessons', 'activeDays', 'needsRefresh', 'updatedAt', 'lastActiveAt', 'schema'];

export function splitState(state) {
  const { lessons = {}, ...core } = state || {};
  return { core, lessons };
}

export function createProgressStore(uid) {
  const userRef = doc(db, 'users', uid);
  const coreRef = doc(db, 'users', uid, 'state', 'core');
  const lessonsCol = collection(db, 'users', uid, 'lessons');
  const practiceCol = collection(db, 'users', uid, 'practice');
  const written = new Map(); // 'core' | lessonId  ->  JSON string last read or written
  let lastSummary = null;

  async function load() {
    const [coreSnap, lessonSnaps, userSnap] = await Promise.all([getDoc(coreRef), getDocs(lessonsCol), getDoc(userRef)]);
    lastSummary = userSnap.exists() ? userSnap.data() : null;
    written.clear();
    if (!coreSnap.exists()) return { state: null, summary: lastSummary };
    const coreJson = coreSnap.data().json;
    written.set('core', coreJson);
    const state = JSON.parse(coreJson);
    state.lessons = {};
    lessonSnaps.forEach((d) => { written.set(d.id, d.data().json); state.lessons[d.id] = JSON.parse(d.data().json); });
    return { state, summary: lastSummary };
  }

  /** Writes the changed shards (and the summary, if given) in one atomic batch. */
  async function save(state, summary) {
    const { core, lessons } = splitState(state);
    const updatedAt = Number(state.updatedAt) || Date.now();
    const ops = [];
    const coreJson = JSON.stringify(core);
    if (written.get('core') !== coreJson) ops.push(['set', coreRef, { json: coreJson, updatedAt, schema: SCHEMA }, 'core', coreJson]);
    for (const [id, l] of Object.entries(lessons)) {
      const j = JSON.stringify(l);
      if (written.get(id) !== j) ops.push(['set', doc(lessonsCol, id), { json: j, updatedAt }, id, j]);
    }
    for (const id of written.keys()) {
      if (id !== 'core' && !(id in lessons)) ops.push(['delete', doc(lessonsCol, id), null, id, null]);
    }
    if (summary) ops.push(['merge', userRef, { ...summary, updatedAt, lastActiveAt: serverTimestamp(), schema: SCHEMA }, null, null]);
    if (!ops.length) return false;
    // Core goes last so a reader never sees a newer core with older lessons.
    ops.sort((a, b) => (a[3] === 'core') - (b[3] === 'core'));
    for (let i = 0; i < ops.length; i += MAX_BATCH) {
      const batch = writeBatch(db);
      for (const [kind, ref, data] of ops.slice(i, i + MAX_BATCH)) {
        if (kind === 'delete') batch.delete(ref);
        else batch.set(ref, data, kind === 'merge' ? { merge: true } : undefined);
      }
      await batch.commit();
    }
    for (const [kind, , , id, j] of ops) {
      if (id == null) continue;
      if (kind === 'delete') written.delete(id); else written.set(id, j);
    }
    if (summary) lastSummary = { ...(lastSummary || {}), ...summary };
    return true;
  }

  /** Calls cb(updatedAt) when another device saves a newer course state. */
  function watchRemote(cb) {
    return onSnapshot(coreRef, (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      const { json, updatedAt } = snap.data();
      if (json !== written.get('core')) cb(updatedAt);
    }, () => { /* offline or signed out: ignore */ });
  }

  async function saveSummaryOnly(summary) {
    const batch = writeBatch(db);
    batch.set(userRef, { ...summary, lastActiveAt: serverTimestamp(), schema: SCHEMA }, { merge: true });
    await batch.commit();
    lastSummary = { ...(lastSummary || {}), ...summary };
  }

  /** Replaces everything with an imported state (used by the dashboard's import). */
  async function replaceAll(state) {
    await load();
    const next = { ...state, updatedAt: Date.now() };
    await save(next, { needsRefresh: true });
  }

  async function deleteAll() {
    await load();
    const practice = await getDocs(practiceCol).catch(() => null);
    const refs = [coreRef, ...[...written.keys()].filter((k) => k !== 'core').map((id) => doc(lessonsCol, id)),
      ...(practice ? practice.docs.map((d) => d.ref) : [])];
    for (let i = 0; i < refs.length; i += MAX_BATCH) {
      const batch = writeBatch(db);
      refs.slice(i, i + MAX_BATCH).forEach((r) => batch.delete(r));
      await batch.commit();
    }
    // users/{uid} also holds the account's access (approved / disabled), which only the course
    // owner may change, so it is kept: only the progress summary is removed from it.
    const clear = Object.fromEntries(SUMMARY_FIELDS.map((k) => [k, deleteField()]));
    await writeBatch(db).set(userRef, clear, { merge: true }).commit();
    written.clear(); lastSummary = null;
  }

  async function exportAll() {
    const { state, summary } = await load();
    const practice = [];
    try { (await getDocs(practiceCol)).forEach((d) => { try { practice.push({ ...JSON.parse(d.data().json), id: d.id }); } catch { /* skip */ } }); } catch { /* offline */ }
    return { app: 'deutschkurs-web', schema: SCHEMA, exportedAt: new Date().toISOString(), state, summary: summary ? { ...summary, lastActiveAt: undefined } : null, practice };
  }

  return { load, save, saveSummaryOnly, watchRemote, replaceAll, deleteAll, exportAll, get lastSummary() { return lastSummary; } };
}

export async function loadSummary(uid) {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? snap.data() : null;
}
