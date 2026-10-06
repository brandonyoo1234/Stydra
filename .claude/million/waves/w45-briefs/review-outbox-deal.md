# review-outbox-deal: /review stops saying "all caught up" when 20 new cards were rated offline and more wait behind them

## Problem (verified on ad9affb0)
- app/review/page.tsx:226-240 deals with `buildReviewQueue` from server progress (plus ratedHere) only; :66-71 then filters the dealt cards with `withoutQueuedRated(queue, isDue, localDateKey(), readOutbox(userId))`. The deal is capped at 20 new cards, so when those 20 are exactly the 20 in the outbox the filter leaves 0 and the empty state renders, though unseen cards remain.
- The page never mounts `useOutboxFlush` (only dashboard :315, pack page :1654 and ReviewSession :200 do), so on the empty state the box is never sent and the false "done" survives reloads.
- app/weak-spots/page.tsx:125 and app/dashboard/page.tsx:346 already merge with `withQueuedRatings` (lib/rating-outbox.ts:244) before reading; /review is the odd one out. Stale comments: lib/rating-outbox.ts:17-18 and ~:233 ("/review, whose deal is closed to the box").
Auditor's lib repro (30-card pack, 20 queued): main dealt 20, after filter 0, unseenBeyond 10.

## Who / cost
A student who rated a full new-card session on a failing connection, then returns by the reminder mail or push (both link straight to /review). They are told to come back tomorrow while 10+ cards wait and their ratings stay unsent. Rare, but it is a false "done" on the one return path.

## Fix
In `load()`: `progress = withQueuedRatings(withRatedHere(rows, ratedHere), readOutbox(uid))` (match the existing local names) and pass it to both `buildReviewQueue` and `unseenBeyond`. Keep `withoutQueuedRated` in the memo as the belt for due-card re-shows. Mount `useOutboxFlush(supabase, userId)` on the page so the empty state also sends the box; make sure it does not double-flush harmfully with ReviewSession's own (read lib/use-outbox-flush.ts; if two mounts are unsafe, mount the page's only while the empty state shows). A flush must not trigger a re-deal under the student's hands (see the comment at :60-66). Correct the two stale comments.

## Owned files
app/review/page.tsx, lib/rating-outbox.ts (comments, and a small pure helper if you extract the merge), tests/outbox-arrival.test.ts, tests/rating-outbox.test.ts

## Reproduce before / measure after
- tsx: 30-card pack, 20 outbox ratings, empty server progress: before 0 cards after the filter; after, the 10 unseen cards and none of the 20 queued.
- Harness: seed `stydra-outbox::<uid>` with 20 ratings, open /review. Before: the all-caught-up text and 0 writes to card_progress at the fake. After: "New 1 / 10" and the fake records the 20 queued writes. Control with an empty box: identical request count and deal to main. Session 54 (a)2's case (4 queued, nothing behind) still says all caught up.

## Tests that must fail on main
The 30/20 case at lib level, and a source pin that /review's deal reads the box before `buildReviewQueue` and that the page mounts the flush. Mutant: remove the merge.

## Do not change
components/ReviewSession.tsx (another item owns it), app/weak-spots, app/dashboard, the queue rules in the review-queue lib, NEW_CARDS_PER_SESSION.

## Rules for every w45 item
- Work only in your own worktree, only in the owned files (plus the ten dictionaries where the brief says so). Read AGENTS.md first; this Next.js has breaking changes, read node_modules/next/dist/docs before writing route or page code.
- Before calling it done: `npx tsc --noEmit` (0), `NODE_OPTIONS=--max-old-space-size=3072 npm run build` (87/87), `npx eslint app components lib scripts tests` (silent), `STYDRA_GATE=1 npm test` (fail 0). Iterate with tsc and `npx tsx --test tests/<name>.test.ts`; if a build dies of memory wait two minutes and retry; a Google font fetch failure is a retry, not a bug.
- New tests must fail on main and pass on the branch. Mutation-test the fix: shasum the file, break it, see the test fail, restore byte-for-byte.
- Harness: local production build, every Supabase request answered by your fake on 127.0.0.1, kill switch failing every non-local request before Chrome starts, installed Google Chrome headless with its own --user-data-dir and a debugging port from your range. .env.local Supabase is PRODUCTION: never reach it. Never call /api/generate or /api/try (intercept), no live Anthropic call, no production page in a browser, no cron, push, email, Lemon Squeezy, Meta, Vercel env or DDL. Never print secrets. Never push.
- Say plainly in the handoff what you measured, what you did not, and what is unverified.
