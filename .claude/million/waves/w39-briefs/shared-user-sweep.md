# shared-user-sweep — every mount-time `getUser()` through `sharedGetUser` (M, mandatory)

## Problem (verified at bb11c0e, `grep -rn "auth.getUser()" app components lib`)
15 screens ask the auth server themselves on mount while the root layout's
language provider (app/language-provider.tsx:212) already asks through
`sharedGetUser` (lib/shared-user.ts). Two concurrent GET /auth/v1/user per
signed-in hard load (auditor measured 2 per load on all 15; /review and
/dashboard, already converted, measure 1):
app/deepdive/page.tsx:101, app/feedback/page.tsx:93 (`whoIsSignedIn`),
app/friends/page.tsx:100, app/knowledge/page.tsx:71, app/leaderboard/page.tsx:54,
app/onboarding/page.tsx:93 (`.then`), app/podcast/page.tsx:257,
app/profile/page.tsx:99, app/quiz/[id]/page.tsx:195 (inside Promise.all),
app/quiz/page.tsx:54, app/settings/page.tsx:197, app/upgrade/page.tsx:160,
app/upload/page.tsx:1080 (`.then`), app/voice-tutor/page.tsx:350 (`.then`),
app/weak-spots/page.tsx:59.
Who: every signed-in reload/bookmark/push tap/PWA cold start/return from the
Lemon Squeezy tab onto /upgrade or /upload. Cost is small in ms (calls are
concurrent) — the value is one answer to "who is this" per load (no screen
reading "outage" while the provider reads "user") and closing a sweep dropped
three waves running.

## Fix
On each of the 15: `import { sharedGetUser } from "@/lib/shared-user"`;
`await supabase.auth.getUser()` -> `await sharedGetUser(supabase)`;
`supabase.auth.getUser().then(` -> `sharedGetUser(supabase).then(`; the
Promise.all entry -> `sharedGetUser(supabase)`. Change nothing else: error
branches, `isSessionOutage`/`authCheckResult` guards and `.catch` chains stay
exactly as they are (sharedGetUser resolves/rejects as getUser does).
settings: add a one-line comment that the read is mount-only, and that a
re-read within 10 s of `updateUser({ email })` (same token) would get the
held answer with the old email.

STAY BARE, each with a one-line comment why:
- app/auth/page.tsx:446 — the sign-in screen's redirect decision; pinned by
  tests/signup-last-mile.test.ts:365; rarely mounted signed-in.
- app/notes/page.tsx:398 `savePack` — a write long after mount; a fresh token
  check right before the insert is the point.
Do NOT touch app/landing-page.tsx (already shared via startHomeSession on the
"in" hint; another item owns that file), lib/pack-load.ts (already given
`withSharedUser`), app/review, app/dashboard, app/signed-in-home.tsx (other item).

## Owned files
The 15 pages above + app/auth/page.tsx + app/notes/page.tsx (comments only);
tests: session-reads, unanswered-session, free-cap-on-arrival, owns-pack,
paid-return, pending-topic, unsaved-pack, onboarding-session-answer,
feedback-author-survives-silence, feedback (all `tests/<name>.test.ts`), and new
tests/shared-user-sweep.test.ts.

## Tests to change (follow the needle; never let a scanner pass vacuously)
- session-reads.test.ts:53 chain regex -> also `sharedGetUser\(\w+\)\s*\.then\s*\(`; count stays 4.
- unanswered-session.test.ts:294/338: `indexOf("auth.getUser()")` and the
  `.length` offset in `bindings` must find `sharedGetUser(supabase)` too; raise
  the `SCREENS.length >= 2` floor (:405) to the real count measured on main
  before the change, and assert it is unchanged after.
- Needles `supabase.auth.getUser().then(` -> `sharedGetUser(supabase).then(`:
  free-cap-on-arrival:61, owns-pack:271/277, paid-return:203/233,
  pending-topic:644, unsaved-pack (347, 367, 380, 397), onboarding-session-answer:226.
- feedback-author-survives-silence:285/294 and feedback.test.ts:112: match
  `sharedGetUser(` and count it once. Tests that lift page code into `new
  Function("supabase", ...)` must now inject `sharedGetUser` (or a stub client
  with `getSession`); keep them driving the real answer shapes.
- Already accept both — check, do not edit: session-outage:274,
  settings-session-silence:144/154.
- NEW shared-user-sweep.test.ts: comment-stripped app/**/*.tsx and components/**
  may contain `auth.getUser()` only in app/auth/page.tsx, app/notes/page.tsx and
  app/landing-page.tsx; the message names the offending file. Must fail on main.

## Reproduce / measure
Before (main): local prod build, NEXT_PUBLIC_SUPABASE_URL = your fake, kill
switch, stored session in localStorage; count browser GET /auth/v1/user over 9 s
on each of the 15 routes -> 2. After -> 1; /review and /dashboard stay 1; the
server-side check on /settings and /leaderboard API routes is unchanged.
Mutation: revert one page to bare -> count 2 and the sweep test names it.
Gate: tsc, eslint silent, build 87/87, STYDRA_GATE=1 npm test fail 0 (env -u the
two Supabase vars; heavy steps under the shared flock).
