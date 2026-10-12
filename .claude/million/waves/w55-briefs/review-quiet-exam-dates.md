# review-quiet-exam-dates

## Problem (verified on main 037d7473)
lib/exam-dates.ts:34-60: readExamDates answers an empty Map on an error and on a throw, so an outage
cannot be told from "no exam set". app/review/page.tsx: `failed` at :283 covers packs and progress
only, so a quiet re-read (the 30 s return) whose exam read alone failed passes the gate at :289;
`setExamDates(exams)` :292 wipes the map ReviewSession uses for the interval clamp, and
buildReviewQueue (:314-322) gets `examDates: exams` = empty, so the new cards come newest-pack-first
instead of nearest-exam-first. sameCards(dealt, shown.current) at :329 is then false, so setQueue +
setDealKey (:330-335) remount an untouched session on twenty different cards. This undoes w54's
exam-first deal with one failed request of three (Session 64 (d) 4).

## Who and cost
Students with an exam date, the highest-intent ones. On a flaky connection the day's twenty swap to
another pack mid-session and every later rating is scheduled without the exam clamp, so cards can be
pushed past the exam. Silent.

## Fix
Preferred: add a sibling in lib/exam-dates.ts that also reports failure, e.g.
`readExamDatesResult(client, userId): Promise<{ dates: ReadonlyMap<number,string>; ok: boolean }>`
(ok false on `error` and in the catch); readExamDates stays, same signature and behaviour, built on
it, so weak-spots, dashboard and home callers are untouched. In app/review/page.tsx keep the last
successfully read map in a ref; on a quietRun with !ok use the held map for BOTH setExamDates and
buildReviewQueue's examDates. A loud run always takes what it read. A quiet run that honestly reads
no dates (ok true, size 0) empties the map. Comment the one consequence: a failed quiet read keeps
dates that may have been deleted on another device until the next good read.

## Owned files
app/review/page.tsx, lib/exam-dates.ts, tests/review-quiet-exam-dates.test.ts (new),
tests/review-load.test.ts and tests/review-quiet-return.test.ts (move pins only),
tests/exam-clamp-reaches-review.test.ts (only to add the new function's cases; its existing
size-0 pins for readExamDates at :82-84 must stay true).

## Tests that must fail on main
tests/review-load.test.ts already executes the page's loader body against stubs (~:227, ~:278); use
the same technique. Case 1: loud run with exams {packA: in 3 days}, packB newer; then a quiet run
whose exam read answers an error -> on main the dealt new cards come from packB and the examDates
state is empty; after: the dealt set equals the shown set (setQueue not called, dealKey unchanged)
and the map handed to ReviewSession still has packA. Case 2: a quiet run that honestly returns no
dates after a loud run with one clears it. Case 3: readExamDatesResult reports ok:false on error and
on throw, ok:true with rows. Mutant (shasum backup, restore): drop the held-map branch -> case 1 red.

## Reproduce before / measure after
The stub-driven test is the measurement; a browser walk is optional (fake Supabase, exam_dates
answering 500 on the second read, tab hidden with the clock 40 s on: the card on screen and
"1 / N" must not change). tsc + the single test files; no full suite.

## Do not change
buildReviewQueue / examFirst in lib/review-queue.ts, the `failed` rule for packs and progress,
`touched`, the loud path, weak-spots, the dashboard.
