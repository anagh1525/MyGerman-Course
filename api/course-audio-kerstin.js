// Clips of the female voice (Kerstin, Pocket TTS); same rules as api/course-audio.js.
import { clipHandler } from './_lib/clips.js';

export default clipHandler(new URL('../course-audio/clips-kerstin/', import.meta.url), new URL('../course-audio/public-ids-kerstin.json', import.meta.url));
