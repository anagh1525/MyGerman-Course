# Firebase setup

Your project **mygerman-course** and its web app already exist, and `.env.local` already holds its config. Five things are left in the [Firebase console](https://console.firebase.google.com/project/mygerman-course). Everything here is on the free **Spark** plan; you never need to add a card.

## 1. Turn on sign-in methods

**Build → Authentication → Get started → Sign-in method**

1. **Email/Password** → Enable → Save. (Leave "Email link" off.)
2. **Google** → Enable → pick a *Project support email* → Save.

Optional, recommended: **Authentication → Settings → User actions**, keep "Email enumeration protection" on.

## 2. Create the Firestore database

**Build → Firestore Database → Create database**

1. Edition: *Standard* if asked.
2. Location: one near you, e.g. `eur3 (europe-west)` or `europe-west3 (Frankfurt)`. It can't be changed later.
3. Start in **production mode** (everything locked). The next step opens exactly what the site needs.

## 3. Publish the security rules

**Firestore Database → Rules**: replace everything with the contents of [`firestore.rules`](../firestore.rules) and press **Publish**.

Or with the CLI (same result):

```bash
cp .firebaserc.example .firebaserc
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules
```

What the rules allow:

- A signed-in learner can read and write only `users/{their uid}` and the documents under it.
- Learners can never change their own access: `approved` can only start as `false`, `disabled` is yours alone, and the user document can't be deleted. You approve, disable and revoke accounts in the console: see [ACCESS.md](ACCESS.md).
- Writes must have the expected fields and types, and size limits stop runaway documents.
- Nobody can list all users, and every other path in the database is closed.

## 4. Authorised domains (after your first Vercel deploy)

**Authentication → Settings → Authorised domains → Add domain**: add your Vercel address, e.g. `mygerman-course.vercel.app` (no `https://`). `localhost` is already there for local testing.

Without this, Google sign-in shows "This website's domain is not authorised".

## 5. Turn on the AI tutor (Gemini, free)

The course grades free answers (writing, speaking, role-plays, test questions, homework) with an AI teacher. On the website that teacher is Google **Gemini**, through **Firebase AI Logic** on the free tier.

**AI Services → AI Logic → Get started → Gemini Developer API** (follow the guided steps; it switches on the APIs it needs and allows them on your web API key).

- No API key goes into the code or Vercel: Firebase calls Gemini for the site.
- Until this is done, or if Gemini is busy, the course uses its built-in checker, exactly as before.
- If you restricted the browser API key (see *Optional hardening*), make sure **Firebase AI Logic API** is in its API restrictions list. Don't add the "Generative Language API".

## Environment variables

| Variable | Value for your project |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | `AIzaSyC49x8V13Vf1ltr1wvliTWGv_7p0n0mjZ4` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `mygerman-course.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | `mygerman-course` |
| `VITE_FIREBASE_APP_ID` | `1:59839475137:web:0583c195778c7988c85340` |

These are **public identifiers**, not passwords: Firebase web config always ends up in the browser. Your data is protected by the security rules and the authorised-domains list. Still, keep `.env.local` out of git (it already is) so you can rotate values without touching code. `storageBucket`, `messagingSenderId` and `measurementId` aren't used (no Storage, messaging or Analytics), so they're left out.

### Optional hardening (free)

- **Restrict the API key**: [Google Cloud console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials?project=mygerman-course) → *Browser key* → Application restrictions → *Websites* → add `https://my-german-course.vercel.app/*` (your site's address), `https://mygerman-course.firebaseapp.com/*` and `http://localhost:5173/*`.
- **App Check for the AI tutor**: stops other websites from using your free Gemini quota. In Google Cloud create a *reCAPTCHA Enterprise* website key for your site's address (`my-german-course.vercel.app`), then in Firebase **App Check → Apps → Register** your web app with that key, add the key in Vercel as `VITE_RECAPTCHA_SITE_KEY`, redeploy, and after a day of normal use press **Enforce** for Firebase AI Logic. Optional: the site also caps each learner at 150 AI checks a day.
- **Google sign-in by redirect in Safari, Firefox and newer Chrome**: the site signs in with a Google popup, and only falls back to a full-page redirect when a browser blocks the popup. These browsers block the storage that the redirect needs when the sign-in page is on another domain (`mygerman-course.firebaseapp.com`). To make the fallback work there too, serve sign-in from your own address (the site already forwards `/__/auth/*` to Firebase, see `vercel.json`): in [Google Cloud console → Credentials](https://console.cloud.google.com/apis/credentials?project=mygerman-course) open the *Web client (auto created by Google Service)* and add `https://my-german-course.vercel.app/__/auth/handler` under *Authorised redirect URIs*; then set `VITE_FIREBASE_AUTH_DOMAIN` in Vercel to `my-german-course.vercel.app` and redeploy. Do both steps together, otherwise Google sign-in stops working.
- **Budget alert**: on the Spark plan nothing can be billed. Once the project is linked to a billing account (Blaze), Gemini requests from the AI tutor are billed at pay-as-you-go prices instead of the free tier, so set a budget alert (Google Cloud → Billing → Budgets & alerts), or set `VITE_AI_TUTOR=off` in Vercel to stop AI calls.

## Free-tier headroom

The site keeps usage small: it saves at most once every 4 seconds, writes only the lessons that changed, and reads your progress once per page load. A long study day is roughly a few hundred writes, against the free daily quota of 20,000 writes, 50,000 reads and 1 GiB of storage.

The AI tutor makes one Gemini request per checked answer (a lesson is roughly 15 to 30). It uses `gemini-3.5-flash-lite` and moves to `gemini-3.1-flash-lite` when the first is busy; each has its own free daily limit. You can change the models with `VITE_GEMINI_MODELS` and the per-learner cap with `VITE_AI_DAILY_LIMIT` (see `.env.example`). Free-tier Gemini requests may be used by Google to improve its products, so don't type private information into answers.

## Test locally first (optional)

```bash
npm run dev       # http://localhost:5173, uses your real Firebase project
```

Or fully offline against the emulators (needs Java 21+):

```bash
npm run emulators                                   # terminal 1
VITE_USE_EMULATORS=true npx vite                    # terminal 2 (run `npm run course` once first)
npm run test:rules                                  # security-rules tests
```
