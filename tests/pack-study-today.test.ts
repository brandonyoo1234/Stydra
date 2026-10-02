/**
 * A pack's bright Study, and its `?study=1` link, deal today's cards.
 *
 * Both used to deal the whole pack: the button from card one, the link the
 * unseen cards and then everything else behind them. For a returner whose pack
 * holds 4 due, 4 rated and not yet due, and 4 never seen, /review deals 8 and
 * the pack dealt 12 — the 4 not due are reps that move nothing, because a
 * success on a card that is not due holds its rung. A returner with one pack
 * opens the pack, not /review.
 *
 * `todayDeckFor` is the rule, run here; the screen's two entrances are pinned
 * to it against the source, the way tests/blank-cards.test.ts pins the
 * overlays on the same screen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { buildReviewQueue, NEW_CARDS_PER_SESSION, todayDeckFor } from "../lib/review-queue";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
const TODAY = "2026-10-02";

const deck = (n: number) => Array.from({ length: n }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
const due = (i: number) => ({ card_index: i, review_count: 2, ease: "hard" as const, next_review: "2026-10-01" });
const later = (i: number) => ({ card_index: i, review_count: 3, ease: "medium" as const, next_review: "2026-10-06" });

// The auditor's pack: 0-3 due, 4-7 rated and not due, 8-11 never seen.
const AUDITOR = { id: 101, title: "Enzymes", flashcards: deck(12) };
const AUDITOR_PROGRESS = [...[0, 1, 2, 3].map(due), ...[4, 5, 6, 7].map(later)];

test("the pack deals what /review would deal from it, due first", () => {
  const today = todayDeckFor(AUDITOR, AUDITOR_PROGRESS, TODAY);
  assert.deepEqual(today?.map((c) => c.cardIndex), [0, 1, 2, 3, 8, 9, 10, 11]);
  assert.deepEqual(today?.map((c) => c.isNew), [false, false, false, false, true, true, true, true],
    "a due card was dealt as new, or the other way round — the rating would insert a duplicate row or update nothing");
  // The same set the daily review holds for this pack, not a similar one.
  const review = buildReviewQueue([AUDITOR], AUDITOR_PROGRESS.map((r) => ({ ...r, pack_id: AUDITOR.id })), TODAY);
  assert.deepEqual(today?.map((c) => c.cardIndex).sort((a, b) => a - b),
    review.map((c) => c.cardIndex).sort((a, b) => a - b), "the pack and /review disagree about today");
  // Carried for the grade: a due card keeps its own count and date.
  assert.deepEqual(today?.[0], { ...today?.[0], reviewCount: 2, nextReview: "2026-10-01" });
});

test("a pack nobody has rated keeps the whole pack", () => {
  // The first session is the activation moment: no cap, no choice, card one.
  assert.equal(todayDeckFor({ id: 1, title: "t", flashcards: deck(40) }, [], TODAY), null);
  // A row pointing at a card edited blank is not a rating of anything here.
  const cards = deck(6);
  cards[2] = { question: "", answer: "a2" };
  assert.equal(todayDeckFor({ id: 1, title: "t", flashcards: cards }, [due(2)], TODAY), null);
});

test("a big pack with ratings deals the daily review's twenty new cards, not all thirty", () => {
  const pack = { id: 9, title: "Big", flashcards: deck(35) };
  const progress = [0, 1, 2, 3, 4].map(later);
  const today = todayDeckFor(pack, progress, TODAY);
  assert.equal(today?.length, NEW_CARDS_PER_SESSION);
  assert.deepEqual(today?.map((c) => c.cardIndex), Array.from({ length: 20 }, (_, i) => i + 5),
    "the new cards are not the next twenty in deck order");
});

test("nothing due and nothing unseen leaves the whole pack to the caller", () => {
  const progress = Array.from({ length: 12 }, (_, i) => later(i));
  assert.equal(todayDeckFor(AUDITOR, progress, TODAY), null);
});

test("a blank card is never in today's deck, and a duplicate row is one card", () => {
  const cards = deck(8);
  cards[1] = { question: "q1", answer: "" };
  cards[6] = { question: "", answer: "" };
  const progress = [due(0), due(0), due(1), later(2)];
  const today = todayDeckFor({ id: 3, title: "t", flashcards: cards }, progress, TODAY);
  assert.deepEqual(today?.map((c) => c.cardIndex), [0, 3, 4, 5, 7]);
});

// ── the screen ──────────────────────────────────────────────────────────────
test("the bright Study deals today's deck when it is smaller than the pack", () => {
  assert.match(PACK, /const todayDeck = todayDeckFor\(packRow, cardProgress, today\);/, "the screen does not ask for today's deck");
  assert.match(PACK, /const todayDeal = todayDeck && todayDeck\.length < studyPairs\.length \? todayDealOf\(todayDeck\) : null;/,
    "today's deck is offered when it is the whole pack anyway, or not at all");
  const at = PACK.indexOf("{todayDeal ? (");
  assert.ok(at > 0, "the bright button does not choose between today and the whole pack");
  const arm = PACK.slice(at, PACK.indexOf(") : studyPairs.length > 0 && (", at));
  assert.match(arm,
    /<button onClick=\{\(\) => setStudyDeal\(\{ pairs: \[\.\.\.todayDeal\.pairs\], kind: todayDeal\.kind \}\)\}\s*className="btn-glow[^"]*">\s*\{t\("pack\.studyToday", \{ count: todayDeal\.pairs\.length \}\)\}/,
    "the bright button is not today's deck under its count");
  assert.match(arm,
    /<button onClick=\{\(\) => setStudyDeal\(\{ pairs: \[\.\.\.studyPairs\], kind: "all" \}\)\}\s*className="btn-ghost[^"]*">\s*\{t\("pack\.studyAll"\)\}/,
    "the whole pack is no longer one tap away");
  // Without a today deck: the one bright Study over the whole pack, as before.
  const rest = PACK.slice(PACK.indexOf(") : studyPairs.length > 0 && (", at), PACK.indexOf("pack.recall", at));
  assert.match(rest, /setStudyDeal\(\{ pairs: \[\.\.\.studyPairs\], kind: "all" \}\)\}\s*className="btn-glow[^"]*">\s*\{t\("pack\.study"\)\}/,
    "a first session lost its Study over the whole pack");
});

test("?study=1 deals the same deck the bright button does", () => {
  const at = PACK.indexOf("const todays = todayDeckFor(row, cardProgress, localDateKey());");
  assert.ok(at > 0, "the link builds some other deck");
  const effect = PACK.slice(at, PACK.indexOf("params.delete(\"study\")", at));
  assert.match(effect, /setStudyDeal\(todays \? todayDealOf\(todays\) : \{ pairs: deck, kind: "all" \}\)/);
});

test("every locale can say 'Study today's N', 'Study all' and the heading", async () => {
  assert.equal(translate("en", "pack.studyToday", { count: 8 }), "Study today's 8 cards");
  assert.equal(translate("en", "pack.studyToday", { count: 1 }), "Study today's 1 card");
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of ["pack.studyToday", "pack.todayLabel"]) {
      const said = translate(locale, key, { count: 8 });
      assert.notEqual(said, key, `${locale} has no ${key}`);
      assert.ok(!said.includes("{count}"), `${locale}'s ${key} leaves the count unfilled`);
    }
    assert.notEqual(translate(locale, "pack.studyAll"), "pack.studyAll", `${locale} has no pack.studyAll`);
  }
});
