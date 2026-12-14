# How it works

## The idea: extend, don't rewrite

The course artifact already had a storage layer: in Claude it saves progress to "your account" by calling `window.claude.use('db')` and `window.claude.use('user')`, and falls back to `localStorage` when that isn't available. The website keeps the course file byte-for-byte and provides those same two calls, backed by Firebase. No lesson, exercise or style was edited.

`scripts/build-course.mjs` turns `course-source/deutschkurs.html` into `course.html` by adding only:

1. A small inline stub in `<head>` that defines `window.claude.use(...)` and waits for sign-in.
2. The module `src/pages/course-bridge.js` and a slim account bar (Dashboard · name · Sign out) above the course header.
3. One line at the end of the course script that exposes read-only helpers (`window.__dk`: lesson list, scores, `openLesson`, ...) so the dashboard summary uses the course's own scoring rules, and "Resume" can open a specific lesson.
4. A few label changes, so the checker is called "AI tutor" instead of Claude.
5. Colour fallbacks for older browsers without CSS `color-mix()` (Safari before 16.2).

It then moves the course script (about 2.4 MB) out of the page into `public/course-assets/course-app.<hash>.js`. The file name changes whenever the content changes, so browsers cache it for a year: a return visit downloads only the 190 KB page (36 KB compressed) instead of 2.6 MB.

The sign-in page loads only Firebase Auth (44 KB compressed). Firestore is in `src/firebase/db.js`, which only the dashboard and the course import.

## The AI tutor (adaptive practice)

Inside Claude, the course calls `window.claude.use('sample')` and uses the returned `json(prompt)` to grade free answers and homework. Those grades come with mistake tags that go into the course's mistake log, and the course builds each lesson's warm-up, the weekly revisions and the review days from that log. On the website the bridge answers `use('sample')` with `src/firebase/ai-tutor.js`, which sends the same prompts to Gemini through Firebase AI Logic (Gemini Developer API, free tier) and returns the parsed JSON. So the adaptive loop is the same as in Claude.

- Models: `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite` if the first is busy or retired (`VITE_GEMINI_MODELS`).
- Per-learner cap: 150 checks a day per browser (`VITE_AI_DAILY_LIMIT`).
- Failures map to the error codes the course already handles: AI Logic not enabled → tutor off for the visit; busy or over the cap → built-in check for that answer, with a short notice.
- Optional App Check (`VITE_RECAPTCHA_SITE_KEY`) proves requests come from the site. See SETUP.md.

## Flow

```
Sign in (/)  ──►  Dashboard (/dashboard.html)  ──Resume──►  Course (/course.html?lesson=ID)
                     ▲  live onSnapshot(users/{uid})            │ course saves → bridge → Firestore
                     └──────────────── summary written with every save ◄─┘
```

1. **Course load**: the bridge restores the Firebase session (or sends you to sign-in), then answers the course's `get()` with your saved state. The course itself decides which is newer, the local copy or the account copy (its `updatedAt` logic), and loads it.
2. **Saving**: the course calls `set()` after every change (already debounced by the course). The bridge coalesces these to at most one batch every 4 s, writes only changed lessons, and adds the dashboard summary in the same atomic batch. On tab close it flushes; Firestore's offline cache keeps unsent writes in IndexedDB and sends them next time.
3. **Cross-device**: the bridge listens to `users/{uid}/state/core`. When another device saves newer progress, it reloads and re-renders the course in place.
4. **Resume**: `/course.html?lesson=A1-W2-L7` opens that lesson at the part you were on, if it's unlocked. Locked lessons are ignored.
5. **Shared computers**: the course's local copy is tagged with the signed-in user id. Signing out deletes it; a different user signing in starts clean.

## Data model (Cloud Firestore)

```
users/{uid}                       dashboard summary (~15 KB)
  profile      {name, email, provider}
  current      {id, label, title, week, part, parts, done}
  stats        {completed, coreLessonsCompleted, coreLessonsTotal, testsTaken, averageScore, lastScore, mistakes, totalLessons}
  lessons      [{id, week, label, title, kind, done, completedAt, started, unlocked, part, parts, score, testAt, best}]
  activeDays   ["2026-12-14", ...]   → streaks and calendar
  updatedAt, lastActiveAt, schema, needsRefresh

users/{uid}/state/core            {json, updatedAt, schema}   course state without lessons (mistake log, active lesson)
users/{uid}/lessons/{lessonId}    {json, updatedAt}           one per lesson: parts, flashcards, tests, homework, role-play
```

- Course state is stored as JSON strings because it contains nested arrays, which Firestore fields can't hold, and so the course can evolve without schema migrations.
- One document per lesson keeps each far under Firestore's 1 MiB limit for the whole course (about 10 KB each after a lesson is finished).
- Quiz scores use the course's own definition: the **first** non-practice attempt is the official score; the best retake is kept too.
- A study day is any day the course recorded activity (answers, tests, role-plays, homework) or saved progress. The streak counts consecutive days, and stays alive until the end of the day after your last study day.

## Security

- `firestore.rules`: owner-only access to `users/{uid}/**`, field allow-lists, type and size checks, no listing of users, everything else denied. Covered by `tests/firestore.rules.test.js` (`npm run test:rules`).
- Auth: Google (popup with redirect fallback) and email/password with a verification email and password reset.
- `vercel.json` adds `X-Frame-Options: SAMEORIGIN` (no other site can frame the pages; Firebase's own sign-in frame can, if you serve sign-in from your domain), `nosniff`, HSTS, a strict referrer policy and a permissions policy.
- The sign-in page only redirects to same-site paths after login (`?next=` is validated).
- No secrets exist in the code. Firebase web config is public by design; see SETUP.md for optional API-key restrictions.

## Updating the course

When the course gets new weeks in your Claude chat:

1. Export the artifact's HTML (or ask Claude for the file) and save it over `course-source/deutschkurs.html`.
2. `npm run audit:course`: checks every exercise's model answer against the course's own checker, every multiple-choice question, builder and matching task, and renders every part of every lesson (see `tests/course-audit.mjs`).
3. `npm run build`, check it locally, then `git commit` and `git push`.

Progress is keyed by lesson ids such as `A1-W2-L7`, so existing progress carries over. If the build script can't find one of its three markers (`<head>`, `<header class="band">`, and the `Store.connect(); AI.init(); })();` boot lines), the course's internals changed. Adjust the marker in `scripts/build-course.mjs`.

## Moving your existing progress from Claude

Your progress in the Claude artifact lives in Claude's storage, which the website can't read directly. Ask Claude in your project chat for a progress export file, then use **Dashboard → Account and data → Import progress…**. The dashboard's **Download my data** produces the same format, which you can also use as a backup.
