// Firestore storage for My practice: the learner's personal practice sets.
//
//   users/{uid}/practice/{setId}   {json, kind, updatedAt, schema}   one set: its questions and answers
//
// Only the learner can read or delete their sets, and only an approved account can save new ones
// (firestore.rules). The shared course is never written here.
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc, query, orderBy, limit } from 'firebase/firestore';
import { db } from './db.js';

const SCHEMA = 1;
export const MAX_SETS_LISTED = 60;

export function createPracticeStore(uid) {
  const col = collection(db, 'users', uid, 'practice');

  /** Newest first. Each set is {id, kind, title, items, answers, createdAt, updatedAt, finishedAt, score}. */
  async function list() {
    const snaps = await getDocs(query(col, orderBy('updatedAt', 'desc'), limit(MAX_SETS_LISTED)));
    const out = [];
    snaps.forEach((d) => { try { out.push({ ...JSON.parse(d.data().json), id: d.id }); } catch { /* skip a damaged set */ } });
    return out;
  }

  async function save(set) {
    const updatedAt = Date.now();
    const data = { ...set, updatedAt };
    await setDoc(doc(col, set.id), { json: JSON.stringify(data), kind: set.kind, updatedAt, schema: SCHEMA });
    return data;
  }

  async function remove(id) { await deleteDoc(doc(col, id)); }

  async function core() {
    const snap = await getDoc(doc(db, 'users', uid, 'state', 'core'));
    if (!snap.exists()) return null;
    try { return JSON.parse(snap.data().json); } catch { return null; }
  }

  return { list, save, remove, core };
}

export const newSetId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
