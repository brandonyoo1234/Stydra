# rating-order-and-truth — a card ends on its newest rating, and a landed rating is not called unsaved

## Problem (auditor's failing tests on main 95152027)
Evidence: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51-loose/w51-loose-evidence.test.ts (run2.txt beside it: 1a, 1b, 2 fail).
- ORDER (test 2): a kept Hard is being replayed by flushOutbox, the student rates the same card
  Easy, Easy is answered first, Hard second -> box empty, row ends ease=hard.
  lib/outbox-flush.ts:145-153 checks the entry is current only BEFORE sending;
  lib/card-progress.ts:~270 stands an older write down only between retries, never while its
  request is out. Same hole without a flush (try 1 of A stalled, Prev, B lands, A commits late).
- TRUTH 1a: tries 1-2 dropped, try 3 out, a flush lands the entry and empties the box, try 3 is
  dropped -> saveCardRating answers {error, queued:true} with nothing in the box
  (card-progress.ts:~267 and :205-207: queued comes from worthKeeping(error) alone).
- TRUTH 1b: the rating stands down for a replay still out (:193-198) and answers queued:true;
  the replay lands one turn later.
Screens: components/ReviewSession.tsx:516-525 raises sticky writeFailed and skips setLanded
("locked in N" one short); app/pack/[id]/page.tsx:2514-2518 shows "progress not saved" until a
later flush event. Session 60 (d)4 lists both as left open by w50's review.

## Who / cost
A student on a weak connection who rates a card twice (Prev, Study again, or the pack page
opened while the mount flush replays): the scheduler keeps the press they took back, and the
two screens whose promise is "saved" say it did not save. Trust in spaced repetition on a phone.

## Fix (three lib files; screens untouched)
- Order, non-blocking: in send() remember per card the newest values that landed with their
  turn; when a write with an older turn lands after a newer one, send the newer values once
  more (do not make a fresh rating wait up to 30 s behind a stalled one; it is in the box).
  Apply the same guard to the flush's replay (re-check currency after the send settles).
- Truthful answer: a small memory-only registry in lib/rating-outbox.ts keyed like outKey
  (replay out / landed / refused), set from lib/outbox-flush.ts around :148-153. In
  saveCardRating: (a) last try failed and the entry is no longer this rating's -> answer from
  the registry (landed -> error null; refused -> queued false); (b) stood down with a replay
  out -> await that replay's outcome before answering.
- Move the three evidence tests into tests/write-ahead.test.ts.

## Owned files
lib/card-progress.ts, lib/outbox-flush.ts, lib/rating-outbox.ts, tests/write-ahead.test.ts

## Measure
Before: `npx tsx --test` on the evidence file fails 1a, 1b, 2. After: all pass; write-ahead,
rating-outbox, card-progress-retry, card-progress, outbox-anon-guard, outbox-arrival stay
green. Mutation: remove the ordering guard -> test 2 red; remove the registry answer -> 1a red.

## Do not change
lib/use-outbox-flush.ts (owned by outbox-token-refresh), ReviewSession, the pack page, the
write-ahead rule (the entry is in the box before the request leaves), the anon guard (sendsAs),
the single-flight of flushOutbox, the stored outbox format (old boxes must still read).

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
