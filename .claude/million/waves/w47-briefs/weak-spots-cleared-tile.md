# weak-spots-cleared-tile — "Weak spots crushed, retired 2" sits over a tile reading "0 mastered"

Read `_common.md` in this folder first.

## Problem (verified on main 6728a457)
- `components/ReviewSession.tsx:802-804` always prints `session.easy` over `t("review.mastered")` as the second
  finish tile.
- `app/weak-spots/page.tsx:276-277` passes its own `completionTitle` / `completionSubtitle`
  (`weakSpots.crushedSub` with `retired(s)` from lib/review-session) but cannot change the tile.
- Auditor's harness, en 390x844 and ko 320x568: rate two weak cards "Got it" → "Weak spots crushed / You drilled 2
  tough cards and retired 2 from your weak spots..." and directly under it "2 reviewed | 0 mastered".
  Screenshots scratchpad/w47-return/A-en-390-weak-finish.png, B-ko-320-weak-finish.png.
- Reopening /weak-spots then shows the first-time empty state: `weakSpots.noWeakSpotsSub` (en.ts:1576) ends
  "Nothing's tripping you up yet, keep it that way." (app/weak-spots/page.tsx:182-186).

## Who and cost
Every student who drills weak spots and answers honestly with the middle button. The headline celebrates and the
biggest number on the card is a zero labelled "mastered": the reward is cancelled in the same glance.

## Fix
1. `components/ReviewSession.tsx`: an optional prop for the second tile, e.g.
   `secondTile?: (s: SessionState) => { value: number; label: string }`. Default unchanged (`session.easy`,
   `review.mastered`). Same box, same classes.
2. `app/weak-spots/page.tsx`: pass `retired(s)` with a new key `weakSpots.clearedTile` ("cleared"), so the tiles
   read "2 reviewed | 2 cleared".
3. Empty state, only if the page can tell from a read it already makes (no new request): when the account has
   rated cards before, show a new `weakSpots.listClearedSub` ("List cleared. Every card you had marked {hard} is
   back on schedule.") in place of the "yet" sentence. A brand-new account keeps the old sentence. A failed read
   keeps the LoadFailed path. If it needs a new query, skip this part and say so.
4. One or two keys in all ten dictionaries; keep the label one short word per locale (it sits in a narrow tile).

## Owned files
- components/ReviewSession.tsx
- app/weak-spots/page.tsx
- the ten dictionaries (shared)
- new test: tests/weak-spots-tile.test.ts

## Reproduce before, measure after
Harness: seed two hard cards, open /weak-spots, rate both "Got it".
Before: "2 reviewed | 0 mastered". After: "2 reviewed | 2 cleared". One Forgot + one Got it → "1 cleared" with the
drilled/crushed title rule unchanged. /review's finish still reads "mastered" with session.easy.
Reload /weak-spots with zero hard rows and existing progress → new sentence; brand-new account → old sentence.
CLS 0 on the finish panel and no overflow at 320x568 in ko, si and de (label length); tiles keep their dimensions.

## Tests that must fail on main
- Source pins: /weak-spots passes a second tile built from `retired`; ReviewSession's default tile is still
  `session.easy` + `review.mastered`.
- i18n parity covers the new keys. Mutant: drop the prop at the call site → the pin fails.

## Do not change
- The finish streak line and its sizers (ReviewSession ~:689, :745-757), the rating row, the run badge, the
  completionTitle rule (tests/weak-spots-retired.test.ts must pass untouched), lib/review-session.ts.
- Out of scope but noted: the phone rating row at ~:986 has the same padded-row-over-tab-bar shape the quiz item
  fixes for Next. Leave it; report whether a low tap there reaches the tab bar if your harness makes it cheap.
