# math-plain — LaTeX reaches the student as raw code on cards, quiz options, /solve, the tutor and deep dive

Read `_common.md` in this folder first.

## Problem (verified on main 6728a457)
- No surface renders, converts or strips LaTeX. lib/markdown-inline.ts says itself that `$...$` is not read;
  `proseLine` (:302) and `lineAsProse` (:339) pass it through. lib/card-repair.ts `repairCard` (:447) only trims
  second asks and drops META cards. app/api/quiz/route.ts:230 returns the parsed questions as written.
- The only defence is the MATH_FORMAT prompt sentence (lib/voice-rules.ts:69), present in chat, solve, deepdive and
  lib/explain-prompt.ts. The generate, try, quiz, grade, study-plan and podcast prompts say nothing about math.
- Auditor's walk with canned text (`\( x^2 - 5x + 6 = 0 \)`, `$(x-2)(x-3)=0$`, a `$$` block with
  `\frac{-b \pm \sqrt{b^2-4ac}}{2a}`, `\[ \Delta H = -285.8\ \text{kJ/mol} \]`): drawn character for character on
  card faces, quiz question + four options + Why, /solve, tutor, deep dive; a `$$` block becomes three paragraphs.
  Screenshots scratchpad/w47/ai/shots/ (quiz-en-390-explained.png, solve-en-390-solve.png, tutor-en-320-tutor.png);
  harness scratchpad/w47/ai/x2.mjs. SESSIONS.md has carried "nothing strips LaTeX on the client" since Session 22.
- Not proven: how often the live model emits LaTeX. So the converter must be conservative: when unsure, leave the
  text exactly as it is.

## Who and cost
Maths, physics, chemistry and stats students. A card or quiz option reading `$\frac{-b \pm \sqrt{b^2-4ac}}{2a}$`
is unreadable on a phone and makes the first card look broken. /solve is sold on equations and formulas.

## Fix
1. New `lib/math-plain.ts`, one pure function `mathToPlain(text: string): string`:
   - unwrap `\( \)`, `\[ \]`, `$$ $$`; unwrap `$...$` only when the inside has a backslash command, `^`, `_` or `=`
     and no space right after the opening dollar ("Cost is $5 and $10 total." stays byte-identical);
   - drop a line that is only `$$`;
   - map `\frac{a}{b}` → (a)/(b), `\sqrt{x}` → √(x), `\pm \times \cdot \div \leq \geq \neq \approx \rightarrow \to
     \infty`, Greek letters, `\text{..}` / `\mathrm{..}` → contents, `^2` / `^{12}` / `_2` → super/subscript
     characters where every character has one (else leave `^`/`_` form), `\ ` and `\,` → a space;
   - unknown commands and unbalanced braces are left alone; fast early return when the text has no `\` and no `$`;
   - idempotent; linear time (no nested rescans; see the plainProse quadratic lesson in Session 56 (d)7).
   Write the symbols as escapes or keep them in this one file so tests/decorative-emoji stays green.
2. Call it:
   - `proseLine` / `lineAsProse` in lib/markdown-inline.ts, BEFORE emphasis stripping (so `_` and `*` inside math
     are not read as emphasis). Never on code lines inside a fence (`fenceParts`).
   - `repairCard` in lib/card-repair.ts on question and answer (stream, save and sample share it).
   - app/api/quiz/route.ts: map question and option text before `shuffleOptions` / the response at :230.
3. No prompt change anywhere.

## Owned files
- lib/math-plain.ts (new), lib/markdown-inline.ts, lib/card-repair.ts, app/api/quiz/route.ts
- new test: tests/math-plain.test.ts

## Reproduce before, measure after
- tsx: the strings above → "x² − 5x + 6 = 0" style, "x = (-b ± √(b²-4ac))/(2a)", "ΔH = -285.8 kJ/mol"; currency
  line unchanged; ko/si text, "2**3 = 8", `snake_case`, `a_b` outside dollars, `C:\Users\name`, "H2O", "10^-3"
  outside dollars and code-fence lines unchanged.
- Browser: x2.mjs solve|quiz|dive|tutor, grep page text for a backslash or `$$`: before present, after none.
- Existing suites untouched and green: card-repair tests, solve-math-format, reply-lines/article tests,
  plainprose-dash-cases, the w33 frozen-bar card fixtures (repairCard output must be identical on every existing
  fixture that has no LaTeX: assert this over the sample decks in the repo).
- Timing: 90 kB of `$a^2$ ` repeated under 200 ms.

## Tests that must fail on main
- The conversion table above; idempotence; the currency guard (mutant: guard always true → "$5 and $10" case fails);
  repairCard converts a LaTeX card; a source pin that the quiz route maps its text.

## Do not change
- lib/model-json.ts (`plainProse`), lib/reply-lines.ts, lib/article-blocks.ts, app/pack/[id]/page.tsx: other w47
  items own them. The frozen card prompt, MATH_FORMAT, `oneAsk` and META-card rules.
