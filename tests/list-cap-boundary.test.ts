/**
 * The exact edge of `checkCards`. Every client that trims a list trims it *to*
 * the cap — the tutor sends TUTOR_PACKS packs, the study plan sends
 * STUDY_PLAN_CARDS cards — so "exactly the cap" is not a corner, it is the
 * ordinary request of anyone with a lot of material.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkCards,
  MAX_HISTORY_TURNS,
  MAX_TUTOR_CONTEXT_CHARS,
  MAX_PACK_TEXT_CHARS,
  MAX_MESSAGE_CHARS,
  MAX_TOPICS_CHARS,
  MAX_CARD_TEXT_CHARS,
} from "../lib/input-limits";
import { STUDY_PLAN_CARDS, TUTOR_PACKS } from "../lib/card-context";

const status = (r: { status: number } | null) => (r ? r.status : null);

test("a list of exactly the cap is served, one more is refused", () => {
  for (const cap of [1, MAX_HISTORY_TURNS, TUTOR_PACKS, STUDY_PLAN_CARDS, 200]) {
    assert.equal(status(checkCards(Array(cap).fill("x"), cap, MAX_TUTOR_CONTEXT_CHARS, "items")), null, `${cap} of ${cap} was refused`);
    assert.equal(status(checkCards(Array(cap + 1).fill("x"), cap, MAX_TUTOR_CONTEXT_CHARS, "items")), 413, `${cap + 1} of ${cap} was served`);
  }
});

test("a list whose text is exactly the character budget is served, one character more is refused", () => {
  // JSON.stringify("xxx") is the text plus two quotes.
  const exactly = ["x".repeat(MAX_PACK_TEXT_CHARS - 2)];
  assert.equal(JSON.stringify(exactly[0]).length, MAX_PACK_TEXT_CHARS);
  assert.equal(status(checkCards(exactly, 200, MAX_PACK_TEXT_CHARS, "flashcards")), null);
  assert.equal(status(checkCards(["x".repeat(MAX_PACK_TEXT_CHARS - 1)], 200, MAX_PACK_TEXT_CHARS, "flashcards")), 413);
});

test("the budget is the sum across the list, not the largest item", () => {
  const half = "x".repeat(MAX_PACK_TEXT_CHARS / 2 - 2);
  assert.equal(status(checkCards([half, half], 200, MAX_PACK_TEXT_CHARS, "flashcards")), null);
  assert.equal(status(checkCards([half, half, "x"], 200, MAX_PACK_TEXT_CHARS, "flashcards")), 413);
});

test("the caps are the sizes one request's model bill was worked out with", () => {
  // Typed on purpose. Each of these is the most text one request can put in
  // front of a model; a zero added to any of them is a tenfold input bill on
  // that route, and nothing else in the suite would notice.
  assert.equal(MAX_PACK_TEXT_CHARS, 40_000);
  assert.equal(MAX_TUTOR_CONTEXT_CHARS, 150_000);
  assert.equal(MAX_HISTORY_TURNS, 20);
  // And the two list lengths the clients trim to before they send: the tutor's
  // packs and the study plan's cards. Shrink either and the route refuses the
  // request its own screen builds.
  assert.equal(TUTOR_PACKS, 12);
  assert.equal(STUDY_PLAN_CARDS, 12);
  assert.equal(MAX_MESSAGE_CHARS, 4_000);
  assert.equal(MAX_TOPICS_CHARS, 4_000);
  assert.equal(MAX_CARD_TEXT_CHARS, 4_000);
});
