# dashboard-quiet-return — a same-day return no longer blinks the banner or the Retry skeleton

## Problem (verified)
app/dashboard/page.tsx:800-808: one callback serves both useNewDay triggers (new day, and back after >= 30 s the same day). It calls `retry()` (skeleton + `setPackTotal(null)`, :772-782) whenever `loadError === "loadFailed"` with no library on screen, and otherwise `setLoadError(null)` before the read. The loader only ever SETS the error (search `setLoadError(` — about :548, :627, :634, :674), so on a bad connection a standing "couldn't load" banner is cleared and set again at every return, and a failed empty library shows the skeleton each time. Session 63 (c), second new owner call.

## Who / cost
Any student on a flaky connection switching between the dashboard and their notes: the screen flickers its error on every return and reads as broken.

## Fix
- Pass useNewDay a second callback for the same-day return that only bumps `reloadKey`: no `setLoadError(null)`, no `retry()`. The morning callback keeps today's behaviour exactly.
- Make the loader decide the error once per run: compute `next: null | "loadIncomplete" | "loadFailed"` and call `setLoadError(next)` after the pack read, so a read that worked clears a standing banner and one that failed leaves it standing without a blink (React bails out on an equal value).
- The failed-empty-library case keeps its LoadFailed panel up while the quiet read is out and is replaced by the library when it lands (check `loading`/`packTotal` so "Let's build your first pack" is never drawn over an intact library — see the comment at :784-794 and tests/library-not-yet-read.test.ts).
- lib/use-new-day.ts is not touched; check its signature for the second callback (app/review/page.tsx passes one today).

## Owned files
app/dashboard/page.tsx · tests/dashboard-quiet-return.test.ts (new) · tests/library-total-counted.test.ts · tests/library-not-yet-read.test.ts. Shared: in tests/new-day-reload.test.ts move ONLY the dashboard pins (SCREENS entry for the dashboard, `dashboardNewDay`, FAILED_FIRST and the tests using them); the /review pins in that file belong to review-quiet-and-exam-first.

## Tests that must fail on main
- Loader lifted or driven with stub reads: a quiet run over a standing `loadIncomplete` that fails again makes zero `setLoadError(null)` calls; one that succeeds ends on null; a quiet run never calls setLoading(true) or setPackTotal(null).
- Source pins: the same-day callback body contains no `retry(`, no `setLoadError(`, no `setLoading(`; the morning callback's first statement is still the failed-empty-library retry.
- Existing pins at tests/library-total-counted.test.ts (~:213) and tests/library-not-yet-read.test.ts (~:193) name current call shapes: move them with the change, do not delete what they protect.
- Mutants: put `setLoadError(null)` back in the same-day callback → red; make the loader set the error before the read → red.

## Reproduce before / measure after (harness, en 390x844, packs read answered 500)
5 returns (hidden, +31 s, visible+focus). Before: the banner node is removed and re-added and/or one skeleton sample per return. After: banner node identity unchanged across all 5, 0 skeleton samples; then let the read succeed → banner gone, library drawn, no skeleton. Also: queue cleared on another device → "N cards ready" updates after a return with no skeleton (w53's behaviour must hold).

## Do not change
No search/useMemo/perf work here. No dictionary keys. Retry button behaviour unchanged.

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
