# w68 brief: board-drawing-fixes

Repo /Users/brandon/memora, your own worktree/branch. Read
/Users/brandon/.stydra-waves/w68/spec/SPEC68.md section B3 and w66
.claude/million/waves/w66-briefs/SPEC.md sections 3-4 (by line range). The
failures are pictured in ~/.stydra-waves/w67/live/boards/ (m3, m4, m7, m8,
p1, p3 contact sheets; open only those) and the model JSON is in
~/.stydra-waves/w67/live/calls.jsonl (read the rows you need by "n").

## You own
- lib/whiteboard/{mathtext,layout,place,ticks,validate,types}.ts
- components/whiteboard/* (BoardSvg, BoardControls, WhiteboardView, timeline)
- app/ai-tutor-chrome.tsx (the double mount only)
- tests/whiteboard-*.test.ts, tests/whiteboard-laid-fixtures.ts,
  tests/fixtures/whiteboard/ (new fixtures), new tests/tutor-board-once.test.ts

Do NOT edit lib/whiteboard/reply.ts, app/api/* (board-reply-fixes) or
app/voice-tutor/*, components/TutorBoard.tsx's props, i18n,
tests/tutor-board.test.ts (voice-tutor-layout). Shared contract:
`validateBoard`/`layoutBoard` signatures and the CheckedStep/LaidBoard
shapes stay as they are; board-reply-fixes' tests use valid JSON and must
pass with your coercion in or out.

## Do (in this order; 1-6 required, the ring/box padding at the end of 6 if time)
1. mathtext: `_` takes the rest of the word (letters, digits, further `_`
   drawn as spaces): `W_parallel`, `f_s_max`; `x_1`, `^` unchanged.
2. layout wrap: never break between a number and a following unit token
   (1-5 letters, `°`, `%`, `/s²`-style) nor after an operator. Rows from w67:
   "W = mg = 5 × 10 = 50 N", "f_s_max = 0.2 × 92.1 = 18.4 N", "50 / x 0.5".
3. ticks/labels: tick labels clear every curve and grid stroke (use place.ts
   boxes; flip to the other side or skip a middle label; keep the ends) and
   draw with a background halo (`paint-order` stroke in `var(--bg)`) in BoardSvg.
4. forces: on floor/incline the normal force is always drawn (add `N` when
   none given: dir normal/up, size = weight's, x cos(incline) on a slope);
   the body label is placed clear of every arrow (place.ts against arrow
   boxes, else a note row).
5. validate: numeric strings -> numbers (bad_number only when not numeric);
   `incline` present without `surface` -> surface incline; any force size > 10
   -> all sizes scaled so the largest is 5. BoardControls: "Step n of N"
   `whitespace-nowrap` on one line at 360.
6. ai-tutor-chrome: mount each board once: a `useRailWide()` from
   `matchMedia(RAIL_MEDIA)` (useSyncExternalStore, server snapshot false);
   the rail list renders TutorBoard only when wide and not collapsed, the
   sheet only when narrow. Pin in tests/tutor-board-once.test.ts (source
   scan + the hook's logic). Ring/box padding via textWidth (rings clear "cm",
   box clears "13").
Each fix gets a fixture or a test built from the w67 JSON (p1 incline 30
without surface, p3 book on table, m4 parabola ticks, p2 W_parallel); the
existing 14 fixtures keep passing (adjust an expectation only where SPEC68
changes it, and say which). Mutation-test 3 asserts (shasum backup, restore
byte-for-byte). Render the new fixtures to PNG (tests/whiteboard-render path
or a tsx script into ~/.stydra-waves/w68/boards/) and look at them.

## Gate (yours)
npx tsc --noEmit; eslint (silent); every tests/whiteboard-*.test.ts,
tests/tutor-board.test.ts (read only, must stay green), tests/tap-target,
tests/tutor-*.test.ts that read ai-tutor-chrome. The integrator runs the full
build and suite.

Hard rules: no live model call, fake Supabase only, never /api/generate or
/api/try, no browser on production, no push. Be token-efficient: plan briefly,
cheapest capable model for sub-agents (sonnet/haiku, one at a time), only open
what you need, don't re-read, short report. Commit ends with the
Co-Authored-By line.
