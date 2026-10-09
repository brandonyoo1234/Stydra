# review-session-finish — Daily Review: a paused finish names the wrong day, a returner gets a cold "1 day streak", focus is lost after each rating, and the finish hides the best run

One component, so one engineer. Build in this order and stop after any step you cannot prove; steps 1-3 are the item, 4-5 are wanted but optional. Say which landed.

## 1. Paused finish names a later day while unrated cards are due today (verified)
lib/finish-next-review.ts:88-92 leaves every dealt card out of the fold, "a card still to come on a paused session" included. components/ReviewSession.tsx:706 calls finishNextReview(landed, cards, scheduledElsewhere, today) for a paused summary too; pausedEarly is computed later (:729) and never reaches it. So Exit after 5 of 20 prints "Next review: Sat (5 cards)" (:884-889) with a Saturday calendar link (:712-723) while 15 cards wait now and the home says today (lib/next-review.ts).
Fix: an optional fifth argument `waiting` (dealt cards with no landed rating on a paused pass) to finishNextReview; when > 0 they fold in as today. ReviewSession passes `pausedEarly ? cards.length - distinct rated positions : 0` (move pausedEarly above the call; mind tests/review-complete-return.test.ts, which reads ternaries inside the return branch). When the sentence says today but reviewSlot (lib/calendar-link.ts, read-only) would date the event another day (after 21:00), draw no calendar link. tests/review-finish-truth.test.ts:72-74 must keep passing (waiting defaults to 0).

## 2. A returner after a missed day reads the line a stranger gets
The auditor's walk: 5-day streak, 3 days away, finish says only "1 day streak. Today is locked in." lib/finish-streak.ts readFinishStreak (:26) already reads every study day and returns only a number; lib/study-fx.ts:185 finishStreak returns line none|notSaved|safe|days.
Fix: readFinishStreak returns { streak, returning } (returning = earlier study days exist and today's streak is 1); only caller is ReviewSession.tsx:603 (grep again). finishStreak gains a "back" kind; the already height-reserved streak row (:796-816) draws "Good to see you back. Day 1 of a new streak." instead of the bare 1-day line, never both. A brand-new account keeps today's line. One key, ten locales. Another w49 item (home-back-line) uses "Good to see you back." on the home: use those exact opening words in en.

## 3. Rating a card drops focus to <body> on every card
:1015 remounts the card with key={step} and the rating buttons (:1052-1060) are replaced by Show answer, so the pressed button is destroyed (auditor: activeElement BODY after Forgot/Got it/Easy on /review and /weak-spots).
Fix: an effect keyed on `step` that skips the first mount and focuses the new card button (the existing `firstCard` ref) only when document.activeElement is body, disconnected or :disabled; never when the student is in the tutor field or elsewhere. Use { preventScroll: true }.

## 4. Best run and minutes on the finish (optional)
Tiles at :862-871 show reviewed + mastered only; the run badge reached mid-session is forgotten. Track maxRun beside run.ratings (:284) and the start time in a ref; add "best run" (only when >= 3, the first RUN_MILESTONES step) and "minutes" (max 1, rounded) as a second row of the same grid (2x2). They render with the finish panel, so no shift. Two keys.

## 5. Halfway / last card (optional)
Beside the counter (:987): "Halfway there" at ceil(of/2), "Last card" when one is left, in a fixed-height, fixed-min-width slot with study-fx-reveal; math in lib/review-session.ts beside sessionProgress. Queues under 6 get only the last-card line. Two keys. Do not edit app/globals.css.

## Owned files
components/ReviewSession.tsx, lib/finish-next-review.ts, lib/finish-streak.ts, lib/study-fx.ts, lib/review-session.ts, tests/review-finish-paused.test.ts (new), tests/study-fx.test.ts, tests/review-session.test.ts, tests/review-finish-streak.test.ts, the ten dictionaries, HANDOFF-CONVERSION.md (count only). Not app/review/page.tsx, not lib/next-review.ts, not FaceProse (leave it).

## Before / after (harness, fake Supabase, en 390x844 and ko/si 320x568)
1: 20 due, rate 5, Exit -> before "Next review: <later day> (5 cards)"; after the day and count the home prints after going back; a finished session unchanged. 2: streak 5 then a 3-day gap -> the back line; new account and a live streak unchanged; row height identical. 3: flip, press Got it, activeElement after 300 ms is the card whose name is the next question (before BODY), also by key 1/2/3 and on /weak-spots; with the tutor input focused it stays there. 4-5: tiles inside 320 in ko/si; header box identical on every card; CLS 0 across a session; reduced motion: no animation.

## Tests that must fail on main
review-finish-paused: finishNextReview(landedOn(2,D3), queueOf(1,3), stale, TODAY, 1) -> { day: TODAY, count: 1 } and equals nextReviewAcross on the same table; waiting 0 unchanged. study-fx: the "back" kind. review-finish-streak: returning for no history / studied yesterday / gap. review-session: the position helper (if step 5). Mutants: pass waiting 0 always; returning always false -> red.

## Do not
- Edit any source file outside "Owned files" (the ten dictionaries are shared: add keys beside your namespace, never at the end of the file, and touch no other line).
- Print secrets, hit production, call a model, trigger the cron, send mail or push, or push to git. Harness = next start against your fake Supabase with the kill switch, headless installed Chrome with its own --user-data-dir.
- Mutation-test with a shasum backup, restore byte-for-byte. Gate before done: tsc 0, eslint silent, build 87/87 (NODE_OPTIONS=--max-old-space-size=3072), STYDRA_GATE=1 npm test.
- If you add dictionary leaves: all ten locales, and move the key count in HANDOFF-CONVERSION.md (main says 1,651; tests/docs.test.ts checks it) by exactly your number; report "leaves added: N" so the integrator can sum.
