# quiz-picker-state — the Quiz tab says Resume or the last score, not "Start quiz" on every row (size M)

## Problem (source verified; auditor walked it on the local build)
app/quiz/page.tsx:176-181 renders `t("quiz.startQuiz")` for every pack with cards and reads nothing from
lib/quiz-run-store.ts. With a run stopped at question 4 of 10 the row reads "8 cards | Start quiz" and
opens mid-quiz; after finishing, the row still reads "Start quiz" and opens last time's results screen,
not a start. The score to beat, which the results screen celebrates ("Up from 1/5 last time"), is
invisible at the one place a student chooses what to be quizzed on.

## Who and cost
Every signed-in student who opens the Quiz tab a second time. A small untruth and a missed reason to come
back; a retention nudge, not a blocker.

## Fix (app/quiz/page.tsx)
After the packs load (the effect already has `userData.user.id`; keep it in state or a ref), read per row
`readQuizRun(userId, pack.id)` and `readQuizScore(userId, pack.id)` (lib/quiz-run-store.ts:177, :323;
localStorage only, no network; read the functions' own contracts for expiry and shape before using them).
Read in an effect after mount, not during render, so the first paint and hydration are what they are now.
- unfinished run → `quiz.resumeAt` (en: "Resume · question {n} of {total}"), n = the question the quiz
  page would open on.
- finished run or a stored score → `quiz.lastScore` (en: "Last score {score}/{total}").
- neither, or storage unreadable → `quiz.startQuiz` as now.
Put the pure choice in a small exported helper (in this file or lib/quiz-picker-label.ts) so it can be
tested without a DOM. Two new keys in all ten dictionaries (en es fr pt de hi zh ja ko si), placeholders
identical across locales, no em dash, numbers through the page's existing number formatting if it has one.
Layout: the label is `shrink-0` beside a truncating title; at 320 px a longer label must not push the row
wider than the screen (let the label wrap under or cap its width; the title still truncates).

## Owned files
app/quiz/page.tsx · lib/quiz-picker-label.ts (new, optional) · the ten dictionaries (shared; two `quiz.*`
keys) · tests/quiz-picker-state.test.ts (new)

## Reproduce before / measure after
Local production build, fake Supabase, kill switch; seed localStorage with an unfinished run for one pack
(written by the real `saveQuizRun`, not hand-made JSON) and a score record for another.
Before: all rows read "Start quiz".
After, 320x568 and 390x844, en, ko and si: the rows read Resume / Last score / Start quiz; no horizontal
overflow; tap targets unchanged; the empty-pack row is still not a link; 0 extra network requests; 0
hydration warnings; another account on the same browser sees Start quiz (keys are per user).

## Tests that must fail on main
- helper: unfinished run → resume with the right n/total; finished run → last score; score record alone →
  last score; nothing → start; a thrown/blocked localStorage → start.
- the picker source calls readQuizRun and readQuizScore and no longer renders quiz.startQuiz
  unconditionally.
- both keys in ten dictionaries with matching placeholders (tests/i18n.test.ts covers parity; run it).
Run: the new file, tests/quiz-run-store.test.ts, tests/quiz-keys.test.ts, tests/i18n.test.ts, tsc, eslint
silent.

## Do not change
lib/quiz-run-store.ts, app/quiz/[id]/page.tsx (sibling `quiz-failed-start`), the pack page, the packs read
(`readCounted`, no flashcards column), the empty-pack rule.
