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
import { apiRoutes } from "./source-scan";
import { withoutComments } from "./strip-comments";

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

/**
 * `checkText` is not only a size cap — it is the one place a route learns that a
 * field is a string at all. It returns 400 for anything that isn't one, so past
 * that line the value is proven, and treating it as unproven costs something.
 *
 * `/api/quiz` was interpolating `JSON.stringify(flashcards, null, 2)` into its
 * prompt on a field `checkText` had already refused a non-string for. The deck
 * reached the model as a single quoted line with every newline spelled `\n` and
 * every quotation mark inside a card spelled `\"`, instead of as the block of
 * cards the client had joined. The `null, 2` is the tell: an indent argument
 * does nothing to a string, and was written for the array the field looks like
 * and isn't. Every quiz in the app is built from that one prompt, so every quiz
 * paid for the escaping in tokens and asked the model to read through it.
 *
 * The class is wider than the escape sequences — it is a route holding a proof
 * and then not using it — but this is the shape it takes in a prompt, and a
 * prompt is where it costs money.
 */
test("a field a route has proved is a string is not encoded as if it weren't", () => {
  let proven = 0;
  const routes = new Set<string>();

  for (const [path, code] of apiRoutes()) {
    const src = withoutComments(code);
    for (const call of src.matchAll(/\bcheckText\(\s*(\w+)\s*,/g)) {
      const field = call[1];
      proven++;
      routes.add(path);
      // `JSON.stringify({ … })` on a request body is the normal thing and does
      // not match: this is the field on its own, which is the double encoding.
      assert.doesNotMatch(
        src,
        new RegExp(`JSON\\.stringify\\(\\s*${field}\\b`),
        `${path} encodes "${field}" as JSON after checkText proved it is already a string`,
      );
    }
  }

  assert.ok(proven >= 8, `only ${proven} proven string fields found, so this proves nothing`);
  assert.ok(routes.size >= 5, `only ${routes.size} routes checked`);
});
