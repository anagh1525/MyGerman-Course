// The access notice everyone accepts before registering (sign-in page) or, for accounts created
// with "Continue with Google" on the sign-in tab, on their first visit to the dashboard.
// Raise CONSENT_VERSION when the wording changes in a way people must accept again.
export const CONSENT_VERSION = 1;
const KEY = 'dk.consent';

export const ACCESS_NOTICE_HTML = `
  <p><b>Creating an account gives you demo access only.</b> You can try the sample lessons straight away.
  The full course is opened by the course owner, by hand, for approved accounts. Approval is not automatic
  and is not guaranteed.</p>
  <ul>
    <li>Access can be changed, paused or removed at any time, also for approved accounts.</li>
    <li>The course is for your personal use. Copying, sharing or republishing its content is not allowed.</li>
    <li>Your progress is stored in your account (Google Firebase) so it syncs between devices. You can download or delete it on your dashboard.</li>
  </ul>`;

export const CONSENT_LABEL = 'I have read this and agree. I understand that I get demo access until my account is approved.';

/** Remembers, for this browser tab, that the notice was accepted before the account existed. */
export function rememberConsent() {
  try { sessionStorage.setItem(KEY, String(CONSENT_VERSION)); } catch { /* ignore */ }
}
export function takeRememberedConsent() {
  try {
    const v = Number(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return v === CONSENT_VERSION;
  } catch { return false; }
}
