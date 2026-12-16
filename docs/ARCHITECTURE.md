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
9. The site's design system: `src/styles/course-theme.css` (with `system.css` and `tokens.css`) is inlined right after the course's own styles, so it restyles the course by cascade; the course's Google Fonts link is swapped for the site's fonts. Appearance only. If a later export moves these markers, the build warns and the course keeps its original look.

On load, `course-bridge.js` asks for the user document, the full course and the saved progress at the same time, and puts the account's progress in the course's local copy before the course starts when it is newer, so the course draws once.

It then splits the result three ways (`scripts/course-lib.mjs`, `scripts/course-demo.mjs`):

- **`course.html`** (public): the page around the course (header, styles, plan and how-it-works views) and the sections of the sample lessons only.
- **`public/course-assets/demo-app.<hash>.js`** (public): the demo. The build parses the course script, cuts `LESSONS` down to the sample lessons (Week 1, Lessons 1–3) and drops every declaration nothing uses any more: the other lessons, revisions, exams, recall sets and question banks. About 0.3 MB instead of 2.4 MB. Where engine code still names a later lesson, that lesson is a locked stub with only its id and title.
- **The full course** (not public): the whole script plus the Week 1–2 lesson sections that aren't samples. It is never written to `dist/`. `api/course-app.js` builds it from `course-source/` on the server and sends it to approved accounts (see below and [ACCESS.md](ACCESS.md)).

The build also writes `src/generated/course-map.json` (titles, grammar topics, parts) for the public overview page.

The sign-in page loads only Firebase Auth (44 KB compressed). Firestore is in `src/firebase/db.js`, which only the dashboard and the course import.

## Design system

The idea: the course is a line you travel, A1 to C1, drawn like a transit map. Each CEFR level has its own line colour (A1 blue, A2 magenta, B1 teal, B2 orange, C1 violet). The page's accent is the colour of the level you are in (`<html data-level="a1">`); everything else stays neutral grey, white and slate ink. Primary buttons are ink, not colour, so the level colour always means "where you are".

- `src/styles/tokens.css`: colours (light and dark), level line colours, fonts, type scale, radii, spacing, shadows, motion timings. A mapping block at the end gives the course's own variable names (`--paper`, `--blue`, ...) the new values, so a value changed here changes the whole site.
- `src/styles/system.css`: base type, buttons, fields, chips, the shell header (a bottom tab bar under 760px), the level ladder, the route, motion and reduced motion, skip link.
- `src/styles/app.css`: layouts of the sign-in page, Today (dashboard) and Roadmap (overview), the week line and notices.
- `src/styles/course-theme.css`: the course's lessons, rail of stops, exercises, flashcards, role-plays, tests and progress views.
- `src/lib/levels.js`: the list of levels (open, growing, planned) and the ladder and route markup. Adding B1 later means: add its course (see "Course levels"), set it to open here, done.
- `src/lib/shell.js`: one header for every page. Vite fills `<!--SHELL page="...">` and `<!--ROUTE-->` in the HTML pages; `scripts/course-lib.mjs` uses the same function for the course pages, so the course and the site share one navigation.

Navigation: global header (brand, level ladder on course pages, Today / Course / Roadmap, account); inside a course, the course's own band (Lesson, Course plan, Grammar, Progress, How it works) is the local navigation.

Type: Barlow and Barlow Semi Condensed (signage: headings, numbers, labels), Source Sans 3 (reading). Radii 4 to 10px, no gradients. All text colours meet WCAG AA (4.5:1) on their backgrounds in both themes.

## The AI tutor (adaptive practice)

Inside Claude, the course calls `window.claude.use('sample')` and uses the returned `json(prompt)` to grade free answers and homework. Those grades come with mistake tags that go into the course's mistake log, and the course uses that log in each weekly revision and Week 18 review day: focus topics, quiz picks and a "Your mistakes this week" list to fix by typing or speaking (browser speech recognition), with an optional AI "Explain more". Lesson warm-ups are fixed (recall and homework check only). On the website the bridge answers `use('sample')` with `src/firebase/ai-tutor.js`, which sends the same prompts to Gemini through Firebase AI Logic (Gemini Developer API, free tier) and returns the parsed JSON.

- Models: `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite` if the first is busy or retired (`VITE_GEMINI_MODELS`).
- Per-learner cap: 150 checks a day per browser (`VITE_AI_DAILY_LIMIT`).
- Failures map to the error codes the course already handles: AI Logic not enabled → tutor off for the visit; busy or over the cap → built-in check for that answer, with a short notice.
- Optional App Check (`VITE_RECAPTCHA_SITE_KEY`) proves requests come from the site. See SETUP.md.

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

## Course levels (A1 and A2)

Each level is its own untouched export with the same engine: `course-source/deutschkurs.html` (A1) and `course-source/deutschkurs-a2.html` (A2, the Claude artifact "Deutschkurs A2", its `a2-app.js` inlined as the last `<script>` before `</body>`). `COURSES` in `scripts/course-lib.mjs` lists them; the build applies the same markers, hooks, labels and theme to both.

| | A1 | A2 |
| --- | --- | --- |
| Page | `/course` (`course.html`), tabs `/course/plan` … | `/a2` (`a2.html`), tabs `/a2/plan` … |
| Full course | `/api/course-app` | `/api/course-app?level=a2` (same access check) |
| Public demo | Lessons 1–3 | none: guests go to sign-in, pending accounts to the A1 demo |
| Local copy | `deutschkurs.state.v1` | `deutschkurs.a2.state.v1` |
| Core state | `users/{uid}/state/core` | `users/{uid}/lessons/A2-core` |
| Lessons | `users/{uid}/lessons/A1-…` | `users/{uid}/lessons/A2-W…` |
| Dashboard summary | fields of `users/{uid}` | `users/{uid}/lessons/A2-summary` (JSON) |

A2 keeps its documents in the `lessons` collection so the security rules didn't change (the A2 core is limited to 300,000 characters there, like any lesson document). The A1 store skips every document whose id starts with `A2-`. Study days of both levels go to `users/{uid}.activeDays` (one streak). The first time an account opens A2, it starts with the newest 300 mistakes of the A1 log, so A2's revisions and focus topics know what is still open. The account bar in the course and the dashboard have an A1 / A2 switch. Export holds both levels (`a2` key), delete removes both.

Updating A2: copy the artifact's `index.html` with `a2-app.js` inlined over `course-source/deutschkurs-a2.html`, run `npm run audit:a2`, `npm run build`, and `npm run test:a2` (emulators, like `test:e2e`). The build warns if A2 grows past 4 MB (Vercel functions send at most 4.5 MB).

## Updating the course

`course-source/deutschkurs.html` is the course. Change it directly in a text editor, or save a new version over it (for example one written with Claude, which is optional). Then:

1. Keep existing lesson ids (such as `A1-W2-L7`) unchanged, so saved progress carries over.
2. If you want different free sample lessons, change `DEMO_LESSON_IDS` in `scripts/course-lib.mjs` (they must be the first lessons, in order).
3. `npm run audit:course`: checks every exercise's model answer against the course's own checker, every multiple-choice question, builder and matching task, and renders every part of every lesson (see `tests/course-audit.mjs`).
4. Natural voice: `npm run audio:harvest`, then `scripts/audio/generate.py` for the new phrases (see [AUDIO.md](AUDIO.md)). Phrases without a clip play with the browser voice until then.
5. `npm run build`, check it locally, then `git commit` and `git push`. The build prints the demo's size and how many lessons it holds; the API picks up the new course on the next deployment.

Progress is keyed by lesson ids such as `A1-W2-L7`, so existing progress carries over. If the build script can't find one of its three markers (`<head>`, `<header class="band">`, and the `Store.connect(); AI.init(); })();` boot lines), the course's internals changed. Adjust the marker in `scripts/course-lib.mjs`.

## Moving your existing progress from Claude

Progress made in the original Claude artifact (before the website) lived in Claude's storage. It was exported on 2026-12-15 to `claude-artifact-progress-2026-12-14.json` (kept outside this public repository). If you need it, use **Dashboard → Account and data → Import progress…** (this replaces the account's current progress). The dashboard's **Download my data** produces the same format, which you can also use as a backup. See [MAINTENANCE.md](MAINTENANCE.md) for running the site without Claude.
