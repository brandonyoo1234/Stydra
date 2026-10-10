# card-repair-bounds — a pack never holds the same card twice or more cards than the plan builds

## Problem (verified on main)
lib/card-repair.ts: repairCards (:466) and createCardRepairStream (:496-536) run repairCard per
card with no memory and no limit. app/api/generate/route.ts puts the count only into the prompt
(cardCountInstruction :257-258: `firstPack ? PLAN_CARDS.pro : cardTarget(plan)`) and never
clamps (stream ~:548, non-stream ~:725).
- Ten identical card lines -> ten cards emitted, saved and billed.
- 12 valid lines on a free pack -> 12 saved. lib/upload-offer-truth.ts:29 keys the padlock
  offer on `studyable === PLAN_CARDS.free`, and the pack page says "built at Pro size" when
  cards > PLAN_CARDS.free, so an overshoot gives Pro's size free and switches off the one place
  the cut is sold. 200 lines -> 200 stored.
Auditor's failing tests: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51-model/evidence.test.ts, fuzz in fuzz.ts. Frequency on the live
model is unmeasured (memory records undershoot as the commoner drift); this is a bound, plainly
right, not a measured win.

## Fix
- lib/card-repair.ts: both functions take an optional `{ maxCards?: number }`. Keep a Set of
  normalised `question|answer` (trim, collapse whitespace, lower-case; use a separator that
  cannot occur) and skip a card already seen; drop cards past maxCards. Skipped cards do not set
  `kept`; count them (e.g. `duplicates`, `over`) beside trimmed/dropped for the route's log.
  Same question with a different answer is kept. Steps, concepts, title pass through untouched.
- app/api/generate/route.ts: compute the target once in non-prompt code
  (`firstPack ? PLAN_CARDS.pro : cardTarget(plan)`, Infinity for max) and pass it to both call
  sites. The demo/sample path (:358) passes nothing.

## Owned files
lib/card-repair.ts, app/api/generate/route.ts, tests/card-repair-bounds.test.ts (new)

## Reproduce before / measure after
Before: ten copies -> 10; 12 lines -> 12. After: ten copies -> 1; ten distinct -> 10; 12 lines
with maxCards 10 -> 10 and claimsCutCards({studyable:10,…}) true; Infinity -> 12. Route level:
with the stub-fetch pattern of tests/generate-card-repair.test.ts, a canned 12-card Anthropic
stream for a free user past the first pack yields 10 card lines; a first pack yields up to 25;
max is uncapped. Never call /api/generate through a server or on production; no live model.

## Tests that must fail on main
tests/card-repair-bounds.test.ts with the cases above (unit + route). Mutations: drop the Set
-> red; drop the cap -> red. Keep green: card-repair, generate-card-repair, the refund/void
pins (tests on billing read `kept`), upload-offer truth tests.

## Do not change
The prompt strings: `git diff` must show no change inside any prompt or cardCountInstruction's
returned text (frozen offline bar). The billing rule (isKeptItem / kept), metering, firstPack.

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
