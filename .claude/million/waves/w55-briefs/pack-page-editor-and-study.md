# pack-page-editor-and-study — the one item that owns app/pack/[id]/page.tsx

Three fixes in one file, in this order of importance. Do A and B fully; C is ten lines.
Base: main 037d7473. Line numbers are main's.

## A. Study mode: a double tap on Easy skips a card, on Forgot rewinds (every phone student)
Evidence: page.tsx:1205-1227. Face up, the row is three flex-1 rating buttons (handleRate, :673).
The moment a rating lands the next card is face down and the SAME row becomes Prev (goPrev, :652)
on the left and Next (goNext, :648) on the right, in the same screen positions. Nothing guards the
press. Auditor reproduced on a production build with touch taps 120 ms and 250 ms apart at 390x844
and 320x568: double tap on Easy on card 2 lands on "4 / 40" with 2 rated (card 3 never shown);
double tap on Forgot returns to the card just rated. lib/next-press.ts (nextPressTaken,
NEXT_PRESS_GUARD_MS = 400) exists and is used only by app/quiz/[id]/page.tsx.
Fix: in StudyMode keep a ref with the time of the last rating (set in handleRate, same clock as the
press). The Prev and Next BUTTON onClick handlers ignore a press while
!nextPressTaken(ratedAt.current, performance.now()). Keyboard arrows and swipe stay unguarded.
Do not change lib/next-press.ts.

## B. Pack editor: Remove a card, no blank saved, fields locked during Save, no "Create new pack" in the editor
Evidence (all verified):
- No delete: addCard comment page.tsx:3015-3023; edit grid :4602-4619 is two textareas per card.
- dropBlankAdded (lib/pack-edit.ts:92-100) trims only trailing blanks: before=[q1],
  after=[q1, blank, typed] saves the blank forever (Session 64 (c) names this).
- Typing during save: the card textareas :4608-4618 and the title/guide/concept editors carry no
  readOnly; saveEdits captures `cards` (~:3066) before the awaited update (~:3096) then
  setFlashcards(cards) + setEditMode(false). Only Save is disabled (:4872, `saving` at :1934).
- Empty pack gate :4810 has no `!editMode`, so the editor on an empty pack shows "no study guide"
  and a Link to /upload that leaves with the edit unsaved.
Fix (NO card_progress writes; no index ever shifts for a card that existed when Edit opened):
- lib/pack-edit.ts: `removeCard(before, cards, i)`: i >= before.length (added this session) ->
  splice out; otherwise slot i becomes {question:"",answer:""} at the same index (a tombstone).
  dropBlankAdded drops EVERY wholly blank card at index >= before.length. `isRemoved(card)` = both
  sides blank after trim. Safe basis: isStudyable (lib/review-queue.ts:34) already keeps a wholly
  blank card out of review, due, weak spots, quiz and card context; coerceStoredCards
  (lib/pack-shape.ts:138) keeps blank slots in place.
- Editor grid: a Remove button per card, 44 px, existing key `pack.remove` (en.ts:1980, in all ten
  dictionaries; no new key), aria-label including the card number, `data-remove-card`. Do not draw
  a wholly blank pre-existing slot in the editor or in the read grid (:4621); keep the index from
  the full array so rateCard/progressForCard address the true index. Cancel restores as today.
- readOnly={saving} on every editor field (title, steps, concepts, cards); Add/Remove disabled
  while saving.
- :4810 gate gets `!editMode &&`.
Do not truncate pre-existing trailing slots (an orphan progress row would be inherited by the next
added card). Say in the handoff: a tombstoned card still counts in packs.card_count and the
dashboard's flashcards.length until an owner-run RPC can renumber card_progress.

## C. Signed-in "Pack not found." is one grey line with nothing to press
Evidence: page.tsx:3799 `<p className="text-sm">{t("pack.packNotFound")}</p>`. The path: a classmate
is sent a /pack/<id> URL, reads the good signed-out screen, signs up, lands here.
Fix: a small centred block: packNotFound as a heading, the sentence at en.ts:1733 (notYoursBody,
reuse; check its namespace), and two 44 px links: My packs (/dashboard) and pack.createNewPack
(/upload). EXISTING KEYS ONLY; touch no dictionary. The loadFailed retry branch (:3800) stays.

## Owned files
app/pack/[id]/page.tsx, lib/pack-edit.ts, tests/pack-add-card.test.ts (move pins only),
tests/pack-remove-card.test.ts (new), tests/study-rate-double-tap.test.ts (new),
tests/pack-edit-stale.test.ts (only if a pin moves).

## Tests that must fail on main
tests/pack-remove-card.test.ts: (a) removeCard on index 3 of 12 leaves 12 slots, 0-2 and 4-11
byte-identical, slot 3 blank; (b) on an added index the list shortens; (c)
dropBlankAdded([q1],[q1,blank,typed]) -> [q1,typed]; (d) source pins: `!editMode` in the
noStudyGuide gate, readOnly={saving} on the card textareas, data-remove-card.
tests/study-rate-double-tap.test.ts: source pin that the Prev/Next buttons go through
nextPressTaken and the arrow-key path does not; mutant: remove the guard call -> red.
Mutants (shasum backup, restore byte-for-byte): splice for all indexes -> (a) red; trailing-only
loop -> (c) red.

## Reproduce before / measure after
Harness (fake Supabase, kill switch, headless Chrome with its own --user-data-dir, 390x844 and
320x568). A before: 40-card pack, Study, flip card 2, two touch taps 120 ms apart on Easy -> "4 / 40".
After: "3 / 40", 2 rated; Forgot stays on the next card; a single Next 500 ms later still advances;
ArrowRight immediate. B: 12-card pack with a card_progress row on card 5; Edit, Remove card 2, Save
-> one PATCH of ["flashcards"] with 12 entries, entry 2 blank, 0 card_progress writes; reload: 11
cards drawn, card 5's "Last rated" on the same question. Add, Add, type in the second, Save -> no
blank past the original length. C: /pack/999999 signed in shows the block; a 500 still shows retry.
Iterate with tsc + single test files; pack-add-card, pack-editor-cancel, pack-edit-phone,
pack-study-today, study-tap-area, study-deck stay green. No build, no full suite (integrator gates).

## Do not change
The exam-date row, the smart bar, the top action row, any dictionary, lib/next-press.ts,
lib/review-queue.ts, card_progress in any way.
