# review-finish-next-steps — the daily review ends in one button, "Back to dashboard"

## Problem (verified on main; auditor walked a local build, en 390x844 and ko 320x568)
- components/ReviewSession.tsx:1001-1003: the finish panel's only CTA is
  `<a href="/dashboard" onClick={leave} … btn-glow>` (`review.backToDashboardArrow`).
- Seed: one 20-card pack, 6 due + 8 new, exam in 9 days, 5 cards rated Forgot. The
  finish reads "Daily review complete / You reviewed 14 cards and locked in 10 /
  Next review: …", the calendar link, the push ask, and the way out.
  Shot: scratchpad/w56-day2/shots/d2-en-390-sess-finish.png.
- The caught-up screen of the same route already offers the steps
  (app/review/page.tsx:466-486: Study anyway, `review.emptyQuiz` -> /quiz/<id>,
  `review.emptyWeakSpots` -> /weak-spots). The finish, the more motivated moment,
  does not. SESSIONS.md has no decision against it (the w48 planner dropped only
  a perfect-pack-run quiz and a best-run tile).

## Who and cost
Every returning student who finishes the daily review: the whole retention loop.
Three minutes in, the session ends with only a door. Longer day-two sessions are
also where the Free limits get met.

## Fix
In the finish panel add up to two ghost links beside the existing CTA, both with
`onClick={leave}` so in-flight ratings land first (read `leave` at :327 and reuse
it exactly as the dashboard link does; a plain href so a new tab still works):
1. "Take a quiz" (existing key `review.emptyQuiz`) -> `/quiz/<packId>`, the pack of
   the cards just reviewed: the session's pack with the nearest exam in
   `examDates` if any, else the pack with the most cards in the session. Put that
   choice in a small pure exported function (lib/review-session.ts is NOT yours;
   keep it in ReviewSession.tsx or a new lib/review-next-steps.ts) so it is unit-tested.
2. "Weak spots" (existing key `review.emptyWeakSpots`) -> `/weak-spots`, only when
   at least one card ENDED this session rated Forgot (a card rescued on its second
   look does not count).
Gate both behind a new optional prop (e.g. `nextSteps`) that only
app/review/page.tsx passes: app/weak-spots/page.tsx renders the same component
and must show neither. btn-ghost, min-h-11, wrap on a 320 px screen; "Back to
dashboard" keeps its glow, its place and its text. No new dictionary keys.

## Owned files
- components/ReviewSession.tsx
- app/review/page.tsx
- lib/review-next-steps.ts (new, optional)
- tests/review-finish-next-steps.test.ts (new)

## Must not change
- lib/review-session.ts, lib/review-queue.ts, app/weak-spots/page.tsx,
  app/signed-in-home.tsx (item home-after-review), the dictionaries.
- The paused/Exit summary, the second-look round, the `more` (keep going) offer,
  the queueIncomplete qualification, the push ask, the finish burst.
- tests/nothing-due-is-not-a-dead-end.test.ts and tests/session-next-steps.test.ts
  scan these files: run them; edit neither unless a position pin moved, and say so.

## Tests that must fail on main
- Source: the finish block contains `/quiz/` and `/weak-spots` with keys
  `review.emptyQuiz` and `review.emptyWeakSpots`, each with `onClick={leave}`;
  app/review/page.tsx passes `nextSteps`; app/weak-spots/page.tsx does not.
- Unit: the pack chooser picks the exam pack over a larger pack, the larger pack
  with no exam, null for an empty session; the Forgot gate is true for a card
  left on Forgot and false when every Forgot was rescued.
Mutation: remove the Forgot gate; a test fails. shasum backup, restore.

## Reproduce before / measure after
Harness as scratchpad/w56-day2 (fake.mjs, killswitch.mjs). Rate 14 cards with
some Forgot: finish shows Take a quiz + Weak spots + Back to dashboard; all Easy:
no Weak spots; a /weak-spots session: neither. The quiz link opens the quiz
intro for that pack. No horizontal overflow at 320x568 in en, ko, si.
Run: tsc, the new test, the two test files named above, tests/review*.test.ts, eslint.
