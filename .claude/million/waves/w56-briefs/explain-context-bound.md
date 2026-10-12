# explain-context-bound — three small routes send whole caller-chosen cards to the model

## Problem (verified on main)
- app/api/quiz-explain/route.ts:41-58: question, chosenAnswer, correctAnswer are
  each allowed MAX_CARD_TEXT_CHARS = 4,000 (lib/input-limits.ts:67); flashcards up
  to 200 items / 40,000 chars. `cardsFor(..., EXPLAIN_CARDS)` (lib/card-context.ts:85,
  :177) narrows to 10 cards but nothing clips a card, so ten 4,000-char cards go
  whole into the prompt (:107-108) for a 200-token answer.
- `LIMITS["quiz-explain"]` is 15/min and 600/month free (lib/rate-limit.ts:217).
  Auditor's table: 600 x $0.0157 = $9.40 of one free account's $18.92 worst case.
- Same shape, smaller: app/api/grade/route.ts:38-42 (question + correctAnswer
  4,000 each, x400/month) and app/api/study-plan/route.ts:50-54 (12 unclipped
  cards up to 40,000 chars, x60/month).

## Who and cost
No student: a real question, its options and a card are a few hundred
characters. This is the per-call bound under the daily ceiling, with no env and
no product change; it roughly halves what one abusive free account can spend.

## Fix
Clip at the prompt, never refuse (the size checks and their error codes stay
exactly as they are).
- One helper beside `cardsFor` in lib/card-context.ts, e.g.
  `clipCard(card, { question: 400, answer: 800 })` and `clipText(text, max)`, built
  on the existing `cutAtBoundary` (lib/notes-limits.ts:335). Export the numbers
  as named constants with a comment on why.
- quiz-explain: clip each of the ten context cards (400/800) AFTER `cardsFor` has
  ranked on the full text; clip question/chosen/correct to 1,000 each where they
  are interpolated.
- study-plan: the same card clip on its 12 cards.
- grade: clip question and correctAnswer to 1,500 at interpolation; leave
  userAnswer (already MAX_MESSAGE_CHARS) alone.
- A request whose fields are all under the clips must produce a byte-identical
  provider request body to main.

## Owned files
- lib/card-context.ts
- app/api/quiz-explain/route.ts
- app/api/study-plan/route.ts
- app/api/grade/route.ts
- tests/explain-context-bound.test.ts (new)

## Must not change
- lib/input-limits.ts, lib/pack-shape.ts, lib/notes-limits.ts, lib/rate-limit.ts,
  lib/explain-prompt.ts; the order of metering vs the model call in each route;
  refund/void handling; `EXPLAIN_CARDS`, `STUDY_PLAN_CARDS`; the tutor (/api/chat).
- tests/input-limits.test.ts scans these routes: keep `body ??= {}` and the check
  calls as their own statements.

## Tests that must fail on main (stub the provider fetch as tests/ai-void.test.ts does; no live call)
- POST quiz-explain with ten 4,000-char cards and 4,000-char question/answers:
  the captured request's user content is under 16,000 chars (about 52,000 on
  main) and still contains the start of the question and of the best-matching card.
- study-plan with twelve 3,000-char cards: under 16,000. grade with 4,000-char
  question and correct answer: user content under 8,000 with the whole userAnswer.
- A normal request (10 cards of ~80/~160 chars) yields the same body with the
  helper applied and bypassed.
- The clip cuts at a boundary, never mid surrogate pair (a Korean and an emoji card).
Mutation: remove the clip in quiz-explain; the first test fails. shasum backup, restore.
Run: tsc, the new file plus tests/input-limits.test.ts tests/ai-void.test.ts tests/escaped-throw.test.ts and any tests/*card-context* / *explain* / *study-plan* / *grade* files, eslint.
