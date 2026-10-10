/**
 * Try again over a half pack the student already studied.
 *
 * w53 made a Live Notes Try again write the new pack over the row the cut-off
 * half went into. Two things were left behind it (Session 63 (d)4):
 *
 *  - `card_progress` addresses a card by (pack_id, card_index), and the write
 *    replaces `flashcards` with another generation's cards. A half the student
 *    opened and rated kept those ratings on whatever card now sat at each
 *    index: a card never seen hidden for days as Easy, or listed under weak
 *    spots as Forgot.
 *  - A second half shorter than the first made no request at all, so the saved
 *    link went to the held row whether or not it was still in the library.
 *
 * Run here with the real supabase-js client over a stand-in for PostgREST that
 * keeps its rows and a log of every request, so what is pinned is what goes
 * over the wire: the method, the table and the filters.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { writePack } from "../lib/notes-half-pack";

const ME = "5f0c1b1e-0000-4000-8000-00000000000a";
const THEM = "5f0c1b1e-0000-4000-8000-00000000000b";

type PackRow = { id: number; user_id: string; title: string; flashcards: unknown[] };
type ProgressRow = { user_id: string; pack_id: number; card_index: number; ease: string };
type Sent = { method: string; table: string; query: Record<string, string> };
type Fail = Partial<Record<`${string} ${string}`, number | "throw">>;

/** PostgREST for two tables: `eq.` filters, a row log, and a failure per "METHOD table". */
function postgrest(seed: { packs?: PackRow[]; progress?: ProgressRow[] } = {}, fail: Fail = {}) {
  const packs = [...(seed.packs ?? [])];
  const state = { packs, progress: [...(seed.progress ?? [])] };
  const sent: Sent[] = [];
  let nextId = 900;

  const json = (status: number, body: unknown) =>
    new Response(body === null ? null : JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });

  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    assert.equal(url.host, "db.invalid", "a request left for somewhere that is not the stand-in");
    const table = url.pathname.replace("/rest/v1/", "");
    const method = init?.method ?? "GET";
    const query = Object.fromEntries(url.searchParams);
    sent.push({ method, table, query });

    const failure = fail[`${method} ${table}`];
    if (failure === "throw") throw new TypeError("Failed to fetch");
    if (failure) return json(failure, { code: "XX000", message: "the database said no", details: null, hint: null });

    const matches = (row: Record<string, unknown>) =>
      Object.entries(query).every(([col, expr]) => !expr.startsWith("eq.") || String(row[col]) === expr.slice(3));
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

    if (table === "packs" && method === "GET") {
      return json(200, state.packs.filter(matches).map((r) => ({ id: r.id })));
    }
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
      state.progress = state.progress.filter((r) => !matches(r));
      return json(204, null);
    }
    assert.fail(`the stand-in was asked for ${method} ${table}, which this file does not expect`);
  };

  const db = createClient("http://db.invalid", "anon-key", {
    global: { fetch: fetch as typeof globalThis.fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { db, sent, state, line: () => sent.map((s) => `${s.method} ${s.table}`) };
}

const pack = (cards: number, tag = "new") => ({
  title: "Cell respiration",
  study_guide: [{ step: 1 }],
  key_concepts: [{ term: "ATP" }],
  flashcards: Array.from({ length: cards }, (_, i) => ({ question: `${tag} q${i}`, answer: `${tag} a${i}` })),
});

const half326 = (cards = 5, owner = ME): PackRow => ({
  id: 326, user_id: owner, title: "Cell respiration", flashcards: pack(cards, "old").flashcards,
});

/** The half as a student left it: every card rated, by them and by someone else on another pack. */
const rated = (cards = 5): ProgressRow[] => [
  ...Array.from({ length: cards }, (_, i) => ({ user_id: ME, pack_id: 326, card_index: i, ease: i % 2 ? "easy" : "forgot" })),
  { user_id: ME, pack_id: 77, card_index: 0, ease: "easy" },
  { user_id: THEM, pack_id: 326, card_index: 0, ease: "easy" },
];

/** Hush the one warning a failed clear writes, and hand back what it said. */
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

test("a whole pack over a studied half clears that half's ratings, and only those", async () => {
  const api = postgrest({ packs: [half326()], progress: rated() });
  const written = await writePack(api.db, ME, pack(12), { id: 326, cards: 5 }, true);

  assert.deepEqual(written, { id: 326, held: null, wrote: true });
  assert.deepEqual(
    api.line(), ["PATCH packs", "DELETE card_progress"],
    "the cards were replaced and the ratings that addressed the old ones by index were left on the new ones",
  );
  assert.equal(api.sent[0].query.id, "eq.326");
  assert.equal(api.sent[0].query.user_id, `eq.${ME}`);
  // Exactly these two filters: one fewer is another student's ratings, or
  // this student's ratings on every pack they own.
  assert.deepEqual(
    api.sent[1].query, { pack_id: "eq.326", user_id: `eq.${ME}` },
    "the clear is not scoped to this pack and this student",
  );
  assert.deepEqual(
    api.state.progress,
    [
      { user_id: ME, pack_id: 77, card_index: 0, ease: "easy" },
      { user_id: THEM, pack_id: 326, card_index: 0, ease: "easy" },
    ],
    "what is left is not exactly the rows that were never about this student's half",
  );
  assert.equal(api.state.packs[0].flashcards.length, 12);
});

test("a longer second half over a studied half clears them too", async () => {
  const api = postgrest({ packs: [half326(2)], progress: rated(2) });
  const written = await writePack(api.db, ME, pack(5), { id: 326, cards: 2 }, false);

  assert.deepEqual(written, { id: 326, held: { id: 326, cards: 5 }, wrote: true });
  assert.deepEqual(api.line(), ["PATCH packs", "DELETE card_progress"]);
  assert.equal(api.state.progress.filter((r) => r.pack_id === 326 && r.user_id === ME).length, 0);
});

test("a clear that fails does not fail the save", async () => {
  for (const failure of [500, "throw"] as const) {
    const api = postgrest({ packs: [half326()], progress: rated() }, { "DELETE card_progress": failure });
    const { out, warned } = await quietly(() => writePack(api.db, ME, pack(12), { id: 326, cards: 5 }, true));

    assert.deepEqual(
      out, { id: 326, held: null, wrote: true },
      `the pack is in the library and a clear answered with ${failure} told the student it was not saved`,
    );
    assert.deepEqual(api.line(), ["PATCH packs", "DELETE card_progress"], "a failed clear was retried or followed by an insert");
    assert.equal(api.state.packs.length, 1);
    assert.equal(warned.length, 1, "a clear that failed left no trace in the console");
  }
});

test("a first pack and a pack whose half was deleted clear nothing", async () => {
  // No half held: an insert, and the new row has no ratings to clear.
  const fresh = postgrest({ progress: rated() });
  const first = await writePack(fresh.db, ME, pack(2), null, false);
  assert.ok(first);
  assert.deepEqual(fresh.line(), ["POST packs"], "an insert went looking for ratings to delete");
  assert.equal(fresh.state.progress.length, rated().length);

  // The held row is gone: the update matches nothing and the pack gets a row
  // of its own. Row 326 may by now be nobody's, or somebody else's.
  const gone = postgrest({ progress: rated() });
  const whole = await writePack(gone.db, ME, pack(12), { id: 326, cards: 5 }, true);
  assert.ok(whole);
  assert.deepEqual(gone.line(), ["PATCH packs", "POST packs"], "ratings were deleted for a row the write never touched");
  assert.equal(whole.id, 900);
  assert.equal(gone.state.progress.length, rated().length);

  // And a write over the half that failed leaves the ratings where they are.
  const refused = postgrest({ packs: [half326()], progress: rated() }, { "PATCH packs": 500 });
  assert.equal(await writePack(refused.db, ME, pack(12), { id: 326, cards: 5 }, true), null);
  assert.deepEqual(refused.line(), ["PATCH packs"]);
  assert.equal(refused.state.progress.length, rated().length);
});

test("a shorter second half over a row that is still there: one read, nothing written", async () => {
  const api = postgrest({ packs: [half326()], progress: rated() });
  const written = await writePack(api.db, ME, pack(2), { id: 326, cards: 5 }, false);

  assert.deepEqual(written, { id: 326, held: { id: 326, cards: 5 }, wrote: false });
  assert.deepEqual(api.line(), ["GET packs"], "the row was not looked for, or something was written to it");
  assert.equal(api.sent[0].query.id, "eq.326");
  assert.equal(api.sent[0].query.user_id, `eq.${ME}`, "the look is not scoped to the student's own rows");
  assert.equal(api.sent[0].query.select, "id");
  assert.equal(api.state.packs[0].flashcards.length, 5, "the retry shrank the pack in the library");
  assert.equal(api.state.progress.length, rated().length, "ratings of cards that did not change were cleared");
});

test("a shorter second half over a row deleted in the meantime gets a row of its own", async () => {
  const api = postgrest({ progress: rated() });
  const written = await writePack(api.db, ME, pack(2), { id: 326, cards: 5 }, false);

  assert.deepEqual(
    api.line(), ["GET packs", "POST packs"],
    "the saved link was pointed at a row nobody checked was still in the library",
  );
  assert.deepEqual(
    written, { id: 900, held: { id: 900, cards: 2 }, wrote: true },
    "the new row is not the one linked and held for the next run",
  );
  assert.equal(api.state.packs.length, 1);
  assert.equal(api.state.packs[0].user_id, ME);
  assert.equal(api.state.packs[0].flashcards.length, 2);
  assert.equal(api.state.progress.length, rated().length, "an insert cleared ratings");
});

test("a shorter second half never lands on another account's row of that id", async () => {
  const api = postgrest({ packs: [half326(5, THEM)] });
  const written = await writePack(api.db, ME, pack(2), { id: 326, cards: 5 }, false);
  assert.ok(written);
  assert.deepEqual(api.line(), ["GET packs", "POST packs"]);
  assert.notEqual(written.id, 326, "a row that is not the student's was taken as their half");
});

test("a look that fails keeps the held row and writes nothing", async () => {
  for (const failure of [500, "throw"] as const) {
    const api = postgrest({ packs: [half326()] }, { "GET packs": failure });
    const written = await writePack(api.db, ME, pack(2), { id: 326, cards: 5 }, false);
    assert.deepEqual(
      written, { id: 326, held: { id: 326, cards: 5 }, wrote: false },
      `a look answered with ${failure} was read as "the row is gone"`,
    );
    assert.deepEqual(api.line(), ["GET packs"], "a second row was inserted beside a half that may well be there");
    assert.equal(api.state.packs.length, 1);
  }
});
