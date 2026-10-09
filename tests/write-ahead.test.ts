/**
 * The rating that existed only in a promise.
 *
 * The outbox (lib/rating-outbox.ts) was written to after a write had failed:
 * a rating after its three tries (3.3 s offline) or its 30 s deadline, the
 * study day after its check answered. The review's way out waits 1.5 s and
 * then does a full navigation, and a reload waits for nothing. So on a train,
 * the last cards of a review and the day itself were still only in flight
 * when the page that held them went away: the finish said "locked in", and
 * afterwards nothing was stored, nothing was queued, the same cards were due
 * and tomorrow's streak was broken.
 *
 * Both are in the box before the request leaves now, and come out when the
 * database answers. These pin that, and what it must not cost: a healthy
 * write leaves nothing behind, a replay of an entry whose first write did
 * land changes nothing, an older rating never comes back over a newer one,
 * and no screen says "didn't save" about a write that is merely out.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeWriteClient, type Result } from "./fake-write-client";
import { saveCardRating, type CardRating } from "../lib/card-progress";
import { logStudySession } from "../lib/streak";
import { flushOutbox } from "../lib/outbox-flush";
import * as box from "../lib/rating-outbox";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const { pending, readOutbox, queueRating, queueStudyDay } = box;

const DROPPED: Result = { error: { code: "", message: "TypeError: Failed to fetch" } };
const REFUSED: Result = { error: { code: "42501", message: "new row violates row-level security policy" } };
const FOUND: Result = { data: [{ user_id: "x" }] };
const noWait = () => Promise.resolve();

let n = 0;
const rating = (over: Partial<CardRating> = {}): CardRating => ({
  userId: `wa-user-${++n}`, packId: 7, cardIndex: 2, ease: "medium", reviewCount: 2, nextReview: "2026-10-12", ...over,
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A client whose every request is still out: a stalled connection. */
function hangingClient(): SupabaseClient {
  const never = new Promise<never>(() => {});
  const chain: Record<string, unknown> = {};
  for (const k of ["eq", "or", "select", "limit"]) chain[k] = () => chain;
  chain.then = (res: unknown, rej: unknown) => never.then(res as never, rej as never);
  return { from: () => ({ update: () => chain, insert: () => chain, select: () => chain }) } as unknown as SupabaseClient;
}

/** A client whose every request fails at once: airplane mode. */
function offlineClient(): SupabaseClient {
  const chain: Record<string, unknown> = {};
  for (const k of ["eq", "or", "select", "limit"]) chain[k] = () => chain;
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: null, error: DROPPED.error }).then(res);
  return { from: () => ({ update: () => chain, insert: () => chain, select: () => chain }) } as unknown as SupabaseClient;
}

/**
 * A client whose every write waits for the test to answer it, so two writes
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
  const client = { from: () => ({ update: write, insert: write }) } as unknown as SupabaseClient;
  return { client, waiting };
}

/**
 * The two tables as a database keeps them: one row per card and one per day,
 * the second insert of either answered with a unique violation. Every
 * statement is recorded as it is issued and answered a turn later, so two
 * writers interleave.
 */
function tables() {
  const cards = new Map<string, Record<string, unknown>>();
  const days: { user_id: unknown; studied_at: unknown }[] = [];
  const sent: { op: string; table: string; body?: Record<string, unknown> }[] = [];
  const DUPLICATE = { code: "23505", message: "duplicate key value violates unique constraint" };
  const client = {
    from(table: string) {
      const statement = (op: "update" | "insert" | "select", body?: Record<string, unknown>) => {
        sent.push({ op, table, body });
        const filters: Record<string, unknown> = {};
        const run = () => {
          if (table === "card_progress") {
            const of = (r: Record<string, unknown>) => `${r.user_id}/${r.pack_id}/${r.card_index}`;
            if (op === "update") {
              const row = cards.get(of(filters));
              if (!row) return { data: [], error: null };
              Object.assign(row, body);
              return { data: [row], error: null };
            }
            if (cards.has(of(body!))) return { data: null, error: DUPLICATE };
            cards.set(of(body!), { ...body });
            return { data: null, error: null };
          }
          const has = (r: Record<string, unknown>) => days.some((d) => d.user_id === r.user_id && d.studied_at === r.studied_at);
          if (op === "select") return { data: days.filter((d) => d.user_id === filters.user_id && d.studied_at === filters.studied_at), error: null };
          if (has(body!)) return { data: null, error: DUPLICATE };
          days.push({ user_id: body!.user_id, studied_at: body!.studied_at });
          return { data: null, error: null };
        };
        const answered = () => tick().then(run);
        const chain = {
          eq(col: string, val: unknown) { filters[col] = val; return chain; },
          select: () => chain,
          then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => answered().then(res, rej),
        };
        return chain;
      };
      return {
        update: (fields: Record<string, unknown>) => statement("update", fields),
        insert: (row: Record<string, unknown>) => statement("insert", row),
        select: () => statement("select"),
      };
    },
  } as unknown as SupabaseClient;
  return { client, cards, days, sent };
}

// ---------------------------------------------------------------------------
// In the box before the request leaves. The auditor's A1, A2 and A3.
// ---------------------------------------------------------------------------

test("A1 a rating whose write is still out is already in the box (a reload or a leave loses nothing)", { timeout: 15_000 }, async () => {
  const r = rating();
  void saveCardRating(hangingClient(), r);
  await wait(50);
  // Everything a reload, a closed tab or the review's 1.5 s leave would keep
  // is what storage holds at this moment.
  assert.deepEqual(pending(r.userId), { ratings: 1, days: 0 }, "the rating exists only in a promise the page is about to destroy");
  assert.deepEqual({ ...readOutbox(r.userId).ratings["7/2"], ratedAt: 0 },
    { packId: 7, cardIndex: 2, ease: "medium", reviewCount: 2, nextReview: "2026-10-12", ratedAt: 0 });
});

test("A2 offline, 1.5 s after the last card (the review's whole exit wait), the rating is in the box", { timeout: 15_000 }, async () => {
  const r = rating();
  const save = saveCardRating(offlineClient(), r); // real waits: 800 ms, then 2500 ms
  await wait(1500); // EXIT_WAIT_MS, after which /review does a full navigation
  assert.deepEqual(pending(r.userId), { ratings: 1, days: 0 }, "the leave fired while the retries were still asleep; nothing was kept");
  const result = await save;
  assert.equal(result.queued, true, "and once the tries run out it is still the kept rating it was");
  assert.deepEqual(pending(r.userId), { ratings: 1, days: 0 });
});

test("A3 a study day whose check is still out is already in the box", { timeout: 15_000 }, async () => {
  const userId = `wa-user-${++n}`;
  void logStudySession(hangingClient(), userId, "2026-10-10");
  await wait(50);
  assert.deepEqual(pending(userId), { ratings: 0, days: 1 }, "the day exists only in a promise the page is about to destroy");
  assert.deepEqual(readOutbox(userId).days, ["2026-10-10"]);
});

// ---------------------------------------------------------------------------
// And out of it once the database has answered.
// ---------------------------------------------------------------------------

test("a write that lands leaves the box empty, and reports exactly what it always did", { timeout: 15_000 }, async () => {
  const r = rating();
  const live = heldClient();
  const save = saveCardRating(live.client, r, { sleep: noWait });
  await tick();
  assert.equal(pending(r.userId).ratings, 1, "in the box while it is out");
  live.waiting[0].answer(FOUND);
  assert.deepEqual(await save, { error: null, created: false });
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 }, "a rating the database has was left to be sent again");
});

test("a refusal leaves the box empty: the database answered, and asking again gets the same answer", { timeout: 15_000 }, async () => {
  const r = rating();
  const live = heldClient();
  const save = saveCardRating(live.client, r, { sleep: noWait });
  await tick();
  assert.equal(pending(r.userId).ratings, 1);
  live.waiting[0].answer(REFUSED);
  const result = await save;
  assert.equal(result.error?.code, "42501");
  assert.equal(result.queued, false);
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 }, "a refused rating was kept to be refused again");
});

test("a study day leaves the box when it is on record, and when the database refuses it", { timeout: 15_000 }, async () => {
  const landed = `wa-user-${++n}`;
  assert.equal(await logStudySession(fakeWriteClient([{ data: [] }, { data: null }]).client, landed, "2026-10-04"), true);
  assert.deepEqual(pending(landed), { ratings: 0, days: 0 }, "a day on record was left to be sent again");

  const refused = `wa-user-${++n}`;
  assert.equal(await logStudySession(fakeWriteClient([{ data: [] }, REFUSED]).client, refused, "2026-10-05"), false);
  assert.deepEqual(pending(refused), { ratings: 0, days: 0 }, "a refused day was kept to be refused again");

  const dropped = `wa-user-${++n}`;
  assert.equal(await logStudySession(fakeWriteClient([DROPPED]).client, dropped, "2026-10-06"), false);
  assert.deepEqual(readOutbox(dropped).days, ["2026-10-06"], "a day the connection lost was not kept");
});

// ---------------------------------------------------------------------------
// Replays change nothing. An entry is in the box while its first write is
// out, so a flush after a reload, or one in another tab, sends it a second
// time.
// ---------------------------------------------------------------------------

test("a flush of an entry whose first write did land writes the same row again and no second day", { timeout: 15_000 }, async () => {
  // The page was left with the write out; the write committed; the entry is
  // still in storage when the next screen flushes.
  const db = tables();
  const r = rating({ ease: "easy", reviewCount: 3, nextReview: "2026-10-17" });
  await saveCardRating(db.client, r, { sleep: noWait });
  await logStudySession(db.client, r.userId, "2026-10-01");
  const row = { ...db.cards.get(`${r.userId}/7/2`) };
  assert.deepEqual(row, { user_id: r.userId, pack_id: 7, card_index: 2, ease: "easy", review_count: 3, next_review: "2026-10-17" });
  queueRating(r, 5);
  queueStudyDay(r.userId, "2026-10-01");
  db.sent.length = 0;

  const result = await flushOutbox(db.client, r.userId);
  assert.deepEqual(result, { ratingsLeft: 0, daysLeft: 0, daysRecorded: ["2026-10-01"] });
  assert.deepEqual(db.sent.filter((s) => s.table === "card_progress"),
    [{ op: "update", table: "card_progress", body: { ease: "easy", review_count: 3, next_review: "2026-10-17" } }],
    "the replay is the same absolute write, and nothing else");
  assert.deepEqual(db.cards.get(`${r.userId}/7/2`), row, "the replay changed the row");
  assert.equal(db.cards.size, 1);
  assert.deepEqual(db.sent.filter((s) => s.table === "study_sessions").map((s) => s.op), ["select"], "the day was inserted a second time");
  assert.equal(db.days.length, 1);
});

test("a flush while the first write is still out ends on one row and one day, and an empty box", { timeout: 15_000 }, async () => {
  // Another tab, or this screen's own way out, flushing an in-flight entry:
  // both writers find no row and both insert.
  const db = tables();
  const r = rating({ ease: "easy", reviewCount: 3, nextReview: "2026-10-17" });
  const save = saveCardRating(db.client, r, { sleep: noWait });
  const day = logStudySession(db.client, r.userId, "2026-10-02");
  const flush = flushOutbox(db.client, r.userId);
  const [saved, recorded, flushed] = await Promise.all([save, day, flush]);
  assert.equal(saved.error, null);
  assert.equal(recorded, true);
  assert.equal(db.sent.filter((s) => s.table === "card_progress" && s.op === "insert").length, 2, "the flush did not overlap the write; this test proves nothing");
  assert.equal(db.cards.size, 1, "one card, two rows");
  assert.deepEqual(db.cards.get(`${r.userId}/7/2`), { user_id: r.userId, pack_id: 7, card_index: 2, ease: "easy", review_count: 3, next_review: "2026-10-17" });
  assert.equal(db.days.length, 1, "one day, two rows");
  assert.deepEqual({ ratings: flushed.ratingsLeft, days: flushed.daysLeft }, { ratings: 0, days: 0 });
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 });
});

// ---------------------------------------------------------------------------
// Newest wins, with the older one now in the box too.
// ---------------------------------------------------------------------------

test("an older rating still out cannot take the box back from a newer one", { timeout: 15_000 }, async () => {
  const r = rating();
  const live = heldClient();
  const hard = saveCardRating(live.client, { ...r, ease: "hard" }, { sleep: noWait });
  await tick();
  const easy = saveCardRating(live.client, { ...r, ease: "easy" }, { sleep: noWait });
  await tick();
  assert.equal(readOutbox(r.userId).ratings["7/2"].ease, "easy", "the newer rating is the one kept");
  // The older write lands first: the entry is the newer rating's, and stays.
  live.waiting[0].answer(FOUND);
  await hard;
  assert.equal(readOutbox(r.userId).ratings["7/2"]?.ease, "easy", "the older write landing threw the newer rating out of the box");
  live.waiting[1].answer(FOUND);
  await easy;
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 });
});

test("an older rating that is refused, or gives up, after a newer one started leaves the newer one's entry alone", { timeout: 15_000 }, async () => {
  for (const answer of [REFUSED, DROPPED]) {
    const r = rating();
    const live = heldClient();
    const hard = saveCardRating(live.client, { ...r, ease: "hard" }, { sleep: noWait });
    await tick();
    const easy = saveCardRating(live.client, { ...r, ease: "easy" }, { sleep: noWait });
    await tick();
    live.waiting[0].answer(answer);
    await hard;
    const held = readOutbox(r.userId).ratings["7/2"];
    assert.equal(held?.ease, "easy", `${answer.error?.code || "dropped"}: the older rating's failure decided the newer one's entry`);
    live.waiting[1].answer(FOUND);
    await easy;
    assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 });
  }
});

test("a rating given over one already kept is the newer of the two, whatever the clock says", { timeout: 15_000 }, async () => {
  // Kept an hour "from now" (a clock that has since been set back): the new
  // rating must still replace it, as the drop that used to start a rating did.
  const r = rating();
  queueRating({ ...r, ease: "hard" }, Date.now() + 3_600_000);
  const live = heldClient();
  const easy = saveCardRating(live.client, { ...r, ease: "easy" }, { sleep: noWait });
  await tick();
  assert.equal(readOutbox(r.userId).ratings["7/2"].ease, "easy", "the kept Hard outranked the Easy given after it");
  live.waiting[0].answer(FOUND);
  await easy;
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 });
});

test("a flush that takes over a rating between its tries does not let the rating be dropped unsent", { timeout: 15_000 }, async () => {
  // First try dropped; while the rating waits to try again a flush replays its
  // entry, and that is dropped too. The rating stands down for the replay. It
  // has not landed, so it must still be in the box, and the screen is told so.
  const r = rating();
  let wake: () => void = () => {};
  const asleep = new Promise<void>((resolve) => { wake = resolve; });
  const live = heldClient();
  const save = saveCardRating(live.client, r, { sleep: () => asleep });
  await tick();
  live.waiting[0].answer(DROPPED);
  await tick();
  const flushed = await flushOutbox(fakeWriteClient([DROPPED, DROPPED, DROPPED]).client, r.userId);
  assert.equal(flushed.ratingsLeft, 1);
  wake();
  const result = await save;
  assert.equal(pending(r.userId).ratings, 1, "the rating stood down for a replay that failed, and took its entry with it");
  assert.equal(result.queued, true, "kept, and the screen was told it had saved");
  assert.ok(result.error);
});

test("a rating that stood down for a replay that landed reports a save", { timeout: 15_000 }, async () => {
  const r = rating();
  let wake: () => void = () => {};
  const asleep = new Promise<void>((resolve) => { wake = resolve; });
  const live = heldClient();
  const save = saveCardRating(live.client, r, { sleep: () => asleep });
  await tick();
  live.waiting[0].answer(DROPPED);
  await tick();
  await flushOutbox(fakeWriteClient([FOUND]).client, r.userId);
  wake();
  assert.deepEqual(await save, { error: null, created: false });
  assert.deepEqual(pending(r.userId), { ratings: 0, days: 0 });
});

// ---------------------------------------------------------------------------
// No "didn't save" about a write that is merely out.
// ---------------------------------------------------------------------------

test("`kept` counts what a write of this tab is not out for, and says when that changes", { timeout: 15_000 }, async () => {
  const r = rating();
  const heard: number[] = [];
  const off = box.onOutboxChange((who) => { if (who === r.userId) heard.push(box.kept(r.userId).ratings); });
  const live = heldClient();
  const save = saveCardRating(live.client, r, { sleep: noWait });
  await tick();
  assert.deepEqual(pending(r.userId), { ratings: 1, days: 0 });
  assert.deepEqual(box.kept(r.userId), { ratings: 0, days: 0 }, "a write that is out was counted as one that failed");
  assert.ok(heard.length > 0 && heard.every((count) => count === 0), `a listener saw an unsaved rating during a write: ${heard}`);
  for (let i = 0; i < 3; i++) { live.waiting[i].answer(DROPPED); await tick(); }
  await save;
  assert.deepEqual(box.kept(r.userId), { ratings: 1, days: 0 }, "a rating the connection lost is not counted as kept");
  assert.equal(heard.at(-1), 1, "nothing said the rating had become a kept one");
  off();

  // One already kept, and another card's write out beside it: one unsaved.
  const live2 = heldClient();
  const other = saveCardRating(live2.client, { ...r, cardIndex: 3 }, { sleep: noWait });
  await tick();
  assert.equal(pending(r.userId).ratings, 2);
  assert.equal(box.kept(r.userId).ratings, 1);
  live2.waiting[0].answer(FOUND);
  await other;
  assert.equal(box.kept(r.userId).ratings, 1);
});

test("a healthy pass never shows a listener an unsaved rating", { timeout: 15_000 }, async () => {
  const db = tables();
  const userId = `wa-user-${++n}`;
  const seen: number[] = [];
  const off = box.onOutboxChange((who) => { if (who === userId) seen.push(box.kept(userId).ratings); });
  for (const cardIndex of [0, 1, 2]) {
    const result = await saveCardRating(db.client, rating({ userId, cardIndex }), { sleep: noWait });
    assert.equal(result.error, null);
  }
  off();
  assert.ok(seen.length >= 6, "the box was never written to: nothing was kept while the writes were out");
  assert.deepEqual([...new Set(seen)], [0], "an unsaved rating was counted while every write was landing");
  assert.equal(db.cards.size, 3);
});

const strip = (file: string) => withoutComments(src(file));
const REVIEW = strip("components/ReviewSession.tsx");
const PACK = strip("app/pack/[id]/page.tsx");

test("both screens read what is kept, not what is merely out, before saying 'didn't save' or 'saved now'", () => {
  assert.match(REVIEW, /const sentSince = !raised\.writeRefused && keptRatings === 0;/);
  assert.doesNotMatch(REVIEW, /outboxLeft/, "the review still counts ratings whose write is out as unsaved");
  assert.match(REVIEW, /const keptRatings = useKeptRatings\(userId\);/);
  assert.match(PACK, /if \(!userId \|\| kept\(userId\)\.ratings > 0 \|\| !ratingQueued\.current \|\| ratingRefused\.current\) return;/);
  assert.doesNotMatch(PACK, /result\.ratingsLeft/, "the pack page waits on a rating whose write is out, and no later flush comes to answer it");
  const hook = strip("lib/use-kept-ratings.ts");
  assert.match(hook, /useSyncExternalStore\(/);
  assert.match(hook, /kept\(userId\)\.ratings/);
});

test("the two writers queue before they send", () => {
  const save = strip("lib/card-progress.ts");
  const body = save.slice(save.indexOf("export async function saveCardRating"), save.indexOf("export async function sendCardRating"));
  assert.ok(body.indexOf("queueRating(rating, ratedAt)") > 0, "saveCardRating never queues");
  assert.ok(body.indexOf("queueRating(rating, ratedAt)") < body.indexOf("await send("), "the rating is queued after it is sent");
  const day = strip("lib/streak.ts");
  const log = day.slice(day.indexOf("export function logStudySession"), day.indexOf("export async function recordStudyDayAt"));
  assert.ok(log.indexOf("queueStudyDay(userId, today)") > 0, "logStudySession never queues");
  assert.ok(log.indexOf("queueStudyDay(userId, today)") < log.indexOf("recordStudyDayAt(supabase, userId, today)"), "the day is queued after it is sent");
});

test("the in-app browser hand-off is given the review day only when the on-screen link is", () => {
  // After 21:00 a review named for today would be written into tomorrow's
  // calendar (`offersCalendar`); the on-screen link is already withheld then.
  assert.match(REVIEW, /const calendar = upcoming && offersCalendar\(upcoming\.day\)/);
  assert.match(REVIEW, /reviewDay=\{upcoming && offersCalendar\(upcoming\.day\) \? upcoming\.day : null\}/);
  assert.doesNotMatch(REVIEW, /reviewDay=\{upcoming\?\.day \?\? null\}/);
});
