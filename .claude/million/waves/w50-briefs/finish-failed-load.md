# finish-failed-load — a paused review names today even when the schedule read failed (S)

## Problem (read on main)
lib/finish-next-review.ts:124 `if (elsewhere === undefined || own === null) return own;` returns before the `waiting` cards are folded in at :140. When /review's schedule read did not all arrive (`elsewhere` undefined), a pause at 5 of 20 reads "Next review: <later day>" although 15 cards are due now. This is the w49 review-session-finish defect, left open for the failed-load case (Session 59 (d)4).
Also `own === null` with waiting > 0 (nothing landed, e.g. paused before any rating settled a row) returns null: check what the screen shows then and whether today-with-waiting is the truthful answer; if the callers never reach it, leave it and say so.

## Who / cost
A student on a flaky connection who pauses in the evening reads a later day over cards waiting now and does not come back today.

## Fix
In finishNextReview: when `elsewhere === undefined` and `waiting > 0`, fold only the waiting cards as `today` over `landed` (keys below zero, one per card, as the loop at :140 does) and return `nextReview([...landed, ...waitingRows], today)`. With `waiting === 0` the answer is unchanged ("no elsewhere is the old answer"). Update the doc comment.

## Owned files
- lib/finish-next-review.ts
- tests/finish-next-review-failed-load.test.ts (new)

## Reproduce before / measure after
Unit: `finishNextReview([{card_index:0,next_review:<Saturday>}], dealt, undefined, today, 15)` -> before: Saturday; after: day === today, count 15. Same call with waiting 0 -> unchanged. With `elsewhere` defined -> every existing test in tests/ that covers finishNextReview still green (find them with grep; do not edit them).

## Tests that must fail on main
The waiting-15 / elsewhere-undefined case. Mutation: restore line 124 and it fails again.

## Do not change
components/ReviewSession.tsx (owned by rating-write-ahead, which also carries the one-line calendar gate at :952). `offersCalendar`, `waitingOnPause`, lib/next-review.ts, lib/calendar-link.ts. No dictionary keys.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
