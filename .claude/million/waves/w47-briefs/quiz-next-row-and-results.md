# quiz-next-row-and-results — a low tap on Next leaves the quiz; the guard reads the wrong clock; results jump 62 px

Read `_common.md` in this folder first. Three small fixes in one file, in this order of value. All in
`app/quiz/[id]/page.tsx`.

## A. A tap in the 12 px strip under Next goes to the Quiz tab (Android Chrome / webviews)
- :898 the phone Next row is `max-md:sticky max-md:bottom-[calc(4rem+1px+var(--safe-bottom))] ... max-md:py-3`,
  sitting directly on the tab bar (app/loading-wrapper.tsx:243). The row's bottom padding is not clickable.
- Auditor measured on a replica at 320x568 with touch emulation: Next bottom 491, tab bar top 503. Single taps at
  x=160: y488-496 → Next; y498/500/502 → click delivered to the Quiz tab (Blink touch adjustment picks the nearest
  clickable). A click listener on the row or cursor:pointer does NOT fix it.
- Matches Session 56 (c)/(d)2: the 320x568 double tap that ends on the /quiz index
  (scratchpad/w46/integrate/quiz-next-guard/dbg.out, measure.mjs).
- Two fixes each measured 14/14 on Next: (a) a `::after` hit overlay on the button covering the row padding
  (`relative` + `max-md:after:absolute after:-inset-x-4 after:-inset-y-3 after:content-['']`), or (b) no bottom
  padding on phones (`max-md:pb-0`, keep the top padding) so the button's box ends at the tab bar. Pick one; keep
  the button 44 px or taller and visually where it is (a) or accept the 12 px move (b). Prefer (a) if it holds.

## B. The Next guard stamps the clock when the handler runs, not when the finger went down
- :388 `nextShownAt.current = pressClock()` in handleAnswer, :505 `nextPressTaken(nextShownAt.current, pressClock())`
  in handleNext; lib/next-press.ts `NEXT_PRESS_GUARD_MS = 400`. A main thread blocked after the answer lets a queued
  second tap through. Session 56 (d)7 also records that the constant mutated to 301 survives the suite.
- Fix: use the event's `timeStamp` on both sides (same origin as performance.now()), falling back to `pressClock()`
  when it is 0 or missing. Keep the keyboard path through lib/keyboard and `heldKey` as it is.

## C. Results jump when the streak pill lands
- :968-979 the pill renders only once `streak !== null && streak > 0`; nothing holds its box (mt-6 + one line =
  62 px). Auditor's layout-shift entry: 0.0489, Review list 232→294, action row 776→838 (en 390x844;
  scratchpad/w47-return/A-en-390-q.log).
- Fix: for a signed-in student reserve the pill's box from the first results frame with an invisible sizer
  (`aria-hidden`, the `quiz.streakSafe` text with a roomy count) and swap content in place, as
  components/ReviewSession.tsx:745-757 does. Signed out: no box. If the read says 0 or fails, the box may collapse
  (rare) or hold the existing `review.dayNotSaved` line (:998) — say which you chose. No new strings.

## Owned files
- app/quiz/[id]/page.tsx
- lib/next-press.ts
- tests/next-press.test.ts, tests/quiz-overflow.test.ts

## Reproduce before, measure after
- A: built app, canned /api/quiz, 320x568 and 390x844 with touch emulation. Answer a question, send single touches
  at x=160 for every y from Next's top to the tab bar's top minus 1. Before: the last ~6 px navigate to /quiz.
  After: every tap stays on /quiz/<id> and advances once. Re-run the w46 double-tap matrix: the 320x568 cells must
  not end on the /quiz index.
- B: inject a 600 ms busy loop in a rAF after the first tap, second tap at 150 ms. After: stays on the question.
- C: record layout-shift on results with the fake's study_sessions reply delayed 2 s. After: no entry naming the
  Review list or the action row, at 390x844 and 320x568 in en/ko/si.
- Unchanged: Next on screen at once, first deliberate press taken just after 400 ms, resumed run, explain cancels.

## Tests that must fail on main
- Source pin: the phone Next row leaves no non-clickable gap above the tab bar (whichever fix you chose).
- Boundary pins at 399 and 400 ms (mutant 400→301 must fail) and a pin that handleNext/handleAnswer read timeStamp
  (mutant timeStamp→pressClock() must fail).
- Source pin that the results streak line has a reserved box for a signed-in student.

## Do not change
- components/ReviewSession.tsx (owned by another item, although its rating row at :986 has the same shape),
  app/loading-wrapper.tsx, the 400 ms value, the explain-turn logic, any copy.
