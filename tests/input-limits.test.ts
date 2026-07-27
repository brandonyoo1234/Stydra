/**
 * The size checks that stand between a POST body and a paid API call.
 *
 * Every one of these routes costs money per request and is reachable with a
 * valid token and curl, so "the client wouldn't send that" isn't a limit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkText,
  checkCards,
  MAX_NOTES_CHARS,
  MAX_PACK_TEXT_CHARS,
} from "../lib/input-limits";

/** null means accepted; otherwise the status the caller would return. */
const status = (result: Response | null) => (result === null ? null : result.status);

test("text within the cap is accepted, including exactly at it", () => {
  assert.equal(status(checkText("a".repeat(20_000), MAX_NOTES_CHARS, "notes")), null);
  assert.equal(status(checkText("a".repeat(MAX_NOTES_CHARS), MAX_NOTES_CHARS, "notes")), null);
});

test("one character over the cap is refused", () => {
  assert.equal(status(checkText("a".repeat(MAX_NOTES_CHARS + 1), MAX_NOTES_CHARS, "notes")), 413);
});

test("a pasted textbook is refused rather than sent to the model", () => {
  assert.equal(status(checkText("a".repeat(2_000_000), MAX_NOTES_CHARS, "notes")), 413);
});

test("empty, blank, missing and wrong-typed text are all rejected as bad requests", () => {
  for (const value of ["", "   \n\t ", undefined, null, 12345, {}, []]) {
    assert.equal(
      status(checkText(value, MAX_NOTES_CHARS, "notes")),
      400,
      `expected 400 for ${JSON.stringify(value)}`
    );
  }
});

test("a missing field is named; an oversized one states both sizes", async () => {
  const missing = await checkText(undefined, MAX_NOTES_CHARS, "notes")!.json();
  assert.match(missing.error, /notes/i);

  // Knowing it's 1.2M against a 400k limit is what tells someone to split the
  // upload; the field name adds nothing when the route takes one.
  const oversized = await checkText("a".repeat(MAX_NOTES_CHARS + 1), MAX_NOTES_CHARS, "notes")!.json();
  assert.match(oversized.error, /\d/);
});

const card = { question: "q".repeat(80), answer: "a".repeat(120) };

test("an absent card list is fine — the field is optional", () => {
  assert.equal(status(checkCards(undefined, 200, MAX_PACK_TEXT_CHARS, "flashcards")), null);
  assert.equal(status(checkCards(null, 200, MAX_PACK_TEXT_CHARS, "flashcards")), null);
});

test("a normal pack passes", () => {
  assert.equal(status(checkCards(Array(24).fill(card), 200, MAX_PACK_TEXT_CHARS, "flashcards")), null);
});

test("too many cards is refused", () => {
  assert.equal(status(checkCards(Array(201).fill(card), 200, MAX_PACK_TEXT_CHARS, "flashcards")), 413);
});

test("a small number of enormous cards is refused too", () => {
  // The count check alone would wave this through: one card, half a million
  // characters, straight into the prompt.
  const huge = [{ question: "x".repeat(500_000), answer: "y" }];
  assert.equal(status(checkCards(huge, 200, MAX_PACK_TEXT_CHARS, "flashcards")), 413);
});

test("something that isn't an array is a bad request", () => {
  assert.equal(status(checkCards("nope", 200, MAX_PACK_TEXT_CHARS, "flashcards")), 400);
  assert.equal(status(checkCards({ length: 3 }, 200, MAX_PACK_TEXT_CHARS, "flashcards")), 400);
});
