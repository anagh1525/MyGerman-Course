# Audio audit: natural German voice in A1 and A2

Last full audit: 18 December 2026 (A1 127 items, A2 147 items). This is the checklist for the course audio: what every play button says, whether a recording exists for it, and what still uses the browser's own voice. How the audio works: [docs/AUDIO.md](docs/AUDIO.md).

**Result: every phrase that the course itself can speak now has a natural-voice recording, in both levels: 18,371 of 18,371 phrases (A1 11,028, A2 11,112; 3,769 appear in both levels and are recorded once).** The browser voice is only used for text that can't exist in advance (see "Still browser voice" below).

## How the audit was done

`node scripts/audio/harvest.mjs --report` opens each level in a headless browser and collects everything the course can say:

1. the lesson data and the shared question banks;
2. every `[data-say]` element of the rendered page;
3. **the course run for real**: every lesson opened, every part shown, every play button pressed (vocabulary, examples, notes, dialogues, role-plays, grammar, homework, revisions, exams, listening, the alphabet, number, price and keypad games, plus the Plan, Grammar, How and Progress tabs), recording what the course's speech function was asked to say;
4. every seeded exam built 4,000 times, so every price, time and number an exam can ask is found;
5. the number, price and keypad games' full ranges.

Each phrase's clip id is checked against `course-audio/clips/`. `npm run audio:status` repeats the check after any course change (exit code 1 if anything is missing).

## Coverage checklist

"Recorded before" is the state on `main` before this audit (8,394 clips, A1 only). A phrase can appear in several weeks, so the rows add up to more than the totals.

| A1 | Phrases | Recorded before | Recorded now | Status |
|---|---:|---:|---:|---|
| Week 1 | 425 | 425 | 425 | ✅ complete |
| Week 2 | 484 | 481 | 484 | ✅ complete |
| Week 3 | 501 | 498 | 501 | ✅ complete |
| Week 4 | 1,977 | 1,457 | 1,977 | ✅ complete |
| Week 5 | 558 | 556 | 558 | ✅ complete |
| Week 6 | 564 | 562 | 564 | ✅ complete |
| Week 7 | 624 | 563 | 624 | ✅ complete |
| Week 8 | 749 | 533 | 749 | ✅ complete |
| Week 9 | 1,096 | 597 | 1,096 | ✅ complete |
| Week 10 | 581 | 579 | 581 | ✅ complete |
| Week 11 | 597 | 595 | 597 | ✅ complete |
| Week 12 | 609 | 606 | 609 | ✅ complete |
| Week 13 | 655 | 651 | 655 | ✅ complete |
| Week 14 | 682 | 680 | 682 | ✅ complete |
| Week 15 | 649 | 647 | 649 | ✅ complete |
| Week 16 | 665 | 662 | 665 | ✅ complete |
| Week 17 | 879 | 876 | 879 | ✅ complete |
| Week 18 | 1,825 | 1,825 | 1,825 | ✅ complete |
| Week 19 | 55 | 44 | 55 | ✅ complete |
| Grammar tab (glossary) | 1,819 | 305 | 1,819 | ✅ complete |
| Grammar tab (lesson rules) | 1,818 | 304 | 1,818 | ✅ complete |
| Number, price and keypad games | 1,523 | 1,511 | 1,523 | ✅ complete |
| Page | 1 | 1 | 1 | ✅ complete |
| Shared question banks | 1,365 | 1,364 | 1,365 | ✅ complete |
| Voice test | 2 | 2 | 2 | ✅ complete |

| A2 | Phrases | Recorded before | Recorded now | Status |
|---|---:|---:|---:|---|
| Week 1 | 431 | 104 | 431 | ✅ complete |
| Week 2 | 508 | 105 | 508 | ✅ complete |
| Week 3 | 507 | 99 | 507 | ✅ complete |
| Week 4 | 517 | 92 | 517 | ✅ complete |
| Week 5 | 549 | 115 | 549 | ✅ complete |
| Week 6 | 569 | 91 | 569 | ✅ complete |
| Week 7 | 574 | 105 | 574 | ✅ complete |
| Week 8 | 616 | 113 | 616 | ✅ complete |
| Week 9 | 614 | 129 | 614 | ✅ complete |
| Week 10 | 668 | 116 | 668 | ✅ complete |
| Week 11 | 725 | 128 | 725 | ✅ complete |
| Week 12 | 667 | 133 | 667 | ✅ complete |
| Week 13 | 710 | 140 | 710 | ✅ complete |
| Week 14 | 730 | 137 | 730 | ✅ complete |
| Week 15 | 744 | 125 | 744 | ✅ complete |
| Week 16 | 777 | 124 | 777 | ✅ complete |
| Week 17 | 776 | 126 | 776 | ✅ complete |
| Week 18 | 783 | 133 | 783 | ✅ complete |
| Week 19 | 822 | 132 | 822 | ✅ complete |
| Week 20 | 846 | 128 | 846 | ✅ complete |
| Week 21 | 2,207 | 354 | 2,207 | ✅ complete |
| Week 22 | 178 | 9 | 178 | ✅ complete |
| Grammar tab (glossary) | 1,819 | 305 | 1,819 | ✅ complete |
| Grammar tab (lesson rules) | 2,052 | 317 | 2,052 | ✅ complete |
| Number, price and keypad games | 1,523 | 1,511 | 1,523 | ✅ complete |
| Page | 1 | 1 | 1 | ✅ complete |
| Shared question banks | 1,839 | 389 | 1,839 | ✅ complete |
| Voice test | 2 | 2 | 2 | ✅ complete |

## What was missing, and why

| Where | Missing before | Cause | Fixed by |
|---|---:|---|---|
| **A2, all weeks** | 8,869 of 11,112 | A2 was never recorded: the recording script only read the A1 course. Week 1, Lesson 2 had 0 of its own phrases recorded (only words shared with A1 played naturally). | The script now reads every level in `COURSES`; all made. |
| Grammar tab, both levels | 1,514 | The glossary and the lesson-rule cards are drawn when the tab opens, after the old script had looked. | The script opens every tab and presses its buttons. |
| A1 exams, Weeks 4, 7, 8, 9, 19 | 1,121 | Exam listening with random prices and times ("Das macht achtzehn Euro zwanzig.", "Der Zug fährt um …") was built only once, so only one variant per question was recorded. | Every seeded exam is built 4,000 times; all variants recorded. |
| Prices of 1 euro (A1 and A2 games, A1 Week 4 exam) | 12 | The course said "eins Euro" (see below). | Fixed text, new clips. |
| A1 Week 2 exam, phone-number games | random | Phone numbers are random (millions of variants). | Recorded in pieces ("Meine Nummer ist null", each digit); the player joins the pieces' clips. |
| A2 two-voice dialogues | 0 of their turns | The course plays these turn by turn, so a clip of the whole dialogue would never be asked for. | Turns are recorded separately (and with two natural voices, alternate voices). |

### Wrong or doubtful speech found and fixed

- **"eins Euro …" → "ein Euro …"**: prices of 1 euro were read "eins Euro vierzig" (wrong German) by the price game and the exams, in both levels. Fixed in the course (`priceWords`) and re-recorded. *The two Claude artifacts still have the old line; it is fixed on the website. Sync both artifacts when convenient.*
- **English grammar labels in play buttons** ("gefallen + dative", "Angst haben vor + Dat.", "bekommen + Partizip II", "kein + noun", "BWL"): the voice read the English words with German sounds. 37 clips now say the German terms (Dativ, Akkusativ, Partizip zwei, Nomen, Beh-Weh-Ell) through the new `expand` list in `scripts/audio/lexicon.json`, used by every voice.
- No incorrect mappings were found: a clip id is a hash of the exact phrase, so a button can only get the clip of its own text or none.

## Pronunciation check (Whisper speech recognition)

827 new clips were transcribed by Whisper large-v3-turbo and compared with the course text: all 327 new clips of A2 Week 1 and a random 500 of the others. 139 were flagged; on review:

- 10 "nothing heard" flags were the checker's batching (transcribed one by one, all 10 were correct);
- about 60 were spelling differences of the recogniser (prices written "18,20 €", hyphenated syllables "an-ge-kommen", "neustarten");
- English text with a play button (for example model answers "Five years ago", "Update") is read with German sounds. Those buttons appear only after a listening answer, in English, and were the same with the browser voice; left as they are;
- grammar labels with English words: fixed (above).

No German word was found mispronounced by the voice. Full report of the sample: `.scratch/check-new.json` (not committed; regenerate with `scripts/audio/check.py --only …`).

## Still browser voice (cannot be recorded in advance)

| What | Why | What the learner hears |
|---|---|---|
| "Hear mine" in homework, and the homework check showing your own answer | The learner's own text | Browser voice |
| "Better:" corrections written by the AI tutor | Generated per answer | Browser voice (corrections that match the course's model answer play the recording) |
| Guests pressing play in locked lessons | Clips need an approved account | Browser voice |
| Any loading or playback error (offline, blocked audio) | Safety net | Browser voice |

The browser voice therefore stays installed as the fallback. Removing it would make these buttons silent. A way to remove it completely later would be a natural voice running inside the browser for these few cases (a ~60 MB download per device); not done.

## Voices and licences

| Voice | Use | Licence | Status |
|---|---|---|---|
| Thorsten (Piper `de_DE-thorsten-medium`, male) | All 18,371 phrases | Recordings CC0, model MIT; clips are ours | Live after merge |
| Female voice (Kyutai Pocket TTS, German model) | Male/female choice; second speaker in A2 dialogues | Model CC BY 4.0 (credit Kyutai); preset voices CC BY 4.0 or CC0; Kerstin recordings CC0 | Waiting for the voice choice |

Rejected for the female voice: Piper Kerstin (built on a non-commercial voice), Piper Ramona and MLS (failed the recognition check), Piper Eva K (clear but low fidelity), Qwen3-TTS (no German preset, slow), Chatterbox (retired, watermarked), XTTS and F5 (non-commercial). Samples: project files `german-website/audio-audit/voice-samples/`.

## Playback, caching, storage, devices and cost

- **Playback controls**: 1× plays the recording; ¾×, ½× and "slow" slow it down with the pitch kept; the stop button stops clips and joined pieces; the voice menu lists the natural voices first and remembers the choice per browser (old saved choices still work).
- **Caching**: public sample clips are cached by Vercel's CDN and the browser for a year; other clips are cached privately by the learner's browser (`private, immutable`) and in memory (last 400). A replay never downloads again.
- **Storage permissions**: unchanged. Sample-lesson and glossary clips are public (their text is already in the public demo); everything else needs an approved, not disabled account. A2 clips are all protected. Tested: guests get A1 Week 1 clips and are refused A2 clips.
- **Size**: 18,371 MP3 clips, 147 MB, served by one function (limit 250 MB). A second voice gets its own function, so each stays under the limit.
- **Devices**: plain MP3 in an `<audio>` element (Chrome, Edge, Firefox, Safari on Mac, iPhone and iPad, Android). iOS: the first tap unlocks audio so dialogues and joined pieces play on. Tested here in headless Chromium; Safari behaviour is unchanged from the version that is live now.
- **Cost**: $0. Clips are made once, offline, for free (about 45 minutes for 10,000 Thorsten clips on 4 CPU cores). Serving uses the free Vercel Hobby allowance (1,000,000 function calls and 100 GB transfer a month); a learner who plays every phrase of both levels downloads at most about 147 MB once. No per-play or per-month audio service.

## Tests

| Test | Result |
|---|---|
| `npm run audio:status` (every phrase of A1 and A2 has a clip) | ✅ 0 missing |
| `npm run test:audio` (new): A1 Week 1 Lesson 2 as a guest and A2 Week 1 Lesson 2 as an approved account; every play button served by the API; buttons pressed in a real browser play clips with no browser speech; A2 two-voice dialogue; random phone number from pieces; fallback for typed text | ✅ 17 of 17 |
| `npm run test:e2e`, `npm run test:a2`, `npm run test:revision` | ✅ all passed |
| `npm run audit:course`, `npm run audit:a2` | ✅ no problems |

## Remaining limitations

- Text the learner writes and the AI tutor's corrections use the browser voice (above).
- A few English model answers have a play button and are read with German sounds (unchanged course behaviour).
- Recognition checked a sample (827 of 9,990 new clips), not every clip; a full check takes about 5 hours (`scripts/audio/check.py`).
- After every course change: `npm run audio:harvest`, `generate.py` (and `generate_pocket.py` for the female voice), `npm run audio:status`. New phrases play with the browser voice until then.
