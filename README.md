# Deutschkurs web

Your A1 German course ("Anagh's Deutschkurs") as a personal website:

- **The course, unchanged.** All 86 lessons, revisions and weekly exams, audio, role-plays, tests, grammar glossary and progress view, exactly as in the Claude artifact.
- **Sign in** with Google or email and password (Firebase Authentication).
- **Progress saved to your account** in Cloud Firestore: lesson parts, flashcards, test scores, homework, mistakes and study days. It also keeps working offline and syncs when you're back online.
- **Dashboard** with a one-tap **Resume**, learning streak and 16-week calendar, scores, and a map of every week and lesson.
- **Live cross-device sync**: study on your phone and your laptop's open course tab updates by itself.
- **Secure rules**: each learner can read and write only their own data (tested, see `tests/`).
- **AI tutor**: free answers, role-plays and homework are graded by Google Gemini (Firebase AI Logic, free tier). Its mistake tags feed the course's mistake log, so warm-ups, revisions and review days adapt to you, as in Claude.
- **Free tier only**: Firebase Spark plan and Vercel Hobby. One runtime dependency (`firebase`); `vite` builds it.

| Page | What it is |
| --- | --- |
| `/` | Sign-in and sign-up |
| `/dashboard.html` | Your dashboard |
| `/course.html` | The course (needs sign-in) |

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173 (uses .env.local)
npm run build        # production build in dist/
```

Then follow:

1. [docs/SETUP.md](docs/SETUP.md): Firebase console (sign-in methods, Firestore, rules). About 10 minutes.
2. [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): GitHub and Vercel, step by step.
3. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it's built, data model, updating the course later.

## Project structure

```
.
├── index.html                 Sign-in page
├── dashboard.html             Dashboard
├── course-source/
│   └── deutschkurs.html       The course, exactly as exported from Claude (do not edit by hand)
├── scripts/build-course.mjs   Builds course.html from it (adds the Firebase bridge, nothing else)
├── src/
│   ├── firebase/
│   │   ├── config.js          Firebase init from env variables (+ emulator switch)
│   │   ├── auth.js            Google + email/password sign-in, friendly error messages
│   │   ├── progress.js        Firestore storage: per-lesson documents, batched writes, live watch
│   │   └── ai-tutor.js        Gemini (Firebase AI Logic) grading behind the course's AI calls
│   ├── lib/
│   │   ├── summary.js         Dashboard summary built from the course's own scoring logic
│   │   ├── streak.js          Streak and calendar maths
│   │   ├── local.js           Per-user local copy (no mixing on shared computers)
│   │   └── dom.js             Small helpers
│   ├── pages/
│   │   ├── login.js
│   │   ├── dashboard.js
│   │   └── course-bridge.js   Connects the course's save system to Firebase
│   └── styles/app.css         Shared look (tokens copied from the course)
├── public/favicon.svg
├── firestore.rules            Security rules
├── firebase.json              Rules deploy + local emulators
├── tests/firestore.rules.test.js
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

## What changes compared with the Claude artifact

- Free-text answers are checked by **Google Gemini** (the "AI tutor") instead of Claude. Turn it on once in the Firebase console (docs/SETUP.md, step 5). When it's off, busy or over the daily cap, the course's **built-in rules** check answers, and every exercise still works.
- Lines in the course that say "ask me in chat" still refer to your Claude chat, where new weeks of the course are written.
