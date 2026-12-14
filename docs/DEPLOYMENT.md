# Deploy: GitHub and Vercel

You'll end up with `https://<name>.vercel.app`, rebuilt automatically every time you push to GitHub. Both services are free for a personal project (GitHub Free, Vercel Hobby).

Before you start: Node.js 20 or newer, Git, a GitHub account, and the Firebase steps 1 to 3 in [SETUP.md](SETUP.md).

## 1. Check it builds

```bash
cd deutschkurs-web
npm install
npm run build
```

You should see `dist/index.html`, `dist/overview.html`, `dist/dashboard.html`, `dist/course.html` and `dist/course-assets/demo-app.<hash>.js` (the free sample lessons). The full course is not in `dist/`: the function in `api/course-app.js` serves it to approved accounts (see [ACCESS.md](ACCESS.md)).

## 2. Put it on GitHub

1. Go to [github.com/new](https://github.com/new).
2. Name it, e.g. `deutschkurs-web`. Choose **Private** (required: the repository contains the complete course). Don't add a README, .gitignore or licence (the project has them).
3. Create the repository, then in the project folder:

```bash
git init
git add .
git commit -m "Deutschkurs website"
git branch -M main
git remote add origin https://github.com/<your-username>/deutschkurs-web.git
git push -u origin main
```

Check that `.env.local` is **not** on GitHub (it's in `.gitignore`). `course.html` and `dist/` aren't either; Vercel builds them.

## 3. Import into Vercel

1. Sign up at [vercel.com/signup](https://vercel.com/signup) with **Continue with GitHub** (Hobby plan).
2. **Add New… → Project**, then **Import** your `deutschkurs-web` repository. Allow Vercel access to it if asked.
3. Project name: this becomes your address, e.g. `mygerman-course` → `mygerman-course.vercel.app`. If the name is taken, Vercel adds a suffix.
4. Framework preset: **Vite** (auto-detected). Build command `npm run build`, output directory `dist` (already set in `vercel.json`).
5. Open **Environment Variables** and add these four, for all environments:

   | Key | Value |
   | --- | --- |
   | `VITE_FIREBASE_API_KEY` | `AIzaSyC49x8V13Vf1ltr1wvliTWGv_7p0n0mjZ4` |
   | `VITE_FIREBASE_AUTH_DOMAIN` | `mygerman-course.firebaseapp.com` |
   | `VITE_FIREBASE_PROJECT_ID` | `mygerman-course` |
   | `VITE_FIREBASE_APP_ID` | `1:59839475137:web:0583c195778c7988c85340` |

   Tip: you can paste the whole contents of `.env.local` into the first key field and Vercel splits it.
6. Press **Deploy**. It takes about a minute.

## 4. Authorise the domain in Firebase

Copy the address Vercel shows (e.g. `mygerman-course.vercel.app`) and add it in **Firebase → Authentication → Settings → Authorised domains**. See [SETUP.md, step 4](SETUP.md#4-authorised-domains-after-your-first-vercel-deploy).

## 5. Try it

1. Open `https://<name>.vercel.app` and sign in with Google, or create an email account.
2. Start Lesson 1, go to Part 2, then open your dashboard: it shows **Resume · Part 2 of 7**.
3. Sign in on your phone: the same progress is there.

## Updating later

Every `git push` to `main` redeploys automatically. Pushes to other branches get their own preview URL. Preview URLs aren't on the authorised-domains list, so sign in on the main `.vercel.app` address (or add the preview domain to Firebase while you test it).

If you change the env variables in Vercel, redeploy (**Deployments → ⋯ → Redeploy**), because they're baked in at build time.

## Troubleshooting

| You see | Fix |
| --- | --- |
| "This website's domain is not authorised…" | Add the Vercel domain to Firebase authorised domains (step 4). |
| "This sign-in method is not switched on…" | Enable Google / Email in Firebase Authentication (SETUP step 1). |
| "Firebase isn't configured yet (missing …)" | Env variables are missing in Vercel. Add them and redeploy. |
| Course says "Saved in this browser" and a yellow bar "Could not reach your account" | Rules aren't published, or Firestore isn't created (SETUP steps 2 and 3). |
| Google popup closes straight away on a phone | Allow popups for the site; the site also falls back to a full-page redirect. If the redirect then returns without signing you in (Safari, Firefox), do the optional "Google sign-in by redirect" step in SETUP.md. |
| Approved account still sees the sample lessons, or the course says "We couldn’t check your access" | Check the user's `approved` field is the boolean **true** (ACCESS.md). In Vercel → Deployments → the deployment → **Functions** / **Logs**, look at `/api/course-app`: `server_not_configured` means `VITE_FIREBASE_PROJECT_ID` is missing; `firestore_denied` means the new rules aren't published. |
| Course content looks wrong after an update | Run `npm run audit:course` (see ARCHITECTURE.md, "Updating the course"). |
| Build fails with "Could not find the … marker" | The course file in `course-source/` changed shape. See ARCHITECTURE.md, "Updating the course". |
