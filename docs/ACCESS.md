# Demo and full access: how it works and how to manage users

Everyone can see the course overview and try the free sample lessons. The full course opens only for accounts you approve by hand in the Firebase Console. There is no admin page, payment or subscription: one field in Firestore decides.

| Who | What they get |
| --- | --- |
| Visitor, not signed in | `/overview.html` (course map, structure, method) and the sample lessons (Week 1, Lessons 1–3) at `/course.html`, saved in their browser only |
| Signed in, **not approved** (`approved: false`, the default) | Same demo, plus a "waiting for approval" message on the dashboard and in the course |
| Signed in, **approved** (`approved: true`) | The full course, with progress saved to the account and synced across devices |
| **Disabled** (`disabled: true`) | Demo only, with an "access turned off" message. Their saved progress is kept |

## Before you merge this change (once)

Do these in this order, so your own account keeps full access without a gap:

1. **Publish the new security rules.** Firebase Console → **Firestore Database → Rules** → replace everything with [`firestore.rules`](../firestore.rules) → **Publish**. (Or `npx firebase-tools deploy --only firestore:rules`.) The old rules don't know the new fields, so do this first.
2. **Approve your own account.** Firebase Console → **Firestore Database → Data** → `users` → your document (see "Find someone's document" below) → **Add field**: name `approved`, type **boolean**, value **true** → **Add**. Your progress lives in the same document and its `lessons` and `state` subcollections; nothing else changes.
3. **Make the GitHub repository private** (GitHub → the repository → **Settings → General → Danger Zone → Change visibility**). The repository contains the complete course in `course-source/`, so while it is public anyone can read the course there, whatever the website does. Vercel keeps deploying from a private repository.
4. Merge the pull request. Vercel redeploys in about a minute.
5. Optional but recommended: Vercel → your project → **Settings → Deployment Protection**: keep **Vercel Authentication** on with **Standard Protection**. Older deployments still contain the old public course file at their own `…vercel.app` addresses; Standard Protection hides those addresses from the public. You can also delete old deployments under **Deployments**.

## Find someone's document

1. Firebase Console → **Authentication → Users**. Find the person by email and copy their **User UID**.
2. **Firestore Database → Data** → collection `users` → the document with that UID.

Every account gets this document automatically the first time it opens the dashboard or the course, with `approved: false`, a `profile` (name, email, sign-in method), `createdAt` and `consent` (the access notice they accepted and when).

## Approve someone

In their `users/{uid}` document, click the value of **`approved`** and change it to **true** (boolean, not the text "true"). If an older document has no `approved` field, add it: **Add field** → `approved` → boolean → true.

They don't need to do anything. An open dashboard or course tab switches to the full course within a few seconds; otherwise it happens the next time they open the course.

## Take access away

You have three levels. All of them keep the person's saved progress.

| To | Do this | Takes effect |
| --- | --- | --- |
| **Pause / revoke** full access | Set `approved` to **false** | Within seconds in open tabs; always at the next course load |
| **Disable** an account (clearer message, and stays off even if someone sets approved by mistake) | Add field `disabled` → boolean → **true** | Same as above |
| **Block sign-in entirely** | Authentication → Users → ⋮ next to the user → **Disable account**, *and* set `disabled: true` | The Firestore field works at once. The Authentication switch stops new sign-ins at once; an already signed-in browser keeps a valid session for up to 1 hour |

Re-enable: set `disabled` to **false** (or delete the field) and make sure `approved` is **true**. For a blocked sign-in, also **Enable account** in Authentication.

Delete an account completely: Authentication → Users → ⋮ → **Delete account**, then in Firestore delete `users/{uid}` (use **Delete document** and tick the subcollections, so `lessons` and `state` go too).

## Why this is safe

- **Learners can't approve themselves.** The security rules let a learner write only their own summary, profile and consent fields. `approved` can only ever be created as `false`, `disabled` can't be written at all, and the user document can't be deleted (that would wipe the fields). Tested in `tests/firestore.rules.test.js`.
- **The full course is not in any public file.** The build publishes only the course page, the demo script (the course engine with Lessons 1–3 only, about 0.3 MB instead of 2.4 MB) and the course map (titles and topics). The full course is sent by `api/course-app.js`, a Vercel function, after it has
  1. verified the Firebase ID token's signature against Google's public keys (and its expiry, issuer and project), and
  2. read `approved` and `disabled` from that user's own Firestore document.
  It does this on **every** course load. The response is marked `private, no-cache`, so the browser must ask again each time and a revoked account can't reuse a cached copy.
- **Open sessions react live.** The course and the dashboard watch the user's document. When `approved` turns false or `disabled` turns true, an open course tab saves pending progress and reloads into the demo; when an account is approved, it reloads into the full course.
- **Progress is never lost by switching.** The demo saves under its own browser key and never writes to the account, so a revoked or pending account can't overwrite its full-course progress. "Delete all my progress" on the dashboard clears the progress but keeps the access fields.
- **Audio.** The natural-voice clips (see [AUDIO.md](AUDIO.md)) are served by `api/course-audio.js` with the same check: clips of the sample lessons are public, every other clip needs an approved account's ID token. Approval answers are remembered for at most 5 minutes per server instance, so a revoked account can fetch new clips for up to 5 minutes (the open page already switches to the demo at once). Like the course text, the clips are also in the repository's `course-audio/` folder, so keep the repository private.

## Limits worth knowing

- Someone you approve can save what their browser receives while they have access. No website can prevent that; revoking stops future access, not copies already made.
- The full course needs a connection when the page opens (the server check). Once open, it keeps working offline and syncs later, as before. A page opened offline shows the sample lessons with a "couldn't check your access" note.
- The AI tutor (Gemini through Firebase AI Logic) is called from the browser. The demo doesn't use it, but Firebase AI Logic itself can't check `approved`. To stop other websites from using your free Gemini quota, turn on App Check (see SETUP.md, `VITE_RECAPTCHA_SITE_KEY`).
- Removing an account's access in Authentication alone (without `disabled: true`) leaves up to 1 hour for a session that is already open; that's why the table above says to do both.

## Changing the free sample lessons

They are listed in `DEMO_LESSON_IDS` in `scripts/course-lib.mjs`. They must be the first lessons of the course, in order (each lesson builds on the one before), for example the first five lessons of Week 1. The build checks this and fails with a clear message otherwise. After a course update, run `npm run build`: the demo and the course map are rebuilt from the new course automatically.

## Changing the access notice

The wording is in `src/lib/consent.js`. If you change it in a way people must accept again, raise `CONSENT_VERSION`: accounts without full access are then asked to accept the new version on their dashboard.
