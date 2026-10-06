# solve-prose-leaks — /solve and the tutor stop printing a code fence's language word, code comments as headings, and the stars of **H**2O

## Problem (run on main 71b7a7ab with `npx tsx` against lib/markdown-inline.ts and lib/article-blocks.ts)
w45 made /solve, the tutor sidebar and deep dives draw model text a line at a time through
`proseLine` / `headingOf` / `isRuleLine` (lib/markdown-inline.ts:194-230). Its reviewer left these,
reproduced:

| reply line | drawn today | should be |
|---|---|---|
| ```` ```python ```` (opening fence) | a paragraph reading `python` | nothing (as a bare ```` ``` ```` already is) |
| `    # comment` inside a fenced block | a heading "comment" (`headingOf` → level 1) | the code line, as written |
| `**H**2O is water`, `**H**₂O` | `**H**2O is water` (stars kept) | `H2O is water` |
| `> - item` | `- item` as a paragraph with its hyphen | a bullet "item" |

Causes: `proseLine` strips the backticks of ```` ```python ```` and keeps the word, so the renderers'
"`clean(line).trim() === ''` → spacer" test (app/solve/page.tsx:139-141, app/ai-tutor-chrome.tsx:233-235)
only catches a bare fence. Neither renderer knows it is inside a fence, so every code line is parsed as
markdown: `# comment`, `* args`, `- 1`. lib/article-blocks.ts has a `FENCE` regex (:109) that already
swallows the language word, but `articleBlocks("```python\nprint(1)\n  # comment\n```\ntext")` still
returns `{kind:"heading", text:"comment"}`. `STRONG` (markdown-inline.ts:54) refuses a closing `**`
followed by a letter or digit, and `BOLD_BEFORE_A_PARTICLE` only allows a letter after it, so bold
closed against a digit or subscript keeps its four stars.
(Single-star emphasis was also reported; `*Note*: check`, `the *limit* exists` and `*x* + *y*` come back
clean on main. If you find a real single-star leak, include it with its case; otherwise leave EM alone.)

Who: /solve is free (5 a month) and is where a CS, chemistry or physics student first sees the app
answer their own problem; the tutor sidebar is on every signed-in screen. A stray "python" line and a
comment drawn as a coloured heading in the middle of working read as a broken renderer; `**H**2O` is the
owner's 10-05 complaint (literal asterisks) on the most common formula there is.

## Fix
- lib/markdown-inline.ts: one exported predicate for "this line is only a code fence, with or without a
  language word" (move/share article-blocks' `FENCE`; one spelling, not two), and bold that closes
  against a digit or subscript/superscript unwrapped: `**H**2O` → `H2O`, `**CO**₂`. Must keep `2**3`,
  `반지름**2`, `x**2 + y**2`, `a ** b` (see `MAYBE_A_POWER` :118 and tests/prose-line.test.ts,
  tests/asterisk-is-content.test.ts): a power has no opening `**` before a letter run that then closes.
- app/solve/page.tsx `renderText` and app/ai-tutor-chrome.tsx's line renderer: track fence state while
  mapping lines. A fence line draws nothing (the existing spacer). A line between fences is code: drawn
  as written (leading spaces kept, `whitespace-pre-wrap` + the mono face, `[overflow-wrap:anywhere]` so
  a long line stays inside a 320 px screen), never asked `headingOf`, bullet, numbered, bold or
  `isRuleLine`. An unclosed fence runs to the end of the reply. Outside fences nothing changes.
- lib/article-blocks.ts: the same rule for a fenced block (lines inside are not headings or bullets).
  Its block kinds are consumed by the deep-dive screen: prefer emitting the code lines as paragraph text
  joined by newlines over adding a new kind that another file would have to learn; if a new kind is
  truly needed say so in findings and keep the consumer edit minimal.
- `> - item` / `> 1. step`: take the quote mark off BEFORE asking the line's shape in the two renderers.

## Owned files
`lib/markdown-inline.ts`, `lib/article-blocks.ts`, `app/solve/page.tsx`, `app/ai-tutor-chrome.tsx`,
`tests/prose-line.test.ts` (append), `tests/article-keeps-its-shape.test.ts` (append).
Not yours: `lib/model-json.ts` (plainprose-dash-cases), `lib/recap-script.ts` (podcast-cleaner),
`app/pack/[id]/page.tsx` (pack-study-run-and-finish; it imports `stripEmphasis`, whose behaviour for
existing inputs must not change), `lib/study-plan-text.ts`.

## Reproduce before / measure after
Before, no browser: the table via tsx on main (paste output). After: the table, and a browser pass only
for the layout claim (one build; fake Supabase; canned `/api/solve` and `/api/chat` replies holding a
```` ```python ```` block with an indented `# comment`, a 90-character code line, `**H**2O`, `2**3`,
`> - item`; headless Chrome 390x844 and 320x568, en and ko): no `python` line, no heading inside the
block, indentation kept, document scrollWidth == clientWidth, no asterisk on screen except in `2**3`.
/solve's wall and kept answer (w45) unchanged at 5/5.

## Tests that must fail on main
- fence-with-language is a fence; `proseLine`/`lineAsProse` of it is empty.
- `**H**2O`, `**H**₂O`, `**CO**2` lose their stars; `2**3`, `반지름**2`, `x**2 + y**2`, `3 * (x + 2)`,
  `**정답**은` keep today's output (guards).
- articleBlocks on the fixture above has no heading block and keeps `# comment` in its text.
- a pure line-classifier (extract one so both renderers share it and it is testable without React):
  inside a fence a `# x`, `- x`, `1. x`, `***` line is code; `> - item` outside is a bullet.
Kill two mutants (fence state never set; the digit lookahead removed).

## Do not change
Any prompt (lib/solve-hint.ts, voice-prompts), `/api/solve` or `/api/chat`, lib/solve-wall.ts and the
wall's placement, the tutor's meter/composer, heading colours and sizes outside code, dictionaries.
