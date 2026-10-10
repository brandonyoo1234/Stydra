# quiz-reader-tolerant — a complete quiz is not thrown away for a sentence around it, and a broken one is not billed

## Problem (verified on main)
lib/quiz-answer.ts:43-70 readQuizAnswer strips only ```json / ``` fences, hands the rest to
parseModelJson and reads `.questions`; then `if (questions.length > 0) return { ok: true }`.
- No first-{..last-} slice, though lib/grade-answer.ts and lib/deepdive-answer.ts do exactly
  that. Auditor's failing cases (/private/tmp/claude-501/-Users-brandon-memora/4f05facd-6b6f-4f70-af01-c74187e83985/scratchpad/w51-model/evidence.test.ts): preamble + JSON, JSON +
  trailing note, prose around a fenced block, a bare top-level array of ten -> all "unusable".
  app/api/quiz/route.ts then voids and answers 502 for a reply holding a whole quiz.
- No floor, cap or dedupe: nine of ten questions with `correct: 4` -> ok with 1 question,
  billed, scored 1/1; ten identical questions -> ok 10; 200 questions -> ok 200.

## Who / cost
Any student starting a quiz when the model chats around the JSON (likelier in non-English and
on a model swap): a paid generation discarded and "quiz failed" on the feature the Pro pitch
leans on. And the rare mostly-malformed reply is charged and shown as a 1-question quiz.

## Fix (lib/quiz-answer.ts, lib/quiz-shape.ts if the list logic lives better there)
1. After fence stripping: if the text starts with `[`, parse it and treat the array as the
   questions; else if it does not start with `{`, slice first `{` .. last `}` before
   parseModelJson. Keep the ceiling rule: a max_tokens reply still gets only the strict reading
   and returns reason "truncated", never a shorter quiz that looks finished.
2. Dedupe by normalised question text (trim, collapse whitespace, case-fold), keep the first.
3. Cap by slicing to the count the route asks for (read app/api/quiz/route.ts; the comment at
   quiz-answer.ts:~58 records a real run returning 11 — slice, never reject).
4. Floor: fewer than a floor survive -> { ok:false, reason:"unusable" } so the route voids.
   Read the route first: if a small pack is legitimately asked for fewer than ten, the floor
   must be relative to what was asked (pass the asked count in as an optional argument,
   defaulting so existing callers keep working); otherwise 5.

## Owned files
lib/quiz-answer.ts, lib/quiz-shape.ts, tests/quiz-answer-wrapped.test.ts (new).
Read app/api/quiz/route.ts; edit it only to pass the asked count, nothing else.

## Reproduce before / measure after
Before: copy the auditor's cases; the four wrapped replies return unusable, 1-of-10 returns ok.
After: the four return ok with 10; 1-of-10 unusable; ten identical -> unusable (1 < floor);
200 -> 10; 11 -> 10; a clean 10 stays 10 in order; preamble + JSON cut at max_tokens ->
"truncated"; the Chinese bare-quote case in the existing tests still parses. No live model.

## Tests that must fail on main
tests/quiz-answer-wrapped.test.ts with every case above. Mutation: remove the slice -> red;
remove the floor -> red. Keep green: ceiling-not-the-parse, quiz-order, the quiz void/refund pins.

## Do not change
The quiz prompt text, the route's metering/void logic, the question shape sent to the client.

## Wave rules (binding)
Read node_modules/next/dist/docs before touching Next APIs. Iterate with `npx tsc --noEmit`
and single test files (`npx tsx --test tests/<name>.test.ts`); eslint must print nothing.
.env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake and
fails every non-local request before Chrome starts (own --user-data-dir, headless). No live
Anthropic calls, never /api/generate or /api/try through a server, no production page in a
browser, no cron/push/email, never push. Mutation tests: shasum backup, restore byte for byte.
