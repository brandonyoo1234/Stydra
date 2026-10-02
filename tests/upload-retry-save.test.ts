/**
 * "Save again" on /upload, and a reload while a save is in the air, never put
 * a second copy of a pack in the library.
 *
 * An insert whose answer never arrived is not an insert that failed. The row
 * can be written and the reply lost — a dropped connection, a tab reloaded
 * mid-request — and the screen then says "This pack isn't saved yet" over a
 * pack that is. The retry used to be a second bare insert: two packs of the
 * same name, two of the month's three.
 *
 * So the library is asked first (lib/unsaved-pack.ts: `findSavedPack`,
 * `savePackOnce`). This drives the real supabase-js client against a stub
 * PostgREST and counts what goes over the wire, because the whole claim is
 * about requests: one read, and a POST only when the read found nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import {
  findSavedPack, findSavedPackRow, savedPackOnArrival, savePackOnce,
  type SavedLookup, type UnsavedPack,
} from "../lib/unsaved-pack";
import { stamp } from "../lib/autosave";
import { editWrite } from "../lib/upload-autosave";

const ALICE = "11111111-1111-4111-8111-111111111111";
const STARTED = Date.UTC(2026, 9, 2, 9, 30, 0);
const SENT: SavedLookup = { userId: ALICE, title: "Enzymes, week 3", startedAt: STARTED };
const ROW = { title: "Enzymes, week 3", study_guide: [], key_concepts: [], flashcards: [{ q: "a", a: "b" }] };

type Seen = { method: string; url: URL; body: unknown };
type Reply = { status: number; body: unknown } | "throw";

/** A PostgREST that answers reads and inserts as told, and remembers both. */
function library(replies: { read?: Reply; insert?: Reply }) {
  const seen: Seen[] = [];
  const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    seen.push({ method, url, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    const reply = method === "GET" ? replies.read : replies.insert;
    if (reply === undefined) throw new Error(`no reply set for ${method}`);
    if (reply === "throw") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "content-type": "application/json" },
    });
  };
  const db = createClient("http://db.invalid", "anon-key", {
    global: { fetch: answer as typeof globalThis.fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const of = (method: string) => seen.filter((s) => s.method === method);
  return { db, seen, reads: () => of("GET"), inserts: () => of("POST") };
}

const refused: Reply = { status: 500, body: { message: "upstream", code: "XX000" } };

// ---- the lookup ------------------------------------------------------------

test("the lookup asks for this account's pack of that title made since the run began, and one row", async () => {
  const lib = library({ read: { status: 200, body: [{ id: 412 }] } });
  assert.equal(await findSavedPack(lib.db, SENT), 412);
  assert.equal(lib.seen.length, 1);
  const { method, url } = lib.seen[0];
  assert.equal(method, "GET");
  assert.equal(url.pathname, "/rest/v1/packs");
  assert.equal(url.searchParams.get("select"), "id");
  assert.equal(url.searchParams.get("user_id"), `eq.${ALICE}`);
  assert.equal(url.searchParams.get("title"), "eq.Enzymes, week 3");
  assert.equal(url.searchParams.get("created_at"), `gte.${new Date(STARTED).toISOString()}`);
  assert.equal(url.searchParams.get("limit"), "1");
  // The earliest: the row the first insert left, not a later copy.
  assert.equal(url.searchParams.get("order"), "created_at.asc");
});

test("the lookup answers null for no row, a refused read, a dropped one and an id that is not a number", async () => {
  assert.equal(await findSavedPack(library({ read: { status: 200, body: [] } }).db, SENT), null);
  assert.equal(await findSavedPack(library({ read: refused }).db, SENT), null);
  assert.equal(await findSavedPack(library({ read: "throw" }).db, SENT), null);
  assert.equal(await findSavedPack(library({ read: { status: 200, body: [{ id: "412" }] } }).db, SENT), null);
  assert.equal(await findSavedPack(library({ read: { status: 200, body: [{}] } }).db, SENT), null);
});

// ---- save once -------------------------------------------------------------

test("a pack whose earlier insert landed is adopted: its id comes back and nothing is inserted", async () => {
  const lib = library({ read: { status: 200, body: [{ id: 412 }] }, insert: { status: 201, body: { id: 999 } } });
  let marked = 0;
  const once = await savePackOnce(lib.db, { userId: ALICE, row: ROW, sent: SENT, beforeInsert: () => { marked++; } });
  assert.deepEqual(once, { ok: true, id: 412, adopted: true });
  assert.equal(lib.reads().length, 1);
  assert.equal(lib.inserts().length, 0, "a second copy of a saved pack was inserted");
  assert.equal(marked, 0, "the device copy was re-marked for an insert that never went out");
});

test("a pack the library does not have is inserted once, after the device copy is marked", async () => {
  const lib = library({ read: { status: 200, body: [] }, insert: { status: 201, body: { id: 413 } } });
  const order: string[] = [];
  const once = await savePackOnce(lib.db, {
    userId: ALICE, row: ROW, sent: SENT,
    beforeInsert: () => { order.push(`marked with ${lib.inserts().length} inserts out`); },
  });
  assert.deepEqual(once, { ok: true, id: 413, adopted: false });
  assert.equal(lib.reads().length, 1);
  assert.equal(lib.inserts().length, 1);
  assert.deepEqual(order, ["marked with 0 inserts out"]);
  assert.deepEqual(lib.inserts()[0].body, { user_id: ALICE, ...ROW });
  // The read came first.
  assert.deepEqual(lib.seen.map((s) => s.method), ["GET", "POST"]);
});

test("a lookup that fails leaves the retry where it was: one insert", async () => {
  for (const read of [refused, "throw"] as Reply[]) {
    const lib = library({ read, insert: { status: 201, body: { id: 414 } } });
    const once = await savePackOnce(lib.db, { userId: ALICE, row: ROW, sent: SENT });
    assert.deepEqual(once, { ok: true, id: 414, adopted: false });
    assert.equal(lib.inserts().length, 1);
  }
});

test("a pack no insert ever went out for is not looked for", async () => {
  const lib = library({ read: { status: 200, body: [{ id: 412 }] }, insert: { status: 201, body: { id: 415 } } });
  const once = await savePackOnce(lib.db, { userId: ALICE, row: ROW, sent: null });
  assert.deepEqual(once, { ok: true, id: 415, adopted: false });
  assert.equal(lib.reads().length, 0, "a pack that was never sent adopted some other pack of its name");
  assert.equal(lib.inserts().length, 1);
});

test("a refused insert is a failed save, and one with no id is not a saved pack", async () => {
  const lib = library({ read: { status: 200, body: [] }, insert: refused });
  const once = await savePackOnce(lib.db, { userId: ALICE, row: ROW, sent: SENT });
  assert.equal(once.ok, false);
  assert.equal(lib.inserts().length, 1, "a refused insert was retried inside one press");

  const blank = library({ read: { status: 200, body: [] }, insert: { status: 201, body: {} } });
  assert.equal((await savePackOnce(blank.db, { userId: ALICE, row: ROW, sent: SENT })).ok, false);
});

test("two presses on a pack whose first answer was lost leave one row", async () => {
  // The fake keeps rows like the table does: the first insert lands and its
  // answer is lost; the second press must find it.
  const rows: { id: number; title: string }[] = [];
  let lose = true;
  const answer = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if ((init?.method ?? "GET") === "GET") {
      const title = url.searchParams.get("title")!.slice(3);
      return json(200, rows.filter((r) => r.title === title).slice(0, 1).map((r) => ({ id: r.id })));
    }
    const row = { id: 500 + rows.length, title: JSON.parse(String(init!.body)).title as string };
    rows.push(row);
    if (lose) { lose = false; throw new TypeError("Failed to fetch"); }
    return json(201, { id: row.id });
  };
  const db = createClient("http://db.invalid", "anon-key", {
    global: { fetch: answer as typeof globalThis.fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const first = await savePackOnce(db, { userId: ALICE, row: ROW, sent: null });
  assert.equal(first.ok, false);
  const again = await savePackOnce(db, { userId: ALICE, row: ROW, sent: SENT });
  assert.deepEqual(again, { ok: true, id: 500, adopted: true });
  assert.equal(rows.length, 1);
});

// ---- arriving on a copy whose insert landed ----------------------------------
//
// /upload opening is not a press. The device copy is kept for a day, and the
// row it became can be edited on /pack/[id] in that day. What goes on screen
// as the saved pack is therefore the row, and it is stamped as written: the
// copy on screen with no stamp was a PATCH of yesterday's cards over today's.

const DEVICE: UnsavedPack = {
  title: "Enzymes, week 3", sentAs: "Enzymes, week 3",
  steps: [{ step: 1, heading: "Start", content: "Substrates bind at the active site." }],
  concepts: [{ term: "Active site", definition: "Where the substrate binds." }],
  cards: [1, 2, 3].map((n) => ({ question: `q${n}`, answer: `a${n}` })),
  fromTopic: false, complete: true, startedAt: STARTED,
};
/** The row as it is an hour later: one card deleted, one answer rewritten. */
const EDITED_ROW = {
  id: 412, title: "Enzymes, week 3",
  study_guide: DEVICE.steps, key_concepts: DEVICE.concepts,
  flashcards: [{ question: "q1", answer: "a1, rewritten on the pack page" }, { question: "q3", answer: "a3" }],
};

test("the arrival lookup reads the row's content in the one request that finds it", async () => {
  const lib = library({ read: { status: 200, body: [EDITED_ROW] } });
  const row = await findSavedPackRow(lib.db, SENT);
  assert.deepEqual(row, {
    id: 412, title: "Enzymes, week 3", steps: DEVICE.steps, concepts: DEVICE.concepts, cards: EDITED_ROW.flashcards,
  });
  assert.equal(lib.seen.length, 1);
  const { method, url } = lib.seen[0];
  assert.equal(method, "GET");
  assert.equal(url.searchParams.get("select"), "id,title,study_guide,key_concepts,flashcards");
  // The same row `findSavedPack` would have named.
  assert.equal(url.searchParams.get("user_id"), `eq.${ALICE}`);
  assert.equal(url.searchParams.get("title"), "eq.Enzymes, week 3");
  assert.equal(url.searchParams.get("created_at"), `gte.${new Date(STARTED).toISOString()}`);
  assert.equal(url.searchParams.get("order"), "created_at.asc");
  assert.equal(url.searchParams.get("limit"), "1");
});

test("the arrival lookup answers null where the id lookup does, and keeps every card the row has", async () => {
  assert.equal(await findSavedPackRow(library({ read: { status: 200, body: [] } }).db, SENT), null);
  assert.equal(await findSavedPackRow(library({ read: refused }).db, SENT), null);
  assert.equal(await findSavedPackRow(library({ read: "throw" }).db, SENT), null);
  assert.equal(await findSavedPackRow(library({ read: { status: 200, body: [{ ...EDITED_ROW, id: "412" }] } }).db, SENT), null);
  // A blank card is still a card of the row: dropped here, the next edit on
  // the screen would write the row one card shorter.
  const blank = { ...EDITED_ROW, flashcards: [{ question: "q1", answer: "" }, { question: "q3", answer: "a3" }], study_guide: null };
  const row = await findSavedPackRow(library({ read: { status: 200, body: [blank] } }).db, SENT);
  assert.equal(row?.cards.length, 2);
  assert.deepEqual(row?.steps, []);
});

test("a copy the library has no row for goes back on screen as it is, unsaved", () => {
  assert.deepEqual(savedPackOnArrival(DEVICE, null), {
    title: DEVICE.title, steps: DEVICE.steps, concepts: DEVICE.concepts, cards: DEVICE.cards, savedAs: null,
  });
});

test("a copy whose row was edited since arrives as the row, and opening the page owes the row no write", async () => {
  const lib = library({ read: { status: 200, body: [EDITED_ROW] } });
  const row = await findSavedPackRow(lib.db, SENT);
  const shown = savedPackOnArrival(DEVICE, row);
  assert.equal(shown.savedAs, 412);
  assert.deepEqual(shown.cards, EDITED_ROW.flashcards, "the day-old copy's cards were shown over the row's");
  assert.equal(shown.cards.length, 2);

  // The page's two moves, with the real autosave decision: stamp what it put
  // on screen, then ask what is owed.
  const payload = (p: { title: string; steps: unknown[]; concepts: unknown[]; cards: unknown[] }) =>
    ({ title: p.title, study_guide: p.steps, key_concepts: p.concepts, flashcards: p.cards });
  const draft = { target: shown.savedAs, owner: ALICE, payload: payload(shown), streaming: false };
  assert.equal(editWrite(draft, stamp(payload(shown))), null, "arriving wrote to the row");

  // What it was: the copy on screen under the row's id, with no stamp.
  const before = editWrite({ ...draft, payload: payload(DEVICE) }, null);
  assert.equal(before?.target, 412);
  assert.equal(before?.payload.flashcards.length, 3, "the regression this guards is the copy's three cards going over the row's two");

  // And an edit made on this screen afterwards is still owed.
  const edited = { ...shown, title: "Enzymes, week 3 (mine)" };
  assert.ok(editWrite({ ...draft, payload: payload(edited) }, stamp(payload(shown))));
});
