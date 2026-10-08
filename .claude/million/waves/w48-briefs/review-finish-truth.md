# review-finish-truth (M) — the daily review finish names the right next day, draws clean cards, marks a streak milestone
See _common.md. Owned: components/ReviewSession.tsx, app/review/page.tsx, lib/finish-milestone.ts (new),
tests/review-finish-truth.test.ts (new), ten dictionaries (one key). Do NOT edit lib/study-fx.ts, tests/study-fx.test.ts,
lib/next-review.ts tests that exist, app/weak-spots/page.tsx or app/pack/[id]/page.tsx (other items own them).

## 1. Wrong next-review day (the reason this item exists)
components/ReviewSession.tsx:672 `const upcoming = soonestReview(landed, localDateKey())`. `landed` (:208, filled ~:489)
holds only this session's ratings, so a card not dealt today but due sooner is invisible. Walk (fake Supabase, en 390x844):
sample 12 due + own pack 8 due, 4 own cards already scheduled Oct 10; all 20 rated Got it. Finish said
"Next review: Sun, Oct 11 (8 cards)" and the calendar link carried dates=20261011...; home one tap later said
"Sat, Oct 10 · 4 cards". The line is drawn at :833-837 and feeds the calendar link (:679-689) and the Remind-me ask.
Who: every returning student with 2+ packs or staggered schedules. Cost: the one screen that sets the return visit
names a later day and writes it into their calendar; return is the measured wall.
Fix: app/review/page.tsx already reads every card_progress row (:157-161). Pass ReviewSession an optional prop
(e.g. `scheduledElsewhere`) of rows for studyable cards (filter as lib/next-review.ts nextReviewAcross does) and fold
them into the `soonestReview` input with keys that cannot collide with `landed`'s. Constraints:
- A card dealt in this session (including a later Keep going lap and second looks) must never count from its stale
  pre-session row: exclude by card identity inside ReviewSession, not only at load.
- A row due today or earlier that was NOT dealt is what Keep going is for; decide and state what the line says then
  (it must agree with what home says after the same session), and never print a past day.
- Prop undefined (weak-spots caller) behaves exactly as today. A failed save still says nothing (comment at :822-832).
- Use the same row snapshot the queue was built from, including queued offline ratings (see how the page builds it).

## 2. Card faces drawn as stored
ReviewSession.tsx:969 and :975 draw {card.question}/{card.answer} raw; cards saved before w47 keep `\( .. \)` and
emphasis is never cleaned at save. The pack page already draws the same card through proseLinesOf (lib/model-prose.ts;
see ModelProse at app/pack/[id]/page.tsx:415-419). Do the same here: one line stays the bare string, several are
`block` spans. Never write anything back; ratings still address the card by its index. (Another item is teaching
proseLinesOf tables; just call it.)

## 3. Streak milestone on the finish that earned it
The finish streak line (:752-770) reads "3 day streak. Today is locked in." on day 3, 7, 14, 30 exactly as on any day;
the only milestone moment is the dashboard modal (app/dashboard/page.tsx ~:658, STREAK_MILESTONES lib/daily.ts:125).
Add lib/finish-milestone.ts: a pure `isStreakMilestone(count)` over STREAK_MILESTONES. When streakDays is a milestone,
draw new key `review.streakMilestone` (add directly after review.streakDays; "{count}" placeholder, e.g. "{count} days in
a row. That is a real streak.") in the SAME reserved grid cell (add its invisible sizer span so the row height is the
same on every day; CLS 0), with an existing reduced-motion-guarded study-fx class if one fits. Do not call
claimMilestoneOnce; the dashboard modal must still follow.

## 4. Rating row hit box — measure first, build only if it misbehaves
Row at :1000 is the padded sticky shape w47 fixed on the quiz (app/quiz/[id]/page.tsx:936,
`max-md:after:-inset-y-[13px]`). At 320x568 and 390x664 tap 12 px above and below each rating button and Show answer
inside the row. If any tap navigates away or rates nothing, give the buttons `relative` + a max-md `after:` box as the
quiz Next has (ratings must not overlap: a tap in the gap rates exactly one card). If all taps are harmless, report the
numbers and change nothing.

## Tests that must fail on main (tests/review-finish-truth.test.ts)
- pure: landed row on day+3 plus an elsewhere row on day+2 gives day+2 with the right count (export a small pure
  fold from ReviewSession or a lib helper you own; do not edit lib/next-review.ts);
- a dealt card's stale row is ignored; prop undefined equals today's result;
- isStreakMilestone: 3/7/14/30 true, 1/4/8 false, null/NaN false;
- source pins: both faces go through proseLinesOf; the milestone key has a sizer span.
Keep green: tests/next-review, review-screen, review-finish-streak, review-complete-return, study-fx.
## Measure after (harness, en/ko/si, 320x568 and 390x844)
The walk above: finish line, calendar `dates=` and home name the same day and count. Card
'What is \( x^2 \) when **x** = 3?' shows no backslash or star. Streak 2->3 and 6->7 show the milestone sentence,
4->5 the plain one, row box height equal in both, CLS 0, no sideways scroll.
