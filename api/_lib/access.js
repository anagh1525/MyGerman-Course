// Server-side access check, shared by the API routes.
//
// 1. Verifies the Firebase ID token from "Authorization: Bearer <token>" against Google's public
//    keys (signature, expiry, issuer and audience = this Firebase project). No service account needed.
// 2. Reads users/{uid} from Firestore with that same token, so Firestore's security rules apply
//    and only the user's own document can be read. Only the access fields are requested.
// 3. Full access = approved === true and disabled !== true. Anything else (missing document,
//    approved false or missing, disabled true, any error) means demo access.
//
// The check runs on every request, so changing approved / disabled in the Firebase Console takes
// effect on the next course load, also for sessions that are already signed in.
import { createRemoteJWKSet, jwtVerify, decodeJwt } from 'jose';

const JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

export const projectId = () => process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || (emulated() ? 'demo-deutschkurs' : '');
// Emulator mode is only for local tests: it is switched on by env variables that are never set on Vercel.
const emulated = () => process.env.DK_USE_EMULATORS === 'true' && !process.env.VERCEL;

export class AccessError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}

export function bearer(req) {
  const h = req.headers.authorization || req.headers.Authorization || '';
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(Array.isArray(h) ? h[0] : h);
  return m ? m[1] : null;
}

async function verifyIdToken(token) {
  const pid = projectId();
  if (!pid) throw new AccessError(500, 'server_not_configured');
  if (emulated()) {
    // The Auth emulator signs nothing; accept its tokens for this demo- project only.
    let c = null;
    try { c = decodeJwt(token); } catch { /* not a JWT */ }
    if (!c || !c.sub || c.aud !== pid) throw new AccessError(401, 'invalid_token');
    return c;
  }
  try {
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: `https://securetoken.google.com/${pid}`,
      audience: pid,
      algorithms: ['RS256'],
    });
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) throw new Error('sub');
    return payload;
  } catch {
    throw new AccessError(401, 'invalid_token');
  }
}

async function readAccessFields(uid, token) {
  const pid = projectId();
  const base = emulated()
    ? `http://${process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080'}/v1`
    : 'https://firestore.googleapis.com/v1';
  const url = `${base}/projects/${encodeURIComponent(pid)}/databases/(default)/documents/users/${encodeURIComponent(uid)}`
    + '?mask.fieldPaths=approved&mask.fieldPaths=disabled';
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  if (r.status === 404) return { approved: false, disabled: false, exists: false };
  if (r.status === 401 || r.status === 403) throw new AccessError(403, 'firestore_denied');
  if (!r.ok) throw new AccessError(503, 'firestore_unavailable');
  const doc = await r.json();
  const f = doc.fields || {};
  return { approved: f.approved?.booleanValue === true, disabled: f.disabled?.booleanValue === true, exists: true };
}

/** Resolves with { uid, full, approved, disabled } or throws AccessError. */
export async function checkAccess(req) {
  const token = bearer(req);
  if (!token) throw new AccessError(401, 'signed_out');
  const claims = await verifyIdToken(token);
  const a = await readAccessFields(claims.sub, token);
  return { uid: claims.sub, full: a.approved && !a.disabled, approved: a.approved, disabled: a.disabled };
}
