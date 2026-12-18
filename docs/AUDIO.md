# Natural German voice (audio clips)

Every German phrase in both levels (A1 and A2) plays as a recorded clip in a natural native voice instead of the browser's robotic text-to-speech. The browser voice stays as the fallback, so nothing ever goes silent. What is covered, lesson by lesson, and what still isn't: [AUDIO_AUDIT.md](../AUDIO_AUDIT.md).

## The voice

| | |
| --- | --- |
| Voice | **Thorsten** (male, neutral, de-DE), recorded by Thorsten Müller ([Thorsten-Voice](https://www.thorsten-voice.de/)) |
| Model | Piper `de_DE-thorsten-medium` from [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices/tree/main/de/de_DE/thorsten/medium), the December 2026 retrain from the `rdh` base, SHA-256 `fd270eb3d1ebf91d763f8a0f949b1b1bebdfefaea18c3aaf8577dd34536e064f` (pinned in `scripts/audio/generate.py`) |
| Engine | [Piper](https://github.com/OHF-voice/piper1-gpl) 1.9.1, run offline on a normal CPU |
| Clips | MP3, 32 kbps, mono, 22 kHz; silence trimmed, peak-normalised |

### Licences

| Part | Licence | Meaning for this site |
| --- | --- | --- |
| Thorsten-Voice recordings | CC0 1.0 | Public domain: any use, including commercial, no attribution required (we credit it anyway) |
| `rdh` base model the voice was fine-tuned from | trained from scratch on CC0 data (`r-dh/dutch-vl-tts`) | No restricted data anywhere in the chain |
| Piper voice model files | MIT | Commercial use and redistribution allowed. The site ships only the audio it made, not the model |
| Piper and espeak-ng (programs) | GPL-3.0 | Used only on the machine that makes the clips. The GPL covers the programs, not the audio they produce; neither program is part of the site |

Not chosen: Piper `thorsten-high` (fine-tuned from the "lessac" voice, whose recordings are licensed for research only), Coqui VITS Thorsten (Apache 2.0, but noticeably less accurate in our checks). This is a reading of the published licences, not legal advice.

## Pronunciation check

Whisper large-v3-turbo transcribed 950 clips (all 211 sample-lesson clips, 600 random lesson clips and every clip touched by a fix) and the transcripts were compared with the course text (`course-audio/check-report.json`). What it found and what was fixed:

- **Fixed in the text sent to the voice** (`scripts/audio/generate.py`): dates such as "am 3. Mai" or "vom 3. bis zum 5. Mai" were read as cardinals ("am drei Mai") and are now ordinals ("am dritten Mai"). "→" was read aloud as "Rechtspfeil" and is now a pause.
- **Respelled** (`scripts/audio/lexicon.json`): "Hi!" and "Hey!" sounded like "nein", "Ingenieur(in)" was garbled, plus "Recruiter(in)" and "Doppel-S". All 162 affected clips were remade and checked again.
- **Left as they are**: most remaining flags are the recogniser, not the voice: single spelled letters ("Beh", "Zeh"), names ("Anagh" heard as "Anak", which is how German reads it), and digits it writes differently. A full check of all clips takes about 4 hours on a 4-core CPU: `scripts/audio/check.py`.

## How it plays

- `scripts/course-lib.mjs` adds five small hooks to the course at build time (the course source stays untouched): its speech function first asks `window.__dkAudio` (`src/lib/course-audio.js`) for a clip, its stop button stops clips too, the voice menu gets **Thorsten · natural German voice** as the first entry, and opening a lesson loads its first few clips.
- A clip's id is a hash of the voice name and the phrase (`src/lib/audio-key.js`), so the build and the browser agree without a list of phrases being published. A phrase used in A1 and A2 has one clip.
- **Random text** (a phone number made up for an exam, the phone keypad) has no clip of its own; it plays the clips of its comma-separated pieces one after another ("Meine Nummer ist null", "fünf", "eins" …).
- **Two-voice dialogues** (A2 listening, `TTS.turns`): when the site has a second natural voice, every second turn uses it.
- Clips come from `/api/course-audio?id=…` (`api/course-audio.js`):
  - **sample lessons** (Week 1, Lessons 1–3, listed in `course-audio/public-ids.json`): for everyone, cached by the browser and Vercel's CDN;
  - **everything else**: only with the ID token of an approved, not disabled account (the same check as the full course). Marked `private`, so only the learner's own browser caches it.
- **Fallback to the browser voice** only for text that can't be recorded in advance (what the learner types, "Hear mine" in homework, the AI tutor's corrections), for guests on locked lessons, and on any loading or playback error.
- **Speed**: 1× plays the clip as recorded. ¾×, ½× and the "slow" buttons play it slower with the pitch kept (the browser's time-stretching).
- **Loading**: a clip starts downloading when the pointer or keyboard focus reaches its play button, and the first clips of a lesson load when it opens. Played clips stay cached, so replays are instant and use no data. On iPhone and iPad, the first tap unlocks audio so later clips (dialogues, auto-play) can start by themselves.
- Learners can pick a device voice in the voice menu; the choice is remembered in their browser.

## Storage and cost

- About 8,200 phrases, roughly 3¾ hours of speech, **about 60 MB** of MP3 in `course-audio/clips/`.
- A learner downloads only the clips they play, once. A whole lesson's clips are typically 0.3–1 MB.
- Hosting: the clips are part of the Vercel function bundle (limit 250 MB). Each first play of a protected clip is one function call; Vercel's free Hobby plan includes far more calls and bandwidth than a small course uses. **$0 a month** at current use. Note: the Hobby plan is for non-commercial use; a paid course needs Vercel Pro ($20 a month) regardless of audio.
- Making the clips is free: about 20 minutes on a 4-core CPU for the whole course.

## How the phrases are found

`npm run audio:harvest` (`scripts/audio/harvest.mjs` and `harvest-page.mjs`) opens each level's course in headless Chromium and collects what it can say, six ways: the lesson data and question banks, the rendered page, the course **run** lesson by lesson with every part opened and every play button pressed (also in the Plan, Grammar, How and Progress tabs, while recording what the speech function receives), every seeded exam built 4,000 times (all prices, times and numbers it can ask), and the number, price and keypad games. Questions with too many random variants (phone numbers) are recorded in pieces.

`npm run audio:status` lists phrases without a clip per level; `node scripts/audio/harvest.mjs --report` also writes `course-audio/coverage.json` (per level, week and lesson). `npm run test:audio` checks Week 1, Lesson 2 of both levels in a real browser (every play button served, no browser speech).

## Updating the clips after a course change

```
# once: tools for making and checking clips
python3 -m venv .scratch/venv && .scratch/venv/bin/pip install -r scripts/audio/requirements.txt
python3 -m venv .scratch/asr && .scratch/asr/bin/pip install faster-whisper num2words

npm run audio:harvest                                   # 1. list every phrase (needs Playwright, like the audit)
.scratch/venv/bin/python scripts/audio/generate.py      # 2. make clips for new phrases, delete unused ones
.scratch/asr/bin/python scripts/audio/check.py          # 3. optional: Whisper pronunciation check → course-audio/check-report.json
npm run audio:status                                    # shows phrases without a clip (exits 1 if any)
```

Then commit `course-audio/` with the course change. Unchanged phrases keep their clips. Phrases without a clip simply use the browser voice until you regenerate.

### Fixing a word the voice gets wrong

Add a respelling to `scripts/audio/lexicon.json`, for example `"Chef": "Schef"`, then remake the clips that contain the word: `generate.py --only ID,ID` (ids are in `course-audio/phrases.json`).

### Adding a second (female) voice

The site can offer several natural voices (male/female choice in the voice menu; two-voice dialogues use both). A voice is an entry in `VOICES` (`src/lib/audio-key.js`) with its own clip folder, public-ids file and API function:

1. Add the entry, for example `{ key: 'eve', voice: 'pocket-tts-german@1e08e6a2|eve', name: 'Eve', kind: 'female', api: '/api/course-audio-eve', dir: 'clips-eve', publicIds: 'public-ids-eve.json', pocket: { language: 'german', voice: 'eve' } }`.
2. Add `api/course-audio-eve.js` (three lines, like `api/course-audio.js`, pointing at `clips-eve/` and `public-ids-eve.json`) and its `includeFiles` entry in `vercel.json`. One function per voice keeps each under Vercel's 250 MB limit.
3. `npm run audio:harvest` (adds the voice's ids to `phrases.json`), then make the clips with Kyutai's Pocket TTS: `python3 -m venv .scratch/pocket && .scratch/pocket/bin/pip install -r scripts/audio/requirements-pocket.txt` and `.scratch/pocket/bin/python scripts/audio/generate_pocket.py --voice eve`. About 1.6× faster than real time on 4 CPU cores (roughly 5 hours for the whole course); shortest phrases first.

Pocket TTS: model CC BY 4.0 (credit "Pocket TTS by Kyutai"), the public model without voice cloning (`kyutai/pocket-tts-without-voice-cloning`). A voice made from your own CC0 recording (for example the Kerstin dataset) needs the gated model with voice cloning and a Hugging Face account.

### Changing the voice

Set the new model's hash in `scripts/audio/generate.py` and a new `VOICE` name in `src/lib/audio-key.js`. Every id changes, so regenerate all clips; browsers then fetch the new clips instead of cached old ones.

## Turning it off

Each learner can choose a device voice in the voice menu. To switch the natural voice off for everyone, remove the `initCourseAudio(...)` calls in `src/pages/course-bridge.js`: the course then uses browser speech exactly as before.
