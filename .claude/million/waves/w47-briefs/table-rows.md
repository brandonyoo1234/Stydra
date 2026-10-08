# table-rows — a markdown table arrives as rows of pipes and a |------| line on /solve, the tutor and deep dive

Read `_common.md` in this folder first.

## Problem (verified on main 6728a457)
- `lib/reply-lines.ts` (`replyLines`, :49) and `lib/article-blocks.ts` (`articleBlocks`, :149) have no table case:
  each row falls to the default paragraph.
- Auditor's walk with a canned 3-column table: /solve full solution and the tutor sheet each draw four paragraphs
  `| Root | Value | Check |`, `|------|:-----:|------:|`, `| x₁ | 2 | 0 |`, `| x₂ | 3 | 0 |`; the /solve hint and
  deep dive show the same four lines inside one paragraph. No overflow at 320 (rows wrap mid-cell).
  Screenshots scratchpad/w47/ai/shots/solve-en-390-solve.png, tutor-en-320-tutor.png, dive-en-390-read.png;
  harness scratchpad/w47/ai/x2.mjs.

## Who and cost
A student who asks the tutor or /solve to compare two things ("difference between mitosis and meiosis") gets a
block of pipes and dashes. Tutor and deep dive are the paid features. Frequency on live output is unproven; the
fix is small and cannot make a non-table line worse if the detector is strict.

## Fix
1. New `lib/table-row.ts`, pure: `tableRow(line: string): string[] | null`
   - `null` for a line that is not a table row;
   - `[]` for a separator line (`|---|:--:|--:|` with or without outer pipes);
   - else the trimmed cells.
   Strict detection: a row must start with `|` after optional whitespace AND hold at least two cells, or be
   adjacent to a separator line. A prose line with pipes ("|x| is the absolute value", "a | b", "P(A|B) = 0.5",
   "x || y") is NOT a row. Never applied inside a code fence.
2. `lib/reply-lines.ts` and `lib/article-blocks.ts`: drop separator rows; emit each data row as one ordinary text
   line with cells joined by " · " (middle dot, written as an escape); the header row may use the existing bold /
   heading kind if one exists, else plain. Cell text still goes through the same prose cleaner other lines use.
   No grid markup, no new component, no page file touched, so no layout risk at 320.
3. A line of only dashes that is a rule still goes to `isRuleLine` as today.

## Owned files
- lib/table-row.ts (new), lib/reply-lines.ts, lib/article-blocks.ts
- new test: tests/table-row.test.ts (add cases to the existing reply-lines / article tests only if you must; if you
  edit tests/article-keeps-its-shape.test.ts say so)

## Reproduce before, measure after
- tsx: the four table lines in → three lines out ("Root · Value · Check", "x₁ · 2 · 0", "x₂ · 3 · 0") from both
  replyLines and articleBlocks; the prose counter-cases above byte-identical; a table inside a fence untouched;
  a one-column `| a |` line and a lone `|` untouched; empty cells kept as empty positions or skipped (pick, pin).
- Browser: x2.mjs solve / tutor / dive with the canned table: page text has no `|---` and no line starting with `|`;
  scrollWidth 390 / 320; the w46 code block case still draws one monospace block.
- Linear time: a 50 kB line of pipes under 100 ms.

## Tests that must fail on main
- The row / separator / counter-case table for `tableRow`.
- replyLines and articleBlocks outputs for the canned table.
- Mutant: make the separator test never match → a test fails.

## Do not change
- lib/markdown-inline.ts and lib/model-json.ts (other w47 items own them; the quiz Why panel and a study plan keep
  showing table rows for now: list it as left open), app/solve, app/ai-tutor-chrome.tsx, app/deepdive, any prompt.
