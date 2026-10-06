# podcast-cleaner — the recap cleaner keeps a sentence's first word and takes the rest of the stage furniture off

## Problem (run on main 71b7a7ab with `npx tsx`, `recapScript` from lib/recap-script.ts)
The Podcast Recap script is shown under the player and read aloud; w45 added `recapScript`.
Its reviewer left these, all reproduced:

| input line | recapScript today | should be |
|---|---|---|
| `Host: the organism a parasite lives in.` | `the organism a parasite lives in.` | unchanged (a definition) |
| `Narrator: in The Great Gatsby, Nick tells the story.` | `in The Great Gatsby, Nick…` | unchanged |
| `_[music]_` | `_[music]_` | dropped |
| `---` between paragraphs | `---` kept | dropped |
| `> A quote line` | `> A quote line` | `A quote line` |
| `Host 1: welcome back.` | unchanged | `welcome back.` |
| `진행자: 오늘은 광합성입니다.` | unchanged | `오늘은 광합성입니다.` |
| `This is **very important and never closed` | `**` kept | no `**` |

Causes: `SPEAKER_LABEL` (lib/recap-script.ts:45) is `host|narrator|speaker(\s*\d)?` followed by a colon,
applied to every line, so a biology or literature note that defines "Host" or "Narrator" loses the word
it is defining; it has no `host 1` form and no non-English label. `STAGE_LINE` (:35) does not see a
bracket wrapped in `_ _` or `* *`. `plainProse` (lib/model-json.ts, NOT yours) leaves a rule line, a
leading `> ` and an unclosed `**` in this input.

Who: Max buyers and anyone judging Max by the recap screen; a recap is stored per pack and replayed, and
the stored one is cleaned again on opening, so the fix reaches old recaps too. Small population, but
deleting the word being defined is a correctness defect in study material.

## Fix (all inside lib/recap-script.ts)
- A speaker label is taken off only when it is a label. Recommended rule, implementer may refine with the
  table as the test: a numbered label (`Host 1:`, `Speaker 2:`) always; an unnumbered one only when the
  script uses labels as turns (two or more labelled lines) or it opens the script's first line. A lone
  `Host:` / `Narrator:` mid-script followed by a definition stays whole.
- Labels in the app's other languages under the same rule, a short explicit list per locale
  (ko 진행자/사회자/호스트/내레이터, ja ホスト/司会/ナレーター, zh 主持人/旁白, es Presentador(a)/Narrador(a),
  fr Animateur/Animatrice/Narrateur, de Moderator(in)/Sprecher(in)/Erzähler(in), pt Apresentador(a)/Narrador(a),
  hi होस्ट/सूत्रधार, si සත්කාරක/නිවේදක), including the full-width colon `：`. Do not guess beyond a list
  you can justify; a wrong entry eats a real first word.
- Stage lines wrapped in emphasis (`_[music]_`, `*[pause]*`, `**(intro)**`) are dropped like bare ones.
- A rule line (`---`, `***`, `___`, `———`) is dropped; a leading `> ` comes off; an unpaired `**` or
  `__` left on a line comes off (a recap is speech: there is no arithmetic `**` to protect, but keep
  `2 * 3` and `a*b` single stars as today, see EMPHASIS_BEFORE_A_PARTICLE's comment).
- Keep `recapScript` idempotent (`f(f(x)) === f(x)`): the route cleans, the page cleans again, and stored
  recaps are cleaned on every open.
- Session 55 (c) notes `(That is all you need.)` is dropped as a stage direction. Keep a parenthesised
  line that is a full sentence (ends in `.`, `!`, `?`, `。`) and still drop `(pause)`, `[INTRO]`.

## Owned files
`lib/recap-script.ts`, `tests/podcast-script-is-plain.test.ts`. No edit to `lib/model-json.ts`
(item plainprose-dash-cases owns it), `app/podcast/page.tsx` or `app/api/podcast/route.ts` should be
needed; the two surviving w45 mutants are test-only: add a test that fails when `whitespace-pre-line`
is removed from the script paragraph in app/podcast/page.tsx and one that fails when the `$` is removed
from STAGE_LINE (a line that starts with a bracket and goes on to say something must stay).

## Reproduce before / measure after
No browser needed. Before: the table above as a script on main (paste your output in the report).
After: every row; plus the w45 fixtures in the existing test file unchanged; plus `[H+]`, `(a + b)`,
`Speaker of the House: the presiding officer` (not a label), a two-host dialogue of six labelled lines,
ko and ja scripts with a particle after `*강조*`; idempotence on every case.

## Tests that must fail on main
One per table row (eight), the full-sentence parenthesis, the two mutant pins. Kill two mutants of your
own (e.g. drop the "two or more lines" condition; drop one locale's list).

## Do not change
The recap prompt, the route's metering, `lib/speech.ts`, what a recap is keyed/stored under, any
dictionary. No model call.
