# quiz-beat-last-score (M) — a retake that beats the last score says so, and a long run keeps sparking
See _common.md. Owned: app/quiz/[id]/page.tsx, lib/quiz-run-store.ts, lib/study-fx.ts,
components/study-fx/QuizCelebration.tsx, tests/study-fx.test.ts, tests/quiz-run-store.test.ts,
tests/quiz-beat-last-score.test.ts (new), ten dictionaries (one key). Do NOT edit components/ReviewSession.tsx,
app/pack/[id]/page.tsx, lib/quiz-retake.ts or components/study-fx/ExplainPanel.tsx (other items own them).

## 1. Nothing knows the previous score
lib/study-fx.ts:134-139 `celebratesQuiz` fires only when score === total. The stored run (lib/quiz-run-store.ts
StoredQuiz :53) holds one run and Retake discards it (lib/quiz-retake.ts:30, clearQuizRun :221), so nothing in the app
knows the last score. The results block (app/quiz/[id]/page.tsx ~:945-1060) shows score, percent (:954) and one of
three band sentences. w47 built the loop quiz -> study the missed cards -> Retake the quiz; going 6/10 -> 9/10 is the
most rewarding thing that can happen in it and it reads like any 80% run, and 3/10 -> 5/10 reads as if nothing
improved. (The auditor's retake walk was flaky; this rests on the code.) Who: every student who retakes a quiz.
Fix:
- lib/quiz-run-store.ts: two small functions, same scopedKey/try-catch pattern and a new prefix, storing
  {score,total,at} per user per pack, NOT cleared by clearQuizRun or the 7-day sweep of runs (give it its own bounded
  life or sweep; say which). Corrupt JSON, another user or another pack reads as nothing.
- On a LIVE finish (answered here, not a stored run reopened): read the previous score, then write the new one. Hold
  the comparison in state so a reload on the results still shows the line and a second burst never fires
  (QuizCelebration already keys on finished/live transitions).
- When a previous score exists with the same total and the new score is higher, draw new key `quiz.upFrom`
  (add directly after quiz.percentCorrect; placeholders {prev} and {total}, e.g. "Up from {prev}/{total} last time")
  under the percent in a row whose height is reserved on every results screen (first time, equal or lower: empty,
  same height; CLS 0). A different total (pack edited) shows nothing.
- celebratesQuiz also returns true for a new best of at least +2 (extend its `now` argument; QuizCelebration passes
  the previous score). 10/10 behaves as today.

## 2. Run sparks stop at 10
lib/study-fx.ts:49 `RUN_MILESTONES = [3, 5, 10]`: in a 20-30 card session nothing marks a run after card 10 (walked: 12
cards, sparks at 3, 5, 10 only). Extend to [3, 5, 10, 15, 20, 30, 50] and update the pin at tests/study-fx.test.ts:45.
Check every reader of isRunMilestone (review, pack study, quiz) still draws the same badge and sparks at the new values.

## Tests that must fail on main
tests/quiz-run-store.test.ts: the new functions (round trip, corrupt JSON, other user, other pack, survives
clearQuizRun). tests/study-fx.test.ts: celebratesQuiz for 6->9 true, 8->9 false, 9->7 false, first run 9/10 false,
10/10 true, reopened stored run false; RUN_MILESTONES. tests/quiz-beat-last-score.test.ts: source pins for the reserved
row and that the write happens only on a live finish. Keep green: tests/quiz*, pack-missed-finish, study-fx*, i18n, docs.
## Measure (harness, canned /api/quiz and /api/quiz-explain; en/ko/si at 320x568 and 390x844)
Finish 6/10, Retake, finish 9/10: the up-from line and one confetti canvas. 9/10 then 7/10: no line, no canvas.
Reload on results: line still there, no second burst. First-ever quiz: no line, results box height identical to main.
The Next row, streak pill and missed-cards list are where they were (no overflow, CLS 0).
