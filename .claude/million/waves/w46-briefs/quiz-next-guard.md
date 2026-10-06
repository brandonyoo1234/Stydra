# quiz-next-guard — a double tap cannot skip a quiz question, and Next stops the explanation it walked away from

## Problem (verified on main 71b7a7ab)
w45 made the quiz's sticky Next live the instant an option is pressed (it used to sit disabled while the
explanation loaded). Two things followed, both recorded in SESSIONS.md Session 55 (c):

1. **Double tap skips a question.** `app/quiz/[id]/page.tsx:872-880` mounts the Next row
   (`max-md:sticky max-md:bottom-[calc(4rem+1px+var(--safe-bottom))]`) on the same render that
   `runHandleAnswer` (379-408) sets `selected`. On a short phone (375x667, IG webview 390x664) the sticky
   row lands over the lowest option, so the second tap of a double tap on that option is a click on Next:
   `handleNext` (490-505) runs, the question is gone, and the student never sees which answer was right
   or why. At 320x568 a double tap on option 3 does the same (Session 55 (d)6, "main too").
   Nothing in `handleNext` asks how long Next has been on screen.
2. **Fast Next leaves metered calls in flight.** `explain()` (425-480) posts `/api/quiz-explain` with
   `signal: leaveSignal()` only. `leaveQuestion()` (483-488) calls `endExplain`, which by its own comment
   (`lib/explain-turn.ts:44-52`) "does not cancel the request". Ten wrong answers pressed through in ten
   seconds is ten model calls running to their end for replies `replyApplies` then throws away.
   The route already handles a caller that hangs up: `app/api/quiz-explain/route.ts:88` forwards
   `req.signal`, and 124-155 void or refund the attempt. Only the client never hangs up.

Who: every student who takes a quiz on a phone (the quiz is offered from the pack and the upload success
screen). Cost: a skipped question reads as a broken quiz in the first session; the stray calls are paid
tokens and count on that student's fair-use meter for answers nobody reads.

## Fix
- **Press guard.** Record when Next appeared (a ref stamped in `runHandleAnswer`, or on resume when a run
  comes back with the question already answered: then it is "long ago"). `handleNext` ignores a press that
  arrives sooner than a few hundred ms after that (pick 350-450 ms; justify the number). Put the rule in a
  pure function (in `lib/explain-turn.ts` or a new `lib/next-press.ts`) so it is tested without a renderer.
  Do NOT bring `disabled` back: `nextRef.focus()` on a disabled button does nothing (page.tsx:183-200),
  and a greyed primary button is what w45 removed. Keyboard: Enter on an option then Enter on Next after
  the window must still work; a held/repeating Enter inside the window must not skip.
  If you can also stop the sticky row overlapping the last option without moving anything at the press
  (zero layout shift, 44 px targets, no change to the results screen), do that too; the guard is required
  either way.
- **Abort on leave-question.** Give each explain turn its own `AbortController`; `endExplain` (or
  `leaveQuestion`) aborts it; Retake and unmount still end it. Forward the leave signal by hand, not with
  `AbortSignal.any` (see `lib/fetch-deadline.ts:111`, Safari). An abort must not paint
  "couldn't explain that one" anywhere: `replyApplies` already refuses the late write, keep that true.
  A reply for the question still on screen is never aborted.

## Owned files
`app/quiz/[id]/page.tsx`, `lib/explain-turn.ts` (+ a new lib file and tests if you want them).

## Reproduce before / measure after (one build, harness per the wave rules)
Fake Supabase + every `/api/*` answered by your harness (`/api/quiz` canned, `/api/quiz-explain` held open
5 s and counting aborts). Headless Chrome, touch emulation, 375x667, 390x664 (IG UA) and 320x568, en + ko.
- Before: dispatch two taps 80-120 ms apart at the centre of the lowest wrong option → question index
  advances. After: stays on the question, the explanation panel is up; a third tap at 600 ms advances.
- Before: answer wrong + Next x5 quickly → 5 explain requests still pending. After: each earlier request
  is aborted (harness sees the socket close) when Next is pressed; the last question's is not.
- Next enabled-and-pressable time after a pick stays under 500 ms (w45 measured 15 ms; say what it is now).
- Results screen, resumed run, Retake: unchanged.

## Tests that must fail on main
- the pure press rule: a press at 0-200 ms after Next appears is refused, one after the window is taken,
  a resumed question is taken at once.
- `endExplain` aborts the open turn's signal; beginning a new turn does not abort it retroactively wrong;
  an aborted turn's reply never applies.
- a source pin that `handleNext` goes through the rule and that the fetch's signal is the turn's.
Kill at least one mutant of each half. Update `tests/explain-turn.test.ts`,
`tests/quiz-options-stop-being-controls.test.ts` only where the behaviour really changed.

## Do not change
`app/api/quiz-explain/route.ts` or any meter; the quiz share text; the results order w45 landed; the
options' `disabled` after a pick; `studyLogged` / `showStreak`; dictionaries (no new keys needed).
