# w66 spec: the tutor whiteboard's language, engine and renderer

Owner spec: `.claude/million/waves/w66-owner-spec.md` item 1. w66 builds the
board with **no AI call and on no route**. w67 makes the tutor's existing reply
carry board steps, syncs speech, gates it and runs the approved live test; w68
redesigns /voice-tutor around it; w69 the landing page. Nothing here is mounted.

The contract is `types.ts` beside this file, copied byte for byte to
`lib/whiteboard/types.ts` by both items. Where this file and types.ts differ,
types.ts wins and the implementer says so in their report.

## 1. The board model

A board is a list of **steps** (at most 8). Each step has:

- `say`: what is spoken while the step draws (plain sentences, at most 280 chars);
- `write` (optional): the line written on the board, in board maths (section 3);
- `draw` (optional): up to 6 **pieces**, drawn in order after the written line.

The board accumulates like a real one: written lines stack downwards in the
**lines region**, and figure pieces build up one **figure** in the **figure
region**. Nothing is erased between steps.

**The model never sends a board coordinate.** It names things and gives values:
a function and its x range, a triangle's side lengths and angles with vertex
names, a number line's range and marked values, a force diagram as a body and
named forces with directions and relative sizes. Values in the maths' own space
(a graph point `"(2, -1)"`, a number-line value `"0.75"`) are values, not
coordinates. Layout computes every coordinate.

### Pieces (the fixed set; `PIECE_KINDS`)

| kind | fields | draws |
|---|---|---|
| `axes` | x range, y range?, labels?, grid? | the figure: axes through the origin (or at the edge), tidy ticks |
| `plot` | fn, x range?, label?, mark? | a curve on the axes (creates axes if none) |
| `triangle` | 3 vertex names, sides?, angles? | the figure: a triangle solved and drawn to scale |
| `angle` | at (vertex), label? | arc at that vertex (square for 90 degrees) |
| `numberline` | from, to, step?, points?, shade? | the figure: line, ticks, dots (open/closed), shaded run |
| `forces` | body?, surface?, incline?, forces | the figure: a body and arrows sized relatively |
| `circle` | radius, center?, label?, show? | the figure: a circle with its radius or diameter drawn and labelled |
| `line` / `arrow` | from, to (refs), dashed?, label? | between two named things |
| `label` | at (ref), text | text beside a named thing, never over a stroke or label |
| `highlight` | target? | circle-this: a loose ellipse with a faint wash |
| `underline` | target? | a hand-drawn underline |
| `box` | target? | a box round the target (the final answer) |

A **Ref** names a thing: a vertex `A`, a side `AB`, a circle centre, a force
`W`, a plot label `f`, `O` (origin), a graph point `"(2, 0)"` (axes only) or a
number-line value `"3"`. A **Target** is this step's line (omitted), another
step's line `{ step }` (1-based, not a later step), a run of a line
`{ step?, text }`, or `{ ref }`.

**One figure per board.** The first figure piece (axes/plot, triangle,
numberline, forces, circle) fixes its kind. A later piece of the same kind
extends it (more plots on the same axes, more forces on the same body); a
different kind is `second_figure`. A board with no figure piece is lines only.

## 2. Validation (`lib/whiteboard/validate.ts`)

`validateBoard(raw: unknown): CheckedBoard | null`. Null only when `raw` is not
`{ v: 1, steps: [...] }` with at least one step whose `say` is a non-empty
string; then the caller shows the reply as it does today. Steps past 8 are
dropped. Strings are trimmed; `say`/`write` over their limits are cut at a word
boundary (not a degrade).

Each step is checked on its own. Any of these drops that step's whole `draw`
and sets `degraded` (the step becomes plain text: its `write`, or its `say`
written at label size when there is no `write`):

- `unknown_piece`: a kind outside `PIECE_KINDS`, or a piece that is not an object;
- `missing_field`: a required field absent or (other than a number) the wrong type, a malformed ref,
  a vertex name list that is not 3 distinct names;
- `bad_number`: non-finite, a string where a number goes, |v| > 1e6, an empty or
  reversed range, a force size outside 0.1..10, an incline outside 5..75;
- `too_long`: a label over 24 chars or a name over 12;
- `too_many_pieces`: over 6 in the step, or the board's running total over 24;
- `impossible_triangle`: section 4;
- `bad_expression`: `fn` not in the grammar of section 5;
- `bad_ref`: a ref or target naming nothing the figure has (yet), or a later step;
- `second_figure`: section 1;
- `too_complex`: a fourth plot, a seventh force, a ninth number-line point.

Validation never throws and never evaluates text as code: no `eval`, no
`Function`, no `RegExp` built from model text, no property lookup by a model
string on a non-null-prototype object (`Object.create(null)` or `Map`).

## 3. Written maths (`write`, `label`, side and point labels)

Plain text with five marks, parsed into a small tree and **typeset by layout**
into text and path strokes (the renderer only draws them):

- `a/b` with no spaces round the slash stacks a fraction: numerator over a bar
  over denominator at 0.8 size. An operand is a number, a letter run (`3x`), a
  `( )` group (parens dropped) or `sqrt(...)`; `^` binds tighter than `/`.
  `a / b` with spaces stays inline.
- `^` raises the next operand (a signed number, one letter, or a group) at 0.65
  size, 0.45 em up; `_` lowers it 0.2 em.
- `sqrt( )` and `√` before an operand draw a radical with its bar over the contents.
- `*` is drawn as `×`; the word `pi` as `π`; a `-` that is a minus as `−`.
- Anything else (words in any of the ten languages, `± ≈ ≠ °`) is drawn as written.

Depth past 3 or a mark that cannot be read (unbalanced group) draws that whole
line as plain text, never half-typeset. `underline`/`highlight` `text` targets
match the source string; a run inside a fraction falls back to the whole line.

## 4. Layout (`lib/whiteboard/layout.ts`)

`layoutBoard(b: CheckedBoard): LaidBoard`, pure and deterministic.
`boardFrom(raw)` = validate then layout (null when validate is null).

**Frame.** Width is always 360. With a figure: height 480, figure region
`{16, 16, 328, 232}`, lines region `{16, 260, 328, 204}` (6 rows). Without:
height = clamp(32 + the rows' heights, 160, 480), lines region the whole inner box.
Height never changes during play. Every stroke stays inside its region with the
16-unit margin; text is checked with `textWidth`.

**Lines.** One row per written line at size 20, left aligned; a row is 34 tall
(`BOARD.lineHeight`), or 50 (`BOARD.tallLineHeight`) when it holds a stacked
fraction or a radical over one. A line wider than
328 wraps at a top-level space (at most 3 rows), then shrinks to 15, then is
drawn plain at 15. Per step, `shift` is 0 until the current step's last row
would pass the region's bottom, then the negative offset that brings it to the
bottom; the renderer clips the lines layer to the region.

**Axes and plots.** Tidy ticks: step = 1, 2 or 5 x 10^k giving 4 to 8 ticks,
labelled at 12 in soft ink; axes cross at the origin when it is in range,
else sit on the region's edge. y range when omitted: the samples' 5th to 95th
percentile, padded 10%, widened to include 0 if within 25% of the span. A plot
is sampled at 400 points; the curve is **cut, not joined**, where a value is
non-finite, leaves the view by more than the y span, or jumps across the view
between neighbours with a sign change (an asymptote). Each run becomes its own
path. A plot with no finite run degrades to a note row: its `fn` written as maths. `mark` x values get dots.
Plot labels sit at the right end of the longest run.

**Triangle.** Solve from what is given: SSS (strict triangle inequality),
SAS, ASA/AAS (two angles summing under 180), right angle plus two sides, SSA
(the acute solution; none: impossible). Three angles must sum to 180 +/- 0.5.
Given lengths and angles that disagree by over 1% is impossible. Labels only
(no numbers): a 3-4-5 shape when an angle is 90, else 5-6-7, and
`notToScale = true`. Vertex 1 bottom left, 2 bottom right, 3 above the base;
scaled uniformly to fit the region. Vertex names outside along the bisector,
side labels outside at the midpoint, angle labels inside the arc.

**Number line.** Full region width, centred vertically; ticks at `step` or a
tidy step, at most 12 labelled (every other one past that); closed dots filled,
open dots hollow; `shade` a bold accent run with an arrowhead off an open end.

**Forces.** Body: a 56 x 40 box (a dot when no surface) at the region's centre,
on a floor line or rotated onto an incline drawn at its true angle. Arrows from
the body's centre; length = 30 + 60 x size / largest size, so equal sizes are
equal; two forces in one direction sit side by side. `normal`, `upslope`,
`downslope` follow the incline; on a floor they mean up, right, left.

**Circle.** Centred, radius filling 80% of the shorter side, centre dot named,
radius or diameter drawn with its label.

**Labels.** Every text on the figure is placed by trying 8 positions round its
anchor at increasing distance, keeping the first that clears every placed text
box and every stroke's box by 3 units. None clears: drop to size 12 and retry;
still none: the label leaves the figure and becomes a `note` row in the lines
("A: vertex"), and the step is not degraded.

**Degrading in general.** Anything layout cannot draw neatly becomes the next
simpler thing: a label becomes a note, a plot with nothing to draw becomes a
note, an underdetermined triangle is drawn not to scale. Layout never throws;
an unexpected failure inside one step makes that step plain.

**Strokes.** Paths use only M L Q C A Z; `len` is the path length. Ink is
`ink` for the working, `accent` for what the step is pointing at (highlights,
boxes, underlines, shading, the newest curve) and `soft` for ticks and grid.
Weights: `normal` for shapes and curves, `bold` for answers and shading,
`fine` for ticks, grid and arrowheads' guides. Hand-drawn look: highlights are
ellipses with a 10% overshoot, underlines a slight Q curve; nothing random
(the same board lays out the same every time).

## 5. Expressions (`lib/whiteboard/expr.ts`)

`parseExpr(src): Expr | null` by recursive descent over a token list:
numbers (`12`, `3.5`, `.5`, `1e3`), `x`, `pi`, `e`, `+ - * / ^`, parentheses,
and the calls `sin cos tan sqrt abs log exp` (one argument; `log` is base 10).
Implicit multiplication between a number, `x`, a constant, a call or a group
(`2x`, `3sin(x)`, `2(x+1)`, `x(x-1)`). Unary minus; `^` right-associative and
above unary minus (`-x^2` is `-(x^2)`). Case-insensitive; spaces ignored.
Anything else (another letter, `,`, `;`, `=`, quotes, brackets, a dot not in a
number, over 120 chars or 200 nodes) is null. `evalExpr(e, x)` walks the tree
with `Math.*`; `sampleExpr(e, x0, x1, n)` returns the cut runs.

## 6. Look and animation (`components/Whiteboard.tsx`)

**Look.** An SVG with `viewBox="0 0 360 {height}"`, width 100% of its column,
max 520 px, with `aspect-ratio` reserved so nothing shifts. Background
`var(--surface)`, 1 px `var(--border)`, rounded 16 px. Ink `var(--text)`,
accent `var(--accent)`, soft `var(--muted)`; only CSS variables, so all five
themes (all dark today) and any future light one work. Text in `BOARD_FONT`
(system handwriting faces, no fetch). Round caps and joins, `STROKE` widths,
`vector-effect` not used (strokes scale with the board). 360 px first.

**Animation.** One clock per board. Each step is a timeline of its pieces'
strokes in order (`strokeMs`, `TIMING` gaps). Paths draw by
`stroke-dashoffset` over `pathLength="1"`; a dashed path is revealed through a
mask whose solid copy draws; text is written by a left-to-right clip wipe of
width `w`; dots pop. Earlier steps stay drawn. Controls: previous, play/pause,
next, replay (from step 1), and "Step n of N"; each control 44 x 44 px, labelled
in the ten locales. Reduced motion (`prefersReducedMotion()` read in an effect):
every step appears whole, and play advances a step per `stepMs` (at least 1.5 s).
**Driven** (`drive` prop, w67): the board shows `drive.step`, stretches its
timeline to `durationMs` within 0.6x to 2.5x, never lags `fraction`, pauses with
`playing`, and reports presses through `onControl` instead of acting on them.

## 7. What w67 will ask the model for (described, not built)

No extra call. The screen that can draw sends `board: true`; /api/chat (and
/solve's solution call) append one rule to the prompt: after the reply, on its
own last line, `BOARD:` and the JSON of section 1, one line, no code fence.
The route splits at the last `BOARD:` line, `validateBoard`s it on the server,
and answers `{ reply, truncated, board: CheckedBoard | null }`; the client runs
`layoutBoard`. A truncated reply drops the board. `max_tokens` grows by about
700 for board turns (w67 measures it in the live test). The prompt lists the
fixed pieces with one line each, the limits, "never coordinates", and these
examples (all in `spec/fixtures/`, the exact shape):

- algebra steps: `algebra-linear.json`, `algebra-quadratic.json`
- a graph: `graph-parabola.json` (and asymptotes: `graph-tan-asymptotes.json`)
- a triangle with an angle: `triangle-sas-angle.json`, `triangle-right-pythagoras.json`
- a number line: `numberline-inequality.json`, `numberline-fractions.json`
- a simple force diagram: `forces-floor.json`, `forces-incline.json`

The spoken reply becomes the steps' `say` lines in order. Speech sync: w67
speaks step by step (`speak(step.say, { onEnd })` then the next), and drives
the board with `{ step, durationMs: say chars x 65 ms, fraction from
onProgress, playing }`. The voice tutor's mic hand-back and barge-in hang on the
whole reply's end; w67 must keep that (the last step's `onEnd`).

**Gating (owner's decision).** Pro and Max: a board on every reply, inside the
existing quotas (PLAN_CHAT_QUOTA, PLAN_SOLVE_QUOTA in lib/plan.ts); no new
counter is sold. Free: the first board in full; after that the server sends
only step 1 plus `boardLocked: true`, and the screen shows step 1 and "Unlock
with Pro" to the w64 plans screen or /upgrade. No price, allowance or trial
change. The free mark has to be server-side; `api_usage` holds `(user_id,
route)` rows (lib/rate-limit.ts:512), so a `route = 'board'` row is the
no-DDL candidate, to be checked against the table's constraints by w67. The
live test (1-token balance check, 20 to 30 problems on a local build, never
production /api/generate or /api/try) is w67's.

## 8. Fixtures (`spec/fixtures/`, BoardIn JSON), and what each must show

| file | must show |
|---|---|
| algebra-linear | 4 lines, `15` underlined, `x = 5` boxed, a stacked 15/3 |
| algebra-quadratic | power raised, the formula stacked with a radical, `b = -3` circled, tall rows for fractions, no shift (no figure), step 1 underlined |
| graph-parabola | to-scale parabola, roots circled at (-2,0),(2,0), "vertex" label clear of the curve |
| graph-tan-asymptotes | tan cut into 3 runs (never joined across pi/2), dashed asymptotes, a second plot with its own break at x = 1 |
| triangle-right-pythagoras | 3-4 legs to scale, right-angle square at B, x on CA, CA circled, answer boxed |
| triangle-sas-angle | SAS solved (r about 5.8 to scale), 40 degree arc at P, label "5.8" on QR clear |
| numberline-inequality | open dot at -2, bold shade to the right with an arrowhead |
| numberline-fractions | ticks every 0.25, labels 1/2, 3/4, 5/4 stacked and clear, 0.75 circled |
| forces-floor | W and N equal length, then P (20 N) and F (8 N) added in step 2, answer boxed |
| forces-incline | 30 degree slope, N normal to it, friction upslope, W straight down |
| circle-radius | circle, centre O, radius drawn and labelled, pi drawn as the letter |
| invalid-steps | steps 2-6 plain text (unknown_piece, bad_number, impossible_triangle, bad_expression, missing_field), steps 1 and 7 normal, nothing evaluated |
| too-complex | 3 plots drawn, crowded labels moved to notes, step 3 too_complex, step 4 too_many_pieces, step 5 second_figure |
| plain-long-lines | 8 lines, wraps and shrinks, nested power `(x^2)^3`, board sized to its 8 lines (370 tall, section 4), no shift, step 4 underlined from step 8 |
