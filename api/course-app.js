// GET /api/course-app — the full course, for approved accounts only.
// GET /api/course-app?level=a2 — the same for the A2 course (same access check).
//
// Request:  Authorization: Bearer <Firebase ID token>   (sent by src/pages/course-bridge.js)
// 200       the full course script (every lesson, revision and exam)
// 304       the browser's cached copy is still current (checked after the access check)
// 401       not signed in, or the token is invalid or expired
// 403       signed in, but no full access: { access: 'pending' | 'disabled' }
//
// The access check runs on every request (see _lib/access.js), so the browser cache can never
// bypass it: the response is "private, no-cache", which makes the browser ask again each time.
import { checkAccess, AccessError } from './_lib/access.js';
import { COURSES, loadFullPayload } from '../scripts/course-lib.mjs';

function send(res, status, body, headers = {}) {
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
});

export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Vary', 'Authorization');
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method_not_allowed' });

  let access;
  try {
    access = await checkAccess(req);
  } catch (e) {
    if (e instanceof AccessError) return json(res, e.status, { error: e.code });
    console.error('[course-app] access check failed', e);
    return json(res, 503, { error: 'unavailable' });
  }
  if (!access.full) return json(res, 403, { error: 'no_full_access', access: access.disabled ? 'disabled' : 'pending' });

  const level = new URL(req.url || '/', 'http://x').searchParams.get('level') || 'a1';
  if (!Object.hasOwn(COURSES, level)) return json(res, 404, { error: 'no_such_level' });
  const { body, etag } = loadFullPayload(level);
  const headers = {
    'Content-Type': 'text/javascript; charset=utf-8',
    'Cache-Control': 'private, no-cache',
    ETag: etag,
  };
  const inm = req.headers['if-none-match'];
  if (inm && inm.split(',').map((s) => s.trim()).includes(etag)) return send(res, 304, '', headers);
  return send(res, 200, req.method === 'HEAD' ? '' : body, headers);
}
