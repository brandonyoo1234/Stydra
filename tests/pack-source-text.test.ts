/**
 * The notes a pack was built from, on both sides of a column that isn't there.
 *
 * `packs.source_text` does not exist in production. lib/pack-source.ts is
 * written to be inert until somebody pastes db/pack-source-text.sql and to
 * start working the moment they do, with no deploy in between — so the whole
 * feature is a claim about behaviour in a world this repo cannot reach, and
 * the claim is what this file holds.
 *
 * Three things have to be true at once and only one of them is about the
 * feature working:
 *
 *  1. On a database without the column, nothing changes and nothing is said.
 *     One failed request per process, then silence — not a console line per
 *     saved pack, and not a retry on every quiz and every tutor turn.
 *  2. The one error that means "no such column" is the only one that is ever
 *     read that way. A timeout recorded as proof the column is missing pins
 *     the feature off for the life of the process on a database that has it.
 *  3. Nothing anywhere else asks for the column. An `insert` naming it is
 *     refused whole by PostgREST (PGRST204), which on today's database would
 *     lose the pack; a `select` naming it is an error where there is a screen
 *     today. The last section scans the tree for both, because the way this
 *     comes back is somebody adding the field to a query that already works.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  SOURCE_TEXT_MAX,
  forgetSourceColumn,
  readSourceText,
  requestPackId,
  saveSourceText,
} from "../lib/pack-source";
import { MAX_NOTES_CHARS } from "../lib/notes-limits";
import { EXPORT_SELECTS } from "../lib/account-export";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** What PostgREST answers when the migration hasn't been run. */
const MISSING = { code: "42703", message: "column packs.source_text does not exist" };
/** And what it answers from its cached schema, in the window after it has. */
const CACHED = { code: "PGRST204", message: "Could not find the 'source_text' column" };

type Answer = { data?: unknown; error?: unknown };
type Call = { op: string; table: string; payload: unknown; filters: [string, unknown][]; single: boolean };

/**
 * A Supabase stand-in that records the statement rather than running it.
 *
 * Not tests/fake-write-client.ts: this file's read ends in `.maybeSingle()`,
 * which that helper doesn't speak, and half of what is being asserted here is
 * that a call was never made at all — so the recorder has to be the thing the
 * test looks at afterwards.
 */
function fakeDb(answer: Answer = {}) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const build = (op: string, payload: unknown) => {
        const call: Call = { op, table, payload, filters: [], single: false };
        calls.push(call);
        const settled = { data: answer.data ?? null, error: answer.error ?? null };
        const chain = {
          eq(column: string, value: unknown) {
            call.filters.push([column, value]);
            return chain;
          },
          maybeSingle() {
            call.single = true;
            return Promise.resolve(settled);
          },
          then: (res: (v: unknown) => unknown) => Promise.resolve(settled).then(res),
        };
        return chain;
      };
      return {
        update: (payload: Record<string, unknown>) => build("update", payload),
        select: (columns: string) => build("select", columns),
      };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

// ── the cap ─────────────────────────────────────────────────────────────────

test("what is kept is what the generator was given, to the character", () => {
  // Not a number of its own. /api/generate refuses `notes` over
  // MAX_NOTES_CHARS, so this is the text that already passed that check on its
  // way to becoming a pack: a smaller cap here would ground the tutor in a
  // truncation of the document the cards were written from, and a larger one
  // would store text no route would have accepted.
  assert.equal(SOURCE_TEXT_MAX, MAX_NOTES_CHARS);
});

test("a document longer than the cap is stored up to it", async () => {
  forgetSourceColumn();
  const { client, calls } = fakeDb();
  await saveSourceText(client, 7, "u1", "x".repeat(SOURCE_TEXT_MAX + 500));
  const payload = calls[0].payload as { source_text: string };
  assert.equal(payload.source_text.length, SOURCE_TEXT_MAX);
});

// ── the write ───────────────────────────────────────────────────────────────

test("the notes are written to the pack that was just saved, and to its owner", async () => {
  forgetSourceColumn();
  const { client, calls } = fakeDb();
  await saveSourceText(client, 42, "user-1", "the lecture");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].table, "packs");
  assert.equal(calls[0].op, "update");
  assert.deepEqual(calls[0].payload, { source_text: "the lecture" });
  // Both filters, not just the id. A write aimed by row id alone is leaning
  // entirely on a policy this repo cannot read — see tests/owned-writes.test.ts.
  assert.deepEqual(calls[0].filters, [["id", 42], ["user_id", "user-1"]]);
});

test("nothing is written for a pack with no notes behind it", async () => {
  // /notes saves from a live transcript, and a pack can be built from a file
  // whose text never went through the box. An empty update is a round trip that
  // stores a blank string for the reader to have to special-case.
  forgetSourceColumn();
  for (const notes of ["", "   \n\t "]) {
    const { client, calls } = fakeDb();
    await saveSourceText(client, 1, "u1", notes);
    assert.deepEqual(calls, [], `for ${JSON.stringify(notes)}`);
  }
});

test("a database without the column takes one write, then none", async () => {
  // The cost of shipping this before the migration: one failed request per
  // browser tab. Not one per saved pack, and not a word on screen — the pack
  // is already saved and the student has already been told so.
  for (const error of [MISSING, CACHED]) {
    forgetSourceColumn();
    const first = fakeDb({ error });
    await saveSourceText(first.client, 1, "u1", "notes");
    assert.equal(first.calls.length, 1, `${error.code} was not asked once`);

    const second = fakeDb({ error });
    await saveSourceText(second.client, 2, "u1", "notes");
    assert.deepEqual(second.calls, [], `${error.code} was asked again`);
  }
});

test("any other failure teaches it nothing", async () => {
  // The dangerous half. An RLS denial, a timeout or a dropped connection says
  // nothing about the schema, and recording one as "no such column" turns a
  // blip into a feature that is off until the process is replaced.
  for (const error of [{ code: "42501", message: "permission denied" }, { code: "57014", message: "canceled" }]) {
    forgetSourceColumn();
    const first = fakeDb({ error });
    await saveSourceText(first.client, 1, "u1", "notes");

    const second = fakeDb();
    await saveSourceText(second.client, 2, "u1", "notes");
    assert.equal(second.calls.length, 1, `${error.code} was read as a missing column`);
  }
});

// ── the read ────────────────────────────────────────────────────────────────

test("the notes come back for the owner of that pack, and are cut to the room asked for", async () => {
  forgetSourceColumn();
  const { client, calls } = fakeDb({ data: { source_text: "abcdefghij" } });
  const text = await readSourceText(() => client, 42, "user-1", 4);
  assert.equal(text, "abcd");
  assert.equal(calls[0].table, "packs");
  assert.equal(calls[0].payload, "source_text");
  // Filtered on the owner, not trusted to RLS: the reader is the service role,
  // which has none. A member of a shared pack gets null and the cards.
  assert.deepEqual(calls[0].filters, [["id", 42], ["user_id", "user-1"]]);
  // And bounded to one row on the way out — see tests/unbounded-reads.test.ts.
  assert.equal(calls[0].single, true);
});

test("a pack made before the column existed reads as no notes, and works", async () => {
  // The one behaviour every pack in the database has on the day the migration
  // runs. There is nothing to backfill — the text was never stored — so the
  // answer is null, and null is the quiz and the tutor exactly as they are now.
  forgetSourceColumn();
  for (const data of [{ source_text: null }, { source_text: "   " }, {}, null]) {
    const { client } = fakeDb({ data });
    assert.equal(await readSourceText(() => client, 1, "u1", 100), null, JSON.stringify(data));
  }
});

test("a database without the column is read once, then not opened again", async () => {
  // `openDb` and not a client, so the second call doesn't build a service-role
  // client to ask a question it already knows the answer to.
  for (const error of [MISSING, CACHED]) {
    forgetSourceColumn();
    let opened = 0;
    const first = fakeDb({ error });
    const answer = await readSourceText(() => { opened++; return first.client; }, 1, "u1", 100);
    assert.equal(answer, null);
    assert.equal(first.calls.length, 1);

    const second = fakeDb({ data: { source_text: "notes" } });
    assert.equal(await readSourceText(() => { opened++; return second.client; }, 1, "u1", 100), null);
    assert.equal(opened, 1, `${error.code}: a client was built to ask again`);
    assert.deepEqual(second.calls, []);
  }
});

test("a server with no service credentials asks once and stops", async () => {
  // `adminClient` logs its own complaint when the key is unset. Without this,
  // it would log it on every tutor turn for the life of the deployment.
  forgetSourceColumn();
  let opened = 0;
  const open = () => { opened++; return null; };
  assert.equal(await readSourceText(open, 1, "u1", 100), null);
  assert.equal(await readSourceText(open, 1, "u1", 100), null);
  assert.equal(opened, 1);
});

test("a read that fails for any other reason is null, and changes nothing", async () => {
  forgetSourceColumn();
  const first = fakeDb({ error: { code: "57014", message: "statement timeout" } });
  assert.equal(await readSourceText(() => first.client, 1, "u1", 100), null);

  const second = fakeDb({ data: { source_text: "the lecture" } });
  assert.equal(await readSourceText(() => second.client, 1, "u1", 100), "the lecture");
});

test("no room in the prompt is no round trip", async () => {
  // A deck already at the route's ceiling leaves nothing for the document, and
  // the quiz is written from the cards. Reading a lecture in order to send none
  // of it is a request nobody is waiting on.
  forgetSourceColumn();
  let opened = 0;
  for (const limit of [0, -1]) {
    assert.equal(await readSourceText(() => { opened++; return fakeDb().client; }, 1, "u1", limit), null);
  }
  assert.equal(opened, 0);
});

// ── which pack the request means ────────────────────────────────────────────

test("a pack id is a number or it is no pack at all", () => {
  assert.equal(requestPackId(42), 42);
  assert.equal(requestPackId("42"), 42);
  // Through packIdFrom, which is `Number()` and not `parseInt` — `parseInt`
  // reads "12abc" as 12, and a route that reads an id that way can be pointed
  // at one pack and made to read another.
  assert.equal(requestPackId("12abc"), null);
  for (const value of [null, undefined, {}, [], true, "", "  ", NaN]) {
    assert.equal(requestPackId(value), null, JSON.stringify(value) ?? String(value));
  }
});

// ── nothing else touches the column ─────────────────────────────────────────

const OWNER = "lib/pack-source.ts";

test("the column is named in one file and nowhere else", () => {
  // Every other mention is a place that would break on a database without it:
  // a select is an error where there is a screen today, and an insert naming it
  // is refused whole — which on today's database means the pack the student
  // just paid a month's quota to generate is lost. Comments are allowed to say
  // the name; this reads the code.
  const named = sources()
    .filter(([rel]) => rel !== OWNER && !rel.startsWith("tests/"))
    .filter(([, code]) => withoutComments(code).includes("source_text"))
    .map(([rel]) => rel);
  assert.deepEqual(named, [], "these name packs.source_text outside the one file that probes for it");
});

test("the account export does not ask for a column that may not be there", () => {
  // Named on its own because it is the tempting one — "a copy of everything you
  // made" ought to include the document — and because its failure is the worst
  // shape in the app: `buildAccountExport` catches a failed table and leaves it
  // empty, so adding this would quietly drop every pack out of every export
  // until the migration ran.
  assert.equal(EXPORT_SELECTS.packs.includes("source_text"), false);
});

test("the probe is the repo's own, not a second copy of it", () => {
  // `isMissingColumn` in lib/pack-counts.ts is where this app decided which
  // errors mean "run the migration" — 42703 and PGRST204 and nothing else, with
  // tests/pack-counts.test.ts holding the list. A private set here would be a
  // second answer to the same question, free to drift from the one under test.
  const code = withoutComments(src(OWNER));
  assert.match(code, /import\s*\{[^}]*\bisMissingColumn\b[^}]*\}\s*from\s*"@\/lib\/pack-counts"/);
  assert.doesNotMatch(code, /"42703"|"PGRST204"/, "the codes are listed here as well as in lib/pack-counts.ts");
});

test("the browser's half of this never reaches for the service role", () => {
  // /upload and /notes are client components and they import this file for the
  // write. lib/supabase-admin.ts says in its own docblock never to import it
  // from one — hence the `openDb` thunk the routes pass in.
  assert.doesNotMatch(withoutComments(src(OWNER)), /supabase-admin/);
});
