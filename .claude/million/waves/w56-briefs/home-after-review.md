# home-after-review — after today's review the home says "make a new pack", and at 320 px Start review is below the fold

Two fixes in one file, one owner. Do part A first; part B is independent.

## Problem (verified on main; auditor walked a local build)
A. app/signed-in-home.tsx:1180-1211, the final else branch of the hero: glow
   "+ New pack" -> /upload and ghost "Browse packs" -> /dashboard, under "All
   clear — you're ahead" and, when an exam is set, directly under the exam pill
   (:1032-1037). The two branches that offer the student's own pack are closed
   to a student who studied today: `atRiskStreak` (:668) and `lapsedPack` (:692)
   both need `!studiedToday`. So the student who DID study today, one tap after
   the review's "Back to dashboard", is steered to spend a pack slot.
   Shot: scratchpad/w56-day2/shots/d2-en-390-sess-homeafter.png.
B. The phone plan banner (:994-1004, `sellsPlan && <Link className="sm:hidden mb-6 …">`)
   is 120 px tall at 320 and sits above the Today panel. On a due day at 320x568
   `main a.btn-glow` ("Start review") has top/bottom 654/698 (en), 648/692 (si),
   566/610 (ko): below the first screen. At 390x844 it fits (534/578).
   Shot: scratchpad/w56-day2/shots/fold-d2-en-320.png.

## Who and cost
A: every student who has done today's review and looks at home again that day.
B: Free students on 320-wide phones on every day with cards due: a greeting, an
upsell and a count, and a scroll to find the one press the screen is for.

## Fix
A. In the final else branch, when the student OWNS a pack with cards (check how
   `newestPack` is set at :401 and its setter: if it can be the sample, gate on
   `packsCount > 0` as well; a sample-only and a zero-pack student stay exactly
   as today):
   - add "Take a quiz" (existing key `upload.takeQuiz`) -> `/quiz/${nextExam?.packId ?? newestPack.id}`
     in place of "Browse packs" (the library is one tap away in the nav and the
     newest-pack row below);
   - when `nextExam` is set and not `loadFailed`, the quiz link takes the glow and
     "+ New pack" becomes the ghost; with no exam, "+ New pack" keeps the glow and
     the quiz is the ghost.
   No new keys; the sub line (lib/home-hero-sub.ts) is unchanged.
B. On a day with something to do (`dueCount > 0 || atRiskStreak !== null`), draw
   the same banner JSX AFTER the Today hero panel instead of before it (move it,
   or `order-last` inside the existing flex column; one copy in the DOM, same
   gate, same keys, same href). The nothing-due day is unchanged.

## Owned files
- app/signed-in-home.tsx
- tests/home-after-review.test.ts (new)
- position-only repairs, if a pin moves, in tests/sample-only-home.test.ts,
  tests/nothing-due-is-not-a-dead-end.test.ts (home assertions only; item
  review-finish-next-steps may also repair a pin there), tests/fifth-tab.test.ts,
  tests/home-yearly-calendar.test.ts

## Must not change
- lib/home-hero-sub.ts, components/ReviewSession.tsx, app/review/page.tsx,
  the dictionaries, the nav's upgrade button (:881), the due / at-risk / lapsed
  branches' own buttons, PendingPackBanner, the desktop layout (banner is sm:hidden).
- tests/pricing-truth.test.ts, tests/pro-has-no-pack-limit.test.ts and
  tests/upload-offer-truth.test.ts scan the banner's keys: they must pass unedited.

## Tests that must fail on main (tests/home-after-review.test.ts, source tests in the style of sample-only-home)
- the all-clear branch contains `/quiz/` with `upload.takeQuiz`, gated on an owned
  pack, and prefers `nextExam?.packId`; the glow sits on the quiz link when
  `nextExam` is set and on /upload otherwise; a sample-only student still gets the
  first-pack button and "Browse packs".
- the phone banner is drawn after the hero panel under the due-day condition and
  before it otherwise, and there is exactly one `home.planBannerTitle` per branch.
Mutation: drop the `nextExam` glow swap; a test fails. shasum backup, restore.

## Reproduce before / measure after
Harness as scratchpad/w56-day2 (fake.mjs, fold.mjs, killswitch.mjs).
A: finished-review seed, load /: hero hrefs are /upload and /dashboard on main;
after, glow `/quiz/4240` + ghost /upload; no exam: glow /upload + ghost quiz.
B: due-today seed at 320x568: `main a.btn-glow` bottom is 698/692/610 on main;
after, <= 568 in en, ko, si with the banner still in the DOM (href /upgrade)
below the panel; the nothing-due day pixel-identical; 390x844 no worse.
No overflow at 320 in en, ko, si; both buttons inside the panel.
Run: tsc, the new test and the five test files named above, eslint.
