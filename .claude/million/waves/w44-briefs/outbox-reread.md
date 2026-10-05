# outbox-reread — after reconnecting, /review must not deal the offline-rated cards and /dashboard must re-read

## Problem (verified in code on main)
- app/dashboard/page.tsx:313 `useOutboxFlush(supabase, userId === "mock" ? null : userId)` passes no onFlush. userId is
  set inside the loader after the reads of study_sessions/card_progress have left; the only re-read triggers are Retry
  (~:654) and useNewDay (~:667-674) via setReloadKey. So after the flush writes, the screen keeps the old streak and due count.
- app/review/page.tsx has no flush before dealing: the queue is built from card_progress (reads ~:93-140), and the first
  flush is ReviewSession's mount (components/ReviewSession.tsx:199). Offline-rated cards are dealt again; re-rating
  overwrites the queued rating. app/weak-spots/page.tsx (~:88) reads card_progress the same way.
- Session 53 (d)5 lists both as open.

## Who / cost
A student who studied offline and returns: asked to redo the cards, dashboard shows a shorter streak until reload.

## Fix
(a) Dashboard: before the hook flushes, note what was waiting (`pending(userId)` from lib/rating-outbox.ts). Pass an
    onFlush; when the result shows something was written (ratingsLeft/daysLeft lower than what was waiting, or
    daysRecorded.length > 0) do the silent re-read useNewDay already does (setLoadError(null); setReloadKey(k => k + 1)).
    No skeleton flash. Do NOT change FlushResult or lib/outbox-flush.ts (owned by outbox-deadline).
(b) /review and /weak-spots: a pure helper in lib/rating-outbox.ts, e.g. `withQueuedRatings(rows, readOutbox(uid))`:
    a queued entry's fields (reviewCount, nextReview, and whatever else the row carries) replace or add the row for
    its pack/card. Apply it to the card_progress rows before the queue is dealt, so the queue is right with no extra
    round trip even while the flush is still out.

## Owned files
lib/rating-outbox.ts, app/dashboard/page.tsx, app/review/page.tsx, app/weak-spots/page.tsx,
tests/outbox-arrival.test.ts (new). Do not edit tests/rating-outbox.test.ts, lib/outbox-flush.ts, lib/use-outbox-flush.ts,
components/ReviewSession.tsx, app/loading-wrapper.tsx.

## Before / after (harness)
Seed localStorage `stydra-outbox::<uid>` with 4 ratings (nextReview in the future) and today's day, for cards the fake
reports as due. Before: /review deals those 4; /dashboard streak and due count unchanged 5 s after the 4 writes + 1
insert landed. After: /review deals none of the 4; /dashboard issues one more read of study_sessions/card_progress
after the flush, the streak includes the day, no skeleton. Empty outbox: request counts identical to main on all three screens.

## Tests that must fail on main
- unit: withQueuedRatings replaces a matching row, adds a missing one, leaves other rows, ignores another pack's entry.
- source pins: /review and /weak-spots pass their rows through the helper before dealing; the dashboard hands an
  onFlush that bumps the reload key. Mutants: helper call removed at each site; onFlush removed; re-read on every
  flush even when nothing was written (must be caught: an empty flush adds no read).

## Do not change
The outbox storage format; request count with an empty outbox; the one-auth-read-per-load rule (w39).

## Rules for every w44 item
- Base: main at 1cc8e19 (= c98456a + the wave script). Work only in your worktree; never push.
- Touch only the owned files above (plus the ten dictionaries / a new test file if the brief says so). If the fix needs another file, stop and say so in your report.
- Reproduce BEFORE on main, measure AFTER on your branch, same harness. Harness = local production build (NODE_OPTIONS=--max-old-space-size=3072), your fake Supabase on 127.0.0.1, a kill switch failing every non-local request, installed Google Chrome headless with its own --user-data-dir, service worker blocked. /api/generate and /api/try are intercepted, never served. No production page in a browser, no live AI call, no email/push/cron, no Lemon Squeezy.
- Gate before you report: npx tsc --noEmit (0), npx eslint app components lib scripts tests (silent), npm run build (87/87), STYDRA_GATE=1 npm test (fail 0; baseline 7678 pass).
- Mutation-test your new tests: shasum backup, mutate, see red, restore byte-for-byte.
- Traffic is ~33 visitors a week and there is no paying customer: report what changed on the harness, claim no funnel effect.
- Commits end with: Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
