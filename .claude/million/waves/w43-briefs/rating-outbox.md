# rating-outbox — ratings and the streak day from a review done offline are never sent again

## Problem (verified on main c0345c2)
- components/ReviewSession.tsx:395-418: a failed `saveCardRating` only raises a sticky `writeFailed`
  ("That rating didn't save… Check your connection") and keeps nothing to resend.
  app/pack/[id]/page.tsx:2271-2274 does the same (`pack.progressNotSaved`).
- lib/card-progress.ts:19 retries only at 800 ms and 2.5 s (Session 44 #7: "nothing survives a page
  unload"). lib/streak.ts:73-103 forgets a failed day and only retries on the next rating's call, so
  after the summary nothing records the day. No `online` listener exists in app/, components/, lib/.
- Auditor (fake Supabase, /review, 6 due cards): offline after card 1, rate all 6, back online, wait:
  0 card_progress and 0 study_sessions writes; both warnings stay. Offline for 3 of 6: 3 writes;
  reload deals the "reviewed" cards again. Listed and dropped (not rejected) by w34/w35 planners.
- Who: students reviewing on a train / patchy campus Wi-Fi. Every rated card returns unstudied; a
  fully offline session breaks the streak next morning — the habit the reminders and paywall lean on.

## Fix (no DDL)
- New lib/rating-outbox.ts: per-user localStorage queue (try/catch every access; in-memory fallback).
  Key `user/pack/card`; the newest rating replaces an older entry; each entry = the CardRating fields
  + the time rated. Pending study days keyed by their local date (`studied_at` is written explicitly,
  lib/streak.ts:124-127, so a day replayed later lands on the right date).
- On a `saveCardRating` error that `worthRetrying` (lib/card-progress.ts) accepts, ReviewSession and
  the pack screen enqueue the rating (still showing the warning). Refusals (RLS 42501, PGRST301 auth,
  23xxx) are not queued. A failed day is queued.
- `flushOutbox(supabase, userId)`: single-flight; resends each rating through `saveCardRating` and
  each day through a day-specific path (careful: `logStudySession`'s memo resets on a different
  `today` — use/export `recordStudyDay` or add a dated entry point rather than corrupting today's
  memo); removes each entry on success; idempotent.
- Run it on `window` "online", on ReviewSession mount and leave(), on the pack screen's mount, and on
  /dashboard mount (one shared hook, e.g. `useOutboxFlush`). When a flush empties the queue while the
  warnings are on screen, clear writeFailed / dayMissed (lib/session-warnings.ts) or swap in one
  "Saved now" line (new key in all ten dictionaries if added).
- Stale-overwrite guard: skip an entry older than the server row's last write if readable; otherwise
  newest-wins per key is the rule — document it.

## Owned files
lib/rating-outbox.ts (new), lib/card-progress.ts, lib/streak.ts, lib/session-warnings.ts,
components/ReviewSession.tsx, app/pack/[id]/page.tsx, app/dashboard/page.tsx,
tests/rating-outbox.test.ts (new), dictionaries only for a new line.
Not app/review/page.tsx, app/weak-spots/page.tsx, lib/review-session.ts (review-nav-guard owns them).

## Reproduce before / measure after
- Fake-Supabase build, kill switch, /review with 6 due cards: wait 3 s, setOffline(true), rate all,
  setOffline(false), wait 5 s. Before: 0 card_progress / 0 study_sessions writes, warnings stay.
  After: one write per card + one study_sessions insert; warnings clear. Variant: close the tab
  offline, reopen /dashboard online -> writes land on mount. Same on a pack's Study.
- Online control run: write count identical to main (no double writes from the flush).

## Tests that must fail on main
- Unit (fakeWriteClient-style): newest-wins per card; refusal not queued; day queued under its own
  date and replayed with that date; flush idempotent and single-flight; storage throwing is survived.
- Source pin: ReviewSession and the pack screen enqueue on a retryable failure.

## Do not change
- saveCardRating's update-or-insert rule and its retry delays; the sticky-warning principle until a
  real save lands. Heavy steps only under flock heavy.lock; the four AGENTS.md checks.
