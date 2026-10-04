/**
 * The review done on a train.
 *
 * `saveCardRating` tried a rating three times inside 3.3 seconds and then let
 * it go, and `logStudySession` forgot a failed day until the next card asked
 * again — so a review rated through a tunnel sent nothing, ever: 0 writes to
 * `card_progress` and 0 to `study_sessions` after the connection came back,
 * the cards dealt again next load and the streak broken next morning.
 *
 * Now both keep what the connection lost in lib/rating-outbox.ts, and
 * lib/outbox-flush.ts sends it on `online`, on mount and on the way out. These
 * pin the box's rules (newest wins per card, refusals are not kept, a day keeps
 * its own date) and the flush's (idempotent, single-flight, stops at the first
 * dropped request), plus the wiring on the three screens.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeWriteClient, type Result } from "./fake-write-client";
import { saveCardRating, type CardRating } from "../lib/card-progress";
import { logStudySession } from "../lib/streak";
import { flushOutbox } from "../lib/outbox-flush";
import { pending, queueRating, readOutbox } from "../lib/rating-outbox";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { scopedKey } from "../lib/user-scope";

/** What postgrest-js makes of a fetch that rejected with a TypeError. */
const DROPPED: Result = { error: { code: "", message: "TypeError: Failed to fetch" } };
const REFUSED: Result = { error: { code: "42501", message: "new row violates row-level security policy" } };
const EXPIRED: Result = { error: { code: "PGRST301", message: "JWT expired" } };
const FOUND: Result = { data: [{ user_id: "x" }] };
const noWait = () => Promise.resolve();

let n = 0;
/** A fresh account per test, so no test reads another's box. */
const rating = (over: Partial<CardRating> = {}): CardRating => ({
  userId: `user-${++n}`, packId: 7, cardIndex: 2, ease: "medium", reviewCount: 2, nextReview: "2026-10-09", ...over,
});

test("a rating the connection lost is kept, with what it said", async () => {
  const r = rating();
  const { client } = fakeWriteClient([DROPPED, DROPPED, DROPPED]);
  const result = await saveCardRating(client, r, { sleep: noWait });
  assert.equal(result.error?.message, DROPPED.error?.message, "the screen still hears that it failed");
  assert.equal(result.queued, true);
  const held = readOutbox(r.userId).ratings["7/2"];
  assert.ok(held, "nothing kept to send again");
  assert.deepEqual({ ...held, ratedAt: 0 }, { packId: 7, cardIndex: 2, ease: "medium", reviewCount: 2, nextReview: "2026-10-09", ratedAt: 0 });
  assert.equal(typeof held.ratedAt, "number");
});

test("a refusal is not kept: asking again later gets the same answer", async () => {
  for (const answer of [REFUSED, EXPIRED]) {
    const r = rating();
    const { client } = fakeWriteClient([answer]);
    const result = await saveCardRating(client, r, { sleep: noWait });
    assert.equal(result.queued, false, answer.error?.code);
    assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 }, answer.error?.code);
  }
});

test("a success reports exactly what it always did", async () => {
  const r = rating();
  const { client } = fakeWriteClient([FOUND]);
  assert.deepEqual(await saveCardRating(client, r), { error: null, created: false });
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 });
});

test("newest wins per card, whichever order they were queued in", () => {
  const r = rating();
  queueRating({ ...r, ease: "hard" }, 100);
  queueRating({ ...r, ease: "easy" }, 200);
  assert.equal(readOutbox(r.userId).ratings["7/2"].ease, "easy");
  queueRating({ ...r, ease: "hard" }, 150);
  assert.equal(readOutbox(r.userId).ratings["7/2"].ease, "easy", "an older rating overwrote a newer one");
  queueRating({ ...r, cardIndex: 3 }, 120);
  assert.equal(pending(r.userId).ratings, 2, "one entry per card, not one per account");
});

test("a rating given online takes the card back from the queue", async () => {
  // Offline Hard queued, then the same card rated Easy once back online: a
  // flush after that must not write the Hard over the Easy.
  const r = rating();
  queueRating({ ...r, ease: "hard" }, Date.now() - 60_000);
  const { client } = fakeWriteClient([FOUND]);
  await saveCardRating(client, { ...r, ease: "easy" });
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 });
  const replay = fakeWriteClient([]);
  await flushOutbox(replay.client, r.userId);
  assert.equal(replay.calls.length, 0, "the flush replayed a rating the student had since replaced");
});

test("a study day that failed is kept under its own date and replayed with it", async () => {
  const userId = `user-${++n}`;
  const failing = fakeWriteClient([DROPPED]);
  assert.equal(await logStudySession(failing.client, userId, "2026-10-03"), false);
  assert.deepEqual(readOutbox(userId).days, ["2026-10-03"]);

  // Replayed later — after midnight, say — with the day it was queued under.
  const { client, calls } = fakeWriteClient([{ data: [] }, { data: null }]);
  const result = await flushOutbox(client, userId);
  const insert = calls.find((c) => c.op === "insert");
  assert.ok(insert, "the day was never written");
  assert.deepEqual(insert.payload, { user_id: userId, studied_at: "2026-10-03" });
  assert.deepEqual(result, { ratingsLeft: 0, daysLeft: 0, daysRecorded: ["2026-10-03"] });
});

test("a day that did land leaves nothing behind", async () => {
  const userId = `user-${++n}`;
  const { client } = fakeWriteClient([{ data: [{ id: 1 }] }]);
  assert.equal(await logStudySession(client, userId, "2026-10-02"), true);
  assert.deepEqual(pending(userId), { ratings: 0, days: 0 });
});

test("a flush sends each rating once and is idempotent", async () => {
  const r = rating();
  queueRating(r, 1);
  queueRating({ ...r, cardIndex: 5, ease: "hard" }, 2);
  const first = fakeWriteClient([FOUND, FOUND]);
  const result = await flushOutbox(first.client, r.userId);
  assert.deepEqual(first.calls.map((c) => [c.op, c.payload.ease]), [["update", "medium"], ["update", "hard"]],
    "oldest first, as the values that were rated");
  assert.deepEqual(result, { ratingsLeft: 0, daysLeft: 0, daysRecorded: [] });
  const again = fakeWriteClient([]);
  await flushOutbox(again.client, r.userId);
  assert.equal(again.calls.length, 0, "a second flush sent what the first had already landed");
});

test("one flush at a time: the online event and a mount in the same second send once", async () => {
  const r = rating();
  queueRating(r, 1);
  const { client, calls } = fakeWriteClient([FOUND, FOUND, FOUND]);
  const [a, b] = await Promise.all([flushOutbox(client, r.userId), flushOutbox(client, r.userId)]);
  assert.deepEqual(a, b);
  assert.equal(calls.filter((c) => c.op === "update").length, 1, "two flushes sent the same rating twice");
});

test("a flush stops at a dropped request and keeps everything for next time", async () => {
  const r = rating();
  queueRating(r, 1);
  queueRating({ ...r, cardIndex: 9 }, 2);
  const { client, calls } = fakeWriteClient([DROPPED, DROPPED, DROPPED]);
  const result = await flushOutbox(client, r.userId);
  assert.equal(calls.length, 3, "the second card was tried over a connection that had just failed");
  assert.equal(result.ratingsLeft, 2);
  assert.equal(pending(r.userId).ratings, 2, "a failed replay lost or doubled its entry");
});

test("a replay the database refuses is dropped, not retried forever", async () => {
  const r = rating();
  queueRating(r, 1);
  const { client } = fakeWriteClient([REFUSED]);
  const result = await flushOutbox(client, r.userId);
  assert.equal(result.ratingsLeft, 0);
});

test("the box outlives the tab: it is in localStorage, per account", () => {
  const store = new Map<string, string>();
  const g = globalThis as { window?: unknown };
  const before = g.window;
  g.window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };
  try {
    const r = rating();
    queueRating(r, 5);
    const raw = store.get(scopedKey("stydra-outbox", r.userId) ?? "");
    assert.ok(raw, "nothing written to storage");
    assert.equal(JSON.parse(raw).ratings["7/2"].ratedAt, 5);
  } finally {
    g.window = before;
  }
});

test("storage that throws is survived: the queue works for the life of the tab", async () => {
  const g = globalThis as { window?: unknown };
  const before = g.window;
  const boom = () => { throw new Error("SecurityError"); };
  g.window = { localStorage: { getItem: boom, setItem: boom, removeItem: boom } };
  try {
    const r = rating();
    const { client } = fakeWriteClient([DROPPED, DROPPED, DROPPED]);
    const result = await saveCardRating(client, r, { sleep: noWait });
    assert.equal(result.queued, true);
    assert.equal(pending(r.userId).ratings, 1);
    const replay = fakeWriteClient([FOUND]);
    assert.equal((await flushOutbox(replay.client, r.userId)).ratingsLeft, 0);
  } finally {
    g.window = before;
  }
});

const REVIEW = withoutComments(src("components/ReviewSession.tsx"));
const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
const DASH = withoutComments(src("app/dashboard/page.tsx"));
const HOOK = withoutComments(src("lib/use-outbox-flush.ts"));

test("the flush runs on mount and on online, on the three screens", () => {
  assert.match(HOOK, /window\.addEventListener\("online", flush\)/);
  assert.match(HOOK, /window\.removeEventListener\("online", flush\)/);
  assert.match(REVIEW, /useOutboxFlush\(\s*supabase,\s*userId,/);
  assert.match(PACK, /useOutboxFlush\(supabase, userId,/);
  assert.match(DASH, /useOutboxFlush\(supabase, userId === "mock" \? null : userId\)/);
});

test("the review sends the outbox on its way out, inside the capped wait", () => {
  const leave = REVIEW.slice(REVIEW.indexOf("const leave = useCallback"), REVIEW.indexOf("const go = by"));
  assert.match(leave, /trackSave\(saves\.current, flushOutbox\(\)\);/);
  const back = REVIEW.slice(REVIEW.indexOf("const onBack = useCallback"), REVIEW.indexOf("useBackGuardPop(backGuard"));
  assert.match(back, /trackSave\(saves\.current, flushOutbox\(\)\);\s*void settleWithin/);
});

test("both screens tell a kept rating from a refused one, and only a kept one becomes 'saved now'", () => {
  assert.match(REVIEW, /if \(error\) \(queued \? failed : refused\)\(\);/);
  assert.match(REVIEW, /const sentSince = !raised\.writeRefused && outboxLeft\.ratings === 0;/);
  assert.match(REVIEW, /t\("ratingOutbox\.savedNow"\)/);
  assert.match(PACK, /const \{ error, created, queued \} = await saveCardRating\(/);
  assert.match(PACK, /if \(queued\) ratingQueued\.current = true;\s*else ratingRefused\.current = true;/);
  assert.match(PACK, /if \(result\.ratingsLeft > 0 \|\| !ratingQueued\.current \|\| ratingRefused\.current\) return;/);
  assert.match(PACK, /t\("ratingOutbox\.savedNow"\)/);
});

/**
 * A client whose every write waits for the test to answer it, so two ratings
 * of one card can be interleaved the way a phone interleaves them.
 */
function heldClient() {
  const waiting: { ease: unknown; answer: (r: Result) => void }[] = [];
  const write = (fields: Record<string, unknown>) => {
    let answer: (r: Result) => void = () => {};
    const settled = new Promise<{ data: unknown; error: unknown }>((resolve) => {
      answer = (r) => resolve({ data: r.data ?? null, error: r.error ?? null });
    });
    waiting.push({ ease: fields.ease, answer });
    const chain = { eq: () => chain, select: () => settled, then: settled.then.bind(settled) };
    return chain;
  };
  const client = { from: () => ({ update: write, insert: write }) } as unknown as Parameters<typeof saveCardRating>[0];
  return { client, waiting };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("a rating still out owns its card: a flush meanwhile doesn't replay the older one", async () => {
  const r = rating();
  queueRating({ ...r, ease: "hard" }, Date.now() - 60_000);
  const live = heldClient();
  const easy = saveCardRating(live.client, { ...r, ease: "easy" }, { sleep: noWait });
  await tick();
  const replay = fakeWriteClient([FOUND]);
  await flushOutbox(replay.client, r.userId);
  assert.equal(replay.calls.length, 0, "the flush wrote the old Hard while the Easy was in flight");
  live.waiting[0].answer(FOUND);
  await easy;
});

test("an older rating that gives up after a newer one landed is not kept", async () => {
  // Hard goes out and keeps failing; Easy is given during Hard's third try
  // and lands; then that third try fails too. Kept, Hard would be replayed
  // over the Easy the database already has.
  const r = rating();
  const live = heldClient();
  const hard = saveCardRating(live.client, { ...r, ease: "hard" }, { sleep: noWait });
  await tick();
  live.waiting[0].answer(DROPPED);
  await tick();
  live.waiting[1].answer(DROPPED);
  await tick();
  assert.equal(live.waiting.length, 3, "Hard's third try is out");
  const easy = saveCardRating(live.client, { ...r, ease: "easy" }, { sleep: noWait });
  await tick();
  live.waiting[3].answer(FOUND);
  assert.equal((await easy).error, null);
  live.waiting[2].answer(DROPPED);
  assert.ok((await hard).error, "Hard did fail");
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 }, "the older rating was kept over the newer one that landed");
});
