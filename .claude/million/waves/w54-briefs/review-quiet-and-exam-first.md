# review-quiet-and-exam-first — /review: a same-day return re-reads quietly; new cards come from the pack with the nearest exam

## Problem A (verified)
app/review/page.tsx:332-334 `useNewDay(retry, () => { if (!touched.current) retry(); })`. `retry` (:315-319) does setLoadFailed(false); setLoading(true); setReloadKey(k+1), and :336-343 returns a bare spinner while loading, which unmounts ReviewSession. `touched` is raised only by a rating, so a student who pressed Show answer and looked at their notes for 30 s (AWAY_MS in lib/use-new-day.ts) returns to a spinner, then card 1 face down; the click that refocuses the window can land on the spinner and be lost. A quiet re-read that fails also replaces a working queue with the load-failed state (:304-309). Recorded in Session 63 (c) as the first new owner call.

## Problem B (verified)
lib/review-queue.ts:551-572: `fresh` is filled walking packs in caller order (newest first, lib/study-packs.ts) then `fresh.slice(0, newLimit)`. buildReviewQueue takes no exam information although the page already holds the pack→exam map (`exams`, :247-250, before the deal at :279). Two 30-card packs, the older with an exam in 3 days, nothing rated: 20 new cards dealt, 0 from the exam pack, and every Keep going repeats it until the newer pack is exhausted.

## Who / cost
A: every reviewer, on the first card of the screen the reminder opens. B: any student with two packs and an exam date on the older one; the exam date is the one thing they told us matters.

## Fix A (page only)
Give the same-day trigger its own path: a `quiet` ref set by the onReturn callback, then setReloadKey(k+1) WITHOUT setLoading(true)/setLoadFailed(false). In the loader, when the run is quiet: on any failure (session outage, read error, throw) change no state; on success, if `touched.current` became true meanwhile change nothing; else compare the dealt queue with the one on screen as a `pack_id:card_index` list — identical: change nothing (the revealed card stays revealed); different: apply queue/elsewhere/caughtUp/moreNew and bump a `dealKey` used as ReviewSession's `key`. `touched.current = false` is reset only when a deal is applied, not at the start of a quiet run. Compare as sets if the shuffle makes order unstable (same set = change nothing). The new-day path (`retry`) stays exactly as it is. Do not touch lib/use-new-day.ts or components/ReviewSession.tsx.

## Fix B (lib + one argument)
buildReviewQueue gains optional `examDates?: ReadonlyMap<number, string>`. Before the slice, stable-sort the packs walked for `fresh` so packs whose exam is today or ahead come first, soonest first (use the same day arithmetic clampToExam uses in lib/spaced-repetition.ts); packs with no date or a past date keep today's order. Due cards and their shuffle are unchanged. With no map the deal is byte-identical to main for a fixed `random`. Pass `examDates: exams` at the page's deal (adapt the shape if `exams` is not a Map of pack id → date) and give `unseenBeyond` whatever it needs to stay consistent with the deal. Home, dashboard and todayDeckFor use only length / re-sort and need no change.

## Owned files
app/review/page.tsx · lib/review-queue.ts · tests/review-queue.test.ts · tests/review-load.test.ts · tests/review-quiet-return.test.ts (new). Shared: in tests/new-day-reload.test.ts move ONLY the /review pins (the SCREENS entry for app/review/page.tsx and the "/review calls the hook above the spinner" test); the dashboard pins in that file belong to dashboard-quiet-return.

## Tests that must fail on main
A (lift the loader as tests/review-load.test.ts does): quiet run with the same rows → no setQueue/setLoading call; an emptied queue → queue replaced and dealKey bumped; a failing read → no state call; touched raised mid-read → nothing applied. Mutant: restore setLoading(true) on the quiet path → red.
B: the two-pack case above → all 20 new cards from the exam pack; exam already sat or no map → identical to main with a seeded random. Mutant: delete the sort → red.

## Reproduce before / measure after (harness, en 390x844)
/review → Show answer → dispatch hidden, +31 s, visible+focus → click a rating at once. Before: spinner sampled, card face down, click lost. After: aria-expanded="true" throughout, 0 spinner samples at 16 ms sampling, the rating PATCH sent. A second context clearing the queue → the untouched tab shows caught-up with no spinner sample.

## Do not change
No cap on due cards, no due ordering change, no interval change (owner calls / another item). No dictionary keys.

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
