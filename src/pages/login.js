import { firebaseReady, missingConfig } from '../firebase/config.js';
import {
  onUser, completeRedirectSignIn, signInWithGoogle, signInWithEmail, signUpWithEmail, resetPassword, authMessage,
} from '../firebase/auth.js';
import { claimLocalCourseState } from '../lib/local.js';
import { ACCESS_NOTICE_HTML, CONSENT_LABEL, rememberConsent } from '../lib/consent.js';

const $ = (id) => document.getElementById(id);
let mode = 'in';

// Only same-site paths are allowed as a return target.
function nextUrl() {
  const n = new URLSearchParams(location.search).get('next') || '';
  return /^\/(?!\/)[\w\-./?=&#%]*$/.test(n) ? n : '/dashboard.html';
}

function say(text, kind = 'bad') {
  const el = $('formMsg');
  el.textContent = text; el.className = 'msg ' + kind; el.hidden = !text;
}

function setMode(m) {
  mode = m;
  $('tabIn').setAttribute('aria-selected', String(m === 'in'));
  $('tabUp').setAttribute('aria-selected', String(m === 'up'));
  $('nameField').hidden = m !== 'up';
  $('submitBtn').textContent = m === 'up' ? 'Create account' : 'Sign in';
  $('password').autocomplete = m === 'up' ? 'new-password' : 'current-password';
  $('forgotBtn').hidden = m === 'up';
  $('consentBox').hidden = m !== 'up';
  $('newHint').hidden = m === 'up';
  $('googleBtn').lastChild.textContent = m === 'up' ? ' Create account with Google' : ' Continue with Google';
  say('');
}

function busy(on) {
  ['googleBtn', 'submitBtn', 'forgotBtn'].forEach((id) => { $(id).disabled = on; });
}

function goIn(user) {
  claimLocalCourseState(user.uid);
  location.replace(nextUrl());
}

// Registration needs the access notice accepted first (mandatory checkbox).
function consentOk() {
  if (mode !== 'up') return true;
  if ($('consentChk').checked) { rememberConsent(); return true; }
  say('Please read the notice above and tick the box to create an account.');
  $('consentChk').focus();
  return false;
}

async function init() {
  $('consentText').innerHTML = ACCESS_NOTICE_HTML;
  $('consentLabel').textContent = CONSENT_LABEL;
  if (new URLSearchParams(location.search).get('signup') === '1') setMode('up');
  if (!firebaseReady) {
    $('authLoading').hidden = true; $('authBox').hidden = false;
    $('configMsg').hidden = false;
    $('configMsg').innerHTML = `Firebase isn’t configured yet (missing ${missingConfig.join(', ')}). Follow docs/SETUP.md, or <a href="/course.html">open the course without an account</a>.`;
    busy(true);
    return;
  }
  await completeRedirectSignIn();
  let first = true;
  onUser((user) => {
    if (user) { goIn(user); return; }
    if (first) { first = false; $('authLoading').hidden = true; $('authBox').hidden = false; }
  });

  $('tabIn').onclick = () => setMode('in');
  $('tabUp').onclick = () => setMode('up');

  $('googleBtn').onclick = async () => {
    if (!consentOk()) return;
    busy(true); say('');
    try { await signInWithGoogle(); } catch (e) { say(authMessage(e)); } finally { busy(false); }
  };

  $('emailForm').onsubmit = async (e) => {
    e.preventDefault();
    const email = $('email').value.trim(), password = $('password').value, name = $('name').value.trim();
    if (!email) return say('Please enter your email.');
    if (mode === 'up' && password.length < 8) return say('Please use a password with at least 8 characters.');
    if (!consentOk()) return;
    busy(true); say('');
    try {
      if (mode === 'up') await signUpWithEmail(name, email, password);
      else await signInWithEmail(email, password);
    } catch (err) { say(authMessage(err)); busy(false); }
  };

  $('forgotBtn').onclick = async () => {
    const email = $('email').value.trim();
    if (!email) { say('Type your email above first, then press “Forgot your password?” again.', 'info'); $('email').focus(); return; }
    busy(true);
    try { await resetPassword(email); say('If an account exists for that email, a reset link is on its way.', 'good'); }
    catch (err) { say(authMessage(err)); }
    finally { busy(false); }
  };
}

init();
