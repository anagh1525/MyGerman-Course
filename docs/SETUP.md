# Firebase setup

Your project **mygerman-course** and its web app already exist, and `.env.local` already holds its config. Four things are left in the [Firebase console](https://console.firebase.google.com/project/mygerman-course). Everything here is on the free **Spark** plan; you never need to add a card.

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
- Writes must have the expected fields and types, and size limits stop runaway documents.
- Nobody can list all users, and every other path in the database is closed.

## 4. Authorised domains (after your first Vercel deploy)

**Authentication → Settings → Authorised domains → Add domain**: add your Vercel address, e.g. `mygerman-course.vercel.app` (no `https://`). `localhost` is already there for local testing.

Without this, Google sign-in shows "This website's domain is not authorised".

## Environment variables

| Variable | Value for your project |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | `AIzaSyC49x8V13Vf1ltr1wvliTWGv_7p0n0mjZ4` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `mygerman-course.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | `mygerman-course` |
| `VITE_FIREBASE_APP_ID` | `1:59839475137:web:0583c195778c7988c85340` |

These are **public identifiers**, not passwords: Firebase web config always ends up in the browser. Your data is protected by the security rules and the authorised-domains list. Still, keep `.env.local` out of git (it already is) so you can rotate values without touching code. `storageBucket`, `messagingSenderId` and `measurementId` aren't used (no Storage, messaging or Analytics), so they're left out.

### Optional hardening (free)

- **Restrict the API key**: [Google Cloud console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials?project=mygerman-course) → *Browser key* → Application restrictions → *Websites* → add `https://mygerman-course.vercel.app/*`, `https://mygerman-course.firebaseapp.com/*` and `http://localhost:5173/*`.
- **Budget alert**: you're on Spark, so you can't be billed. If you ever upgrade to Blaze, set a budget alert first.

## Free-tier headroom

The site keeps usage small: it saves at most once every 4 seconds, writes only the lessons that changed, and reads your progress once per page load. A long study day is roughly a few hundred writes, against the free daily quota of 20,000 writes, 50,000 reads and 1 GiB of storage.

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
