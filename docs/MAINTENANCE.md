# Running and maintaining the site without Claude

The website does not use Claude, Claude Artifacts or the Anthropic API in any way. Claude helped write it, and can help again with changes, but nothing on the live site calls it. Cancelling a Claude subscription or deleting the original Claude project and artifacts changes nothing for learners.

## What runs where

| Part | Where it lives | Account needed |
| --- | --- | --- |
| All code, the whole course (`course-source/deutschkurs.html`), audio clips (`course-audio/`), rules, tests and these docs | GitHub: this repository | GitHub |
| Hosting, build, the two serverless functions (`/api/course-app`, `/api/course-audio`) | Vercel (builds from GitHub on every push to `main`) | Vercel |
| Sign-in, user accounts, approval flags, saved progress | Firebase project `mygerman-course` (Authentication + Cloud Firestore) | Google |
| AI tutor (optional) | Google Gemini through Firebase AI Logic | Google |
| Fonts | Google Fonts | none |

The course engine (lessons, exercises, randomised exams, scoring, mistake log, revisions, streaks) is plain JavaScript in the course file and runs in the learner's browser. Audio is pre-made MP3 clips served from Vercel, with the browser's own voice as fallback.

## The one optional external API: the AI tutor (Gemini)

Free answers, role-plays and homework can be graded by Gemini. Everything works without it: when the tutor is off, busy, over its daily cap or unreachable, the course's built-in checker grades the answer, and "Explain more" shows the course's own rule.

- **Turn it off completely:** in Vercel → Settings → Environment Variables, set `VITE_AI_TUTOR=off`, then redeploy. No AI calls are made from then on.
- **Cost:** while the Firebase project is linked to a billing account (Blaze plan), Google bills Gemini Developer API usage at its pay-as-you-go prices; the free tier applies only to projects without billing. Usage is small (at most 150 checks per learner per day, short prompts, "lite" models), but set a budget alert in Google Cloud → Billing → Budgets & alerts. Without billing (Spark plan) the free tier applies and nothing can be charged.

## Deploying

Push to `main` on GitHub; Vercel builds and publishes in about a minute. Nothing else is needed. To build or test on your own computer: `npm install`, `npm run build` (see README.md for the test commands).

## Managing users

Approve, disable and revoke accounts in the Firebase Console: see [ACCESS.md](ACCESS.md).

## Backups

- **Code, course and audio:** the GitHub repository is the full copy. Keep a local clone (`git clone`, then `git pull` now and then) as a second copy.
- **A learner's progress:** Dashboard → Account and data → **Download my data** saves a JSON file; **Import progress…** restores it (it replaces that account's progress).
- **All Firestore data at once (optional):** Firestore can export the whole database to a Cloud Storage bucket (Firebase Console → Firestore → Import/Export, or `gcloud firestore export gs://BUCKET`). This needs the Blaze plan.
- **Settings to note down:** the four `VITE_FIREBASE_*` values (also in Firebase Console → Project settings → Your apps), and `VITE_RECAPTCHA_SITE_KEY` if set (Google Cloud → Security → reCAPTCHA).

## Recovery

- **Vercel project lost:** create a new Vercel project from the GitHub repository and add the environment variables ([DEPLOYMENT.md](DEPLOYMENT.md), steps 3 to 4). If the address changes, add it to Firebase → Authentication → Settings → Authorised domains (and to the reCAPTCHA key's domains).
- **Rules changed by mistake:** publish `firestore.rules` from this repository again ([SETUP.md](SETUP.md), step 3).
- **Bad deployment:** in Vercel → Deployments, pick the last good one and choose *Promote to Production* (or *Instant Rollback*).

## Changing or adding course content

`course-source/deutschkurs.html` is the course. You can edit it directly with any text editor, or replace it with a new version made anywhere (including with Claude, if you like). Then follow ARCHITECTURE.md, "Updating the course": run `npm run audit:course`, make audio clips for new phrases ([AUDIO.md](AUDIO.md)), build, commit and push. Progress is keyed by lesson ids such as `A1-W2-L7`, so keep the ids of existing lessons unchanged.

Making new audio clips uses the free Piper voice `de_DE-thorsten-medium`, which `scripts/audio/generate.py` downloads from Hugging Face. Phrases without a clip use the browser voice until then.

### The Grammar tab is shared by every level

The Grammar tab (glossary and course track) is the same on every course level, so learners see one reference from A1 to B2 with a level tag on each topic. In each course file it is two marked blocks of code:

- `/* ===== SHARED GRAMMAR GLOSSARY … */` to `/* ===== END SHARED GRAMMAR GLOSSARY ===== */` (the glossary entries, each with `cat`, `title`, `level` and `body`);
- `/* ===== SHARED GRAMMAR TRACK … */` (the course track; each item's `when` starts with its level, such as `A2 · Week 10`);
- `/* ===== SHARED GRAMMAR STYLES … */` to `/* ===== END SHARED GRAMMAR STYLES ===== */` in the page's CSS (the glossary visuals).

Every glossary entry follows the same layout, written with small helpers defined at the top of the glossary block: `GXW` (the "What is it?" box), `GXS` (word boxes, e.g. subject / verb / object), `GXR` (numbered rules), tables with `GT`, `GXE` (examples with English), `GXO` ("Watch out"), `GXQ` ("Check yourself" questions; the answer opens on click, no script) and `GXL` (the level line). Colours: `gx-m` der / blue, `gx-f` die / red, `gx-n` das / green, `gx-p` plural / amber. Inside a body, write ’ instead of ' in quoted text.

To change grammar, edit the block in one course file and copy the whole block, unchanged, into every other level's file (A1: `course-source/deutschkurs.html`, A2: `course-source/deutschkurs-a2.html`, and the matching Claude artifacts). `npm run course` (and so every build) stops with an error if any of the three blocks differ between levels. The topics were checked against the Goethe A2 exam documents and word list, Schritte plus Neu 1–6, Menschen A2, Netzwerk A2, the DVV and telc grammar lists and Goethe's B2 online course (December 2026).
