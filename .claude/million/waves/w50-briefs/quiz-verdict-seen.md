# quiz-verdict-seen — the quiz's line of words is on screen on a short phone, and a resumed wrong answer stops pointing at a panel that is not drawn (S)

## Problem (read on main)
1. Session 59 (c), measured by w49: the 24 px verdict row (app/quiz/[id]/page.tsx:987, `data-quiz-verdict`, "Got it." / "Close. The reason is below.") sits under the sticky Next on a short phone after a right answer. In Instagram's browser, where paid traffic lands, w49's words are mostly unseen.
2. :991 prints `quiz.wrong1..4` (en.ts:1698-1701, each says the reason is below) for any wrong answer, but the panel at :1039 is drawn only when `loadingExplanation || explanation`. A resumed run sets `selected` at :340 and deliberately buys no explanation (:337-339), so the line points at nothing.

## Who / cost
Every quiz answer on a 320-360 px tall-challenged phone (1); any student who leaves a quiz on a missed question and comes back (2). Activation polish on the first quiz after the first pack.

## Fix
- :991: when the answer is wrong and neither loadingExplanation nor explanation is set, print the existing `quiz.answerWrong` ("Incorrect", in all ten locales) instead of a wrongN line. Put the choice in a small pure helper beside `verdictKey` so it can be unit-tested.
- After an answer, keep `[data-quiz-verdict]` above the sticky row: a scroll-margin-bottom the height of the sticky Next (as explainBox does with `scroll-mb-36`) and `scrollIntoView({ block: "nearest" })`, honouring reduced motion as the page already does. It must not fight the explanation panel's own scroll on a wrong answer, must not move focus (focus lands on Next, w49), and must add no layout shift.

## Owned files
- app/quiz/[id]/page.tsx
- tests/quiz-keys.test.ts (extend; or a new tests/quiz-verdict-seen.test.ts)

## Reproduce before / measure after
Harness: local production build, faked Supabase, canned /api/quiz and /api/quiz-explain answered in the page (never the real routes). At 320x568 and 360x620, en and ko: after a right answer by tap, verdict row bottom <= sticky Next top (before: under it); after a wrong answer the Why panel is still brought into view as today; CLS without input unchanged (0). Resume a stored run sitting on a wrong answer -> line reads "Incorrect" and nothing says below; a live wrong answer still reads a wrongN line.

## Tests that must fail on main
The helper returns `answerWrong` for (wrong, no panel) and wrongN for (wrong, panel); a source pin that the verdict row carries the scroll margin and is scrolled after an answer. Mutation: revert each and the test fails.

## Do not change
lib/keyboard.ts (the tutor-sheet key guard was dropped by the planner: the sheet is `md:hidden`, and the pack study dialog is itself aria-modal with its keys going through isShortcutBlocked, so a blanket dialog rule would break pack study). No dictionary keys; do not pin Korean text (ko-register rewords ko quiz.* lines). The double-tap, queued-tap and keyboard behaviour from w46/w47/w49.

## Rules
Own worktree; touch only the owned files. Iterate with `npx tsc --noEmit` and single test files (`npx tsx --test tests/<name>.test.ts`); the integrator runs the full gate. ESLint baseline is silence. Mutation-test with a shasum backup and restore byte for byte. Never push. Never call /api/generate, /api/try, the reminder cron, a push or an email; no live Anthropic call; .env.local Supabase is PRODUCTION, so any harness answers every Supabase request from a fake with a kill switch on all non-local requests, headless Chrome with its own --user-data-dir. Never print secrets.
