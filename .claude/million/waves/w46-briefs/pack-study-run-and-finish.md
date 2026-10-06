# pack-study-run-and-finish — the pack's own study screen counts a run, and its finish burst means something

The pack study overlay is the first session every new account has (the sample pack opens into it).
Three defects, all in `app/pack/[id]/page.tsx` (4,333 lines: read by range), verified on main 71b7a7ab.

## 1. Recall's burst fires at 0 correct of 6 (Session 55 (c))
`RecallMode.next()` at page.tsx:1203-1212 calls
`finishCelebrates({ wasOver: done, isOver: true, rated: answered })` and
`answered = tally.correct + tally.partial + tally.incorrect` (1058). Six typed answers all graded
"Not quite" still get 160 pieces of confetti over a summary that says 0 correct.
`lib/study-finish.ts:25-27` only asks `rated > 0`.
Fix: the recall burst needs something to celebrate. Recommended: at least one correct or partial
(`tally.correct + tally.partial > 0`); express it in `finishCelebrates` (a new field) rather than at the
call site so it is tested. The flashcard overlay (page.tsx:611) keeps its rule: a rating is self-report
and every card rated is the finish.

## 2. "Study again" during the burst leaves the canvas over the first card (Session 55 (d)6)
`<Confetti fire={confetti} onDone={() => setConfetti(false)} />` at 735 and 1226; `restart()` at 710-720
and 1214-1219 never clears `confetti`, so for the ~3 s life of the burst the new session's first card is
under falling confetti. Fix: restart (both overlays) ends the burst. Also pin what the reviewer's
surviving mutant showed: the Confetti element must stay mounted while the summary shows (unmounting it
when `showSummary` is true passed every test).

## 3. No run badge on the pack study card (Session 54 addendum "Unverified", Session 55 (d)4)
/review shows "2 in a row", "3 in a row" in the card's corner since w45
(`components/ReviewSession.tsx:398, 965`; `components/study-fx/StreakBadge.tsx`; `ratingRun` and
`showsRun` in `lib/study-fx.ts:42, 95`; CSS `.study-fx-streak` in app/globals.css:932, absolutely
positioned top/right 1rem). The pack overlay, where a new student rates their first cards, has none.
Fix: the same badge on the study card at page.tsx:~905, `labelKey="review.inARow"` (the key exists in
all ten dictionaries: add NO keys). Rules to copy from the review exactly: Got it and Easy carry the run,
Forgot ends it; a second look (`practice` true at 596-608) is not a rating and leaves the run as it was
with `live: false`; a correction with Prev replaces that card's rating rather than appending;
Study again starts from 0. The front face's top row is `flex items-baseline justify-between`
(page.tsx:~914) and may hold a "last rated" label on the right: the badge must not cover it at 320 px in
en, de, si, ko. If it cannot sit there cleanly, place it where it moves nothing and say where.
Zero layout shift on arrival, bump and sparks only outside `prefers-reduced-motion` (the CSS already
does this). The card is a `<button aria-expanded>`: decide whether the badge is inside its accessible
name (on /review it is, an open owner call) and say which you chose.

Not in this item: the streak-in-days line on the pack summary (an extra study_sessions read on the
screen that carries the pack's only price; left for the owner), the recall overlay's badge.

## Owned files
`app/pack/[id]/page.tsx`, `lib/study-finish.ts`. `lib/study-fx.ts` and `StreakBadge.tsx` should need no
edit; if they do, minimal and say so.

## Reproduce before / measure after (one build; fake Supabase; headless Chrome 390x844 and 320x568)
- Recall, 6 cards, self-grade all "Not quite" (or canned `/api/grade` → incorrect): before, a
  `canvas` with non-empty pixels at "done"; after, none. With 1 correct: burst as before.
- Study, finish 6 cards, press Study again at ~300 ms: before, canvas painting over card 1 for ~3 s;
  after, no painted canvas within one frame of the press.
- Study, rate Got it x3: badge reads "2 in a row" then "3 in a row" (si: "එක දිගට 3ක්"); Forgot clears it;
  card top/left/height identical before and after the badge appears (0 px); rating buttons still 44 px;
  card_progress writes for a 6-card pass unchanged in number (w45: 15 for its fixture, compare to main).
- Reduced motion: badge shows, no bump animation, no confetti.

## Tests that must fail on main
- `finishCelebrates` refuses a recall finish with nothing correct or partial; takes one with a partial.
- source pins: both `restart` bodies clear the burst; Confetti is not conditional on the summary.
- the run fed to the pack badge: ratings list after Got it, Got it, Forgot, Got it → 1; a second look and
  a Prev correction do not append (put the list logic in a pure helper, e.g. in lib/study-finish.ts or
  lib/study-deck.ts if it belongs there, and test that).
Extend `tests/pack-study-finish.test.ts`; fix the stale header comment in `tests/study-tap-area.test.ts`.
Kill one mutant per part.

## Do not change
`rateInDeal`/`dealOver` semantics, what is written to card_progress, the summary's words, ProOffer's
gate (`offer && passDone && deck.done > 0`), the back guard, `StudyPlanText` (item stored-study-plan
owns the plan's cleaning in lib/), the 44 px rating row, dictionaries.
