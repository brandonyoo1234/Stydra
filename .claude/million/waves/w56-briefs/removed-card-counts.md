# removed-card-counts — a removed card still counts on the dashboard and is an empty row in the CSV

## Problem (verified on main)
w55's Remove blanks a slot (lib/pack-edit.ts:112 `isRemoved`, :122 `cardsLeft`).
The pack page counts with `cardsLeft`; these do not:
- app/dashboard/page.tsx:1757 prints `pack.flashcards.length` on each library row:
  the same pack reads 12 on the row and 11 once opened.
- :1040 passes `pack.flashcards.length` to `getReadinessScore` as the denominator,
  so a pack with a removed card can never read 100% ready beside its exam
  countdown (the comment at :1031-1037 is about this drift the other way).
- :1028 `libraryCards` sums the same lengths.
- lib/export.ts:82-85 `cardsToCsv` maps every slot, so a removed card is the row
  `,` in the file a student imports into Anki. Sole caller: app/pack/[id]/page.tsx:3196.
Session 65 (c) lists all of this as open. These counts read the array, not the
`packs.card_count` column, so no DDL is needed.

## Who and cost
Owners who use Remove. Two screens disagreeing about a pack's size, a readiness
bar capped below 100% the week of an exam, a broken row in an export.

## Fix
1. lib/export.ts `cardsToCsv`: skip slots blank on both sides after trim. Inline
   the trim check (keep lib/export.ts free of a lib/pack-edit import unless the
   file already imports from lib/) and say in a comment it mirrors `isRemoved`.
   This fixes Export without touching the pack page.
2. app/dashboard/page.tsx :1028, :1040, :1757: `cardsLeft(pack.flashcards)` in
   place of `.length` (import from lib/pack-edit.ts).
3. DECIDED: leave XP alone. :987 (`totalCards` -> `xpFromCards`) and
   app/profile/page.tsx:180 keep `.length`; the comment at :1024-1027 already
   says nothing earned is taken back. Add one line at :987 saying so.

## Owned files
- lib/export.ts
- tests/export.test.ts
- app/dashboard/page.tsx
- tests/removed-card-counts.test.ts (new)

## Must not change
- app/pack/[id]/page.tsx (item pack-exam-row owns it; tests/export.test.ts ~:361
  pins the call site there and must still pass).
- app/profile/page.tsx, app/signed-in-home.tsx, app/share/**, lib/pack-edit.ts,
  lib/pack-counts.ts, the leaderboard route, `packs.card_count` (generated column, owner DDL).
- tests/pack-remove-card.test.ts (read it; do not edit).

## Tests that must fail on main
- tests/export.test.ts: `cardsToCsv([{q,a},{"",""},{q,a}])` has two data rows after
  the three `#` header lines (three on main); a one-sided card is still a row;
  whitespace-only on both sides is skipped.
- tests/removed-card-counts.test.ts: source assertions that the dashboard's row
  label, `libraryCards` and the readiness denominator go through `cardsLeft`, and
  that the XP line still reads `.length`; plus `getReadinessScore(cardsLeft(deck), 2, 0)`
  is 100 for a 3-slot deck with one removed and two easy.
Mutation: restore `.length` at :1040; the test fails. shasum backup, restore byte-for-byte.

## Reproduce before / measure after
Fake PostgREST, a 3-slot pack with one removed slot and two cards rated easy:
/dashboard row reads 3 flashcards and readiness 67% on main; 2 and 100% after,
matching /pack/[id]. Export: no `,` only line in the downloaded text.
Run: tsc, `npx tsx --test tests/export.test.ts tests/removed-card-counts.test.ts tests/pack-remove-card.test.ts` plus any tests/dashboard*.test.ts that source-scan these lines, eslint.
