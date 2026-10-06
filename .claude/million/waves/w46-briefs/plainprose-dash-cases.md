# plainprose-dash-cases — a minus written as an en dash, a hyphenated number and a spaced bond survive the cleaner

## Problem (run on main 71b7a7ab with `npx tsx`, `plainProse` from lib/model-json.ts)
`plainProse` cleans every quiz explanation (`app/api/quiz-explain/route.ts`), every grade feedback
(`lib/grade-answer.ts`), the voice tutor's replies (`app/api/chat/route.ts:295`), and, through
`lib/study-plan-text.ts` and `lib/recap-script.ts`, plans and recaps. Its dash rule (`proseDashes`,
lib/model-json.ts:309-326) turns a prose dash into ", ". w45 taught it formulas with an operator, ranges
and unspaced bonds. Three cases its reviewer left still rewrite study content into something false:

| input | plainProse today | should be |
|---|---|---|
| `ΔH – TΔS` (also `the term ΔH – TΔS decides`) | `ΔH, TΔS` | unchanged: a subtraction |
| `a 10—fold increase` | `a 10, fold increase` | `a 10-fold increase` or unchanged, never a comma |
| `C — H bond`, `the O — H group` | `C, H bond` | unchanged: a spaced bond |

Why each happens: (1) a spaced en dash between two letters passes `BEFORE_A_PROSE_DASH` /
`AFTER_A_PROSE_DASH`, and with no `=` in the clause `OPERATOR` does not rescue it; (2) `10—fold` passes
`ENDS_A_QUANTITY` + `asideAfterAQuantity` ("a number, then a word"); (3) `inABondRun` (293-300) is only
asked for an unspaced em dash (`!gapBefore && !gapAfter`).

Who: any student whose wrong quiz answer or typed recall answer is explained with a formula
(chemistry, physics, thermodynamics, econ). The explanation is the one place the app tells them what
was right; a formula with its minus replaced by a comma is a wrong answer in the app's own voice.

## Fix (lib/model-json.ts only)
- A dash between two symbol-like operands is a minus, not an aside. Recommended test: both neighbours are
  "symbols" in the sense a formula uses them (a Greek letter or Δ/∂ run, a single Latin capital or
  `SYMBOLS_BEFORE`/`SYMBOLS_AFTER` chemical-style token, a letter with a digit/subscript, a bracket), on
  BOTH sides. `The cell – the unit of life – divides` and `Paris – the capital – is` must still become
  commas: a capitalised ordinary word on one side is not enough. State the rule you chose in the comment
  and in the report, with the cases it deliberately leaves.
- A number, an unspaced dash, then a word of the `-fold`, `-year`, `-step`, `-carbon` kind is a compound,
  not an aside: unspaced only (`CO2 — carbon dioxide — is a gas` with spaces keeps w45's comma behaviour
  and its test).
- A spaced em or en dash between two element/bond symbols (`C — H`, `O – H`, `N — N`) is a bond: let
  `SYMBOLS_BEFORE`/`SYMBOLS_AFTER` decide it for the spaced form too. Careful: `I — He said` and
  `A — B` style prose are two capitals as well; require what follows to be a symbol token that ENDS
  there (the existing `(?![A-Za-z0-9])` lookahead does this) and add the counter-cases to the tests.
- Keep `plainProse` idempotent and keep every existing case in tests/explain-voice.test.ts and
  tests/grade-verdict.test.ts green without editing their expectations.

NOT in this item (looked at, left): `ATP—It is…` keeping its dash (ambiguous), an operator anywhere in a
clause keeping every dash in it (the safe direction), a lowercase `# heading` keeping its hash
(deliberate, `# of moles`; see LINE_MARKER at :329), bullet stripping.

## Owned files
`lib/model-json.ts`, plus additions to `tests/explain-voice.test.ts` (append; do not rewrite) or a new
test file. `lib/recap-script.ts` and `lib/study-plan-text.ts` call plainProse and belong to no one in
your item: do not edit them; DO run their test files (tests/podcast-script-is-plain.test.ts,
tests/study-plan-voice.test.ts, tests/study-plan-heading.test.ts, tests/study-plan-labels.test.ts)
since your change flows through them. A sibling item (podcast-cleaner) is editing lib/recap-script.ts.

## Reproduce before / measure after
No browser. Before: the table on main (paste output). After: the table, plus at least these stay as they
are today: `The cell — the unit of life — divides.` → commas; `CO2 — carbon dioxide — is a gas` →
`CO2, carbon dioxide, is a gas`; `ΔG = ΔH − TΔS`; `1914—1918`; `DNA—RNA—protein`; `5 — x`; `CH3 — OH`;
a Korean and a Japanese sentence with an aside dash → commas; `pH 7 – neutral – is` (say what you chose).

## Tests that must fail on main
The three table rows (each in a sentence and bare), the unspaced-compound case, and the counter-cases
that must NOT change (they pass on main and guard the mutants). Kill at least two mutants (e.g. one-sided
symbol test; spaced compound allowed).

## Do not change
Any prompt (lib/explain-prompt.ts and its hash test), any route, `BOLD_BEFORE_A_PARTICLE`, `LINE_MARKER`,
`parseModelJson`/`readProse`. No model call.
