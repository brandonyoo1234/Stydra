# plainprose-table-math (M) — tables and LaTeX inside plainProse, plainPlan and proseLinesOf; plainPlan stable twice
See _common.md. Owned: lib/model-json.ts, lib/study-plan-text.ts, lib/model-prose.ts, tests/plainprose-table-math.test.ts
(new). Do NOT edit tests/plainprose-dash-cases.test.ts (another item owns it), lib/table-row.ts, lib/math-plain.ts,
lib/markdown-inline.ts, lib/reply-lines.ts or any screen.

## Problem (reproduced with tsx on main 9e8bc41e)
- plainProse('Because \\( x^2 \\) grows and \\frac{a}{b} < 1.\n\n| Phase | Result |\n|---|---|\n| Mitosis | 2 cells |')
  returns its input byte for byte. lib/model-json.ts:555-581 (plainLine, plainProse) never calls mathToPlain or
  tableLines; the file imports only fenceParts and stripEmphasis (:17). Callers: app/api/quiz-explain/route.ts:145
  (quiz Why), lib/grade-answer.ts:73 (typed-answer grade), lib/recap-script.ts:221, app/api/chat/route.ts:295.
- plainPlan('Day 1: Start\n| Day | Task |\n|---|---|\n| 1 | \\( x^2 \\) |') returns the pipes, separator and LaTeX
  unchanged (lib/study-plan-text.ts:211-226), on the route (app/api/study-plan/route.ts:170) and the stored read
  (lib/study-plan-store.ts:91).
- proseLinesOf('Three cases:\n- a\n| Case | Roots |\n|---|---|\n| D > 0 | two |') returns
  ["Three cases:","- a","| Case | Roots |","|---|---|","| D > 0 | two |"] (lib/model-prose.ts maps lineAsProse only):
  the pack page's fields still show pipes, the separator and the bullet marker.
- plainPlan('- **a **nested** b**') is '**a nested b**' once and 'a nested b' twice; every new plan IS cleaned twice
  (route, then study-plan-store.ts:91, whose comment at :88 says a clean plan passes unchanged), so stars show on first
  view and vanish after a reload.
Who: a student reading a metered quiz explanation, a typed-answer grade, a study plan or a pack summary with a table or
formula (STEM). Frequency on real model output is unproven; no model was called.

## Fix
- lib/model-json.ts plainProse: run tableLines (lib/table-row.ts:146) over the prose lines, passing null for code and
  fence lines as lib/reply-lines.ts:62-63 does; drop separator lines; print a row as rowText(cells, plainLine). In
  plainLine call mathToPlain before stripEmphasis (the order lib/markdown-inline.ts:310 uses).
- lib/study-plan-text.ts plainPlan: the same two steps for lines that are not day headings; strip emphasis to a fixed
  point so plainPlan(plainPlan(x)) === plainPlan(x).
- lib/model-prose.ts proseLinesOf: tableLines over the field's lines before lineAsProse (rows as "a · b", separator
  dropped) and take a leading "- " or "* " bullet marker off a line.
table-row.ts and math-plain.ts import nothing from model-json: confirm there is no import cycle.

## Must not change
"| a + b | ≤ | a | + | b |" alone is not a table; "Cost is $5 and $10 total." stays money; a fenced block keeps its
indents and gets no tag line; day-heading detection in plainPlan; the dash/minus/bond cases of
tests/plainprose-dash-cases; linear time (90 kB lines stay inside the existing bounds; do not remove the run memo
`if (at >= run.from && at < run.to) return run.bond;`). Do not chase plainProse idempotence on fenced input
(the only repeat caller is speech).

## Tests that must fail on main (tests/plainprose-table-math.test.ts)
The four reproductions above with exact expected strings ("Phase · Result" / "Mitosis · 2 cells", "x²", no separator
line, no "- "), the three counter-cases, plainPlan idempotence over the existing plan fixtures plus nested bold, and a
timing case read as best of three. Mutants (shasum, restore): drop the tableLines call, drop mathToPlain, drop the
fixed-point loop; each must fail a named test.
Keep green: tests/plainprose-dash-cases, plainprose-fence*, study-plan*, stored-plan*, math-plain, table-row, recap*,
podcast*, model-prose*, pack-page-prose*, grade*, quiz-explain* (run every file that imports one of your three libs:
`grep -ln "model-json\|study-plan-text\|model-prose" tests/*.ts`).
