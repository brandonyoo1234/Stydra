/**
 * A removed card is not counted on the dashboard.
 *
 * Remove empties a card's slot and leaves the slot in the list, so that no
 * other card's ratings move (lib/pack-edit.ts). The pack page counts the cards
 * that are left with `cardsLeft`. The dashboard read the length of the list in
 * three places, and so disagreed with the page it links to:
 *
 *  - the library row said "12 flashcards" over a pack that says 11 once opened;
 *  - "Total cards" in the hero's strip summed the same lengths;
 *  - the readiness bar beside an exam countdown divided by the length while
 *    its numerator already passed over an emptied slot, so a deck with one
 *    card removed and every other card rated easy could not read 100%.
 *
 * XP is the one count left on the length, on purpose: it was earned when the
 * card was made and Remove takes nothing earned back.
 *
 * The CSV export's half of this is in tests/export.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { cardsLeft, removeCard } from "../lib/pack-edit";
import { ratedCardsByPack } from "../lib/review-queue";
import { getReadinessScore } from "../lib/spaced-repetition";

const DASHBOARD = withoutComments(src("app/dashboard/page.tsx"));

// Three slots, the middle one removed the way the editor removes it.
const before = [
  { question: "Q1", answer: "A1" },
  { question: "Q2", answer: "A2" },
  { question: "Q3", answer: "A3" },
];
const deck = removeCard(before, before, 1);

test("the editor's Remove leaves three slots holding two cards", () => {
  assert.equal(deck.length, 3);
  assert.equal(cardsLeft(deck), 2);
});

test("a deck with one card removed and the other two rated easy is 100% ready", () => {
  // The numerator as the dashboard takes it: rows by rating, through
  // `ratedCardsByPack`. The removed slot kept its old row, which is passed over.
  const pack = { id: 7, title: "Deck", flashcards: deck };
  const rows = [0, 1, 2].map((card_index) => ({ pack_id: 7, card_index, ease: "easy" as const, review_count: 1 }));
  const easy = ratedCardsByPack([pack], rows, "easy").get(7)?.length ?? 0;
  assert.equal(easy, 2);
  assert.equal(getReadinessScore(cardsLeft(deck), easy, 0), 100);
  // What dividing by the slots printed, the week of the exam.
  assert.equal(getReadinessScore(deck.length, easy, 0), 67);
});

test("the readiness bar divides by the cards left, not by the slots", () => {
  assert.match(
    DASHBOARD,
    /const getReadiness = \(pack: Pack\) =>\s*getReadinessScore\(\s*cardsLeft\(pack\.flashcards\),\s*easyByPack\.get\(pack\.id\)\?\.length \?\? 0,\s*mediumByPack\.get\(pack\.id\)\?\.length \?\? 0\s*\);/,
  );
});

test("a library row prints the number the pack page prints", () => {
  assert.match(DASHBOARD, /t\("dashboard\.flashcardsCount", \{ count: cardsLeft\(pack\.flashcards\) \}\)/);
  assert.match(src("app/pack/[id]/page.tsx"), /const cardCount = cardsLeft\(flashcards\);/);
});

test("Total cards in the hero's strip is the cards left across the library", () => {
  assert.match(
    DASHBOARD,
    /const libraryCards = studyPacks\.reduce\(\(sum, p\) => sum \+ cardsLeft\(p\.flashcards\), 0\);/,
  );
  assert.match(DASHBOARD, /value: libraryWhole \? formatNumber\(locale, libraryCards\) : "—"/);
});

test("the dashboard takes the count from the pack editor's own rule", () => {
  assert.match(DASHBOARD, /import \{ cardsLeft \} from "@\/lib\/pack-edit";/);
});

test("XP still counts every card made, removed or not, and nothing else reads the length", () => {
  assert.match(
    DASHBOARD,
    /const totalCards = packs\.reduce\(\(sum, p\) => sum \+ p\.flashcards\.length, 0\);\s*const xp = xpFromCards\(totalCards\);/,
  );
  // One reader of a deck's length on the whole screen: the XP line above.
  assert.equal(DASHBOARD.match(/flashcards\??\.length/g)?.length, 1);
});
