# w68 brief: board-reply-fixes (correctness first)

Repo /Users/brandon/memora, your own worktree/branch. Read
/Users/brandon/.stydra-waves/w68/spec/SPEC68.md sections B1, B2, B4, and
.claude/million/waves/w67-briefs/SPEC67.md sections 2-3. The failing replies
are real: ~/.stydra-waves/w67/live/calls.jsonl rows n=11 (10 kg block on a 20°
incline: wrong "won't slide" before the board, correction after it) and n=27
(question after the board). Read those two rows only (python, by "n").

## You own
- lib/whiteboard/reply.ts
- app/api/chat/route.ts, app/api/solve/route.ts (prompt text only; no gating,
  quota, price or max_tokens change)
- lib/ai-spend.ts, scripts/ai-spend.ts
- tests/board-reply.test.ts, tests/ai-spend.test.ts, tests/solve-*.test.ts
  that pin the last-line sentence; new fixtures under tests/fixtures/board-replies/

Do NOT edit lib/whiteboard/validate.ts or layout (board-drawing-fixes, which
will coerce numeric strings and imply incline; write your test replies with
valid JSON so they pass with or without that) nor app/voice-tutor, i18n.
Shared contract: the wire (`board`, `boardLocked`, `boardSteps`, reply text)
does not change shape; only the text gets longer when trailing prose is kept.

## Do
1. `splitBoardReply` -> `{ prose, json, trailing }` per SPEC68 B1: first
   balanced JSON object after the last `BOARD:` (string/escape-aware, no RegExp
   built from model text, no eval), fence tolerated, 16,000-char cap kept,
   prose = before + "\n\n" + trailing.
2. `takeBoard`: keep the board only when trailing is "" or one closing
   question (one paragraph, <= 240 chars, ends "?"); otherwise drop the board,
   keep the whole text (text wins). Keep SPEC67 3's truncation/empty rules.
   voiceMode `plainProse` still runs on the prose after the split.
3. BOARD_RULE: add SPEC68 B2's lines, short. Keep BOARD_RULE("chat") <= 3,300
   chars and BOARD_EXAMPLES unchanged; add a length test and a test that each
   new rule is present (numbers unquoted, size relative 1-5, incline + normal,
   figure once, names not coordinates, same final answer, nothing after,
   chemistry).
4. /solve: when `board`, the last-line sentence becomes the B2 wording;
   unchanged without board. Check app/solve/page.tsx (read only) still shows
   the final line correctly with kept trailing prose; report if not.
5. ai-spend: `board` rows are not calls and cost nothing: out of calls and
   dollars by day/route/top accounts and the paid-calls-stop check; one
   "boards drawn: N" line. Test with a ledger containing board rows.
6. Tests (hand-written replies): p2 incline reply verbatim (board dropped,
   text contains "does slide" and the question); n=27 shape (question kept,
   board kept); `}` and `"BOARD:"` inside a JSON string; fenced board then a
   question; trailing two paragraphs; no trailing (today's behaviour);
   truncated reply; reply that is only BOARD. Run the existing board-reply
   suite on main first, then mutation-test 3 of your asserts (shasum backup,
   restore byte-for-byte).

## Gate (yours)
npx tsc --noEmit; eslint (silent); npx tsx --test tests/board-reply.test.ts,
tests/ai-spend.test.ts, every tests/solve-*.test.ts, tests/api-response.test.ts,
tests/answer-truncated.test.ts. The integrator runs the full build and suite.

Hard rules: no live model call (the suite pins its own stub env), never
/api/generate or /api/try, fake Supabase only, never run `npm run ai-spend`
(it reads production; tests call `summarise` directly), no push. Be
token-efficient: plan briefly, cheapest capable model for sub-agents
(sonnet/haiku, one at a time), only open what you need, don't re-read, short
report. Commit ends with the Co-Authored-By line.
