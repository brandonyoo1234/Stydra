# notes-saved-row — /notes after save: title + buttons in one unwrapped row, about 424 px wide on a 320 px phone

## Problem (verified)
app/notes/page.tsx:1392 `<div className="flex items-center justify-between mb-6">` holds the h2 title (:1394, no min-w-0, no wrap) and :1399 `<div className="flex gap-2">` with up to four controls: Save again (:1401), Start studying (:1419), Open pack (:1426), New recording (:1431), all `px-4 py-2`, none wrapping. Session 58 (b) measured the row at about 424 px at 320 on the merged build.

## Who / cost
Right after a Live Notes pack is made, the row holding "Start studying" (the press that starts the schedule the reminder cron reads) runs off a small phone and the page scrolls sideways. Live Notes is plan-gated, so this is what a student testing Pro sees.

## Fix (app/notes/page.tsx only)
- Outer row: `flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6`.
- Title block `min-w-0`, h2 `wrap-anywhere`.
- Button group `flex flex-wrap gap-2`.
- The four controls: `min-h-11 inline-flex items-center justify-center` (44 px like the rest of the app).
No copy change, no order change, nothing else on the page.

## Measure-only, with a stop rule: /upload's shift after Generate
Session 58 (b) read CLS 0.21-1.04 on /upload with a canned stream landing in one chunk, all within 120 ms of the press. Replay a canned /api/generate stream at real pace (one JSONL line per 300-500 ms, about 20 s), sum layout-shift entries with hadRecentInput=false at 320 and 390. Record the number. You do not own app/upload/page.tsx: build nothing there; if the sum is over 0.1 write down which element moved and when.

## Owned files
app/notes/page.tsx, tests/notes-saved-row.test.ts (new).

## Before / after
Harness at 320x568 and 390x844 in en, de, si, ko with a canned /api/notes result that saves (fake Supabase answers the insert): document.documentElement.scrollWidth === innerWidth (before about 424 at 320); each control >= 44 px tall and fully inside the viewport; at 1024 the row is still one line; the unsaved state (Save again shown) checked too.

## Tests that must fail on main
tests/notes-saved-row.test.ts: the row's group carries flex-wrap, the title block min-w-0, and each of the four controls min-h-11. Mutant: drop flex-wrap -> red.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
