# quiz-stem-and-small-pack — repeats judged on stem plus answer; a small pack's floor follows its card count

## Problem (w51 regression, verified on main dd54b93a)
- lib/quiz-shape.ts:97-105 `uniqueQuizQuestions` keys on `q.question` alone (NFKC, trim, collapse,
  lower-case). Ten different questions under "Which statement is correct?" become one.
- lib/quiz-answer.ts:120 drops repeats, then :126 refuses fewer than
  `Math.min(QUIZ_QUESTION_FLOOR, Math.ceil(asked / 2))` as unusable.
- app/api/quiz/route.ts:188 calls `readQuizAnswer(await response.json())` with no count; :198-213 voids
  and answers 502 ai_empty. The route's own prompt (route.ts:85) invites shared stems.
- A 1-3 card pack that yields three good questions is now "try again"; before w51 it got a short quiz.
- Session 61 (c) lists both as open; (d)4 says the NFKC fold is unpinned.

## Who and cost
A student starting a quiz gets "The AI came back empty" for a reply that held a whole quiz; the retry
voids again for the same deck, each attempt takes a slot of the minute's 6 and we pay the generation.
Small packs are the first-day case. Frequency unmeasured (no model was called).

## Fix
1. lib/quiz-shape.ts `uniqueQuizQuestions`: key on the folded stem plus the folded text of the correct
   option (`q.options[q.correct]`, same NFKC/trim/collapse/lower-case fold). The same question re-asked
   with other distractors is still one; different questions under one stem are kept. Update the docblock.
2. lib/quiz-answer.ts: export `quizFloor(cards)` = max(1, min(QUIZ_QUESTION_FLOOR, cards)); add an
   optional third `floor` parameter to `readQuizAnswer`, defaulting to today's expression, so existing
   callers and the cap are unchanged.
3. app/api/quiz/route.ts:188 only: pass `quizFloor` of the number of cards in the block the client
   already sends (count `^Q: ` lines, the format lib/quiz-source.ts:59-64 writes). Check the name of
   the asked-count argument at the call and keep it. An over-count only moves the floor back toward 5.

## Owned files
lib/quiz-shape.ts, lib/quiz-answer.ts, app/api/quiz/route.ts, tests/quiz-answer-wrapped.test.ts

## Reproduce before / measure after
Failing test exists: /private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w52-loose/w52-quiz-stem-and-small-pack.test.ts. On main 3 fail / 1 pass. Move its
cases into tests/quiz-answer-wrapped.test.ts. Two fixtures there (:101 and :120) give their "repeat"
different options; rewrite them so the repeat shares stem and correct answer.
After: `npx tsx --test tests/quiz-answer-wrapped.test.ts tests/quiz-order.test.ts tests/ai-void.test.ts
tests/ceiling-not-the-parse.test.ts` green; tsc 0.

## Tests that must fail on main
- Ten different questions on one stem -> 10 kept (main: unusable).
- Seven on one stem plus three others -> 10 (main: unusable).
- `readQuizAnswer(msg, 10, quizFloor(2))` with three good questions -> 3 delivered (main: unusable).
- A source or route-level pin that route.ts passes a floor.
Controls: same stem, same correct answer twice is one; a 20-card pack still refuses 4 questions; a
reply with 0 questions is still unusable at any floor.
Mutations: key back to stem only -> red; drop the floor argument at route.ts -> red; remove the NFKC
fold -> red (pin it with a full-width / composed-accent pair).

## Do not change
The prompt, the metering, the void / refund logic, QUIZ_QUESTION_FLOOR's value, the cap, the client.
No model call.

## Rules for every w52 implementer
Work only in your worktree and only in your owned files (the ten dictionaries and new tests excepted). Never push. Iterate with `npx tsc --noEmit` and single test files; a build needs NODE_OPTIONS=--max-old-space-size=3072 (if it dies of memory wait two minutes, retry). Never print secrets or env values. .env.local Supabase is PRODUCTION: in any harness every Supabase request is answered by your fake, and a kill switch fails every non-local request before Chrome starts (installed Chrome, headless, own --user-data-dir, a port from your range). Never call /api/generate or /api/try for real, never load a production page in a browser, never send a mail or push or trigger the cron, no live Anthropic calls, no Lemon Squeezy / Meta / Vercel env / Supabase DDL. Mutation-test with a shasum backup and restore byte-for-byte. Read node_modules/next/dist/docs/ before writing Next code.
