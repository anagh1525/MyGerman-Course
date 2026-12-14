// Natural German voice for the course: plays pre-recorded clips (Piper "Thorsten", see docs/AUDIO.md)
// instead of the browser's speech synthesis.
//
// The course's speech function (TTS.speak) asks window.__dkAudio.speak() first; the hooks are added
// at build time by scripts/course-lib.mjs. For each phrase:
//   - the clip id is a hash of the phrase (src/lib/audio-key.js), fetched from /api/course-audio:
//     sample-lesson clips for anyone, all other clips only for approved accounts (ID token);
//   - no clip (text the learner typed, random phone numbers), no access, or any loading or playback
//     error → the course's own browser speech plays instead, exactly as before;
//   - 1× plays the clip as recorded; ¾×, ½× and the "slow" buttons slow it down with the pitch kept.
// The voice menu gets "Thorsten (natural voice)" as the first entry; picking a device voice
// switches back to browser speech. The choice is remembered in this browser.
import { audioKey, audioId, VOICE } from './audio-key.js';

const PREF = 'deutschkurs.voice.v1';
const NATURAL = 'dk:natural';
const API = '/api/course-audio?id=';
const MAX_CACHED = 400;
// 50 ms of silence, played once on the first tap so iOS lets later clips start without a tap.
const SILENCE = 'data:audio/mpeg;base64,//NAxAAAAANIAAAAAExBTUUzLjEwMFVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80LEWwAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80DEpAAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQsSjAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==';

function readPref() {
  try { return localStorage.getItem(PREF) !== 'device'; } catch { return true; }
}
function writePref(natural) {
  try { localStorage.setItem(PREF, natural ? 'natural' : 'device'); } catch { /* private mode: keep for this visit */ }
}

/**
 * Installs window.__dkAudio. getToken: () => Promise<string|null> for the signed-in account, or null
 * for guests (they get the sample-lesson clips only).
 */
export function initCourseAudio({ getToken = null } = {}) {
  if (typeof Audio === 'undefined' || typeof fetch === 'undefined') return;
  let natural = readPref();
  const audio = new Audio();
  audio.preload = 'auto';
  for (const k of ['preservesPitch', 'webkitPreservesPitch', 'mozPreservesPitch']) if (k in audio) audio[k] = true;

  const cache = new Map(); // id → Promise<objectURL|null>
  const misses = new Set(); // ids with no clip (or no access): straight to browser speech
  let pending = null; // { done } of the clip that is playing

  function load(id) {
    if (cache.has(id)) {
      const p = cache.get(id);
      cache.delete(id); cache.set(id, p); // most recently used last
      return p;
    }
    const p = (async () => {
      const headers = {};
      if (getToken) {
        const t = await getToken().catch(() => null);
        if (t) headers.Authorization = 'Bearer ' + t;
      }
      const r = await fetch(API + id, { headers });
      if (r.status === 404 || r.status === 401 || r.status === 403) { misses.add(id); return null; }
      if (!r.ok) throw new Error('clip ' + r.status);
      return URL.createObjectURL(await r.blob());
    })().catch(() => { cache.delete(id); return null; });
    cache.set(id, p);
    while (cache.size > MAX_CACHED) {
      const [oldId, old] = cache.entries().next().value;
      cache.delete(oldId);
      old.then((u) => { if (u) URL.revokeObjectURL(u); });
    }
    return p;
  }

  function stop() {
    if (pending) { const p = pending; pending = null; p.done(false); }
    audio.onended = audio.onerror = null;
    try { audio.pause(); } catch { /* nothing playing */ }
  }

  // Unlock playback on iOS/Safari with the first tap or key press.
  let unlocked = false;
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;
    if (audio.src) return;
    audio.src = SILENCE;
    audio.play().then(() => audio.pause()).catch(() => {});
  };
  document.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  document.addEventListener('keydown', unlock, { capture: true });

  // Start loading a clip as soon as the pointer or focus reaches a play button.
  const warm = (e) => {
    if (!natural) return;
    const t = e.target && e.target.closest && e.target.closest('[data-say]');
    if (!t) return;
    const key = audioKey(t.getAttribute('data-say'));
    if (key) { const id = audioId(VOICE, key); if (!misses.has(id)) load(id); }
  };
  document.addEventListener('pointerover', warm, { passive: true });
  document.addEventListener('focusin', warm);

  /** Called by TTS.speak. Returns a Promise when a clip will be tried, or null for browser speech. */
  function speak(tts, text, opt) {
    if (!natural || opt.__dkDevice) return null;
    stop(); // a clip may still be playing, whichever voice speaks next
    const key = audioKey(text);
    if (!key) return null;
    const id = audioId(VOICE, key);
    if (misses.has(id)) return null;

    try { speechSynthesis.cancel(); } catch { /* no speech synthesis */ }
    const my = ++tts.seq;
    tts.mark(opt.btn);
    const rate = tts.rate(opt.slow);
    return new Promise((resolve) => {
      let settled = false, timer = 0;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (pending && pending.done === done) pending = null;
        if (tts.seq === my) tts.mark(null);
        resolve(ok);
      };
      const fallback = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (pending && pending.done === done) pending = null;
        if (tts.seq !== my) return resolve(false);
        resolve(tts.speak(text, Object.assign({}, opt, { __dkDevice: true })));
      };
      pending = { done };
      load(id).then((url) => {
        if (settled || tts.seq !== my) return done(false);
        if (!url) return fallback();
        audio.onended = () => done(true);
        audio.onerror = () => fallback();
        audio.onloadedmetadata = () => {
          const secs = (audio.duration || 10) / audio.playbackRate;
          clearTimeout(timer);
          timer = setTimeout(() => done(true), secs * 1000 + 3000);
        };
        audio.src = url;
        audio.playbackRate = rate >= 0.9 ? 1 : rate / 0.95;
        audio.defaultPlaybackRate = audio.playbackRate;
        const p = audio.play();
        if (p && p.catch) p.catch((e) => { if (e && e.name === 'AbortError') return; fallback(); });
      });
    });
  }

  /** Renders the voice menus and status line (replaces the course's own voiceUI). */
  function voiceUI(tts, esc) {
    const device = tts.voices.map((v) => `<option value="${esc(v.voiceURI)}">${esc(v.name)} · ${esc(v.lang)}</option>`).join('');
    document.querySelectorAll('.voice-select').forEach((sel) => {
      sel.disabled = false;
      sel.innerHTML = `<option value="${NATURAL}">Thorsten · natural German voice</option>` + device;
      sel.value = natural || !tts.voice ? NATURAL : tts.voice.voiceURI;
    });
    const dev = tts.voice ? `${tts.voice.name} (${tts.voice.lang})` : (tts.ok ? 'your device’s default voice' : null);
    const msg = natural
      ? 'Using Thorsten, a natural German voice recorded for this course. '
        + (dev ? `Anything without a recording, like text you type, uses ${dev}.` : 'Anything without a recording, like text you type, can’t be read aloud in this browser.')
      : `Using ${dev || 'no voice: this browser can’t play speech'}. Choose “Thorsten · natural German voice” for recorded audio.`;
    document.querySelectorAll('.voice-status').forEach((el) => { el.textContent = msg; });
    return true;
  }

  /** The voice menu changed. Returns true when the natural voice was chosen. */
  function chooseVoice(value) {
    natural = value === NATURAL;
    writePref(natural);
    if (!natural) stop();
    return natural;
  }

  /** A lesson opened: load the first few clips of the part on screen. */
  function prefetchLesson(lessonId) {
    if (!natural) return;
    setTimeout(() => {
      const sec = document.querySelector(`.lesson[data-lesson="${CSS.escape(lessonId)}"]`);
      if (!sec) return;
      const els = [...sec.querySelectorAll('.sheet:not([hidden]) [data-say]')].slice(0, 4);
      for (const el of els) {
        const key = audioKey(el.getAttribute('data-say'));
        if (key) { const id = audioId(VOICE, key); if (!misses.has(id)) load(id); }
      }
    }, 300);
  }

  window.__dkAudio = { speak, stop, voiceUI, chooseVoice, prefetchLesson, voice: VOICE };
}
