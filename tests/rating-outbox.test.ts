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
import { pending, queueRating, queueStudyDay, readOutbox } from "../lib/rating-outbox";
import { SupabaseDeadlineError } from "../lib/supabase-deadline";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { scopedKey } from "../lib/user-scope";

/** What postgrest-js makes of a fetch that rejected with a TypeError. */
const DROPPED: Result = { error: { code: "", message: "TypeError: Failed to fetch" } };
const REFUSED: Result = { error: { code: "42501", message: "new row violates row-level security policy" } };
const EXPIRED: Result = { error: { code: "PGRST301", message: "JWT expired" } };
const FOUND: Result = { data: [{ user_id: "x" }] };
/**
 * What postgrest-js makes of the app's own 30 s budget running out: the name,
 * a colon, the message. Built from the real error so a rewording there is seen
 * here. tests/card-progress-retry.test.ts sends one through the real client.
 */
const stalled = (where: string, ms = 30_000): Result => {
  const e = new SupabaseDeadlineError(ms, where);
  return { error: { code: "", message: `${e.name}: ${e.message}` } };
};
const STALLED = stalled("/rest/v1/card_progress");
/** A caller's own cancel: the same name, and nothing that went wrong. */
const CANCELLED: Result = { error: { code: "", message: "AbortError: This operation was aborted" } };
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
  // On mount too, not only on the event: a student who reopens the app already
  // online never gets an `online` event, and the box would wait for the next tunnel.
  assert.match(HOOK, /const flush = \(\) => void flushOutbox\(client, userId\);\s*window\.addEventListener\("online", flush\);\s*flush\(\);\s*return \(\) => \{/);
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
  assert.match(REVIEW, /const sentSince = !raised\.writeRefused && keptRatings === 0;/);
  assert.match(REVIEW, /t\("ratingOutbox\.savedNow"\)/);
  assert.match(PACK, /const \{ error, created, queued \} = await saveCardRating\(/);
  assert.match(PACK, /if \(queued\) ratingQueued\.current = true;\s*else ratingRefused\.current = true;/);
  assert.match(PACK, /if \(!userId \|\| kept\(userId\)\.ratings > 0 \|\| !ratingQueued\.current \|\| ratingRefused\.current\) return;/);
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
  // The Easy is in the box from before its request left (tests/write-ahead.test.ts),
  // so the flush may send it a second time. What it must never send is the Hard.
  assert.deepEqual(replay.calls.map((c) => c.payload.ease), ["easy"], "the flush wrote the old Hard while the Easy was in flight");
  live.waiting[0].answer(FOUND);
  await easy;
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 });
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

// ---------------------------------------------------------------------------
// The stalled connection. lib/supabase-deadline.ts cuts a write off at 30 s and
// names the error "AbortError", so `worthRetrying` leaves it alone. Read as a
// verdict, that one error threw away the rating on the way in and emptied the
// whole box on the way out: three ratings and a day gone in four requests.
// ---------------------------------------------------------------------------

test("a rating whose write ran out its deadline is kept, and not tried a second time", async () => {
  const r = rating();
  const { client, calls } = fakeWriteClient([STALLED, FOUND]);
  const result = await saveCardRating(client, r, { sleep: noWait });
  assert.equal(result.error?.message, STALLED.error?.message, "the screen still hears that it failed");
  assert.equal(calls.length, 1, "the live retry schedule changed: a spent deadline is not sent again at once");
  assert.equal(result.queued, true, "a stalled write was read as a refusal");
  assert.deepEqual(pending(r.userId), { ratings: 1, days: 0 });
});

test("a caller's own cancel is not kept", async () => {
  const r = rating();
  const { client } = fakeWriteClient([CANCELLED]);
  const result = await saveCardRating(client, r, { sleep: noWait });
  assert.equal(result.queued, false);
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 });
});

test("a flush answered by the deadline drops nothing and stops after one request", async () => {
  const r = rating();
  queueRating(r, 1);
  queueRating({ ...r, cardIndex: 9 }, 2);
  queueRating({ ...r, cardIndex: 10 }, 3);
  queueStudyDay(r.userId, "2026-10-04");
  const { client, calls } = fakeWriteClient([STALLED, STALLED, STALLED, STALLED, STALLED, STALLED]);
  const result = await flushOutbox(client, r.userId);
  assert.deepEqual(result, { ratingsLeft: 3, daysLeft: 1, daysRecorded: [] });
  assert.deepEqual(pending(r.userId), { ratings: 3, days: 1 }, "a stalled connection emptied the box");
  assert.equal(calls.length, 1, "the rest were sent down a connection that had just stalled for 30 s");

  // And the connection back: everything that was kept lands.
  const back = fakeWriteClient([FOUND, FOUND, FOUND, { data: [] }, { data: null }]);
  assert.deepEqual(await flushOutbox(back.client, r.userId), { ratingsLeft: 0, daysLeft: 0, daysRecorded: ["2026-10-04"] });
});

test("a study day whose check or write ran out its deadline is kept", async () => {
  const onRead = `user-${++n}`;
  queueStudyDay(onRead, "2026-10-03");
  queueStudyDay(onRead, "2026-10-04");
  const reading = fakeWriteClient([stalled("/rest/v1/study_sessions", 15_000)]);
  assert.deepEqual(await flushOutbox(reading.client, onRead), { ratingsLeft: 0, daysLeft: 2, daysRecorded: [] });
  assert.equal(reading.calls.length, 1);

  const onWrite = `user-${++n}`;
  queueStudyDay(onWrite, "2026-10-04");
  const writing = fakeWriteClient([{ data: [] }, stalled("/rest/v1/study_sessions")]);
  assert.deepEqual(await flushOutbox(writing.client, onWrite), { ratingsLeft: 0, daysLeft: 1, daysRecorded: [] });
  assert.deepEqual(writing.calls.map((c) => c.op), ["select", "insert"]);
});

test("a replay the database answers is still dropped, whatever the answer", async () => {
  for (const code of ["42501", "PGRST301", "23505", "23514"]) {
    const r = rating();
    queueRating(r, 1);
    queueRating({ ...r, cardIndex: 9 }, 2);
    queueStudyDay(r.userId, "2026-10-04");
    const refusal: Result = { error: { code, message: "no" } };
    // Both ratings refused, then the day's read refused (a duplicate there is
    // not an answer a read gives, so the day gets a plain refusal).
    const { client, calls } = fakeWriteClient([refusal, refusal, REFUSED]);
    const result = await flushOutbox(client, r.userId);
    assert.deepEqual(result, { ratingsLeft: 0, daysLeft: 0, daysRecorded: [] }, code);
    assert.equal(calls.length, 3, `${code}: a verdict stopped the pass`);
  }
});

test("a cancelled replay is not held forever either", async () => {
  const r = rating();
  queueRating(r, 1);
  const { client } = fakeWriteClient([CANCELLED]);
  assert.equal((await flushOutbox(client, r.userId)).ratingsLeft, 0);
});

// ---------------------------------------------------------------------------
// The flush's own rules, each pinned by a test that fails without it.
// ---------------------------------------------------------------------------

test("oldest first, whatever order the box holds them in", async () => {
  // Queued newest first, which is the order a box is left in when an older
  // rating gives up after a newer one of another card.
  const r = rating();
  queueRating({ ...r, cardIndex: 5, ease: "hard" }, 300);
  queueRating({ ...r, cardIndex: 8, ease: "easy" }, 200);
  queueRating(r, 100);
  const { client, calls } = fakeWriteClient([FOUND, FOUND, FOUND]);
  await flushOutbox(client, r.userId);
  assert.deepEqual(calls.map((c) => c.payload.ease), ["medium", "easy", "hard"]);
});

test("a browser that says it is offline is not asked to try", async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: { onLine: false }, configurable: true });
  const r = rating();
  queueRating(r, 1);
  queueStudyDay(r.userId, "2026-10-04");
  try {
    const { client, calls } = fakeWriteClient([FOUND, { data: [] }, { data: null }]);
    const result = await flushOutbox(client, r.userId);
    assert.equal(calls.length, 0, "a request was sent from a browser that knew it was offline");
    assert.deepEqual(result, { ratingsLeft: 1, daysLeft: 1, daysRecorded: [] });

    Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
    const online = fakeWriteClient([FOUND, { data: [] }, { data: null }]);
    assert.deepEqual(await flushOutbox(online.client, r.userId), { ratingsLeft: 0, daysLeft: 0, daysRecorded: ["2026-10-04"] });
  } finally {
    if (before) Object.defineProperty(globalThis, "navigator", before);
    else delete (globalThis as { navigator?: unknown }).navigator;
  }
});

test("a day the connection dropped stops the pass, and every day is kept", async () => {
  const userId = `user-${++n}`;
  queueStudyDay(userId, "2026-10-04");
  queueStudyDay(userId, "2026-10-03");
  const { client, calls } = fakeWriteClient([DROPPED, { data: [] }, { data: null }]);
  const result = await flushOutbox(client, userId);
  assert.deepEqual(result, { ratingsLeft: 0, daysLeft: 2, daysRecorded: [] });
  assert.equal(calls.length, 1, "the second day was tried over a connection that had just failed");
  assert.deepEqual([...readOutbox(userId).days].sort(), ["2026-10-03", "2026-10-04"]);
});

test("a card rated again while the flush is out is not replayed from the flush's old copy", async () => {
  const r = rating();
  queueRating(r, 100);
  queueRating({ ...r, cardIndex: 9, ease: "hard" }, 200);
  const live = heldClient();
  const flushing = flushOutbox(live.client, r.userId);
  await tick();
  assert.equal(live.waiting.length, 1, "the first card is out");
  // Card 9 is rated Easy and that fails too: the box now holds the Easy.
  queueRating({ ...r, cardIndex: 9, ease: "easy" }, 300);
  live.waiting[0].answer(FOUND);
  await tick();
  await tick();
  // Answer whatever else went out, so a wrong flush fails below instead of hanging.
  for (const w of live.waiting.slice(1)) w.answer(FOUND);
  await flushing;
  assert.deepEqual(live.waiting.map((w) => w.ease), ["medium"], "the flush wrote the Hard it had read before the Easy was given");
  assert.equal(readOutbox(r.userId).ratings["7/9"]?.ease, "easy", "the newer rating is still the one waiting");
});

test("a flush asked for during a flush goes round again for what was queued since", async () => {
  const r = rating();
  queueRating(r, 100);
  const live = heldClient();
  const first = flushOutbox(live.client, r.userId);
  await tick();
  assert.equal(live.waiting.length, 1);
  // The last card of the session fails into the box, and the way out asks for a flush.
  queueRating({ ...r, cardIndex: 9, ease: "hard" }, 200);
  const second = flushOutbox(live.client, r.userId);
  assert.equal(second, first, "one flush per account");
  live.waiting[0].answer(FOUND);
  await tick();
  await tick();
  assert.deepEqual(live.waiting.map((w) => w.ease), ["medium", "hard"], "what was queued during the flush was left for the next event");
  live.waiting[1].answer(FOUND);
  assert.deepEqual(await second, { ratingsLeft: 0, daysLeft: 0, daysRecorded: [] });
});
