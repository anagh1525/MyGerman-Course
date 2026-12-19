// Shared by the audio build scripts (Node) and the course page (browser), so both turn a German
// phrase into the same clip id.
//
// key   the phrase as the course speaks it, tidied: Unicode NFC, "…" removed (the course strips it
//       before speaking too), whitespace collapsed.
// id    a 14-hex-digit hash of the voice name and the key. Changing the voice changes every id, so
//       browsers never mix old and new clips.

/**
 * The natural voices. `voice` names the model a voice's clips were made with (it is part of every clip
 * id); `api` serves its clips (one Vercel function per voice, so each stays under the size limit);
 * `dir` is its clip folder in course-audio/. The first voice is the default.
 */
export const VOICES = [
  { key: 'thorsten', voice: 'de_DE-thorsten-medium@fd270eb3', name: 'Thorsten', kind: 'male', api: '/api/course-audio', dir: 'clips', publicIds: 'public-ids.json' },
  { key: 'kerstin', voice: 'pocket-tts-german_24l@3e82814a|kerstin-ref-1', name: 'Kerstin', kind: 'female', api: '/api/course-audio-kerstin', dir: 'clips-kerstin', publicIds: 'public-ids-kerstin.json', pocket: { language: 'german_24l', voice: 'scripts/audio/voices/kerstin-ref.wav' } },
];

/** The default voice (Piper model and the first 8 hex digits of its file hash). */
export const VOICE = VOICES[0].voice;

export function audioKey(text) {
  return String(text == null ? '' : text).normalize('NFC').replace(/…/g, ' ').replace(/\s+/g, ' ').trim();
}

// cyrb53 (public domain): a fast 53-bit string hash. Collisions are negligible for a few thousand phrases.
function cyrb53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function audioId(voice, text) {
  return cyrb53(voice + '|' + audioKey(text)).toString(16).padStart(14, '0');
}
