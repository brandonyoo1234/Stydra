# notes-half-outbox

## Problem (verified on main 037d7473)
lib/notes-half-pack.ts:159-166: clearRatings deletes card_progress for (pack, user) after a Live
Notes Try again writes a whole pack over a held half, and nothing else. lib/rating-outbox.ts keeps
unsent ratings per user in local storage keyed `${packId}/${cardIndex}` and replays them when the
connection or token returns. notes-half-pack.ts imports nothing from rating-outbox (grep: no
match). So a rating given to the half's card 3 while offline is replayed after the clear and lands
on the NEW generation's card 3: a never-seen card hidden for days as "Got it", or listed as a weak
spot. Session 64 (d) 4 lists it. The catch branch of clearRatings is also untested.

## Who and cost
Narrow: a paying student (Live Notes is gated) whose stream dropped, who rated the half offline,
then pressed Try again. Near-zero traffic today; shipped because it is plainly right and small.

## Fix
- lib/rating-outbox.ts: `dropPackRatings(userId, packId)`: remove every `${packId}/…` key from
  box.ratings in one write; no-op when none; safe with no window / no storage, like its siblings.
  Must not match pack 70 when asked for 7 (compare the parsed pack id or the `7/` prefix exactly).
- lib/notes-half-pack.ts: call it in writePack right after the update matched the row, BEFORE the
  awaited clearRatings, so a replay cannot slip between. Only on the matched-update path, never on
  the insert path.
- Not in scope, restate in the handoff: a second tab still showing the old half can rate after the
  clear (needs a pack version on the rating, schema); a shared member's rows are not cleared
  (service role / policy); pg_policies for card_progress is still unread (Session 64 (b)).

## Owned files
lib/notes-half-pack.ts, lib/rating-outbox.ts, tests/notes-half-outbox.test.ts (new).
tests/notes-half-progress.test.ts only if a pin moves. NOTE: a sibling item adds new test-only
files that import lib/rating-outbox.ts and lib/outbox-flush.ts (kill-tests-money-data); do not
change any existing export's behaviour: line 283 (`if (box.days.includes(day)) return;`) and line
292 (`box.days = box.days.filter(...)`) and dropRating's `upTo` guard stay exactly as they are.

## Tests that must fail on main
With the suite's storage stub and stub PostgREST (see tests/notes-half-progress.test.ts and
tests/rating-outbox*.test.ts for the harness): queueRating for packs 7, 70 and 8; writePack over
held half 7 -> readOutbox has 70's and 8's entries only (main: 7's is still there). A writePack
whose update matches no row (falls to insert) leaves the box untouched. A db whose delete() throws
still answers the saved pack (the catch branch). Unit: dropPackRatings on an empty box writes
nothing. Mutant (shasum backup, restore): remove the call -> first assertion red.

## Measure
`npx tsx --test tests/notes-half-outbox.test.ts tests/notes-half-progress.test.ts` plus every
tests/*outbox*.test.ts and tests/write-ahead*.test.ts, all 0 fail; tsc 0. No browser, no build.

## Do not change
The save's answer on a failed clear, lib/outbox-flush.ts, the box's storage key or shape.
