/**
 * A replay that lands takes its own entry out of the box, and only its own.
 *
 * The box is one per account per browser, so a second tab can put a newer
 * rating of the same card in it while this tab's flush has the older one out.
 * That newer entry is the only copy of the student's last press until its own
 * write answers; the older replay landing must not be what removes it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Result } from "./fake-write-client";
import type { CardRating } from "../lib/card-progress";
import { flushOutbox } from "../lib/outbox-flush";
import { pending, queueRating, readOutbox } from "../lib/rating-outbox";

const FOUND: Result = { data: [{ user_id: "x" }] };
const HARD = { ease: "hard", reviewCount: 0, nextReview: "2026-10-11" } as const;
const EASY = { ease: "easy", reviewCount: 3, nextReview: "2026-10-17" } as const;
const tick = () => new Promise((resolve) => setImmediate(resolve));
let n = 0;
const rating = (): CardRating => ({ userId: `fk-user-${++n}`, packId: 7, cardIndex: 2, ease: "medium", reviewCount: 2, nextReview: "2026-10-12" });

/** Every write waits for the test to answer it; filters are recorded. */
function heldClient() {
  const waiting: { ease: unknown; filters: Record<string, unknown>; answer: (r: Result) => void }[] = [];
  const write = (fields: Record<string, unknown>) => {
    let answer: (r: Result) => void = () => {};
    const settled = new Promise<{ data: unknown; error: unknown }>((resolve) => {
      answer = (r) => resolve({ data: r.data ?? null, error: r.error ?? null });
    });
    const filters: Record<string, unknown> = {};
    waiting.push({ ease: fields.ease, filters, answer });
    const chain = { eq: (c: string, v: unknown) => { filters[c] = v; return chain; }, select: () => settled, then: settled.then.bind(settled) };
    return chain;
  };
  return { client: { from: () => ({ update: write, insert: write }) } as unknown as SupabaseClient, waiting };
}

test("a replay that lands does not take a newer rating of the same card out of the box", { timeout: 15_000 }, async () => {
  const r = rating();
  queueRating({ ...r, ...HARD }, 5);
  const live = heldClient();
  const flush = flushOutbox(live.client, r.userId);
  await tick();
  assert.equal(live.waiting[0]?.ease, "hard", "the replay of the kept Hard is out");
  // Another tab rates the card again; its entry is in the shared box.
  queueRating({ ...r, ...EASY }, 9);
  live.waiting[0].answer(FOUND);
  await tick();
  await tick();
  const sentOn = live.waiting.some((w) => w.ease === "easy");
  assert.ok(
    sentOn || readOutbox(r.userId).ratings["7/2"]?.ease === "easy",
    "the older replay landed and the newer rating is neither in the box nor on its way",
  );
  for (const w of live.waiting.slice(1)) w.answer(FOUND);
  await flush;
  if (!sentOn) assert.deepEqual(pending(r.userId), { ratings: 1, days: 0 });
});

test("every write a replay makes is scoped to the account whose box it is", { timeout: 15_000 }, async () => {
  const r = rating();
  queueRating({ ...r, ...HARD }, 5);
  const live = heldClient();
  const flush = flushOutbox(live.client, r.userId);
  await tick();
  live.waiting[0].answer(FOUND);
  await flush;
  assert.deepEqual(live.waiting[0].filters, { user_id: r.userId, pack_id: 7, card_index: 2 });
});
