# rating-write-ahead — a rating and the study day are in the outbox before the request leaves, so leaving or reloading cannot lose them (M)

## Problem (failing tests + browser walk by the auditor)
- lib/card-progress.ts saveCardRating (:163-186): `dropRating`, then `await sendCardRating`, and `queueRating` only AFTER the retries (800 ms + 2500 ms) or the 30 s deadline fail. lib/streak.ts logStudySession (:88-106) queues the day only in the `.then` after recordStudyDay answers.
- components/ReviewSession.tsx leave waits at most EXIT_WAIT_MS = 1500 (lib/pending-saves.ts:19) then navigates; app/pack/[id]/page.tsx ~:2505 awaits saveCardRating with no exit wait.
- So a rating exists only in an in-flight promise for up to 3.3 s offline / 30 s stalled. Walk (local production build, fake Supabase, kill switch): with card_progress + study_sessions hanging, 3 cards rated in 3 s; finish says "You reviewed 3 cards and locked in 3."; Back to dashboard navigated after 1667 ms; afterwards nothing stored, outbox {}, no study day, dashboard "3/6" beside "Daily Review · 3", /review deals "1 / 3" again. Airplane mode: the last-rated card and today's study day are lost every time. Same in ko at 320x568.
- Failing evidence tests A1/A2/A3: /Users/brandon/memora/.claude/worktrees/w50-ratings/tests/w50-ratings-evidence.test.ts (read it; port A1-A3 into your new test file. B1 belongs to outbox-anon-guard). Walk harness and shots: scratchpad/w50-ratings/ (walk.mjs, hang-*.png, drop-*.png) in session 4f05facd.

## Who / cost
Every student who finishes a review on a train, in a lift or on school wifi and taps the primary button within seconds. Told "locked in", then the same cards are due again and tomorrow the streak can read broken. The trust break that ends a daily habit; the w34-w49 outbox only writes after failure.

## Fix
- saveCardRating: `queueRating(rating, ratedAt)` BEFORE sending (replacing the bare drop at :172, since a newer entry for the card supersedes the older one: confirm in lib/rating-outbox.ts). On success, or on a refusal that is not worthKeeping, `dropRating(..., ratedAt)` (upTo-guarded, so a newer in-flight rating's entry survives). On a keepable failure leave it. Keep the `started.get(card) === ratedAt` newest-wins rule and the returned `{ queued }` meaning (true only when it is being kept after a failure).
- logStudySession: `queueStudyDay(userId, day)` before the attempt; `dropStudyDay` when recorded or when recordStudyDayAt says retry=false.
- Replays are idempotent (same absolute write; the day insert reads-then-inserts under the unique key): a flush in another tab or after a reload re-sending an in-flight entry must not double count. Prove it in a test.
- Readers of the box must not flash "unsaved" for an entry whose write is merely out: ReviewSession (`outboxLeft`, :251, :649 and the writeFailed notice ~:645-670) and the pack page (`ratingsLeft`, :1856-1857). Show the notice only once the save promise has settled as kept (as now), or count only answered entries. The home/dashboard/review counts that fold the outbox in (w44/w45) will now fold in-flight ratings too: that is correct, check nothing double counts a card that then lands.
- Rider (one line, same file): components/ReviewSession.tsx:952 `reviewDay={upcoming && offersCalendar(upcoming.day) ? upcoming.day : null}` so the webview hand-off is not given today's date after 21:00 (Session 59 (d)4; :737 already gates the on-screen link). Pin it in your test.

## Owned files
- lib/card-progress.ts, lib/streak.ts, lib/rating-outbox.ts
- components/ReviewSession.tsx, app/pack/[id]/page.tsx
- tests/rating-outbox.test.ts (adjust pins that assert the box is empty while a write is out), tests/write-ahead.test.ts (new)

## Reproduce before / measure after
Before: A1/A2/A3 fail with actual {ratings:0,days:0}. After: they pass, plus: a successful write leaves the box empty; a 42501 refusal leaves it empty; a second flushOutbox of an already-landed entry issues an identical PATCH and no second study_sessions insert; an older in-flight rating cannot overwrite a newer one. Browser: rerun `node walk.mjs hang en 390 844` and `drop ko 320 568` from the scratch harness against your build; after coming back online and opening /dashboard the fake holds all three cards easy/2/2026-10-17, one study_sessions row for today, outbox {}, /review deals nothing; no "unsaved" notice flashes during a healthy online pass.

## Tests that must fail on main
A1, A2, A3 and the ReviewSession :952 source pin. Mutation: remove the pre-send queueRating -> A1 red; remove the pre-send queueStudyDay -> A3 red.

## Do not change
lib/outbox-flush.ts, lib/supabase.ts, lib/refresh-fetch.ts (owned by outbox-anon-guard), lib/finish-next-review.ts (finish-failed-load), lib/pending-saves.ts, the retry timings, the Hard-card-returns-once and focus behaviour of the review, any dictionary.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
