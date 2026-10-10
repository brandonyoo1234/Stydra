# upload-stream-and-drop — /upload stops twitching while a pack streams in, and ignores a page drop over a finished pack (M, one file)

## Problem A: empty sections shoved down (measured on b99ccc1d)
Paced canned stream (160 chars/s, 1.2 s to first byte; title, 5 steps, 8 concepts, 12 cards), real tap, hadRecentInput excluded: CLS 0.119 (en 390x844), 0.127 (320x568), 0.119 (ko 390). Every entry is the "Key concepts" section ([15,320] -> 524 -> 729) and the "Flashcards" section (410 -> 614 -> 819), one 204 px jump per arriving step. Cause: app/upload/page.tsx:3418-3420 and :3449-3451 render both headings and their empty bordered `.rows` boxes unconditionally while `studyGuide.map` (:3384) grows above them.

## Problem B: page drop (Session 59 (d)4, read on main)
:1486-1494 `pageDrop.current = (files) => { if (streaming || extracting || files.length === 0) return; if (!textNotesIn(Array.from(files))) setMode("pdf"); void acceptFiles(files); }`. No `hasContent` guard although the picker is drawn only under `!hasContent && !streaming` (:2435): a file dropped over a finished unsaved pack replaces docFiles/mode behind the result or raises an upload error over it. And `setMode("pdf")` runs before acceptFiles validates, so a .zip dropped on the notes tab hides the student's draft behind an empty file tab.

## Who / cost
A: every student on every generate, first pack included, for the 4-10 s the guide arrives. B: desktop students at the save decision; small.

## Fix
A. Render the Key concepts section only when `!streaming || keyConcepts.length > 0`, the Flashcards section only when `!streaming || flashcards.length > 0`. `cardsRef` stays on the flashcards section; the effect at :1070-1077 already waits for `flashcards.length > 0`, so the one automatic scroll still finds it. A finished pack with an empty section looks as today. Check the step-by-step section the same way if the stream can deliver a title before any step.
B. In pageDrop return early when the picker is not drawn (`hasContent` is computed at :2337, below the effect: keep it in a ref set each render), and switch tab only for files that were taken: have acceptFiles report whether it took them and call setMode("pdf") then. A .txt/.md still goes to the notes box.

## Owned files
- app/upload/page.tsx
- tests/upload-stream-no-empty-sections.test.ts (new)
- tests/file-drop.test.ts (extend)

## Reproduce before / measure after
Harness: local production build, faked Supabase, /api/generate answered by an in-page paced ReadableStream (never the real route), real CDP tap. Before: CLS about 0.12 with "Key concepts" at y320 before the first step. After: CLS <= 0.02 over the whole stream at 390x844 and 320x568, en and ko; neither heading in the DOM until its first row exists; both present when streaming ends; the scroll to the first card still fires once. Drop: with a finished pack on screen dispatch a PDF drop on the heading -> no error line, result unchanged, tab not navigated; with a notes draft, drop a .zip -> still on the notes tab with the unsupported-file line (before: file tab).

## Tests that must fail on main
Source pins: each section gated on `!streaming || <list>.length > 0`, cardsRef on the flashcards section; pageDrop returns when content is on screen; setMode("pdf") is conditional on acceptance. Mutation: remove each guard, the test fails.

## Do not change
w49 desktop-drop-paste behaviour (a PDF dropped on the heading with the picker drawn is taken; a dragged text selection goes into the textarea); the restore/draft logic; lib/file-drop.ts; no copy change.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
