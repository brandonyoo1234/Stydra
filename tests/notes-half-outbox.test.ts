/**
 * Try again over a half pack the student rated with no connection.
 *
 * w54 made a Live Notes Try again clear `card_progress` for the half it writes
 * over (tests/notes-half-progress.test.ts). The offline box was left behind it
 * (Session 64 (d)4): a rating given to the half's card 3 in a tunnel sits in
 * local storage as `326/3`, and the flush that runs when the connection is back
 * sends it after the clear, onto the NEW generation's card 3. A card never
 * seen was hidden for days as Got it, or listed as a weak spot, which is the
 * very thing the clear was written to stop.
 *
 * The real box (no window here, so its in-memory copy), the real flush, and
 * the real supabase-js client over a stand-in for PostgREST that keeps a log
 * of every request, so the order pinned is the order on the wire.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writePack } from "../lib/notes-half-pack";
import { flushOutbox } from "../lib/outbox-flush";
import * as outbox from "../lib/rating-outbox";
import { onOutboxChange, queueRating, queueStudyDay, readOutbox } from "../lib/rating-outbox";

type PackRow = { id: number; user_id: string; flashcards: unknown[] };
type ProgressRow = { user_id: string; pack_id: number; card_index: number; ease: string };
type Step = { method: string; table: string; boxKeys: string[] };

let n = 0;
/** A fresh account per test, so no test reads another's box. */
const student = () => `5f0c1b1e-0000-4000-8000-${String(++n).padStart(12, "0")}`;

/** PostgREST for the three tables a save and a flush touch, logging the box's keys at each request. */
function postgrest(userId: string, packs: PackRow[], opts: { failClear?: boolean } = {}) {
  const state = { packs: [...packs], progress: [] as ProgressRow[] };
  const steps: Step[] = [];
  let nextId = 900;
  const json = (status: number, body: unknown) =>
    new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    assert.equal(url.host, "db.invalid", "a request left for somewhere that is not the stand-in");
    const table = url.pathname.replace("/rest/v1/", "");
    const method = init?.method ?? "GET";
    const query = Object.fromEntries(url.searchParams);
    steps.push({ method, table, boxKeys: Object.keys(readOutbox(userId).ratings).sort() });
    const matches = (row: Record<string, unknown>) =>
      Object.entries(query).every(([col, expr]) => !expr.startsWith("eq.") || String(row[col]) === expr.slice(3));
    const body = init?.body ? JSON.parse(String(init.body)) : {};

    if (table === "packs" && method === "PATCH") {
      const hit = state.packs.filter(matches);
      for (const r of hit) Object.assign(r, body);
      return json(200, hit.map((r) => ({ id: r.id })));
    }
    if (table === "packs" && method === "POST") {
      const row = { id: nextId++, ...(body as Omit<PackRow, "id">) };
      state.packs.push(row);
      return json(201, { id: row.id });
    }
    if (table === "card_progress" && method === "DELETE") {
      if (opts.failClear) return json(500, { code: "XX000", message: "the database said no", details: null, hint: null });
      state.progress = state.progress.filter((r) => !matches(r));
      return json(204, null);
    }
    // A replayed rating is an update first, and an insert when it matched nothing.
    if (table === "card_progress" && method === "PATCH") {
      const hit = state.progress.filter(matches);
      for (const r of hit) Object.assign(r, body);
      return json(200, hit);
    }
    if (table === "card_progress" && method === "POST") {
      for (const row of (Array.isArray(body) ? body : [body]) as ProgressRow[]) {
        state.progress = state.progress.filter((r) =>
          !(r.user_id === row.user_id && r.pack_id === row.pack_id && r.card_index === row.card_index));
        state.progress.push(row);
      }
      return json(201, (Array.isArray(body) ? body : [body]).map((r: ProgressRow) => ({ user_id: r.user_id })));
    }
    if (table === "card_progress" && method === "GET") return json(200, state.progress.filter(matches));
    if (table === "study_sessions") return json(method === "GET" ? 200 : 201, []);
    assert.fail(`the stand-in was asked for ${method} ${table}, which this file does not expect`);
  };

  const db = createClient("http://db.invalid", "anon-key", {
    global: { fetch: fetch as typeof globalThis.fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { db, state, steps, line: () => steps.map((s) => `${s.method} ${s.table}`) };
}

const pack = (cards: number) => ({
  title: "Cell respiration",
  study_guide: [{ step: 1 }],
  key_concepts: [{ term: "ATP" }],
  flashcards: Array.from({ length: cards }, (_, i) => ({ question: `new q${i}`, answer: `new a${i}` })),
});
const half = (id: number, userId: string): PackRow => ({ id, user_id: userId, flashcards: [{}, {}, {}, {}, {}] });

/** Ratings given with no connection: two on pack 7's half, one each on packs 70 and 8. */
function ratedOffline(userId: string) {
  const base = { userId, ease: "easy" as const, reviewCount: 3, nextReview: "2026-10-20" };
  queueRating({ ...base, packId: 7, cardIndex: 0, ease: "hard" }, 1000);
  queueRating({ ...base, packId: 7, cardIndex: 3 }, 1001);
  queueRating({ ...base, packId: 70, cardIndex: 3 }, 1002);
  queueRating({ ...base, packId: 8, cardIndex: 0 }, 1003);
}

async function quietly<T>(run: () => Promise<T>): Promise<{ out: T; warned: unknown[][] }> {
  const warned: unknown[][] = [];
  const real = console.warn;
  console.warn = (...args: unknown[]) => { warned.push(args); };
  try {
    return { out: await run(), warned };
  } finally {
    console.warn = real;
  }
}

test("a whole pack over a half rated offline drops that half's queued ratings, and only those", async () => {
  const me = student();
  ratedOffline(me);
  queueStudyDay(me, "2026-10-10");
  const api = postgrest(me, [half(7, me), half(70, me), half(8, me)]);

  const written = await writePack(api.db, me, pack(12), { id: 7, cards: 5 }, true);

  assert.deepEqual(written, { id: 7, held: null, wrote: true });
  const box = readOutbox(me);
  assert.deepEqual(
    Object.keys(box.ratings).sort(), ["70/3", "8/0"],
    "a rating of the half's card is still waiting to be sent onto the card that took its place, or another pack's rating went with it",
  );
  assert.equal(box.ratings["70/3"].ratedAt, 1002, "pack 70's rating was rewritten on the way");
  assert.deepEqual(box.days, ["2026-10-10"], "the day the student studied went with the ratings");
});

test("the queued ratings are gone before the clear is asked for, so a flush cannot slip one in between", async () => {
  const me = student();
  ratedOffline(me);
  const api = postgrest(me, [half(7, me)]);

  await writePack(api.db, me, pack(12), { id: 7, cards: 5 }, true);

  assert.deepEqual(api.line(), ["PATCH packs", "DELETE card_progress"]);
  assert.deepEqual(
    api.steps[0].boxKeys, ["7/0", "7/3", "70/3", "8/0"],
    "the box was emptied before the write over the half had matched the row",
  );
  assert.deepEqual(
    api.steps[1].boxKeys, ["70/3", "8/0"],
    "the half's queued ratings were still in the box while the clear was out: a flush then lands them after it",
  );
});

test("back online after Try again, nothing is written onto the new cards", async () => {
  const me = student();
  ratedOffline(me);
  const api = postgrest(me, [half(7, me), half(70, me), half(8, me)]);

  await writePack(api.db, me, pack(12), { id: 7, cards: 5 }, true);
  // The flush only sends for a client signed in as the student, and a client
  // with no `auth` is taken at its word (lib/outbox-flush.ts `sendsAs`).
  const signedIn = { from: (table: string) => api.db.from(table) } as unknown as SupabaseClient;
  const flushed = await flushOutbox(signedIn, me);
  assert.equal(flushed.ratingsLeft, 0, "the flush did not get its ratings through the stand-in");

  assert.deepEqual(
    api.state.progress.filter((r) => r.pack_id === 7), [],
    "a card of the new generation carries a rating the student gave to another card",
  );
  assert.deepEqual(
    api.state.progress.map((r) => `${r.pack_id}/${r.card_index}`).sort(), ["70/3", "8/0"],
    "the ratings of the packs that were not replaced did not land",
  );
  assert.deepEqual(readOutbox(me).ratings, {});
});

test("a longer second half over a half rated offline drops them too", async () => {
  const me = student();
  ratedOffline(me);
  const api = postgrest(me, [half(7, me)]);
  const written = await writePack(api.db, me, pack(9), { id: 7, cards: 5 }, false);
  assert.deepEqual(written, { id: 7, held: { id: 7, cards: 9 }, wrote: true });
  assert.deepEqual(Object.keys(readOutbox(me).ratings).sort(), ["70/3", "8/0"]);
});

test("a write that never replaced the half's cards leaves the box as it was", async () => {
  const before = (me: string) => JSON.stringify(readOutbox(me));

  // The held row was deleted meanwhile: the update matches nothing, the pack
  // gets a row of its own, and row 7 may by now be nobody's cards at all.
  const gone = student();
  ratedOffline(gone);
  const boxGone = before(gone);
  const a = postgrest(gone, []);
  const whole = await writePack(a.db, gone, pack(12), { id: 7, cards: 5 }, true);
  assert.equal(whole?.id, 900);
  assert.deepEqual(a.line(), ["PATCH packs", "POST packs"]);
  assert.equal(before(gone), boxGone, "an insert dropped ratings queued for a row it never wrote");

  // No half held: a plain insert.
  const fresh = student();
  ratedOffline(fresh);
  const boxFresh = before(fresh);
  const b = postgrest(fresh, []);
  assert.ok(await writePack(b.db, fresh, pack(3), null, false));
  assert.equal(before(fresh), boxFresh, "a first save dropped queued ratings");

  // A shorter second half over a row that is still there: nothing written,
  // the half's cards are the cards the ratings were given to.
  const kept = student();
  ratedOffline(kept);
  const boxKept = before(kept);
  const c = createClient("http://db.invalid", "anon-key", {
    global: {
      fetch: (async () => new Response(JSON.stringify([{ id: 7 }]), {
        status: 200, headers: { "content-type": "application/json" },
      })) as typeof globalThis.fetch,
    },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  assert.deepEqual(await writePack(c, kept, pack(2), { id: 7, cards: 5 }, false), { id: 7, held: { id: 7, cards: 5 }, wrote: false });
  assert.equal(before(kept), boxKept, "a retry that wrote nothing dropped the ratings of cards that did not change");
});

test("only the saving student's box is touched", async () => {
  const me = student();
  const other = student();
  ratedOffline(me);
  ratedOffline(other);
  const api = postgrest(me, [half(7, me)]);
  await writePack(api.db, me, pack(12), { id: 7, cards: 5 }, true);
  assert.deepEqual(
    Object.keys(readOutbox(other).ratings).sort(), ["7/0", "7/3", "70/3", "8/0"],
    "another account's queued ratings on this browser were dropped",
  );
});

test("a clear that fails, by answer or by throwing, still answers the saved pack with the box cleaned", async () => {
  // Answered with an error.
  const me = student();
  ratedOffline(me);
  const api = postgrest(me, [half(7, me)], { failClear: true });
  const first = await quietly(() => writePack(api.db, me, pack(12), { id: 7, cards: 5 }, true));
  assert.deepEqual(first.out, { id: 7, held: null, wrote: true });
  assert.equal(first.warned.length, 1);
  assert.deepEqual(Object.keys(readOutbox(me).ratings).sort(), ["70/3", "8/0"]);

  // A client whose delete() throws where it stands, which no answer from the
  // network can make the real one do: the catch branch itself.
  const thrower = student();
  ratedOffline(thrower);
  const real = postgrest(thrower, [half(7, thrower)]);
  const db = {
    from(table: string) {
      if (table !== "card_progress") return real.db.from(table);
      return { delete() { throw new Error("the client fell over"); } };
    },
  } as unknown as SupabaseClient;
  const second = await quietly(() => writePack(db, thrower, pack(12), { id: 7, cards: 5 }, true));
  assert.deepEqual(
    second.out, { id: 7, held: null, wrote: true },
    "the pack is in the library and a clear that threw told the student it was not saved",
  );
  assert.deepEqual(real.line(), ["PATCH packs"], "a clear that threw was followed by an insert");
  assert.equal(second.warned.length, 1, "a clear that threw left no trace in the console");
  assert.match(String(second.warned[0][1]), /fell over/);
  assert.deepEqual(Object.keys(readOutbox(thrower).ratings).sort(), ["70/3", "8/0"]);
});

test("dropPackRatings: one write for the pack's entries, none when it has none, and 7 is not 70", () => {
  const drop = (outbox as unknown as { dropPackRatings?: (userId: string, packId: number) => void }).dropPackRatings;
  assert.equal(typeof drop, "function", "lib/rating-outbox.ts has no dropPackRatings");
  if (!drop) return;

  const me = student();
  const heard: string[] = [];
  const off = onOutboxChange((userId) => { if (userId === me) heard.push(userId); });
  try {
    drop(me, 7);
    assert.deepEqual(heard, [], "an empty box was written");
    assert.deepEqual(readOutbox(me), { ratings: {}, days: [] });

    ratedOffline(me);
    heard.length = 0;
    drop(me, 9);
    assert.deepEqual(heard, [], "a box with nothing for the pack was written");

    drop(me, 7);
    assert.equal(heard.length, 1, "two entries of one pack were not dropped in one write");
    assert.deepEqual(Object.keys(readOutbox(me).ratings).sort(), ["70/3", "8/0"], "asked for pack 7, pack 70's went too or 7's stayed");

    heard.length = 0;
    drop(me, 0);
    drop(me, 700);
    assert.deepEqual(heard, []);
    drop(me, 70);
    drop(me, 8);
    assert.deepEqual(readOutbox(me), { ratings: {}, days: [] });
  } finally {
    off();
  }

  // Nobody signed in: no key, no box, no throw.
  assert.doesNotThrow(() => drop("", 7));
});
