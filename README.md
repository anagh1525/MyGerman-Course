# Deutschkurs web

Your A1 German course ("Anagh's Deutschkurs") as a personal website:

- **The course, unchanged.** For approved accounts: all 86 lessons, revisions and weekly exams, audio, role-plays, tests, grammar glossary and progress view, exactly as in the Claude artifact.
- **Sign in** with Google or email and password (Firebase Authentication).
- **Progress saved to your account** in Cloud Firestore: lesson parts, flashcards, test scores, homework, mistakes and study days. It also keeps working offline and syncs when you're back online.
- **Dashboard** with a one-tap **Resume**, learning streak and 16-week calendar, scores, and a map of every week and lesson.
- **Live cross-device sync**: study on your phone and your laptop's open course tab updates by itself.
- **Secure rules**: each learner can read and write only their own data (tested, see `tests/`).
- **Demo and full access**: visitors and new accounts get a public course overview and the first three lessons; you approve accounts for the full course in the Firebase Console. The full course is served only by a server-side check, never as a public file. See [docs/ACCESS.md](docs/ACCESS.md).
- **AI tutor**: free answers, role-plays and homework are graded by Google Gemini (Firebase AI Logic, free tier). Its mistake tags (homework included) feed the course's mistake log. Lesson warm-ups are the same for everyone; each weekly revision and review day lists your mistakes to fix (type or say them, with an "Explain more" from the AI tutor) and picks its focus topics from them.
- **Free tier only**: Firebase Spark plan and Vercel Hobby (one serverless function). Runtime dependencies: `firebase` (browser) and `jose` (token check in the function); `vite` builds it.

| Page | What it is |
| --- | --- |
| `/` | Sign-in and sign-up (with the access notice) |
| `/overview` | Public course overview: roadmap, structure, method, free lessons |
| `/dashboard` | Your dashboard (shows "waiting for approval" until you approve the account) |
| `/course` | The course: full for approved accounts, the free sample lessons for everyone else. Its tabs are `/course/plan`, `/course/grammar`, `/course/progress` and `/course/how`; `?lesson=A1-W2-L7` opens a lesson |
| `/api/course-app` | Serverless function: sends the full course to approved accounts only |

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173 (uses .env.local)
npm run build        # production build in dist/
```

Then follow:

1. [docs/SETUP.md](docs/SETUP.md): Firebase console (sign-in methods, Firestore, rules). About 10 minutes.
2. [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): GitHub and Vercel, step by step.
3. [docs/ACCESS.md](docs/ACCESS.md): approving, disabling and revoking users in the Firebase Console.
4. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it's built, data model, updating the course later.
5. [docs/MAINTENANCE.md](docs/MAINTENANCE.md): running, backups, recovery and costs, without Claude.

## Project structure

```
.
├── index.html                 Sign-in page
├── overview.html              Public course overview
├── dashboard.html             Dashboard
├── api/
│   ├── course-app.js          Vercel function: the full course, for approved accounts only
│   ├── course-audio.js        Vercel function: natural-voice clips (sample lessons public, rest approved only)
│   └── _lib/access.js         Verifies the Firebase ID token, reads approved / disabled
├── course-source/
│   └── deutschkurs.html       The course (edit it here; see docs/ARCHITECTURE.md)
├── course-audio/              Natural German voice: clips/ (MP3), phrases.json, public-ids.json (docs/AUDIO.md)
├── scripts/
│   ├── build-course.mjs       Builds course.html, the demo and the course map from it
│   ├── course-lib.mjs         Splits the course into page, full script and lesson sections (build + API)
│   ├── course-demo.mjs        Cuts the course script down to the sample lessons
│   └── audio/                 Finds every spoken phrase, makes the clips (Piper), checks them (Whisper)
├── src/
│   ├── firebase/
│   │   ├── config.js          Firebase app + Auth init from env variables (+ emulator switch)
│   │   ├── db.js              Cloud Firestore (only loaded by the dashboard and the course)
│   │   ├── auth.js            Google + email/password sign-in, friendly error messages
│   │   ├── progress.js        Firestore storage: per-lesson documents, batched writes, live watch
│   │   ├── access.js          Creates users/{uid} with approved: false, watches access, fetches the course
│   │   └── ai-tutor.js        Gemini (Firebase AI Logic) grading behind the course's AI calls
│   ├── lib/
│   │   ├── summary.js         Dashboard summary built from the course's own scoring logic
│   │   ├── streak.js          Streak and calendar maths
│   │   ├── local.js           Per-user local copy (no mixing on shared computers)
│   │   ├── consent.js         The access notice accepted at registration
│   │   ├── course-audio.js    Plays the natural-voice clips; browser voice as fallback
│   │   ├── audio-key.js       Phrase → clip id (shared by the scripts and the page)
│   │   └── dom.js             Small helpers
│   ├── pages/
│   │   ├── login.js
│   │   ├── dashboard.js
│   │   ├── overview.js
│   │   └── course-bridge.js   Full course or demo; connects the course's save system to Firebase
│   └── styles/app.css         Shared look (tokens copied from the course)
├── public/favicon.svg         (public/course-assets/ is generated by the build)
├── firestore.rules            Security rules
├── firebase.json              Rules deploy + local emulators
├── tests/
│   ├── firestore.rules.test.js  Security-rules tests
│   ├── course-audit.mjs       Content audit of every lesson
│   └── e2e.mjs                End-to-end test of the website
├── vercel.json                Build settings and security headers
├── vite.config.js
├── .env.example               Variable names (commit this)
└── .env.local                 Your values (never committed)
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Local dev server |
| `npm run build` | Builds `course.html`, then the site into `dist/` |
| `npm run preview` | Serves the production build locally |
| `npm run emulators` | Local Firebase (auth + Firestore) for testing, needs Java |
| `npm run test:rules` | Runs the security-rules tests against the emulator |
| `npm run test:revision` | Tests mistake practice in the weekly revision, fixed warm-ups and homework mistakes (needs Playwright) |
| `npm run audit:course` | Checks every exercise, answer and lesson page of the course (needs Playwright, see the file) |
| `npm run audio:harvest` | Lists every German phrase the course speaks into `course-audio/phrases.json` (then make clips, see docs/AUDIO.md) |
| `npm run audio:status` | Shows phrases that have no clip yet |
| `npm run test:e2e` | Clicks through the whole site against the emulators: demo, registration and consent, approval, revocation, saving, dashboard, resume, sync, import (needs Playwright, see the file) |

## What changes compared with the Claude artifact

- Free-text answers are checked by **Google Gemini** (the "AI tutor") instead of Claude. Turn it on once in the Firebase console (docs/SETUP.md, step 5). When it's off, busy or over the daily cap, the course's **built-in rules** check answers, and every exercise still works.
- Lines in the course that said "ask me in chat" (only shown after the last published lesson) say instead that the next part isn't on the website yet.
- Nothing on the site uses Claude. See [docs/MAINTENANCE.md](docs/MAINTENANCE.md) for running, backing up and changing it on your own.
