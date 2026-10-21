# w67 spec: the whiteboard in the tutor's reply

Builds on `.claude/million/waves/w66-briefs/SPEC.md` (sections 1-6 unchanged; this
replaces section 7). No extra AI call, no schema change, no price/allowance/trial
change. Owner rules: fake Supabase in every harness, no live model calls except
the Live test agent, never /api/generate or /api/try, curl-only production.

## 1. Request

The screens that draw (ai-tutor-chrome both renders, /voice-tutor, /solve) add
`board: true` to the body they already send. Only `board === true` counts;
anything else is "no board", exactly today's route. The flag never reaches the
prompt as text.

## 2. Prompt (one rule, `lib/whiteboard/reply.ts` `BOARD_RULE`)

Appended as one more rule to /api/chat's system block and to /solve's
**solution** call text (never the hint call) when `board === true`. Content:
- only when written working, a graph, a triangle/angle, a number line, a circle
  or a simple force diagram helps; otherwise no BOARD line at all;
- after the reply, on its own last line: `BOARD: ` + one-line JSON
  `{"v":1,"steps":[...]}`, no code fence, nothing after it;
- at most 6 steps (validator allows 8); `say` one short spoken sentence, at
  most 140 chars, in the reply's language, retelling that step (not new
  content); `write` one line of board maths (SPEC 3 marks) at most 80 chars;
- the fixed pieces, one line each, field names exactly as `lib/whiteboard/types.ts`;
- never coordinates or positions: names and values only; one figure per board;
- /solve adds: one board step per numbered solution step, last step boxes the answer;
- two minified examples: `algebra-linear` and `triangle-right-pythagoras`
  (from tests/fixtures/whiteboard, `v:1` kept).
Size: the rule is at most 3,000 chars (~800 input tokens). Expected extra
output: 250-600 tokens on a board turn, 0 on a turn that draws nothing.
`max_tokens`: chat `outputTokens(1000 + BOARD_EXTRA_TOKENS, language)`, solution
`outputTokens(2000 + BOARD_EXTRA_TOKENS, language)`, `BOARD_EXTRA_TOKENS = 700`,
only when `board === true`. The live test reports the measured numbers.

## 3. Parsing (`splitBoardReply(text): { prose, json: string | null }`)

Find the LAST line whose trimmed start is `BOARD:`. Everything from that line on
is removed from the reply, always (the student never sees JSON). `json` is the
rest after `BOARD:` (may span lines), with a surrounding ``` / ```json fence
stripped; over 16,000 chars is ignored. `JSON.parse` in a try; then
`validateBoard` on the server. No RegExp built from model text, no eval.

Fallbacks, all "text only, never an error, never a refund":
- no BOARD line, empty JSON, parse failure, `validateBoard` null: no `board`;
- reply `truncated` by the provider: no `board`. If the BOARD line had started,
  the prose before it was complete, so `truncated` is reported **false**;
- prose empty after the split (model sent only BOARD): the reply is the steps'
  `say` lines joined with spaces; if that is empty too, today's empty-reply path;
- voiceMode: `plainProse` runs on the prose only, after the split.
A degraded step is still sent (it draws as text); a board is dropped only when
validateBoard returns null.

## 4. Response (wire contract shared by board-reply and board-ui)

```ts
// added to /api/chat {reply, truncated} and /api/solve {hint, solution, ...}
board?: { v: 1; steps: CheckedStep[] }; // CheckedStep from lib/whiteboard/types.ts
boardLocked?: true;   // Free after the first full board: steps has ONLY step 1
boardSteps?: number;  // steps in the full board (>= steps.length)
```
All three absent when there is no board. The client treats `board` as `unknown`:
`validateBoard(raw)`, re-copy each raw step's `degraded` when it is a known
`IssueReason`, then `layoutBoard`; any throw or null = no board.

## 5. Gating and counting (server decides; no DDL)

`api_usage` gets a row `{ user_id, route: "board" }` (no route constraint: the
later routes `youtube`/`handoff` were added without DDL). Written only from
`lib/rate-limit.ts` (tests/usage-month.test.ts allows only it and
lib/usage-month.ts). NOT added to `RouteName`/`LIMITS`/`ROW_COST_TENTHS`, so no
meter, quota, fair-use cap or day budget sees it. Two exports:
- `boardAllowance(req, userId): Promise<"full" | "first">`: plan via the
  existing private `planOf`; pro/max -> "full"; free -> all-time count of the
  caller's `route = 'board'` rows (callerClient, `head: true`), 0 -> "full";
  >0, unreadable count or unreadable plan -> "first". Run in parallel with the
  model call (no added latency).
- `logBoard(req, userId): Promise<boolean>`: the insert; true when it landed.
Order after a valid board: free + "full" -> `logBoard`; landed -> full board,
else -> locked. "first" -> locked + `logBoard` (best effort). Paid -> full +
`logBoard` (best effort, never blocks the reply). Locked = `steps: [steps[0]]`,
`boardLocked: true`, `boardSteps: n`. Two simultaneous first replies may both be
full; accepted. Pro/Max stay inside PLAN_CHAT_QUOTA / PLAN_SOLVE_QUOTA exactly
as today (the board rides the same counted turn).
Log one `console.info("[board]", {route, outTokens, steps, degraded, locked})`
per board turn (from the provider's `usage.output_tokens`; no user text).

## 6. Speech sync (client, `lib/board-speech.ts` + `components/TutorBoard.tsx`)

Unit: one step = one `speak(step.say, {lang, signal, onProgress, onEnd})`.
Drive: `{ step, durationMs: say.length * 65, fraction, playing }`.
- Speech on (typed tutor's voice on, /voice-tutor always) and board unlocked:
  speak step 1..N in order instead of `speak(reply)`; the reply prose stays on
  screen. The whole-reply end (voice-tutor mic hand-back, barge-in, speaking
  state) hangs on the LAST step's `onEnd`, exactly where `speak(reply)`'s end is today.
- Pause: `stopSpeaking()`, board holds the step. Play: re-speak the current
  step from its start. Next/previous: stop, jump, speak that step. Replay: step 1.
  A press is treated by the voice loop like today's stop button (no automatic
  mic hand-back). Never two utterances at once.
- First step's outcome not "ok" (unsupported, no-voice, empty; e.g. TikTok/IG
  webviews): fall back to today's path for the reply and let the board play on
  its own clock (undriven, autoPlay). "superseded" = a newer reply took over: stop.
- Watchdog: no `onEnd` within `durationMs * 2.5 + 3000` ms -> treat as ended.
- Speech off (typed tutor voice off, /solve): undriven board, autoPlay for the
  newest reply only; older ones start still at their last step.
- Locked board: speech is exactly today's `speak(reply)`; board shows step 1.
- Leaving the screen (`signal`) or a new turn stops the sequence.

## 7. Unlock with Pro (Free, locked)

Under the one-step board: a line "{count} more steps on the whiteboard" and a
44 px link "Unlock the full whiteboard with Pro" to **/upgrade** (the w64 plans
screen lives inside /onboarding and is not reachable for a returning student).
Paid users never see it. No price on it. New keys (en.ts source, all ten
locales): `whiteboard.moreSteps` ("{count} more steps on the whiteboard"),
`whiteboard.unlockPro`. Key count 1,709 -> 1,711 (HANDOFF-CONVERSION.md line,
as tests/docs.test.ts requires).

## 8. Where it mounts (existing layouts only; w68 redesigns /voice-tutor)

- ai-tutor-chrome.tsx, both message lists: inside the assistant bubble, under
  its text, width 100%, max 520 px. The board is never sent back in `history`
  and never persisted with the conversation.
- /voice-tutor: the latest reply's board between the orb and the transcript.
- /solve: at the top of the revealed solution.
TutorBoard loads by `next/dynamic` (`ssr: false`) only when a reply has a board,
so no first-load chunk grows. 360 px first; no horizontal scroll.

## 9. Carried fixes and the plain-long-lines decision

1. A side highlight (`{ref:"AB"}`) is an ellipse rotated along the side
   (centre the midpoint, semi-axes side/2 x 1.1 and 10-12), not crossing
   vertex or side labels (shrink the minor axis first).
2. "3² + 4²", "x² – 3x": the superscript sits tight on its base in the system
   handwriting faces (fix the advance estimate, not types.ts).
3. "– 1/2": the gap between a minus and a stacked fraction matches inline spacing.
4. forces-incline: the body label "m" clears the rotated block.
5. **Decision: section 4 wins.** A figureless board is
   clamp(32 + rows, 160, 480) tall (plain-long-lines: 370) and never shifts;
   speech sync does not depend on shift. SPEC.md section 8's plain-long-lines
   row changes to "board sized to its 8 lines (370), no shift"; the fixture is
   unchanged and the test keeps asserting shift 0 (add a height-370 assert).
