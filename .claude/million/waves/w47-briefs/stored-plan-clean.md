# stored-plan-clean — a study plan saved before 10-06 still shows ## headings, hyphens and backticks

Read `_common.md` in this folder first. Small; do not grow it.

## Problem (verified on main 6728a457)
- `plainPlan` (lib/study-plan-text.ts:211) is applied only in app/api/study-plan/route.ts (since w45/w46).
- `lib/study-plan-store.ts`: `coercePlan` (:72) and `readStudyPlan` (:129, reads at :140 and :149) hand the stored
  string back as saved.
- `StudyPlanText` (app/pack/[id]/page.tsx:1473-1490) only runs `stripEmphasis` per line.
- Auditor's harness: seeded localStorage `stydra-study-plan-4242::<uid>` with a markdown plan (what the route
  returned before the cleaner), opened /pack/4242, pressed Show plan. Drawn: `## Day 1: Foundations`,
  `- Review cards 1-5`, `### Day 2: Practice`, a backticked word, `Day 3 — Review`.
  Screenshot scratchpad/w47/ai/shots/plan-old-en-390-plan.png; harness `x2.mjs plan-old en 390`.
- Listed in Session 56 (d)5 as dropped by the w46 planner ("a stored study plan not re-cleaned").

## Who and cost
Students who made a plan before the w46 deploy and whose exam date has not passed: a handful, but they are the
returning, exam-dated users. It heals itself as plans expire; this is cheap and plainly right.

## Fix (lib/study-plan-store.ts only)
Clean on read, not on draw: where `coercePlan` builds the stored plan (or just before `readStudyPlan` returns),
set the plan text to `plainPlan(text)`. Requirements:
- `plainPlan` must be idempotent on an already-clean plan: prove it over the fixtures in the study-plan tests; if
  it is not, report it and stop rather than editing lib/study-plan-text.ts.
- Do not write the cleaned text back to storage on read (no new write path); the next save stores clean text anyway.
- Check the import does not create a cycle or pull server-only code into the client bundle (study-plan-text.ts
  must be a pure module; if it imports anything heavy, say so).
- The exam date, the pack id / user id key, expiry and every rejection rule in `coercePlan` stay as they are.

## Owned files
- lib/study-plan-store.ts
- tests/study-plan-store.test.ts

## Reproduce before, measure after
- tsx / unit: store `## Day 1: A`, `- item`, `**Day 3 — Review**`, a backticked word; read back.
  Before: returned as stored. After: "Day 1: A", "item", "Day 3: Review" (whatever plainPlan gives; pin its real
  output, do not invent one). A clean plan reads back byte-identical.
- Browser: `x2.mjs plan-old en 390` page text. Before: contains `## Day 1`. After: it does not; the day headings
  still draw as headings (`isPlanDayHeading`), no overflow at 320, and a plan generated fresh in the same harness
  reads exactly as on main.

## Tests that must fail on main
- A stored markdown plan is read back clean.
- A stored clean plan is read back byte-identical (guards idempotence).
- Mutant: remove the plainPlan call → the first test fails.

## Do not change
- app/pack/[id]/page.tsx (another w47 item owns it), lib/study-plan-text.ts, app/api/study-plan/route.ts,
  the storage key format.
