// Sign-in helpers: Google and email/password.
import {
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail,
  sendEmailVerification, updateProfile, onAuthStateChanged, signOut as fbSignOut,
} from 'firebase/auth';
import { auth } from './config.js';
import { clearLocalCourseState } from '../lib/local.js';

export function onUser(cb) {
  if (!auth) { cb(null); return () => {}; }
  return onAuthStateChanged(auth, cb);
}

/** Resolves with the signed-in user, or null, once Firebase has restored the session. */
export function currentUser() {
  return new Promise((resolve) => { const off = onUser((u) => { off(); resolve(u); }); });
}

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    return await signInWithPopup(auth, provider);
  } catch (e) {
    // Some mobile browsers block popups; fall back to a full-page redirect.
    if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw e;
  }
}

export function completeRedirectSignIn() {
  return auth ? getRedirectResult(auth).catch(() => null) : Promise.resolve(null);
}

export async function signUpWithEmail(name, email, password) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  if (name) await updateProfile(cred.user, { displayName: name });
  try { await sendEmailVerification(cred.user); } catch { /* not fatal */ }
  return cred;
}

export const signInWithEmail = (email, password) => signInWithEmailAndPassword(auth, email, password);
export const resetPassword = (email) => sendPasswordResetEmail(auth, email);
export const resendVerification = () => auth.currentUser && sendEmailVerification(auth.currentUser);

export async function signOut() {
  clearLocalCourseState();
  if (auth) await fbSignOut(auth);
  location.href = '/';
}

const MESSAGES = {
  'auth/invalid-email': 'That email address doesn’t look right.',
  'auth/missing-password': 'Please enter your password.',
  'auth/weak-password': 'Please use a password with at least 8 characters.',
  'auth/password-does-not-meet-requirements': 'Please use a stronger password (at least 8 characters).',
  'auth/email-already-in-use': 'There is already an account with this email. Sign in instead.',
  'auth/invalid-credential': 'Email or password is wrong.',
  'auth/wrong-password': 'Email or password is wrong.',
  'auth/user-not-found': 'Email or password is wrong.',
  'auth/too-many-requests': 'Too many attempts. Please wait a minute and try again.',
  'auth/popup-closed-by-user': 'The Google window was closed before signing in.',
  'auth/cancelled-popup-request': 'The Google window was closed before signing in.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/unauthorized-domain': 'This website’s domain is not authorised in Firebase yet. Add it under Authentication → Settings → Authorised domains.',
  'auth/operation-not-allowed': 'This sign-in method is not switched on in Firebase yet (Authentication → Sign-in method).',
};
export const authMessage = (e) => MESSAGES[e && e.code] || 'Something went wrong. Please try again.';
