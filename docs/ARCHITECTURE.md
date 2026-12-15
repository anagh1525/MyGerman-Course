# How it works

## The idea: extend, don't rewrite

The course artifact already had a storage layer: in Claude it saves progress to "your account" by calling `window.claude.use('db')` and `window.claude.use('user')`, and falls back to `localStorage` when that isn't available. The website keeps the course file byte-for-byte and provides those same two calls, backed by Firebase. No lesson, exercise or style was edited.

`scripts/build-course.mjs` turns `course-source/deutschkurs.html` into `course.html` by adding only:

1. A small inline stub in `<head>` that defines `window.claude.use(...)` and waits for sign-in.
2. The module `src/pages/course-bridge.js` and a slim account bar (Dashboard · name · Sign out) above the course header.
3. One line at the end of the course script that exposes read-only helpers (`window.__dk`: lesson list, scores, `openLesson`, ...) so the dashboard summary uses the course's own scoring rules, and "Resume" can open a specific lesson.
4. A few label changes, so the checker is called "AI tutor" instead of Claude.
5. Colour fallbacks for older browsers without CSS `color-mix()` (Safari before 16.2).
6. A loading screen (spinner and "Loading your course…") while the course, the access check and your progress load.
7. Speed: a lesson is drawn when it is opened, not all 125 at start-up and again after every sync (that made the page ignore clicks for 0.4–3 s). Each lesson's `prepare()` still runs for every lesson, because the mistake statistics read its result.
8. Clean addresses: the tabs live at `/course`, `/course/plan`, `/course/grammar`, `/course/progress` and `/course/how` instead of `#lesson`, `#plan`, ... Old links (`/course.html#progress`) still open the right tab and are tidied up in the address bar. On Vercel, `cleanUrls` in `vercel.json` redirects every `.html` address to its clean form; `vite.config.js` does the same for `npm run dev` and `npm run preview`.

On load, `course-bridge.js` asks for the user document, the full course and the saved progress at the same time, and puts the account's progress in the course's local copy before the course starts when it is newer, so the course draws once.

It then splits the result three ways (`scripts/course-lib.mjs`, `scripts/course-demo.mjs`):

- **`course.html`** (public): the page around the course (header, styles, plan and how-it-works views) and the sections of the sample lessons only.
- **`public/course-assets/demo-app.<hash>.js`** (public): the demo. The build parses the course script, cuts `LESSONS` down to the sample lessons (Week 1, Lessons 1–3) and drops every declaration nothing uses any more: the other lessons, revisions, exams, recall sets and question banks. About 0.3 MB instead of 2.4 MB. Where engine code still names a later lesson, that lesson is a locked stub with only its id and title.
- **The full course** (not public): the whole script plus the Week 1–2 lesson sections that aren't samples. It is never written to `dist/`. `api/course-app.js` builds it from `course-source/` on the server and sends it to approved accounts (see below and [ACCESS.md](ACCESS.md)).

The build also writes `src/generated/course-map.json` (titles, grammar topics, parts) for the public overview page.

The sign-in page loads only Firebase Auth (44 KB compressed). Firestore is in `src/firebase/db.js`, which only the dashboard and the course import.

## The AI tutor (adaptive practice)

Inside Claude, the course calls `window.claude.use('sample')` and uses the returned `json(prompt)` to grade free answers and homework. Those grades come with mistake tags that go into the course's mistake log, and the course builds each lesson's warm-up, the weekly revisions and the review days from that log. On the website the bridge answers `use('sample')` with `src/firebase/ai-tutor.js`, which sends the same prompts to Gemini through Firebase AI Logic (Gemini Developer API, free tier) and returns the parsed JSON. So the adaptive loop is the same as in Claude.

- Models: `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite` if the first is busy or retired (`VITE_GEMINI_MODELS`).
- Per-learner cap: 150 checks a day per browser (`VITE_AI_DAILY_LIMIT`).
- Failures map to the error codes the course already handles: AI Logic not enabled → tutor off for the visit; busy or over the cap → built-in check for that answer, with a short notice.
- Optional App Check (`VITE_RECAPTCHA_SITE_KEY`) proves requests come from the site. See SETUP.md.

## My practice (personal practice from your mistakes)

`/practice` (`practice.html`, `src/pages/practice.js`, logic in `src/lib/practice.js`) turns each learner's mistakes into new practice. The shared course is never changed: every set is saved to that learner's account only.

- **Weak spots**: read from the course's mistake log (`state.mistakes` in `users/{uid}/state/core`, or the browser's newer local copy) plus wrong answers in earlier practice sets. Ranked by how often and how recently each mistake type happened. Vocabulary and untagged mistakes count too (the course's own reviews skip them). Three right practice answers in a row after the last mistake mark a topic as improving.
- **Sets**: a *mistake test* (10 questions: choice, gap, fix-the-sentence, translation), a *quick drill* (6 questions on one weak spot) or *homework* (3 writing tasks). Gemini writes them with the learner's real mistakes as examples, limited to the lessons studied so far (titles and grammar topics from the course map), and avoiding questions from recent sets. Broken questions are dropped before the set is shown.
- **Marking**: choices, gaps and answers matching a listed answer are marked locally (no AI call). Other sentences and homework are marked by the AI tutor with the same JSON as the course's checker; if it is unavailable, the learner compares with the model answer. A question that looks wrong can be marked and then doesn't count.
- **Limits**: approved accounts only (Firestore rules); `VITE_PRACTICE_DAILY_LIMIT` new sets a day (default 10); every AI call counts towards the shared `VITE_AI_DAILY_LIMIT`.
- The mistake types and their rules come from the course (`TAG_LABEL`, `TAG_WHY`, already in the public demo engine) via `src/generated/mistake-tags.json`.
- Tests: `npm run test:practice` (logic), the "My practice" section of `npm run test:e2e` (with a stand-in AI tutor that only emulator builds accept), rules in `npm run test:rules`.

## Flow

```
Overview (/overview, public) ──► Course (/course) ── not signed in ──► demo (Lessons 1–3, this browser only)
Sign in (/)  ──►  Dashboard (/dashboard)  ──Resume──►  Course (/course?lesson=ID)
                     ▲  live onSnapshot(users/{uid})            │ GET /api/course-app with the ID token
                     │                                          ├─ 200 approved ─► full course, saves → Firestore
                     │                                          └─ 403 pending / disabled ─► demo
                     └──────────────── summary written with every save ◄─┘
```

1. **Access**: the bridge restores the Firebase session, makes sure `users/{uid}` exists (new accounts get `approved: false`), and asks `/api/course-app` for the full course with the user's ID token. The function verifies the token, reads `approved` / `disabled` from Firestore, and answers with the course or a 403. The bridge runs whichever script it got: the full course from the response, or the public demo.
2. **Course load**: the bridge answers the course's `get()` with your saved state. The course itself decides which is newer, the local copy or the account copy (its `updatedAt` logic), and loads it. The demo saves only in the browser, under its own key (`deutschkurs.demo.state.v1`), so it can never overwrite account progress.
3. **Saving**: the course calls `set()` after every change (already debounced by the course). The bridge coalesces these to at most one batch every 4 s, writes only changed lessons, and adds the dashboard summary in the same atomic batch. On tab close it flushes; Firestore's offline cache keeps unsent writes in IndexedDB and sends them next time.
4. **Cross-device**: the bridge listens to `users/{uid}/state/core`. When another device saves newer progress, it reloads and re-renders the course in place.
5. **Access changes**: the bridge also listens to `users/{uid}`. If `approved` turns false or `disabled` turns true, it flushes pending saves and reloads into the demo; if the account is approved, it reloads into the full course.
6. **Resume**: `/course?lesson=A1-W2-L7` opens that lesson at the part you were on, if it's unlocked. Locked lessons are ignored.
7. **Shared computers**: the course's local copy is tagged with the signed-in user id. Signing out deletes it; a different user signing in starts clean.

## Data model (Cloud Firestore)

```
users/{uid}                       access + dashboard summary (~15 KB)
  approved     true = full course. Set by you in the Firebase Console only (new accounts: false)
  disabled     true = full access turned off. Console only
  consent      {version, acceptedAt}   the access notice the person accepted
  createdAt
  profile      {name, email, provider}
  current      {id, label, title, week, part, parts, done}
  stats        {completed, coreLessonsCompleted, coreLessonsTotal, testsTaken, averageScore, lastScore, mistakes, totalLessons}
  lessons      [{id, week, label, title, kind, done, completedAt, started, unlocked, part, parts, score, testAt, best}]
  activeDays   ["2026-12-14", ...]   → streaks and calendar
  updatedAt, lastActiveAt, schema, needsRefresh

users/{uid}/state/core            {json, updatedAt, schema}   course state without lessons (mistake log, active lesson)
users/{uid}/lessons/{lessonId}    {json, updatedAt}           one per lesson: parts, flashcards, tests, homework, role-play
users/{uid}/practice/{setId}      {json, kind, updatedAt}     My practice: one set (questions, answers, score). Saved by approved accounts only
```

- Course state is stored as JSON strings because it contains nested arrays, which Firestore fields can't hold, and so the course can evolve without schema migrations.
- One document per lesson keeps each far under Firestore's 1 MiB limit for the whole course (about 10 KB each after a lesson is finished).
- Quiz scores use the course's own definition: the **first** non-practice attempt is the official score; the best retake is kept too.
- A study day is any day the course recorded activity (answers, tests, role-plays, homework) or saved progress. The streak counts consecutive days, and stays alive until the end of the day after your last study day.

## Security

- `firestore.rules`: owner-only access to `users/{uid}/**`, field allow-lists, type and size checks, no listing of users, everything else denied. Learners can't write `approved` (except creating it as `false`) or `disabled`, and can't delete their user document. Covered by `tests/firestore.rules.test.js` (`npm run test:rules`).
- Full course: only `api/course-app.js` sends it, after verifying the Firebase ID token with Google's public keys and reading the access fields with that token (so the rules apply). Checked on every load; responses are `private, no-cache` with an ETag, so browsers revalidate instead of reusing a copy. Details and limits in [ACCESS.md](ACCESS.md).
- Auth: Google (popup with redirect fallback) and email/password with a verification email and password reset. Registration requires accepting the access notice (`src/lib/consent.js`).
- `vercel.json` adds `X-Frame-Options: SAMEORIGIN` (no other site can frame the pages; Firebase's own sign-in frame can, if you serve sign-in from your domain), `nosniff`, HSTS, a strict referrer policy and a permissions policy.
- The sign-in page only redirects to same-site paths after login (`?next=` is validated).
- No secrets exist in the code. Firebase web config is public by design; see SETUP.md for optional API-key restrictions. The function needs no service account: it uses Google's public signing keys and the user's own token.

## Updating the course

When the course gets new weeks in your Claude chat:

1. Export the artifact's HTML (or ask Claude for the file) and save it over `course-source/deutschkurs.html`.
2. If you want different free sample lessons, change `DEMO_LESSON_IDS` in `scripts/course-lib.mjs` (they must be the first lessons, in order).
3. `npm run audit:course`: checks every exercise's model answer against the course's own checker, every multiple-choice question, builder and matching task, and renders every part of every lesson (see `tests/course-audit.mjs`).
4. Natural voice: `npm run audio:harvest`, then `scripts/audio/generate.py` for the new phrases (see [AUDIO.md](AUDIO.md)). Phrases without a clip play with the browser voice until then.
5. `npm run build`, check it locally, then `git commit` and `git push`. The build prints the demo's size and how many lessons it holds; the API picks up the new course on the next deployment.

Progress is keyed by lesson ids such as `A1-W2-L7`, so existing progress carries over. If the build script can't find one of its three markers (`<head>`, `<header class="band">`, and the `Store.connect(); AI.init(); })();` boot lines), the course's internals changed. Adjust the marker in `scripts/course-lib.mjs`.

## Moving your existing progress from Claude

Your progress in the Claude artifact lives in Claude's storage, which the website can't read directly. Ask Claude in your project chat for a progress export file, then use **Dashboard → Account and data → Import progress…**. The dashboard's **Download my data** produces the same format, which you can also use as a backup.
