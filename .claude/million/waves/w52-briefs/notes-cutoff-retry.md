# notes-cutoff-retry — Live Notes after a dropped stream: a way to make the rest again, and a question before the lecture is erased

## Problem (verified on main dd54b93a)
app/notes/page.tsx. After /api/generate's stream drops partway, `setCutOff(true)` (:901) and the
amber notice (:1382-1389, `notes.noticeCutOff`) reads "...your transcript is still here, so you can
make the rest again." But:
- the transcript and its Generate button are drawn only inside `{!hasResults && !generating && (` (:1114;
  the button is at :1295), so with a half pack on screen nothing can regenerate. Controls in <main>:
  Start studying, Open pack, New recording.
- `asking` (:989) is `!saved && (hasResults || transcript.trim().length > 0)`; the half pack saved, so
  it is false and `discard` (:1001) goes straight to `reset()`, which empties the draft. Measured: the
  localStorage draft went from 495 chars to none in one tap, in en 390x844 and ko 320x568.
Shots: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-train/notes2-en-390-1-cutoff.png, notes2-en-390-2-after-new-recording.png, notes2-ko-320-*.png.

## Who and cost
A student who recorded a lecture on a poor connection. They are told the transcript can be remade,
find no button that does it, and the one button that looks like the way forward destroys a recording
that cannot be made again.

## Fix (this file only, no new dictionary key)
1. Inside the `cutOff && !generating` notice add a button labelled `t("common.retry")` that calls the
   existing `generateFromTranscript` (:625, already single-flight), shown when `canGenerate(transcript)`.
   Read `runGenerateFromTranscript` first: a second run must not leave the half pack's saved row and
   state in a confused place. Decide and state in your report what happens to the half pack already in
   the library (simplest honest answer: it stays, the new run saves a new pack; do not delete rows).
   If the free quota refuses the second run, the existing wall / error path must show, with the
   transcript still kept.
2. Make `asking` also true when `cutOff && transcript.trim().length > 0`, so New recording shows the
   existing `notes.discardConfirm` question before `reset()`. Update the comment above it.

## Owned files
app/notes/page.tsx, new tests/notes-cutoff-retry.test.ts

## Reproduce before / measure after
Harness: production build, fake Supabase, kill switch, headless Chrome own profile; /api/generate
intercepted in the page with a canned stream that errors after a few lines (never the real route).
Seed localStorage `stydra-live-transcript` with 400+ chars, open /notes, Generate.
- Before: three controls; one tap on New recording empties the draft key.
- After: the notice carries Try again (44 px tall); a double tap posts /api/generate once; a second
  stream that completes ends on a whole pack with the notice gone; New recording first shows the
  discard question and the draft key is still present until the confirming tap. en 390x844 and ko
  320x568, no sideways scroll, the button is not under the tab bar.

## Tests that must fail on main
Source pins: the cut-off notice contains a control wired to generateFromTranscript; `asking` reads
`cutOff`. If you can lift `asking` into a pure function inside the page's existing lib (only if a lib
file for it already exists and nothing else in w52 owns it — otherwise keep it inline and pin by
source). Mutations (shasum backup): remove the button -> red; remove the cutOff clause -> red.
Run the tests that read app/notes/page.tsx (grep tests/ for "notes/page").

## Do not change
The stream reader, the save, the free wall, the recorder, the truncated ("model stopped") notice,
the banner's own Discard, any dictionary.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
