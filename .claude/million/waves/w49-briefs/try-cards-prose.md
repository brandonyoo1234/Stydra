# try-cards-prose — /try's generated cards still draw the model's raw marks

## Problem (verified)
app/try/page.tsx:421 DemoCard draws `{card.question}` (:459) and `{card.answer}` (:467) as raw strings; it is what the generated demo cards are drawn with (:2942). Every other card screen went through proseLinesOf / ModelProse in w47-w48 (pack grid, study, /upload, /notes, /share, ReviewSession). proseLinesOf("What is \\( x^2 \\) when **x** = 3?") -> "What is x² when x = 3?", so a STEM visitor's first card on /try shows backslashes and stars that the pack page then hides.

## Who / cost
/try is where the ads and the landing send strangers; its cards are the whole proof before the signup ask. Maths, chemistry and CS notes are the ones most likely to carry \( \), ** and backticks. The rate in real output is unknown (no model called).

## Fix
Import { ModelProse } from "@/components/ModelProse" and wrap the two draws: <ModelProse text={card.question} /> and <ModelProse text={card.answer} />. The <p> elements, classes and colours stay the caller's; a plain one-line field must render the same single text node as today. No copy change, no change to edit inputs, sample decks, the stream reader or anything else on /try. If any other place on /try draws a generated card field raw (grep card.question / card.answer / concept fields in the file), wrap it the same way and list it.

## Owned files
app/try/page.tsx, tests/try-cards-prose.test.ts (new). Do NOT edit components/ModelProse.tsx or tests/model-prose-screens.test.ts.

## Before / after
Harness: /try with /api/try intercepted in-page by a canned reply whose faces hold "**", "\\( x^2 \\)", backticks and a two-line "- " list. Count "**", "\\(" and "`" in the cards' text: before > 0, after 0. For a plain one-line card: box height identical before/after at 320x568 and 390x844; CLS 0 on flip. en and ko.

## Tests that must fail on main
tests/try-cards-prose.test.ts: DemoCard's question and answer slots each go through ModelProse (tie the field to its slot, not just "ModelProse appears in the file"), and a render of DemoCard with the marked-up card shows no marks. Mutant: revert one wrap -> red.
Also run tests/try-*.test.ts and tests/model-prose-screens.test.ts unchanged.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
