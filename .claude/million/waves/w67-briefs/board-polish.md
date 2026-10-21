# w67 brief: board-polish (Session 76's four drawing defects + the SPEC 8 decision)

Read `/Users/brandon/.stydra-waves/w67/spec/SPEC67.md` section 9 and, by line
range only, the code you change. Token-efficient: plan briefly, don't re-read,
short report.

## Owned files (only these)
- `lib/whiteboard/layout.ts`, `lib/whiteboard/mathtext.ts`, `lib/whiteboard/place.ts`,
  `lib/whiteboard/triangle.ts` (whichever the fixes need)
- `components/whiteboard/BoardSvg.tsx` (only if fix 2 cannot be done in layout)
- `tests/whiteboard-layout.test.ts`, `tests/whiteboard-fixtures.test.ts`,
  `tests/whiteboard-laid-fixtures.ts`, `tests/whiteboard-render.test.ts`
- `.claude/million/waves/w66-briefs/SPEC.md` (section 8 plain-long-lines row only)
Do NOT touch `lib/whiteboard/types.ts`, `validate.ts`, `index.ts`, `expr.ts`,
any fixture JSON, components/Whiteboard.tsx, WhiteboardView, timeline.ts, routes,
pages or dictionaries. No change to the public API or the LaidBoard shape.

## Fixes
1. Side highlight (`highlight {ref:"AB"}` on a triangle side): today
   `ellipseRound` circles the whole triangle and crosses the "3"
   (triangle-right-pythagoras step 2). Draw an ellipse rotated along the side:
   centre the side's midpoint, semi-major side/2 x 1.1, semi-minor 10-12;
   shrink the minor axis (down to 6) before it would cross a vertex or side
   label box; path still uses only M L Q C A Z; deterministic.
2. Exponent spacing: "3² + 4²" and "x² – 3x" show a gap before the superscript
   in the system handwriting faces. Tighten the base's advance estimate (or
   anchor the superscript to the base's measured end) so the gap is at most
   ~1 unit at size 20; keep `textWidth` the overlap check's measure.
3. Negative fraction: "– 1/2" leaves a wide gap between the minus and the
   stacked fraction; make it the same as an inline "− 1".
4. forces-incline: the body label "m" overlaps the block. The rotated block's
   true outline (not its axis-aligned box) is an obstacle for label placement.
Optional, if cheap: plain-long-lines step 8's underline sits on step 4's box
edge; offset the underline below the box.

## Decision 5 (made by the designer)
SPEC section 4 wins: a figureless board is clamp(32 + rows, 160, 480) tall and
never shifts. Change SPEC.md section 8's plain-long-lines row from "lines shift
up" to "board sized to its 8 lines (370 tall), no shift". Fixture unchanged.
In tests/whiteboard-fixtures.test.ts keep shift 0 and add `height === 370`.

## Tests
For each fix a test that fails on today's code (run it before the fix): the
side highlight's box no longer contains the opposite vertex and does not
intersect any label box; superscript x minus base end <= 1.5 at size 20 for
"3^2" and "x^2"; "-1/2" gap equals the "- 1" gap within 1; "m" label box
clears the rotated block polygon. Every existing whiteboard test stays green
(heights, shifts, label-overlap and inside-viewBox checks). Mutation-test one
line per fix with a shasum backup; restore byte-for-byte.

## Checks
`npx tsc --noEmit`; `npx tsx --test tests/whiteboard-*.test.ts`; eslint on your
files. Render the four affected fixture steps to PNG at 360 in headless Chrome
(own --user-data-dir, own port, static server render as w66 did, no network) to
/Users/brandon/.stydra-waves/w67/polish/ and look at them. Skip the full
build/suite. Commit on your branch with the Co-Authored-By line. Report in under
5 lines.
