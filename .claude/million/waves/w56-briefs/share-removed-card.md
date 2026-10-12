# share-removed-card — a removed card is drawn, counted and copied on the public share page

## Problem (verified on main)
w55's Remove blanks a slot in place (lib/pack-edit.ts:112 `isRemoved`, :122
`cardsLeft`) so no other card's ratings move. The owner's page, study, review,
quiz and tutor all skip it. The share page does not:
- app/share/[share_id]/SharePackView.tsx:888 `pack.flashcards.map(...)` draws every
  slot: a blank one is a 12rem tile reading only "Question / Click to reveal".
- :726 prints `pack.flashcards.length` as the flashcard count.
- :535 writes `flashcards: pack.flashcards` into the saver's new pack: the blank
  goes into a stranger's library.
- lib/shared-pack.ts:121 `cardCount: cards.length` feeds the <title> and OG image
  (app/share/[share_id]/page.tsx:104).
- app/api/invite/[token]/route.ts:303 `storedCardCount(...)` is the list length too.
- The comment at SharePackView.tsx ~:414-425 justifies drawing blanks "for the same
  reason the owner's screen draws it": untrue since 542a2bea.

## Who and cost
An owner who removed a wrong card and then shared: the only free acquisition
loop. A classmate who has never seen Stydra gets "12 flashcards" in the chat
preview, 11 cards and an empty box, and Save copies the empty box.

## Fix
Keep the stored array and every index untouched on read; change only what is
shown, counted and copied.
1. SharePackView.tsx: skip `isRemoved(card)` in the map at :888 (React key stays
   the STORED index); :726 uses `cardsLeft(pack.flashcards)`; :535 saves
   `pack.flashcards.filter((c) => !isRemoved(c))` (a fresh copy has no
   card_progress, so closing the gap is safe there and only there). Rewrite the
   :414-425 comment.
2. lib/shared-pack.ts:121 `cardCount: cardsLeft(cards)`.
3. app/api/invite/[token]/route.ts:303: count non-removed slots.
4. A card with ONE side cleared stays drawn and counted, as on the owner's page.
5. Optional, only if 1-4 are done and green (Session 65 (d)4): app/share/[share_id]/page.tsx
   already knows `share.status === "unavailable"`; pass it as a prop so the view
   starts in `loadError` with Try again instead of waiting its own 8 s again.
   Outage-only; skip it rather than ship it half-tested.

## Owned files
- app/share/[share_id]/SharePackView.tsx
- app/share/[share_id]/page.tsx
- lib/shared-pack.ts
- app/api/invite/[token]/route.ts
- tests/shared-deck-keeps-its-slots.test.ts

## Must not change
- lib/pack-edit.ts, lib/pack-shape.ts (import from them; do not edit).
- The read keeping every slot at its index (tests in the owned file at :137, :155,
  :171 pin that and must still pass unedited).
- lib/export.ts, app/dashboard (item removed-card-counts), packs.card_count.

## Tests that must fail on main
In tests/shared-deck-keeps-its-slots.test.ts: reword the tests at :198, :247, :262
("the count is the length of the deck", "counts, draws and copies are one deck",
"the server counts the deck it is handing over") to "the deck less its removed
slots", and add: 3 cards with the middle blank -> cardCount 2, two tiles drawn,
a copy of 2, slot 3 still at index 2 in the read state; a one-sided card is
still counted. Mutation: revert each of the three call sites in turn; a test
fails for each. shasum backup, restore byte-for-byte.

## Reproduce before / measure after
Local build + fake PostgREST returning flashcards [{q,a},{"",""},{q,a}] for a
share id (Save's POST intercepted, never sent anywhere real): before 3 tiles,
count 3, <title> "… 3 flashcards", POST body has 3 cards; after 2, 2, 2, 2.
Run: `npx tsx --test tests/shared-deck-keeps-its-slots.test.ts tests/shared-pack.test.ts tests/shared-pack-save.test.ts tests/share-page.test.ts tests/share-head.test.ts`, tsc, eslint.
