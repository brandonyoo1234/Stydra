/**
 * An empty weak-spots list said the same thing to two different students.
 *
 * "Every card you rate Forgot while studying lands here automatically, so you
 * can drill exactly what you keep missing. Nothing's tripping you up yet" is
 * what an account that has never rated a card should read. A student who had
 * just drilled the list down to nothing read it too on coming back: the
 * feature explained from the start to the one person who had used all of it.
 *
 * The page could not tell them apart because it asked the table for the hard
 * ratings only, and both students have none. It reads every rating now, and
 * `weakSpotsEmpty` (lib/weak-spots-empty.ts) says which student this is.
 *
 * There is no DOM in this suite, so the helper is run and the wiring is read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { hasRatedCard, weakSpotsEmpty } from "../lib/weak-spots-empty";
import { flattenCards, ratedCardsByPack, type QueuePack, type QueueProgress } from "../lib/review-queue";
import { withQueuedRatings } from "../lib/rating-outbox";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

import en, { type Dictionary } from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICTS: Record<Locale, Dictionary> = { en, de, es, fr, hi, ja, ko, pt, si, zh };

const PACKS: QueuePack[] = [
  {
    id: 7,
    title: "Cells",
    flashcards: [
      { question: "Where does the Krebs cycle happen?", answer: "In the mitochondrial matrix." },
      { question: "What does a ribosome build?", answer: "Proteins." },
      // A card the student emptied one side of: the slot stays, nothing to ask.
      { question: "What is osmosis?", answer: "" },
    ],
  },
];
const row = (card_index: number, ease: QueueProgress["ease"], pack_id = 7): QueueProgress => ({
  pack_id, card_index, review_count: 2, next_review: "2026-10-10", ease,
});

// The two halves composed as the page composes them: the rows say whether a
// card has been rated, and that with the state of the load says which student.
const kind = (load: { failed: boolean; packs: QueuePack[]; progress: QueueProgress[] }) =>
  weakSpotsEmpty({ failed: load.failed, rated: hasRatedCard(load.packs, load.progress) });

test("an account with no ratings reads as new", () => {
  assert.equal(hasRatedCard(PACKS, []), false);
  assert.equal(kind({ failed: false, packs: PACKS, progress: [] }), "new");
  assert.equal(kind({ failed: false, packs: [], progress: [] }), "new");
});

test("ratings, none of them hard, read as a list that has been cleared", () => {
  for (const progress of [[row(0, "medium")], [row(1, "easy")], [row(0, "medium"), row(1, "easy")]]) {
    assert.equal(flattenCards(ratedCardsByPack(PACKS, progress, "hard")).length, 0, "the fixture is an empty list");
    assert.equal(hasRatedCard(PACKS, progress), true);
    assert.equal(kind({ failed: false, packs: PACKS, progress }), "cleared");
  }
});

test("a failed or partial read is failed whatever rows arrived", () => {
  assert.equal(weakSpotsEmpty({ failed: true, rated: false }), "failed");
  assert.equal(weakSpotsEmpty({ failed: true, rated: true }), "failed");
  assert.equal(weakSpotsEmpty({ failed: false, rated: true }), "cleared");
  assert.equal(weakSpotsEmpty({ failed: false, rated: false }), "new");
  assert.equal(kind({ failed: true, packs: PACKS, progress: [row(0, "medium")] }), "failed");
});

test("a rating whose card is gone does not make a new account a returning one", () => {
  // A pack that was deleted, a card past the end of the deck, a card with one
  // side emptied, and a row whose rating could not be read.
  const gone = [row(0, "medium", 999), row(40, "easy"), row(2, "medium"), row(0, null)];
  assert.equal(hasRatedCard(PACKS, gone), false);
  assert.equal(kind({ failed: false, packs: PACKS, progress: gone }), "new");
  assert.equal(kind({ failed: false, packs: PACKS, progress: [...gone, row(1, "medium")] }), "cleared");
});

test("a rating given offline counts before it has been sent", () => {
  const box = { ratings: { "7/0": { packId: 7, cardIndex: 0, reviewCount: 1, nextReview: "2026-10-12", ease: "medium" as const, ratedAt: 5 } } };
  // No row yet: the only rating this account has is still in the outbox.
  assert.equal(kind({ failed: false, packs: PACKS, progress: withQueuedRatings([], box) }), "cleared");
  // The table still says hard, the box says the card was got: off the list,
  // and the student who did that has cleared it.
  const progress = withQueuedRatings([row(0, "hard")], box);
  assert.equal(flattenCards(ratedCardsByPack(PACKS, progress, "hard")).length, 0);
  assert.equal(kind({ failed: false, packs: PACKS, progress }), "cleared");
});

const page = withoutComments(src("app/weak-spots/page.tsx"));

test("the page reads every rating, not only the hard ones", () => {
  // With the hard filter on the read, an empty list has no rows on either
  // student and the helper can only ever answer "new".
  const read = /from\("card_progress"\)([\s\S]*?),\s*"id",/.exec(page);
  assert.ok(read, "the weak-spots page no longer reads card_progress");
  assert.doesNotMatch(read[1], /\.eq\("ease"/, "the read is narrowed to one rating again");
  assert.match(read[1], /\.eq\("user_id", userData\.user\.id\)/);
  assert.match(page, /ratedCardsByPack\(packs, progress, "hard"\)/, "the list itself is still the hard cards");
});

test("the empty state takes its sentence from the helper, over the rows the list was built from", () => {
  assert.match(page, /setRated\(hasRatedCard\(packs, progress\)\);/);
  const counted = page.indexOf("const progress = withQueuedRatings(");
  assert.ok(
    counted > 0 && counted < page.indexOf("setRated(hasRatedCard("),
    "the rows are asked before the outbox has been counted in",
  );
  assert.match(page, /const cleared = weakSpotsEmpty\(\{ failed: loadFailed, rated \}\) === "cleared";/);
});

test("both sentences are drawn through the one split that keeps the rating red", () => {
  // `t(...)` directly before `.split(`, with no string in it but the two keys,
  // is the shape tests/i18n-vars.test.ts reads a hole filled by a split from.
  assert.match(
    page,
    /\{t\(cleared \? "weakSpots\.clearedSub" : "weakSpots\.noWeakSpotsSub"\)\s*\.split\(\/\(\\\{hard\\\}\)\/\)\s*\.map\(/,
  );
  assert.equal(page.match(/\.split\(\/\(\\\{hard\\\}\)\/\)/g)?.length, 1, "a second split is a second way to draw the word");
  assert.doesNotMatch(page, /\{t\("weakSpots\.(noWeakSpotsSub|clearedSub)"\)/, "a sentence is drawn without the split");
});

test("a failed load still draws the could-not-load screen and neither sentence", () => {
  assert.match(page, /empty=\{loadFailed \? <LoadFailed onRetry=\{retry\} \/> : emptyState\}/);
});

test("the new sentence in all ten languages", () => {
  assert.equal(LOCALES.length, 10);
  for (const locale of LOCALES) {
    const text = DICTS[locale].weakSpots.clearedSub;
    assert.ok(text && text !== DICTS[locale].weakSpots.noWeakSpotsSub, `${locale} has no sentence of its own`);
    if (locale !== "en") assert.notEqual(text, en.weakSpots.clearedSub, `${locale} is still English`);
    // The page's own split: the rating twice, and prose around both.
    const parts = text.split(/(\{hard\})/);
    assert.equal(parts.filter((p) => p === "{hard}").length, 2, `${locale} names the rating ${text}`);
    assert.ok(parts.filter((p) => p !== "{hard}").every((p) => !/[{}]/.test(p)), `${locale} leaves a brace on screen`);
    assert.doesNotMatch(text, /—/, `${locale} has an em dash`);
    // Directly after the sentence it stands in for, so two items of one wave
    // never add a key on adjacent lines.
    const source = src(`lib/i18n/dictionaries/${locale}.ts`).split("\n");
    const at = source.findIndex((line) => /^ {4}noWeakSpotsSub: /.test(line));
    assert.match(source[at + 1], /^ {4}clearedSub: "/, `${locale}: the key is not where the brief put it`);
  }
  // A particle that depends on the last sound of the word before it cannot
  // follow a word that is filled in later.
  assert.doesNotMatch(ko.weakSpots.clearedSub, /\{hard\}\s*(\(으\)로|은\(는\)|이\(가\)|을\(를\)|으로|로|은|는|이|가|을|를)(?![가-힣])/);
});

test("the sentence is true of a student who only ever pressed Got it", () => {
  // The table keeps a card's last rating and no history, so nothing read here
  // can say a card was ever on the list. The English must not claim it.
  assert.doesNotMatch(en.weakSpots.clearedSub, /clear|beat|fixed|crush|retire|no longer/i);
  assert.match(en.weakSpots.clearedSub, /^None of the cards you have rated is marked \{hard\} right now\./);
});
