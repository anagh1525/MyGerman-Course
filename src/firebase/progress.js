// Firestore storage for one learner's progress.
//
// Layout (all under users/{uid}, readable and writable only by that user, see firestore.rules):
//   users/{uid}                      dashboard summary: profile, current lesson, scores, streak days
//   users/{uid}/state/core           course state without lessons (mistake log, active lesson, ...)
//   users/{uid}/lessons/{lessonId}   one document per lesson (parts, flashcards, tests, homework)
//
// The A2 course keeps its progress apart from A1, inside the same lessons collection (so the
// security rules need no change: every document there is the owner's own JSON shard):
//   users/{uid}/lessons/A2-core      A2 course state without lessons (its own mistake log, active lesson)
//   users/{uid}/lessons/A2-summary   A2 dashboard summary (current lesson, scores, lesson list)
//   users/{uid}/lessons/A2-W1-L1 …   one document per A2 lesson (ids start with "A2-W")
// Study days of both levels go to users/{uid}.activeDays, so there is one streak.
// The A1 store skips every document whose id starts with "A2-".
//
// Sharding by lesson keeps every document far below Firestore's 1 MiB limit for the whole
// course, and each save only writes the lessons that actually changed.
import {
  doc, collection, getDoc, getDocs, writeBatch, onSnapshot, serverTimestamp, deleteField,
  query, where, documentId,
} from 'firebase/firestore';
import { db } from './db.js';

const SCHEMA = 1;
const MAX_BATCH = 450; // Firestore allows 500 writes per batch.
const SUMMARY_FIELDS = ['current', 'stats', 'lessons', 'activeDays', 'needsRefresh', 'updatedAt', 'lastActiveAt', 'schema'];

export function splitState(state) {
  const { lessons = {}, ...core } = state || {};
  return { core, lessons };
}

/** The A2 summary fields kept in users/{uid}/lessons/A2-summary (the rest of a summary stays in users/{uid}). */
const LEVEL_SUMMARY_FIELDS = ['current', 'stats', 'lessons', 'needsRefresh'];

export const A2_PREFIX = 'A2-';
const isA2Doc = (id) => id.startsWith(A2_PREFIX);

/** level: 'a1' (default) or 'a2'. Each level's store reads and writes only its own documents. */
export function createProgressStore(uid, { level = 'a1' } = {}) {
  const a2 = level === 'a2';
  const userRef = doc(db, 'users', uid);
  const lessonsCol = collection(db, 'users', uid, 'lessons');
  const coreRef = a2 ? doc(lessonsCol, 'A2-core') : doc(db, 'users', uid, 'state', 'core');
  const levelSummaryRef = a2 ? doc(lessonsCol, 'A2-summary') : null;
  // A2 lesson ids start with "A2-W" ("A2-core" and "A2-summary" sort after "A2-X", so they are outside).
  const lessonsQuery = a2 ? query(lessonsCol, where(documentId(), '>=', 'A2-W'), where(documentId(), '<', 'A2-X')) : lessonsCol;
  const ownLesson = a2 ? (id) => id.startsWith('A2-W') : (id) => !isA2Doc(id);
  const written = new Map(); // 'core' | lessonId  ->  JSON string last read or written
  let lastSummary = null;

  /** Splits a summary into the users/{uid} fields and, for A2, its own summary document. */
  function summaryWrites(summary) {
    if (!a2) return [['merge', userRef, summary]];
    const own = Object.fromEntries(LEVEL_SUMMARY_FIELDS.filter((k) => k in summary).map((k) => [k, summary[k]]));
    const shared = summary.activeDays ? { activeDays: summary.activeDays } : {};
    return [
      ['set', levelSummaryRef, { json: JSON.stringify(own), updatedAt: Date.now() }],
      ['merge', userRef, shared],
    ];
  }

  async function load() {
    const reads = [getDoc(coreRef), getDocs(lessonsQuery), getDoc(userRef)];
    if (a2) reads.push(getDoc(levelSummaryRef));
    const [coreSnap, lessonSnaps, userSnap, levelSnap] = await Promise.all(reads);
    lastSummary = userSnap.exists() ? userSnap.data() : null;
    if (a2) {
      // Only the shared fields of users/{uid} (study days, profile) belong to A2's summary.
      const shared = lastSummary ? { activeDays: lastSummary.activeDays || [], profile: lastSummary.profile } : null;
      const own = levelSnap && levelSnap.exists() ? safeParse(levelSnap.data().json) : null;
      lastSummary = own || shared ? { ...(shared || {}), ...(own || {}) } : null;
    }
    written.clear();
    if (!coreSnap.exists()) return { state: null, summary: lastSummary };
    const coreJson = coreSnap.data().json;
    written.set('core', coreJson);
    const state = JSON.parse(coreJson);
    state.lessons = {};
    lessonSnaps.forEach((d) => {
      if (!ownLesson(d.id)) return;
      written.set(d.id, d.data().json); state.lessons[d.id] = JSON.parse(d.data().json);
    });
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
      if (!ownLesson(id)) continue; // never write the other level's documents
      const j = JSON.stringify(l);
      if (written.get(id) !== j) ops.push(['set', doc(lessonsCol, id), { json: j, updatedAt }, id, j]);
    }
    for (const id of written.keys()) {
      if (id !== 'core' && !(id in lessons)) ops.push(['delete', doc(lessonsCol, id), null, id, null]);
    }
    if (summary) {
      for (const [kind, ref, data] of summaryWrites(summary)) {
        ops.push([kind, ref, kind === 'merge' ? { ...data, updatedAt, lastActiveAt: serverTimestamp(), schema: SCHEMA } : data, null, null]);
      }
    }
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
    for (const [kind, ref, data] of summaryWrites(summary)) {
      if (kind === 'merge') batch.set(ref, { ...data, lastActiveAt: serverTimestamp(), schema: SCHEMA }, { merge: true });
      else batch.set(ref, data);
    }
    await batch.commit();
    lastSummary = { ...(lastSummary || {}), ...summary };
  }

  /** Replaces everything with an imported state (used by the dashboard's import). */
  async function replaceAll(state) {
    await load();
    const next = { ...state, updatedAt: Date.now() };
    await save(next, { needsRefresh: true });
  }

  /** Deletes the progress of every level (A1 and A2). */
  async function deleteAll() {
    const all = await getDocs(lessonsCol);
    const refs = [doc(db, 'users', uid, 'state', 'core'), ...all.docs.map((d) => d.ref)];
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

  /** The A1 progress as { state, summary }, plus the A2 progress under a2 (when there is any). */
  async function exportAll() {
    const { state, summary } = await load();
    const out = { app: 'deutschkurs-web', schema: SCHEMA, exportedAt: new Date().toISOString(), state, summary: summary ? { ...summary, lastActiveAt: undefined } : null };
    if (!a2) {
      const other = await createProgressStore(uid, { level: 'a2' }).load();
      if (other.state) out.a2 = { state: other.state };
    }
    return out;
  }

  return { load, save, saveSummaryOnly, watchRemote, replaceAll, deleteAll, exportAll, get lastSummary() { return lastSummary; } };
}

/** The A1 course state without lessons (its mistake log), or null. Used to start A2 with A1's mistakes. */
export async function loadA1Core(uid) {
  const snap = await getDoc(doc(db, 'users', uid, 'state', 'core'));
  return snap.exists() ? safeParse(snap.data().json) : null;
}

function safeParse(json) {
  try { return JSON.parse(json); } catch { return null; }
}

/** Calls cb(summary | null) now and whenever the A2 summary changes (for the dashboard). */
export function watchLevelSummary(uid, level, cb) {
  if (level !== 'a2') throw new Error('only a2 has its own summary document');
  return onSnapshot(doc(db, 'users', uid, 'lessons', 'A2-summary'),
    (snap) => cb(snap.exists() ? safeParse(snap.data().json) : null), () => cb(null));
}

export async function loadSummary(uid) {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? snap.data() : null;
}
