/**
 * saveCardRating — the one place a card rating is stored.
 *
 * Both rating screens used to choose INSERT or UPDATE from what the page had
 * loaded. These tests are about what happens when that guess is wrong, because
 * that is not a rare case here: the daily review draws cards from every pack,
 * so the same card can be open in a pack page and in the review at once, and
 * whichever writes second is working from a snapshot taken before the other.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { saveCardRating } from "../lib/card-progress";
import { fakeWriteClient } from "./fake-write-client";

const RATING = {
  userId: "user-1",
  packId: 42,
  cardIndex: 3,
  ease: "easy" as const,
  reviewCount: 1,
  nextReview: "2026-08-01",
};

const FIELDS = { ease: "easy", review_count: 1, next_review: "2026-08-01" };

test("rating a card that has been rated before updates its row", async () => {
  const { client, calls } = fakeWriteClient([{ data: [{ id: 9 }] }]);
  const { error, created } = await saveCardRating(client, RATING);

  assert.equal(error, null);
  assert.equal(created, false);
  assert.deepEqual(calls.map((c) => c.op), ["update"], "nothing to insert");
  assert.equal(calls[0].table, "card_progress");
  assert.deepEqual(calls[0].payload, FIELDS);
});

test("all three columns identify the card, or another card gets the rating", async () => {
  // user_id alone would rate every card the student owns; dropping card_index
  // would rate the whole pack. Neither reports an error — they just quietly
  // rewrite rows nobody touched.
  const { client, calls } = fakeWriteClient([{ data: [{ id: 9 }] }]);
  await saveCardRating(client, RATING);

  assert.deepEqual(calls[0].filters, [
    ["user_id", "user-1"],
    ["pack_id", 42],
    ["card_index", 3],
  ]);
});

test("a first rating creates the row instead of being dropped", async () => {
  // The bug in the old code, when the page thought it had a progress row and
  // didn't: PostgREST answers an UPDATE that matched nothing with success, so
  // the rating vanished, nothing was reported, and the card came back new the
  // next day — and every day after, because nothing ever created the row.
  const { client, calls } = fakeWriteClient([{ data: [] }, {}]);
  const { error, created } = await saveCardRating(client, RATING);

  assert.equal(error, null);
  assert.equal(created, true);
  assert.deepEqual(calls.map((c) => c.op), ["update", "insert"]);
  assert.deepEqual(calls[1].payload, {
    user_id: "user-1",
    pack_id: 42,
    card_index: 3,
    ...FIELDS,
  });
});

test("rating the same card in two tabs is not a failure", async () => {
  // The other direction of the same guess: the review queue said the card was
  // new, the pack page had already created the row, and the INSERT hit the
  // unique violation — so the student was told their progress wasn't saved for
  // a card they had just rated. The row exists either way; apply the rating.
  const { client, calls } = fakeWriteClient([
    { data: [] },
    { error: { code: "23505", message: "duplicate key value violates unique constraint" } },
    { data: [{ id: 9 }] },
  ]);
  const { error } = await saveCardRating(client, RATING);

  assert.equal(error, null);
  assert.deepEqual(calls.map((c) => c.op), ["update", "insert", "update"]);
  assert.deepEqual(calls[2].payload, FIELDS);
  assert.deepEqual(calls[2].filters, [
    ["user_id", "user-1"],
    ["pack_id", 42],
    ["card_index", 3],
  ]);
});

test("a rating that really failed is reported", async () => {
  // Both screens keep going after a failed write — interrupting a study
  // session over one would be worse — but they show a line saying the
  // schedule didn't save, and that line depends on this error surviving.
  const { client, calls } = fakeWriteClient([
    { error: { code: "42501", message: "permission denied" } },
  ]);
  const { error } = await saveCardRating(client, RATING);

  assert.equal(error?.code, "42501");
  assert.deepEqual(calls.map((c) => c.op), ["update"], "a failed update is not retried as an insert");
});
