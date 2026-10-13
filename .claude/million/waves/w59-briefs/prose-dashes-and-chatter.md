# prose-dashes-and-chatter — the dash rule and an opener/sign-off rule in every prose cleaner, not only plainProse

## Problem (reproduced by the planner on main 8725da3e with tsx)
Input: `Great question! Hexokinase traps glucose in the cell — it adds a phosphate — so it cannot leave. I hope this helps!`
- `plainProse` (lib/model-json.ts:~585): dashes become commas; "Great question!" and "I hope this helps!" stay.
- `proseLinesOf` (lib/model-prose.ts:52), `replyLines` (lib/reply-lines.ts:67), `articleBlocks` (lib/article-blocks.ts:155), `plainPlan`
  (lib/study-plan-text.ts:229): returned byte for byte, em dashes and chatter included.
Why: `proseDashes` (lib/model-json.ts:532) is private and called only from that file's `plainLine`. `lineAsProse` (lib/markdown-inline.ts:353), which
proseLinesOf / replyLines / articleBlocks go through, has no dash step. Nothing in code removes an opener: NO_OPENERS and NO_DASHES
(lib/voice-rules.ts:33,47) are prompt text only. The typed tutor route cleans only in voice mode (app/api/chat/route.ts:295).
Who: every reader of the typed tutor, /solve, a deep dive, a study plan, and card/summary/notes prose. The owner's rule is that AI text never reads
as a machine; the em dash and "Great question" are both named in it. The quiz explanation is clean of dashes while the tutor bubble beside it is not.

## Fix
1. Dashes. Make the rule importable without a cycle (model-json already imports markdown-inline): move `proseDashes` and the helpers it needs
   into a new lib/prose-dashes.ts, imported by both; model-json's behaviour must stay byte-identical (its tests are the proof). Apply it:
   - in `lineAsProse`, so proseLinesOf, replyLines and articleBlocks inherit it (code-fence lines never reach it: `fenceParts` already splits them; check);
   - in lib/study-plan-text.ts `plainLine`, AFTER the day-heading separator is read (`Day 1 — Glycolysis` must still be a heading via `isPlanDayHeading`);
   - in the solve hint (lib/solve-hint-text.ts goes through replyLines; confirm it inherits, touch lib/solve-hint.ts only if a path bypasses it).
   The rule already keeps a minus, a range (`10–20 km`), a bond and `CO2 — carbon dioxide`; do not weaken those.
2. Chatter. New pure `withoutChatter(text)` (lib/markdown-inline.ts or its own file): removes a LEADING sentence that is only an opener from a short closed
   list (Great/Good/Excellent question, Sure, Certainly, Of course, Absolutely, + the same in the other nine locales, each ending its sentence with ! or . or 。)
   and a TRAILING sentence from (I hope this helps, Let me know if…, Happy studying, + locale forms), only when other text remains. Call it once on the
   whole text in `plainProse` (quiz-explain, grade feedback, voice tutor) and at the top of `replyLines` (typed tutor, /solve). NOT on cards, notes, deep dive.
   - "Sure enough, the enzyme…" and "Of course the cell needs ATP." must survive (the opener must be the whole sentence).
   - Never cut "Good try", "Actually" or "I…": those begin real sentences.
   - replyLines runs on a reply while it streams: the opener must not flash in and out more than once; simplest is to hold a leading match only when followed by more text, and say in a comment what a stream sees.

## Owned files
lib/prose-dashes.ts (new) · lib/model-json.ts · lib/markdown-inline.ts · lib/reply-lines.ts · lib/study-plan-text.ts · lib/solve-hint.ts · lib/solve-hint-text.ts ·
tests/model-prose.test.ts · tests/reply-lines.test.ts · tests/study-plan-text.test.ts · tests/model-json.test.ts · a new tests/prose-chatter.test.ts
(read `ls tests` first: use the existing file for each cleaner where one exists rather than a second file).

## Reproduce before / measure after
Before: the planner's script, scratchpad/w59/plan-clean.ts (`npx tsx <path>`), prints the em dashes for four of five cleaners. After: none has `—` in prose,
none starts with "Great question" (replyLines, plainProse) and the auditor's script scratchpad/w59fun/clean.ts agrees. In a browser (local build, fake
Supabase, /api/chat answered by your fake with that reply): the tutor bubble has no em dash and does not open with "Great question!".
Run the long-line timing tests (Session 58: "fail in seconds when a dash rule turns quadratic"): a 20,000-character dashed line still cleans in milliseconds through lineAsProse.

## Tests that must fail on main
One shared fixture across proseLinesOf, replyLines, plainPlan, articleBlocks: `the cell — it adds a phosphate — so` (no `—` after), `ΔG = ΔH − TΔS` (minus kept),
`10–20 km` (kept), a Korean line with a spaced em dash (cleaned), a fenced code line holding `--` and `—` (untouched), `Day 1 — Glycolysis` still a plan heading.
Chatter: `plainProse("Great question! X is right because Y. I hope this helps!") === "X is right because Y."`; a reply that is only "Great question!" is returned
as is; "Sure enough, …" uncut; one Korean and one Spanish opener. Mutants: drop the call in lineAsProse (three inheriting tests go red); let the opener match a prefix of a sentence.

## Do not change
Any prompt (app/api/generate/route.ts, lib/voice-rules.ts, lib/explain-prompt.ts), any route, any page or component. Stored text is never rewritten: this is drawing only.
Lean wave: tsc + the cleaner test files + eslint on touched files; no full build. No live model call; never push.
