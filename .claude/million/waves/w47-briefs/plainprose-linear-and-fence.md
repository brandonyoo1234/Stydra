# plainprose-linear-and-fence — plainProse is quadratic on a long dashed line and flattens a code block

Read `_common.md` in this folder first. Two changes in `lib/model-json.ts`, as two commits, A first.

## A. Quadratic time (left non-blocking by the w46 review, Session 56 (d)7)
Verified in source on main 6728a457: `plainProse` is at lib/model-json.ts:442. Per dash, `proseDashes` (~:416)
runs `/[^\s—–]+$/u.exec(before)` (~:379, rescans the prefix), `inABondRun` (~:326-333, rescans the whitespace
token) and `OPERATOR.test(clauseAround(line, at))` (~:432).
Auditor's timings (tsx, this Mac): a 90 kB single token with 40 dashes 26.5-28.3 s; 16k chars of `a—` pairs
14.9 s; a 12 kB Japanese line with 40 dashes 0.6-0.7 s; lines without a dash 0 ms.
Honest bound: every caller is capped by max_tokens (quiz-explain 200, grade 250, voice 1000, podcast 2000), so
today the worst real case is about 1-3 s for a no-space-language recap; plainProse also runs client-side on /podcast.

A drop-in linear form exists: scratchpad/w47reg/plainprose-linear.patch (112 lines; with model-json.orig.ts,
model-json.sha, diff.ts, mut.mjs beside it). It adds an early return for a line with no dash, clause ends computed
once per line with binary search and a per-clause OPERATOR memo, a last-token memo for inABondRun, a 64-char
backward scan for the left operand and a 64-char tail for the `$`-anchored tests. The auditor reports 0 output
differences over 201,007 fuzzed and literal inputs and the 90 kB cases at 4-79 ms.
Do: check model-json.sha still matches main's file, apply the patch, READ it (do not trust it), re-run the
differential fuzz yourself (old vs new, 200k inputs, 0 differences), then add tests.

## B. A fenced code block loses its indentation and gains a stray "python" line
Auditor's tsx probe: plainProse on a fenced block returns `python` / `def f(x):` / `# roots` /
`return x**2 - 5*x + 6`: the fence word is its own line and every line is left-trimmed. Seen in the quiz Why panel
(app/api/quiz-explain/route.ts:145 cleans with plainProse); grade feedback uses the same function. w46 fixed this
for /solve, the tutor and deep dive with `fenceParts` (lib/markdown-inline.ts:249) but not here.
Rare (explanations are asked for as two or three plain sentences), but a flattened Python block is a wrong program.
Fix: in plainProse use the existing `fenceParts` (import only; do not edit lib/markdown-inline.ts): drop the
opening fence line with its language word and the closing fence; leave the lines between them untrimmed and
uncleaned (no heading, emphasis or dash handling inside a fence). An unclosed fence must not swallow the rest
beyond what main does today. Then check how the quiz Why panel draws line breaks; if it collapses leading spaces,
report it (the quiz page belongs to another item) rather than editing it.

## Owned files
- lib/model-json.ts
- tests/plainprose-dash-cases.test.ts, tests/model-json.test.ts

## Reproduce before, measure after
- A: `npx tsx -e` timing of plainProse on the two 90 kB inputs (28 s and minutes) → both under 100 ms.
- B: the fenced sample → three code lines with the four-space indent, `# roots` intact, no line equal to "python";
  prose outside the fence cleaned exactly as before.
- Green and untouched: plainprose-dash-cases (8), prose-line (21), explain-voice (15), grade-verdict (35),
  podcast-script-is-plain (31), study-plan and recap suites (plainPlan / recapScript may share helpers: check).

## Tests that must fail on main
- Timing: a 90 kB one-token line with 40 dashes and a 90 kB `a—` line each under ~500 ms (generous for a loaded
  machine; sixteen agents build at once). Mutants: remove the early return or either memo → fails.
- Equivalence cases around the 64-char window: bond runs like CH3—CH2 past 64 chars, a quantity aside, symbols on
  both sides, a 70-char left operand, so the caps cannot silently change output.
- Fence cases from B. Mutant: revert the fence branch → fails.

## Do not change
- Any dash rule's outcome from w46 ("ΔH – TΔS", "10-fold", "C — H bond", "46—cell"), lib/markdown-inline.ts,
  lib/recap-script.ts, lib/study-plan-text.ts, the routes. No LaTeX or table handling here (other items).
