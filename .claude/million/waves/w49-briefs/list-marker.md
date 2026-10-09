# list-marker — a minus at the start of a line is drawn as a bullet on /solve and in the tutor; "# of protons" loses its "#"

## Problem (verified on main eaa5693b)
- lib/reply-lines.ts:107-110: any line starting "- " or "* " becomes {kind:"bullet"} with the marker deleted. So replyLines("The answer is:\n- 5") draws "5" as a bullet; "x = 2\n- 5\n- 3x = 7" draws bullets "5" and "3x = 7".
  Callers: app/solve/page.tsx:133 (the solver's working), app/ai-tutor-chrome.tsx:232 (tutor replies), lib/solve-hint-text.ts:50 (hint: "- 5 is negative" -> "• 5 is negative").
- lib/model-prose.ts:59-70 already has the right rule (bulletLength + LIST_FROM = 2: a number-led item is a bullet only with two letters before any "="; a field is a list only when >= 2 lines carry a marker) but it is private. lib/model-json.ts:553 LINE_MARKER has a third rule (`-\s+(?!\s|\.?\d)`), so proseLinesOf("- 5 apples\n- 3 pears") strips and plainProse keeps.
- lib/markdown-inline.ts:333-338 headingOf: a single "#" + space is a heading whatever follows, so "# of protons in carbon" reads "of protons in carbon" on card faces and replies. plainProse's LINE_MARKER already guards it (`#\s+(?![\s\p{Ll}])`).

## Who / cost
/solve and the tutor are what Pro/Max sell. A negative final answer printed as a positive bullet is a wrong answer on the screen the student copies from. Any reply with a signed number or term on its own line (algebra, thermochemistry, physics).

## Fix
1. New lib/list-marker.ts: move bulletLength, LIST_FROM and their helpers out of lib/model-prose.ts and export them; model-prose imports them (no behaviour change there).
2. lib/reply-lines.ts: count marker lines among the reply's prose lines once (not inside code fences); emit kind:"bullet" only when the shared rule says this line is a bullet AND the run is a list (>= LIST_FROM); otherwise fall through to text with the hyphen kept. "* " stays a marker as today. A real two-item list is unchanged.
3. lib/model-json.ts plainLine: the hyphen branch of LINE_MARKER uses the same rule, so plainProse and proseLinesOf agree.
4. lib/markdown-inline.ts headingOf: a single "#" followed by a lower-case letter is not a heading; "##"+ unchanged; "# Title" still a heading.
5. lib/solve-hint-text.ts: expect no logic change; owned so you can fix it if the hint path needs it.
Keep every rule linear in line length.

## Owned files
lib/list-marker.ts (new), lib/reply-lines.ts, lib/model-prose.ts, lib/model-json.ts, lib/markdown-inline.ts, lib/solve-hint-text.ts, tests/list-marker.test.ts (new). Existing tests you must update only if an expectation is the bug itself; say which.

## Before / after (tsx probes, record both)
- replyLines("The answer is:\n- 5") -> no bullet, text "- 5". replyLines("- a\n- b") -> two bullets. replyLines("- 285.8 kJ/mol") keeps the minus.
- solveHintText("- 5 is negative") === "- 5 is negative".
- proseLinesOf and plainProse agree on "- 5 apples\n- 3 pears", "- 5 apples", "- 285.8 kJ/mol", "- 5\n- 3x = 7".
- proseLinesOf("# of protons in carbon") keeps "#"; "# Title" and "## of x" are still headings.
- One harness look at /solve and the tutor rail with a canned reply holding "- 5" (the /api routes intercepted in-page).

## Tests that must fail on main
tests/list-marker.test.ts with each case above. Mutants: restore startsWith("- ") in reply-lines; drop the lower-case guard in headingOf; LIST_FROM = 1 — each fails a named test.
Then run one at a time: tests/plainprose-table-math, plainprose-dash-cases, prose-whitespace, model-prose-screens, table-row, review-finish-truth (the 90 kB timing bounds must stay green).

## Not to build
The "lone separator under a code line" note (not real), bare-fence or CRLF hints.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
