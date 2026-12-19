// GET /api/course-audio?id=<clip id> — one clip of the Thorsten voice (MP3), see docs/AUDIO.md.
// The rules (public sample clips, approved accounts for the rest, caching) are in _lib/clips.js.
import { clipHandler } from './_lib/clips.js';

export default clipHandler(new URL('../course-audio/clips/', import.meta.url), new URL('../course-audio/public-ids.json', import.meta.url));
