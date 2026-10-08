# prose-whitespace (S) — line breaks and code indents kept in the quiz Why panel, the grade feedback and /solve's hint
See _common.md. Owned: components/study-fx/ExplainPanel.tsx, app/pack/[id]/page.tsx (ONLY the feedback paragraph near
:1488), app/solve/page.tsx, tests/solve-hint.test.ts (its pin at :293-294 moves with the class),
tests/prose-whitespace.test.ts (new). No dictionary key. Do NOT touch lib/* (another item owns model-json and
model-prose), nor anything else on the pack page.

## Problem
Three screens draw cleaned multi-line text with a class that throws its whitespace away:
- components/study-fx/ExplainPanel.tsx:67 uses `whitespace-pre-line`, which collapses the leading spaces plainProse
  keeps for a fenced block (lib/model-json.ts ~:576 pushes code lines untrimmed).
- app/pack/[id]/page.tsx:1488 draws {result.feedback} in a <p> with no whitespace class: every newline in a graded
  answer's feedback folds into one run-on paragraph.
- app/solve/page.tsx:794 draws plain(hint) under `whitespace-pre-line`; plain() (:65-67) is lineAsProse per line, so a
  hint 'Try:\n| x | y |\n|---|---|\n| 1 | 2 |\n```python\nfor i in r:\n    print(i)\n```' keeps all three pipe lines
  and loses the four-space indent on screen. The same page already has the right reader for its full solution
  (replyLines, used ~:128).
Who: a student who just missed a quiz question or a typed answer, or asked for a hint; Python or pseudocode without its
indentation is wrong code. Small audience, cheap fix.

## Fix
- ExplainPanel.tsx:67: `whitespace-pre-line` -> `whitespace-pre-wrap` (keep wrap-anywhere).
- pack page :1488: add `whitespace-pre-wrap wrap-anywhere` to the feedback <p>. Nothing else in that file.
- solve/page.tsx: build the hint text from replyLines(hint) (code lines joined as written, table rows as they come
  already middle-dot joined, separators absent, other kinds as their text) and draw it with `whitespace-pre-wrap` and
  `wrap-anywhere`. Read lib/reply-lines.ts for the kinds; do not edit it. Keep the hint a single paragraph element so
  the panel's box and `hintTruncated` behaviour are unchanged.
plainLine already trims prose lines and collapses double spaces, so pre-wrap only changes lines that were code. Check
that a prose line arriving with leading spaces (not in a fence) does not now draw indented; if one can, say so.

## Tests that must fail on main (tests/prose-whitespace.test.ts)
Source pins for the three classes; a pure check that the hint text built from the example above contains "x · y",
no "|" and the line "    print(i)" with its four spaces. Update tests/solve-hint.test.ts:294 to the new class without
weakening what it protects (the hint is more than one line). grep tests/ for `whitespace-pre-line` and for the pack
feedback paragraph before you start; leave tests/podcast-script-is-plain.test.ts alone.
Keep green: tests/solve*, quiz-explain*, explain*, grade*, pack-page-prose*, study-fx.
## Measure (harness, canned /api/quiz-explain, /api/grade and /api/solve replies with a fenced Python block and a table)
getComputedStyle(...).whiteSpace is pre-wrap on all three; a Range over the indented line starts about 4 character
widths in; the hint's innerText has "x · y" and no "|". No sideways scroll at 320 px with a 120-character code line.
The Why panel's reserved min-height is unchanged (CLS 0) at 320x568 and 390x844.
