# w66 board-engine: validate, typeset and lay out the tutor's whiteboard

**Read first:** `/Users/brandon/.stydra-waves/w66/spec/SPEC.md` (all of it) and
`/Users/brandon/.stydra-waves/w66/spec/types.ts`. The owner's ask is
`.claude/million/waves/w66-owner-spec.md` item 1. No AI call, no route, no React.

## You own

- `lib/whiteboard/types.ts`: a **byte-for-byte copy** of spec/types.ts
  (`cp`, then `shasum` both; the renderer copies the same file). Never edit it.
  If the contract is wrong, say so in your report; do not fork it.
- `lib/whiteboard/validate.ts`, `layout.ts`, `expr.ts`, and any other
  `lib/whiteboard/*.ts` you split out (suggested: `mathtext.ts` written-maths
  parse and typeset, `triangle.ts`, `ticks.ts`, `place.ts` label placement,
  `index.ts` exporting `boardFrom`).
- `tests/whiteboard-*.test.ts` (engine side: `whiteboard-expr`, `-validate`,
  `-layout`, `-fixtures`), and `tests/fixtures/whiteboard/*.json`: copy all 14
  of spec/fixtures/ there unchanged.

You touch nothing else: no component, no route, no dictionary, no docs file.

## Build

Exports (names fixed, other helpers free):
`validateBoard(raw: unknown): CheckedBoard | null`,
`layoutBoard(b: CheckedBoard): LaidBoard`, `boardFrom(raw: unknown): LaidBoard | null`,
`parseExpr(src: string): Expr | null`, `evalExpr(e: Expr, x: number): number`,
`sampleExpr(e: Expr, x0: number, x1: number, n: number): [number, number][][]`,
`solveTriangle(t: TriangleIn)` returning the six parts, `"impossible"` or `"underdetermined"`,
`niceTicks(min: number, max: number): number[]`.

Everything in SPEC sections 1 to 5: per-step validation with the ten
`IssueReason`s; the written-maths typesetter (fractions stacked, powers raised,
radicals, depth 3, plain fallback); axes with tidy ticks; sampling with cuts at
asymptotes, gaps and off-view runs (never a vertical join across tan's pi/2);
triangle solving (SSS, SAS, ASA/AAS, RHS, SSA acute, three angles, mismatch);
number lines; force diagrams (equal sizes equal, incline directions); the
circle; refs and targets; label placement with no overlap and the note
fallback; the lines region with wrap, shrink, tall rows and `shift`; the fixed
frame. Use `textWidth` from types.ts for every text box. Pure, deterministic,
never throws: `layoutBoard` catches per step and makes that step plain.

**Safety.** No `eval`, no `new Function`, no `RegExp` from model text, no
`obj[modelString]` on an ordinary object (use `Map` or a `switch`). A test
feeds `constructor`, `__proto__`, `toString`, `alert(1)`, `x;1`, 200 nested
parens and a 10k-char string to every entry point and asserts null / plain.

**ASCII source.** Write every non-ASCII character the board draws as an escape
(`"√"`); tests/decorative-emoji.test.ts and other scans read lib/.

## Tests (node's runner, `npx tsx --test tests/<file>`)

- expr: precedence, implicit multiplication, `-x^2`, every call, grammar
  rejections, node and length caps; `evalExpr` against Math for 20 values.
- sampling: `tan(x)` on [-pi, pi] gives 3 runs; `1/(x-1)` gives 2 around 1;
  `sqrt(x)` on [-2, 2] starts at 0; `log(x)` drops x <= 0.
- triangle: each case, 1-2-10 and angles 100+90 impossible, 3-4-5 right angle
  lands at the given vertex, SAS 7, 9, 40 degrees gives 5.79 +/- 0.01.
- validate: one test per IssueReason, using `invalid-steps.json` and
  `too-complex.json` and asserting the exact `degraded` per step (SPEC 8).
- layout: every one of the 14 fixtures lays out; every stroke inside its
  region and margin; no two placed figure labels' boxes overlap (+3 clearance);
  height constant across steps and in {figure: 480, else 160..480}; ids unique;
  `numberline-fractions` ticks at 0.25; `forces-floor` W and N the same length;
  `algebra-linear` row 3 holds a bar path; `plain-long-lines` has a negative
  `shift` at step 8; the same input twice gives deep-equal output.
- Mutation-test two load-bearing lines (the asymptote cut and the triangle
  inequality) with a shasum backup, see a test fail, restore byte for byte.

## Done when

`npx tsc --noEmit` 0, `npx eslint app components lib scripts tests` silent,
your test files pass, then the full `npm test` once (157 test files scan every
source in app/components/lib). No build needed for pure lib code, but if you
run one: `NODE_OPTIONS=--max-old-space-size=3072 npm run build`, wait two
minutes and retry if it dies of memory. Commit on your branch (Co-Authored-By
line from the session); never push.

**Report:** files, test counts, the shasum of lib/whiteboard/types.ts, any
contract problem, and per fixture one line of what laid out (rows, strokes,
notes, degraded steps).

Hard rules: no Supabase, no network, no model call, no browser needed. You edit
only the files above.
