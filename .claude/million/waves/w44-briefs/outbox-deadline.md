# outbox-deadline — a stalled connection must not erase queued ratings or the study day

## Problem (verified on main)
- lib/supabase-deadline.ts:61-67 names the 30 s budget error "AbortError" on purpose. postgrest-js writes it as
  `AbortError: Supabase request to /rest/v1/card_progress timed out after 30 s`, code "".
- lib/card-progress.ts:34 `ABORTED = /^AbortError\b/`, :49-52 `worthRetrying` returns false for it.
- So (1) saveCardRating treats a timed-out write as a verdict: not queued (queued=false, outbox empty), and
  ReviewSession's red "didn't save" can never become "saved now".
- (2) lib/outbox-flush.ts:94-95 `if (error && worthRetrying(error)) return; dropRating(...)`: a flush answered by the
  deadline DROPS every queued rating; :98-101 with lib/streak.ts:153/163 (`retry: worthRetrying(err)`) drops the day too.
  Auditor's lib-level run: outbox {3 ratings, 1 day} -> {0,0} after one deadline-answered flush, 4 calls.
- navigator.onLine stays true in a tunnel, so pass()'s offline short-circuit (:83) does not help.
- 6 of 10 outbox mutants survive tests/rating-outbox.test.ts (flush not oldest-first; no flush on mount in
  lib/use-outbox-flush.ts; offline check removed; days not stopped on retry; re-read-before-send removed; again-loop removed).

## Who / cost
The student w43's outbox was built for (review on a train). Silent loss of ratings and a broken streak. Few people.

## Fix
- lib/card-progress.ts: add a second predicate, e.g. `worthKeeping(error)` = worthRetrying(error) OR a deadline abort,
  recognised by the SupabaseDeadlineError message (`timed out after`). A caller's own cancel (plain AbortError) is NOT kept.
  `worthRetrying` itself is unchanged (live retries stay: one try after a 30 s stall).
- saveCardRating queues on worthKeeping and returns queued:true.
- lib/outbox-flush.ts pass(): stop the pass and keep the entry on worthKeeping; drop only on a real PostgREST verdict
  (42501, PGRST301, 23xxx ...).
- lib/streak.ts recordStudyDayAt: retry:true for the deadline as well.
- The write is absolute (reviewCount/nextReview), so a stalled write that did commit replays harmlessly; say so in a comment.

## Owned files
lib/card-progress.ts, lib/outbox-flush.ts, lib/streak.ts, tests/rating-outbox.test.ts, tests/card-progress-retry.test.ts
(lib/use-outbox-flush.ts: read only; pin its mount flush from the test, do not edit it. FlushResult's shape must not
change: item outbox-reread reads ratingsLeft/daysLeft/daysRecorded.)

## Before / after
Before: the auditor's probe (scratchpad/w44-studyloop/deadline.test.ts under the session scratchpad, if still there;
else rebuild it with tests/fake-write-client and the real SupabaseDeadlineError): queued=false, pending 0; preloaded
{3,1} -> {0,0}. After: queued=true, pending 1; flush leaves {3,1} after 1 call. A 42501 / PGRST301 / 23505 is still dropped.

## Tests that must fail on main
- deadline on save -> queued; deadline on flush -> nothing dropped, pass stopped after one call; deadline on the day -> kept.
- one test per surviving mutant above (six); each mutant must go red.

## Do not change
The retry schedule of live saves; SupabaseDeadlineError's name; the outbox storage format; any screen.

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
