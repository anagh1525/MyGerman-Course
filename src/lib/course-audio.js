// Natural German voices for the course: plays pre-recorded clips (see VOICES in audio-key.js and
// docs/AUDIO.md) instead of the browser's speech synthesis.
//
// The course's speech function (TTS.speak) asks window.__dkAudio.speak() first; the hooks are added
// at build time by scripts/course-lib.mjs. For each phrase:
//   - the clip id is a hash of the phrase (src/lib/audio-key.js), fetched from /api/course-audio:
//     sample-lesson clips for anyone, all other clips only for approved accounts (ID token);
//   - random text made of pieces (phone numbers, the keypad) plays the clips of its comma-separated
//     pieces one after another;
//   - no clip (text the learner typed), no access, or any loading or playback error → the course's
//     own browser speech plays instead, exactly as before;
//   - two-voice dialogues (TTS.turns) give every second turn the other natural voice, when there is one;
//   - 1× plays the clip as recorded; ¾×, ½× and the "slow" buttons slow it down with the pitch kept.
// The voice menu lists the natural voices first; picking a device voice switches back to browser
// speech. The choice is remembered in this browser.
import { audioKey, audioId, VOICES } from './audio-key.js';

const PREF = 'deutschkurs.voice.v1';
const NATURAL = 'dk:natural:'; // + voice key, in the voice menu
const MAX_CACHED = 400;
// 50 ms of silence, played once on the first tap so iOS lets later clips start without a tap.
const SILENCE = 'data:audio/mpeg;base64,//NAxAAAAANIAAAAAExBTUUzLjEwMFVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80LEWwAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVMQU1FMy4xMDBVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80DEpAAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQsSjAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVQ==';

const voiceOf = (key) => VOICES.find((v) => v.key === key) || null;
/** The saved choice: a natural voice, or null for the device's voice. ('natural' was the only voice before.) */
function readPref() {
  let v = null;
  try { v = localStorage.getItem(PREF); } catch { /* storage blocked */ }
  if (v === 'device') return null;
  return (v && v.startsWith('natural:') && voiceOf(v.slice(8))) || VOICES[0];
}
function writePref(voice) {
  try { localStorage.setItem(PREF, voice ? 'natural:' + voice.key : 'device'); } catch { /* private mode: keep for this visit */ }
}

/**
 * Installs window.__dkAudio. getToken: () => Promise<string|null> for the signed-in account, or null
 * for guests (they get the sample-lesson clips only).
 */
export function initCourseAudio({ getToken = null } = {}) {
  if (typeof Audio === 'undefined' || typeof fetch === 'undefined') return;
  let natural = readPref(); // the chosen natural voice, or null
  const audio = new Audio();
  audio.preload = 'auto';
  for (const k of ['preservesPitch', 'webkitPreservesPitch', 'mozPreservesPitch']) if (k in audio) audio[k] = true;

  // Keys are `${voice.key}:${clip id}`.
  const cache = new Map(); // key → Promise<objectURL|null>
  const misses = new Set(); // keys with no clip (or no access): straight to browser speech
  const ck = (voice, id) => voice.key + ':' + id;
  let pending = null; // { done } of the clip that is playing

  function load(voice, id) {
    const k = ck(voice, id);
    if (cache.has(k)) {
      const p = cache.get(k);
      cache.delete(k); cache.set(k, p); // most recently used last
      return p;
    }
    const p = (async () => {
      const headers = {};
      if (getToken) {
        const t = await getToken().catch(() => null);
        if (t) headers.Authorization = 'Bearer ' + t;
      }
      const r = await fetch(voice.api + '?id=' + id, { headers });
      if (r.status === 404 || r.status === 401 || r.status === 403) { misses.add(k); return null; }
      if (!r.ok) throw new Error('clip ' + r.status);
      return URL.createObjectURL(await r.blob());
    })().catch(() => { cache.delete(k); return null; });
    cache.set(k, p);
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
    if (key) { const id = audioId(natural.voice, key); if (!misses.has(ck(natural, id))) load(natural, id); }
  };
  document.addEventListener('pointerover', warm, { passive: true });
  document.addEventListener('focusin', warm);

  /**
   * Random text such as phone numbers ("Meine Nummer ist null, fünf, eins …") and the phone keypad
   * has no clip of its own, but its comma-separated pieces do (scripts/audio/harvest-page.mjs).
   * Returns the pieces' keys, or null for text that isn't made of pieces. Splits the text as the
   * course passes it ("…" marks a pause between groups of digits), before audioKey() tidies it.
   */
  function piecesOf(text) {
    const parts = String(text).split(/,\s+|\s*…\s*/).map((p) => audioKey(p).replace(/[.!?]+$/, '').trim()).filter(Boolean);
    return parts.length > 1 ? parts : null;
  }

  /** The object URLs to play for a phrase: its own clip, or its pieces' clips; null for browser speech. */
  async function urlsFor(voice, id, parts) {
    if (!misses.has(ck(voice, id))) {
      const url = await load(voice, id);
      if (url) return [url];
    }
    if (!parts) return null;
    const ids = parts.map((p) => audioId(voice.voice, p));
    if (ids.some((i) => misses.has(ck(voice, i)))) return null;
    const urls = await Promise.all(ids.map((i) => load(voice, i)));
    return urls.every(Boolean) ? urls : null;
  }

  /**
   * Clips for a phrase in the wanted voice, else in another natural voice (a female clip that was left
   * out because a check found it unclear gets the male one), else null for browser speech.
   */
  async function clipsFor(voice, key, parts) {
    for (const v of [voice, ...VOICES.filter((x) => x !== voice)]) {
      const urls = await urlsFor(v, audioId(v.voice, key), parts);
      if (urls) return urls;
    }
    return null;
  }

  /** The voice for a phrase: the chosen one, or for every second turn of a dialogue the other one. */
  function voiceFor(opt) {
    if (opt.turn !== 1 || VOICES.length < 2) return natural;
    return VOICES.find((v) => v !== natural) || natural;
  }

  /** Called by TTS.speak. Returns a Promise when a clip will be tried, or null for browser speech. */
  function speak(tts, text, opt) {
    if (!natural || opt.__dkDevice) return null;
    stop(); // a clip may still be playing, whichever voice speaks next
    const key = audioKey(text);
    if (!key) return null;
    const voice = voiceFor(opt);
    const parts = piecesOf(text);
    if (!parts && VOICES.every((v) => misses.has(ck(v, audioId(v.voice, key))))) return null;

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
      clipsFor(voice, key, parts).then((urls) => {
        if (settled || tts.seq !== my) return done(false);
        if (!urls) return fallback();
        let i = 0;
        const next = () => {
          if (settled || tts.seq !== my) return;
          if (i >= urls.length) return done(true);
          const url = urls[i++];
          let moved = false;
          const advance = () => { if (moved) return; moved = true; clearTimeout(timer); next(); };
          audio.onended = advance;
          // An error before anything was heard: the browser voice says it all. Later: skip on.
          audio.onerror = () => (i === 1 ? fallback() : advance());
          audio.onloadedmetadata = () => {
            const secs = (audio.duration || 10) / audio.playbackRate;
            clearTimeout(timer);
            timer = setTimeout(advance, secs * 1000 + 3000);
          };
          audio.src = url;
          audio.playbackRate = rate >= 0.9 ? 1 : rate / 0.95;
          audio.defaultPlaybackRate = audio.playbackRate;
          const p = audio.play();
          if (p && p.catch) p.catch((e) => { if (e && e.name === 'AbortError') return; if (i === 1) fallback(); else advance(); });
        };
        next();
      });
    });
  }

  /** Renders the voice menus and status line (replaces the course's own voiceUI). */
  function voiceUI(tts, esc) {
    const device = tts.voices.map((v) => `<option value="${esc(v.voiceURI)}">${esc(v.name)} · ${esc(v.lang)}</option>`).join('');
    const label = (v) => `${v.name} · natural German voice` + (VOICES.length > 1 ? ` (${v.kind})` : '');
    const nat = VOICES.map((v) => `<option value="${NATURAL}${esc(v.key)}">${esc(label(v))}</option>`).join('');
    document.querySelectorAll('.voice-select').forEach((sel) => {
      sel.disabled = false;
      sel.innerHTML = nat + device;
      sel.value = natural ? NATURAL + natural.key : tts.voice ? tts.voice.voiceURI : NATURAL + VOICES[0].key;
    });
    const dev = tts.voice ? `${tts.voice.name} (${tts.voice.lang})` : (tts.ok ? 'your device’s default voice' : null);
    const other = natural && VOICES.find((v) => v !== natural);
    const msg = natural
      ? `Using ${natural.name}, a natural German voice recorded for this course.`
        + (other ? ` Dialogues with two people use ${other.name} for the second speaker.` : '')
        + (dev ? ` Anything without a recording, like text you type, uses ${dev}.` : ' Anything without a recording, like text you type, can’t be read aloud in this browser.')
      : `Using ${dev || 'no voice: this browser can’t play speech'}. Choose a natural German voice for recorded audio.`;
    document.querySelectorAll('.voice-status').forEach((el) => { el.textContent = msg; });
    return true;
  }

  /** The voice menu changed. Returns true when a natural voice was chosen. */
  function chooseVoice(value) {
    natural = String(value).startsWith(NATURAL) ? voiceOf(String(value).slice(NATURAL.length)) : null;
    writePref(natural);
    if (!natural) stop();
    return !!natural;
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
        if (key) { const id = audioId(natural.voice, key); if (!misses.has(ck(natural, id))) load(natural, id); }
      }
    }, 300);
  }

  window.__dkAudio = { speak, stop, voiceUI, chooseVoice, prefetchLesson, get voice() { return natural ? natural.voice : null; } };
}
