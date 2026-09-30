/**
 * The pack's study deal, after the last unrated card.
 *
 * A card rated Hard used to be gone until its next due date. The student who
 * pressed Hard on it a minute ago was shown the summary instead of the card,
 * which is the one moment a second try is cheapest. Now every card rated Hard
 * in this deal is dealt once more after the pass, tagged "Second look": a real
 * rating that reaches the scheduler, graded from the card as it stands, and
 * never counted in the summary, which keeps what the pass said.
 *
 * And a slip corrected with Prev used to compound. Hard, Prev, Easy graded the
 * Easy from the Hard it replaced, so the card came out on a shorter interval
 * and a lower count than a student who pressed Easy first. A correction in the
 * same deal now grades from the card as the deal found it.
 *
 * Also: a long unbroken word — a URL is the common one — sized the card's grid
 * column to itself and pushed the whole pack page off a 320px screen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  dealOver,
  deckProgress,
  deckTally,
  newDeal,
  onSecondLook,
  rateInDeal,
  secondLooksLeft,
  type Deal,
} from "../lib/study-deck";
import { gradeCard, type Ease } from "../lib/spaced-repetition";
import { dayKey } from "../lib/dates";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));

type P = { card_index: number; ease: Ease | null; review_count: number; next_review?: string };

/**
 * A deal driven the way the overlay drives it: rate the card on screen with
 * the next ease in `script`, until the summary. Answers each card shown, in
 * order, and whether it was dealt as a second look.
 */
function play(total: number, script: Ease[]): { shown: string[]; deal: Deal<P> } {
  let deal = newDeal<P>();
  const shown: string[] = [];
  for (const ease of script) {
    if (dealOver(deal, total)) break;
    shown.push(`${deal.current}${onSecondLook(deal, total) ? "*" : ""}`);
    deal = rateInDeal(deal, ease, total, undefined).next;
  }
  return { shown, deal };
}

test("the cards rated Hard come back once after the last unrated card, then the deal ends", () => {
  // easy, hard, medium, hard: cards 1 and 3 again, in deck order, and done.
  const { shown, deal } = play(4, ["easy", "hard", "medium", "hard", "easy", "easy", "easy", "easy"]);
  assert.deepEqual(shown, ["0", "1", "2", "3", "1*", "3*"]);
  assert.equal(dealOver(deal, 4), true);
});

test("a Hard on a second look does not deal the card a third time", () => {
  const { shown, deal } = play(4, ["easy", "hard", "medium", "hard", "hard", "hard", "easy", "easy"]);
  assert.deepEqual(shown, ["0", "1", "2", "3", "1*", "3*"]);
  assert.equal(dealOver(deal, 4), true);
});

test("six cards with two rated Hard show eight, and the summary counts the first ratings", () => {
  const { shown, deal } = play(6, ["easy", "hard", "easy", "hard", "easy", "easy", "easy", "medium", "easy"]);
  assert.equal(shown.length, 8);
  // The second looks went easy and medium; the tally still says what the pass did.
  assert.deepEqual(deckTally(deal.rated), { hard: 2, medium: 0, easy: 4 });
  assert.equal(deckProgress(deal.rated, 6).done, 6);
});

test("no second look is dealt while the pass still has an unrated card", () => {
  let deal = newDeal<P>();
  deal = rateInDeal(deal, "hard", 3, undefined).next;
  assert.equal(deal.current, 1);
  assert.deepEqual(secondLooksLeft(deal, 3), []);
  assert.equal(onSecondLook(deal, 3), false);
});

test("a Hard corrected to Easy before the pass ends takes the card off the lap", () => {
  let deal = newDeal<P>();
  deal = rateInDeal(deal, "hard", 3, undefined).next;
  deal = { ...deal, current: 0 }; // Prev
  deal = rateInDeal(deal, "easy", 3, undefined).next;
  deal = rateInDeal(deal, "easy", 3, undefined).next;
  deal = rateInDeal(deal, "easy", 3, undefined).next;
  assert.equal(dealOver(deal, 3), true);
});

test("a deck with no Hard in it ends where it always did", () => {
  const { shown, deal } = play(3, ["easy", "medium", "easy", "easy"]);
  assert.deepEqual(shown, ["0", "1", "2"]);
  assert.equal(dealOver(deal, 3), true);
});

// ── what a rating grades from ─────────────────────────────────────────

const NOW = new Date("2026-10-01T12:00:00Z");
const grade = (ease: Ease, from: P | null | undefined) =>
  gradeCard(ease, from?.review_count ?? 0, NOW, null, dayKey(from?.next_review));

test("Hard, Prev, Easy grades from the card as the deal found it — the same as Easy first", () => {
  const found: P = { card_index: 0, ease: "medium", review_count: 3, next_review: "2026-10-07T00:00:00Z" };
  let deal = newDeal<P>();
  // The first rating grades from live progress, which is the card as found.
  const first = rateInDeal(deal, "hard", 4, found);
  assert.equal(first.gradeFrom, undefined);
  const afterHard = grade("hard", found);
  const live: P = { card_index: 0, ease: "hard", review_count: afterHard.reviewCount, next_review: afterHard.nextReview };
  deal = { ...first.next, current: 0 }; // Prev
  // The correction: live progress is now the Hard, but it grades from `found`.
  const fix = rateInDeal(deal, "easy", 4, live);
  assert.equal(fix.gradeFrom, found);
  const corrected = grade("easy", fix.gradeFrom);
  assert.deepEqual(corrected, grade("easy", found));
  // And that is not what grading off the Hard would have written.
  assert.notDeepEqual(grade("easy", live), corrected);
});

test("a second correction still grades from the card as the deal found it, not from the first", () => {
  const found: P = { card_index: 0, ease: "medium", review_count: 3, next_review: "2026-10-07T00:00:00Z" };
  const slip = (ease: Ease): P => ({ card_index: 0, ease, review_count: 0, next_review: "2026-10-02" });
  let deal = rateInDeal(newDeal<P>(), "hard", 4, found).next;
  deal = { ...deal, current: 0 };
  deal = rateInDeal(deal, "medium", 4, slip("hard")).next;
  deal = { ...deal, current: 0 };
  assert.equal(rateInDeal(deal, "easy", 4, slip("medium")).gradeFrom, found);
});

test("a correction on a card that had no row grades from nothing, not from the slip", () => {
  let deal = rateInDeal(newDeal<P>(), "hard", 3, undefined).next;
  deal = { ...deal, current: 0 };
  const fix = rateInDeal(deal, "easy", 3, { card_index: 0, ease: "hard", review_count: 0, next_review: "2026-10-02" });
  assert.equal(fix.gradeFrom, null);
});

test("a card skipped with Next and rated later is a first rating, not a correction", () => {
  let deal = newDeal<P>();
  deal = { ...deal, current: 1 }; // Next past card 0
  deal = rateInDeal(deal, "easy", 3, undefined).next;
  deal = { ...deal, current: 0 };
  assert.equal(rateInDeal(deal, "easy", 3, undefined).gradeFrom, undefined);
});

test("a second look grades from the card's live progress", () => {
  const hard: P = { card_index: 0, ease: "hard", review_count: 0, next_review: "2026-10-02" };
  let deal = rateInDeal(newDeal<P>(), "hard", 1, undefined).next;
  assert.equal(onSecondLook(deal, 1), true);
  const look = rateInDeal(deal, "easy", 1, hard);
  assert.equal(look.gradeFrom, undefined);
  deal = look.next;
  assert.equal(dealOver(deal, 1), true);
  // Not counted: the pass said Hard and the summary still does.
  assert.deepEqual(deckTally(deal.rated), { hard: 1, medium: 0, easy: 0 });
});

test("the deal leaves the screen's state alone", () => {
  const before = newDeal<P>();
  rateInDeal(before, "hard", 2, undefined);
  assert.equal(before.rated.size, 0);
  assert.equal(before.bases.size, 0);
});

// ── the screen ────────────────────────────────────────────────────────

test("the overlay rates through the deal and hands the correction's base to rateCard", () => {
  assert.match(PACK, /rateInDeal\(deal, ease, total, liveProgress\.find\(\(p\) => p\.card_index === current\)\)/);
  assert.match(PACK, /onRate\(current, ease, gradeFrom\);/);
  assert.match(PACK, /async function rateCard\(cardIndex: number, ease: Ease, from\?: CardProgress \| null\)/);
  assert.match(PACK, /const existing = from === undefined \? progressForCard\(cardProgress, cardIndex\) : from \?\? undefined;/);
  for (const pairs of ["studyDeal.pairs", "weakSpotsPairs", "duePairs"]) {
    const call = `onRate={(sessionIdx, ease, from) => rateCard(${pairs}[sessionIdx].idx, ease, from)}`;
    assert.ok(PACK.includes(call), `${pairs} drops the correction's base`);
  }
});

test("a second look is tagged, and Prev and Next stand still on it", () => {
  assert.equal((PACK.match(/\{secondLook && <span className="label"[^>]*>\{t\("pack\.secondLook"\)\}<\/span>\}/g) ?? []).length, 2);
  assert.match(PACK, /onClick=\{goPrev\} disabled=\{secondLook \|\| current === 0\}/);
  assert.match(PACK, /onClick=\{goNext\} disabled=\{secondLook \|\| current === total - 1\}/);
  // The summary's position reads as the end of the deck, not the last look.
  assert.match(PACK, /\{allDone \? total : current \+ 1\} \/ \{total\}/);
});

test("both card grids keep a long word inside the card", () => {
  // The study card and the grid card: one column no wider than the card,
  // faces allowed to shrink to it, and text that breaks anywhere.
  assert.match(PACK, /relative grid min-h-56 w-full rounded-xl sm:min-h-72 grid-cols-\[minmax\(0,1fr\)\]/);
  assert.match(PACK, /relative grid min-h-48 w-full rounded-xl grid-cols-\[minmax\(0,1fr\)\]/);
  const faces = PACK.match(/className="col-start-1 row-start-1 [^"]*backface-visibility[^"]*"/g) ?? [];
  assert.equal(faces.length, 4);
  for (const f of faces) assert.match(f, /\bmin-w-0\b/, f);
  // The text on each face: the first paragraph after the face opens.
  const text = [...PACK.matchAll(/className="col-start-1 row-start-1 [^"]*backface-visibility[^"]*"[\s\S]*?<p className="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(text.length, 4);
  for (const p of text) assert.match(p, /\bwrap-anywhere\b/, p);
});
