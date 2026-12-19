// Serves one natural voice's clips (MP3). Shared by api/course-audio.js (Thorsten) and the
// function of every other voice (see VOICES in src/lib/audio-key.js and docs/AUDIO.md).
//
// Clips of the sample lessons (the voice's public-ids file) are public. Every other clip needs the
// same access as the full course: "Authorization: Bearer <Firebase ID token>" of an approved,
// not disabled account (access.js).
//
// 200  the clip. Public clips: cached by browsers and Vercel's CDN. Protected clips: "private",
//      so only the learner's own browser keeps a copy (ids are content hashes, so it never goes stale).
// 400  malformed id · 401 not signed in / bad token · 403 no full access · 404 no such clip
//
// Access answers are remembered per account for 5 minutes per server instance, so playing many
// clips doesn't read Firestore every time. Revoking access applies within those 5 minutes (the
// course page itself switches to the demo at once).
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { checkAccess, AccessError } from './access.js';

const ID = /^[0-9a-f]{14}$/;
const TTL = 5 * 60 * 1000;
const seen = new Map(); // token → { full, until }

function send(res, status, body, headers = {}) {
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(body);
}
const fail = (res, status, error) => send(res, status, JSON.stringify({ error }), {
  'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
});

async function fullAccess(req) {
  const key = req.headers.authorization || '';
  const hit = seen.get(key);
  if (hit && hit.until > Date.now()) return hit.full;
  const a = await checkAccess(req); // throws AccessError for missing or invalid tokens
  if (seen.size > 500) seen.clear();
  seen.set(key, { full: a.full, until: Date.now() + TTL });
  return a.full;
}

/** clips: URL of the voice's clip folder (ending in /); publicIds: URL of its public-ids JSON file. */
export function clipHandler(clips, publicIds) {
  let PUBLIC;
  try { PUBLIC = new Set(JSON.parse(readFileSync(publicIds, 'utf8'))); } catch { PUBLIC = new Set(); }
  return async function handler(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'method_not_allowed');
    const id = new URL(req.url, 'http://x').searchParams.get('id') || '';
    if (!ID.test(id)) return fail(res, 400, 'bad_id');

    const isPublic = PUBLIC.has(id);
    if (!isPublic) {
      try {
        if (!(await fullAccess(req))) return fail(res, 403, 'no_full_access');
      } catch (e) {
        if (e instanceof AccessError) return fail(res, e.status, e.code);
        console.error('[course-audio] access check failed', e);
        return fail(res, 503, 'unavailable');
      }
    }

    let body;
    try {
      body = await readFile(new URL(id + '.mp3', clips));
    } catch {
      return fail(res, 404, 'no_clip');
    }
    return send(res, 200, req.method === 'HEAD' ? '' : body, {
      'Content-Type': 'audio/mpeg',
      'Content-Length': String(body.length),
      'Cache-Control': isPublic ? 'public, max-age=31536000, s-maxage=31536000, immutable' : 'private, max-age=31536000, immutable',
      ...(isPublic ? {} : { Vary: 'Authorization' }),
    });
  };
}
