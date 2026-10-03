# quiz-missed-cards — "Study the N you missed" on the quiz results, dealt on the pack page

Size M. Stage: retention (quiz -> first rating -> due reviews, reminders, streaks).

## Problem (verified)
- lib/quiz-missed.ts:25-35 "**Nothing renders this yet.**"; `missedCards(questions, answers, cards)` (:65) has no importer outside its test
  (tests/quiz-missed-cards.test.ts).
- Results screen's only way into the cards: `<Link href={`/pack/${id}?study=1`}>` (app/quiz/[id]/page.tsx:931-934), which since w39 deals
  today's due+new cards, not the misses. en.ts resultGood says "Keep studying the ones you missed." and offers no way to.
- The quiz writes no card_progress (comment :911-921), so a quiz-only student never has anything due and the reminder cron skips them.
- The pack page already deals arbitrary decks: setStudyDeal({pairs, kind}) (app/pack/[id]/page.tsx:1601-1604), the ?study=1 effect
  (:2093-2121), modeLabel ternary (:3152-3160). The blocker in quiz-missed.ts's note (a session hosted inside the quiz page) disappears
  if the misses are dealt on the pack page.

## Fix
1. app/quiz/[id]/page.tsx results: `const missed = missedCards(questions, answers, pack.flashcards)` (memoised). When non-empty, render a primary
   `<Link href={`/pack/${id}?study=missed&cards=${missed.map(m=>m.cardIndex).join(",")}`}>` "Study the {count} you missed" (new key, plural one/other),
   and demote Start studying to btn-ghost while it shows. With no misses, today's layout unchanged. 44px floor (min-h-11) on both.
2. app/pack/[id]/page.tsx URL effect: when `study=missed`, parse `cards` (a pure exported parser, e.g. in lib/quiz-missed.ts: ints only, deduped,
   in range of the stored deck, `isStudyable`, capped at the deck length), build pairs `{card: flashcards[i], idx: i}`, deal
   `{pairs, kind:"missed"}`; an empty result falls back to today's existing ?study=1 behaviour. Add "missed" to the union and to modeLabel
   (new key, e.g. pack.missedLabel "Missed in the quiz — {count}"). Strip BOTH `study` and `cards` with replaceState as now. Ratings go through
   the existing rateCard(idx) so card_progress is keyed on the real index.
3. Two new keys in en.ts and all nine other dictionaries (real translations, placeholders matching — npm test checks).
4. Drop the "Nothing renders this yet" paragraph from lib/quiz-missed.ts; replace with one line naming where it renders.

## Owned files
app/quiz/[id]/page.tsx, app/pack/[id]/page.tsx, lib/quiz-missed.ts, tests/quiz-missed-cards.test.ts (extend), the ten dictionaries (shared).

## Tests (must fail on main)
- Parser: "3,0,3,x,99,-1" on a 5-card deck with card 0 blank -> [3]; "" -> null/empty -> fallback.
- Source pins: the results screen builds the link from missedCards' cardIndex values; the pack effect handles study=missed and deletes `cards`.
- Keep tests/session-banner.test.ts, tests/rating-controls.test.ts and the pack-study-today tests green (do not host a session in the quiz page).

## Reproduce / measure
Local prod build, fake Supabase (scratchpad/fv/h/fake.mjs as a model), kill switch; NO /api/quiz call — restore a finished run from
lib/quiz-run-store (localStorage) with 3 wrong answers on a 12-card pack. Before: results show only Start studying. After: "Study the 3 you missed";
press -> /pack/N, overlay "1 / 3" with exactly missedCards' cards, URL loses study and cards; rating one POSTs card_progress to the fake.
Mutant (shasum backup/restore): make the effect ignore `cards` -> test fails.

## Do not change
?study=1's today deal, todayDealOf, the quiz flow and its run store format, the summary/offer props on StudyMode. Four AGENTS.md checks; heavy steps behind the flock.
