// Demo and full access, on the client.
//
// The decision itself is made on the server: api/course-app.js sends the full course only when
// users/{uid} has approved: true and no disabled: true. This module
//   - creates users/{uid} with approved: false for new accounts (Firestore rules allow nothing else);
//   - records the access notice the person accepted;
//   - watches the access fields live, so an open page reacts when the owner changes them;
//   - fetches the full course with the user's ID token.
import { doc, getDoc, setDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from './db.js';
import { CONSENT_VERSION, takeRememberedConsent } from '../lib/consent.js';

export const accessOf = (data) => {
  const d = data || {};
  if (d.disabled === true) return 'disabled';
  return d.approved === true ? 'full' : 'pending';
};

/**
 * Makes sure users/{uid} exists and carries approved: false until the owner approves it.
 * Never touches approved or disabled once they exist. Returns the document's data.
 */
export async function ensureUserDoc(user) {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  const data = snap.exists() ? snap.data() : null;
  const patch = {};
  if (!data) {
    patch.createdAt = serverTimestamp();
    patch.profile = { name: user.displayName || '', email: user.email || '', provider: (user.providerData[0] && user.providerData[0].providerId) || '' };
  }
  if (!data || !('approved' in data)) patch.approved = false;
  if (takeRememberedConsent() && !(data && data.consent && data.consent.version >= CONSENT_VERSION)) {
    patch.consent = { version: CONSENT_VERSION, acceptedAt: serverTimestamp() };
  }
  if (Object.keys(patch).length) {
    await setDoc(ref, patch, { merge: true });
    return { ...(data || {}), ...patch };
  }
  return data;
}

export async function recordConsent(uid) {
  await setDoc(doc(db, 'users', uid), { consent: { version: CONSENT_VERSION, acceptedAt: serverTimestamp() } }, { merge: true });
}

export const hasConsent = (data) => !!(data && data.consent && data.consent.version >= CONSENT_VERSION);

/** Calls cb('full' | 'pending' | 'disabled', data) now and whenever the access fields change. */
export function watchAccess(uid, cb) {
  let last = null;
  return onSnapshot(doc(db, 'users', uid), (snap) => {
    const a = accessOf(snap.exists() ? snap.data() : null);
    if (a !== last) { last = a; cb(a, snap.exists() ? snap.data() : null); }
  }, () => { /* offline or signed out */ });
}

/**
 * Asks the server for the full course. Resolves with
 *   { access: 'full', code }               the full course script
 *   { access: 'pending' | 'disabled' }      signed in, demo only
 *   { access: 'error', status }             server or network problem
 */
export async function fetchFullCourse(user, level = 'a1') {
  for (let attempt = 0; attempt < 2; attempt++) {
    let r;
    try {
      const token = await user.getIdToken(attempt > 0);
      r = await fetch(level === 'a1' ? '/api/course-app' : `/api/course-app?level=${encodeURIComponent(level)}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-cache' });
    } catch {
      return { access: 'error', status: 0 };
    }
    if (r.ok) return { access: 'full', code: await r.text() };
    if (r.status === 401 && attempt === 0) continue; // expired token: refresh once
    if (r.status === 403) {
      const b = await r.json().catch(() => ({}));
      return { access: b.access === 'disabled' ? 'disabled' : 'pending' };
    }
    return { access: 'error', status: r.status };
  }
  return { access: 'error', status: 401 };
}
