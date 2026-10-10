# upload-generate-pressed — /upload's Generate answers the press at once, and an offline press names the connection

## Problem (verified on main dd54b93a)
app/upload/page.tsx `runGenerate`: after the input checks, `await supabase.auth.getSession()` (:1772)
and `await readAllowance(...)` (:1797-1798) both run before `setStreaming(true)` (:1861). The two
Generate buttons are only `disabled={streaming || ...}` (:2739, :2793). Audit on a production build
with every Supabase reply delayed 12 s: Generate tapped twice; at +2 s and +6 s the screen is the
untouched form with an idle button and no status line; "Reading your material…" first appears after
12 s. Offline: nothing for about 7 s, then only `common.error` ("Something went wrong. Please try
again.") from the catch at :2119, with no mention of the connection. app/notes/page.tsx sets its busy
flag before the same awaits (:629-636), so /upload is the outlier.
Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-train/upload-slow-en-390-6s.png, upload-offline-en-390-30s.png, upload-offline-ko-320-30s.png.

## Who and cost
Every signed-in student pressing Generate on a slow phone connection, on the screen where the
product's value is made. The app looks as if the tap missed; the second tap is swallowed silently.

## Fix (this file only, no new dictionary key)
1. A `starting` boolean, set true right after the input checks pass (before :1772) and cleared when
   `setStreaming(true)` runs and on every early return and throw between the two (a try/finally around
   that stretch, or clear in the existing finally: read every `return` between :1772 and :1861 — the
   quota wall, the sample-notes path, a failed allowance read). Both Generate buttons (and the third
   control at :2810 if it starts a run) get `disabled={starting || streaming || ...}`, and while it is
   true the first stage line the stream already uses ("Reading your material…", find its key) is drawn
   in a role=status element where the stage line normally appears. No layout jump when streaming takes over.
2. In the catch at :2119, when nothing arrived (`!partway`) and the error is a rejected fetch (a
   TypeError, not a UserFacingError — see how `userMessage` tells them apart), fall back to
   `t("errors.offline")` when `navigator.onLine === false`, else `t("upload.errTimeout")`, instead of
   `t("common.error")`. Both keys exist in all ten dictionaries (en.ts:484, :1005). An offline press
   should not wait 7 s if it does not have to: if `navigator.onLine === false` at the press, say so at
   once and return, with the notes untouched.

## Owned files
app/upload/page.tsx, new tests/upload-generate-pressed.test.ts

## Reproduce before / measure after
Harness: production build, fake Supabase that delays every reply 12 s, kill switch, headless Chrome
own profile, /api/generate intercepted in the page (never the real route). 200+ chars typed.
- Before: screenshot at +2 s is the idle form. After: within one frame of the tap the button is
  disabled and the status line is up; a double tap sends exactly one POST /api/generate; each early
  return (free quota wall, sample notes) leaves the button enabled again; the topic form behaves the same.
- Offline (CDP offline): the line names the connection in en and ko at 320x568, the textarea still
  holds the notes, and a later online press works.

## Tests that must fail on main
Source pins in the new test: both buttons' `disabled` read `starting`; `starting` is set before the
first await of the run; the generic fallback for a run that brought nothing is not `common.error` for a
network rejection. Mutations (shasum backup): drop `starting` from a button -> red; restore
common.error -> red. Run every tests/*upload* file and tests/i18n.test.ts.

## Do not change
The single-flight guard, the allowance read and its numbers, the stream reader, the save, the walls,
"That pack stopped partway" for a partway failure, the exam-intent hand-off (:2278-2284), any dictionary.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
