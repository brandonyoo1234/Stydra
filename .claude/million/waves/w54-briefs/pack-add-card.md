# pack-add-card — Add a card in the pack editor (+ Edit says it is loading)

## Problem (verified on main 28ad190a)
- app/pack/[id]/page.tsx ~4508-4524: in edit mode each card is two textareas rewriting `flashcards[i]`; nothing appends. An owner who finds the generator missed a fact can only regenerate (spends a pack of the free month, discards ratings) or leave.
- :4466 `{flashcards.length > 0 && (<section>` hides the whole Flashcards section on a pack with no cards, so an Add button there would be unreachable.
- Save/Cancel need nothing new: `changedColumns(beforeEdits, …)` (~:2985, lib/pack-edit.ts:39) already sends a changed `flashcards` column alone; Cancel restores `beforeEdits`.
- card_progress addresses cards by index (comment near :2901): APPEND is safe, insert/delete/reorder is not. Blank cards are kept out of study by `isStudyable` (lib/review-queue.ts).
- Rider (Session 63 (d)4): `startEdits` (:2907-2950) awaits a row read for up to EDIT_READ_MS=3000 (lib/pack-edit.ts:52); the only sign of the press is `aria-busy={editOpening}` at :3920, and study/recall overlays stay openable in that wait, so the editor can open under one. `shown = fresh;` at :2939 is unpinned (deleting it passes every test).
- Dropped by three planners only for the dictionary key (SESSIONS.md Session 61-63 (d)3).

## Who / cost
Every owner editing a pack. A deck you cannot complete is a deck you do not trust for the exam.

## Fix
A. In edit mode, under the card grid: one full-width ghost button `{t("pack.addCard")}`, min-height 44 px, `data-add-card`, doing `setFlashcards([...flashcards, { question: "", answer: "" }])`, then focus the new card's question textarea (effect keyed on length; it must scroll into view above PackEditBar). Section gate becomes `(flashcards.length > 0 || editMode)`. Append only. Hide the button at 300 cards.
B. New pure `dropBlankAdded(before, after)` in lib/pack-edit.ts: drops TRAILING cards blank on both sides whose index >= before.length; never touches a card that existed before Edit. Use it in saveEdits before `changedColumns` and in cancelEdits' changed check (a stray Add must not raise the discard question or send a PATCH).
C. Rider: while `editOpening` the Edit button is `disabled` and reads `t("common.loading")` (existing key; confirm it exists, else keep the label and only disable). After the await in startEdits, do not open the editor if a study/recall/quiz overlay is now up. Pin `shown = fresh` with a behavioural or source test in tests/pack-edit-stale.test.ts.
D. ONE new key `pack.addCard`, directly after `edit:` in the `pack` block of all ten dictionaries (en.ts:1869 is `edit`), using each file's existing noun for a card: en "Add a card" · es "Añadir una tarjeta" · fr "Ajouter une carte" · pt "Adicionar um cartão" · de "Karte hinzufügen" · hi "कार्ड जोड़ें" · ja "カードを追加" · ko "카드 추가" · zh "添加卡片" · si "කාඩ්පතක් එක් කරන්න". Check each against that file's own card noun before committing.

## Owned files
app/pack/[id]/page.tsx · lib/pack-edit.ts · tests/pack-add-card.test.ts (new) · tests/pack-edit-stale.test.ts · the ten dictionaries (this one key only).

## Tests that must fail on main
tests/pack-add-card.test.ts: `dropBlankAdded` keeps a pre-existing blank card, drops only trailing blank added ones, keeps an added card with one side typed; `changedColumns` over an appended card is exactly `{flashcards}`; source pins: the button is inside the editMode branch and calls `t("pack.addCard")`, the section gate admits editMode, no `splice` on flashcards in the editor. Mutants: remove the trim → red; let the trim drop a pre-existing blank → red; delete `shown = fresh` → red.

## Reproduce before / measure after (harness: production build, fake Supabase, kill switch; en 390x844, ko and si 320x568)
Before: no append control in edit mode. After: Edit → Add a card → type Q and A → Save = exactly one PATCH with body keys ["flashcards"], length n+1, cards 0..n-1 byte-identical; Add then Save untouched = 0 PATCH; Add then Cancel = no discard question, n cards; button and new textarea hit-testable above PackEditBar; scrollWidth == viewport. Rider: hold the row read 8 s → Edit disabled; opening Study in the wait leaves the editor closed.

## Do not change
No delete, no reorder, no plan gate. Not ReviewSession, /upload, /notes. No error code (CODE_KEYS/SENT_VARS untouched). The exam-intent line near :2731 is an owner call: leave it.

## Rules (binding)
- Own only the files listed. Dictionaries and shared test files are touched only as this brief says. Do not push; commit in your worktree.
- Iterate with `npx tsc --noEmit`, `npx eslint` on your files (baseline is silence) and single test files (`npx tsx --test tests/<name>.test.ts`). No full suite, no build unless a harness walk needs one (NODE_OPTIONS=--max-old-space-size=3072).
- Write the failing test first and show it red on main. Mutation-test with a shasum backup, restore byte-for-byte.
- .env.local Supabase is PRODUCTION: any harness answers every Supabase request from a fake, with a kill switch on all non-local requests before Chrome starts. Never call /api/generate or /api/try for real, never load production in a browser, no mail, push, cron, Lemon Squeezy, Meta, Vercel env, DDL or live Anthropic call. Never print secrets.
- Read node_modules/next/dist/docs before using a Next API you have not used in this repo (AGENTS.md).
