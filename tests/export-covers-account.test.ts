/**
 * A copy of an account has to be a copy of the account.
 *
 * The export already knew how to say a table came back short. What it could
 * not say is that a table was never asked for — an omission has no read to
 * fail, so it is absent from the file and absent from `incomplete`, and the
 * file reports itself whole. These check the rule rather than today's list:
 * every table the app stores rows in is either read into the copy or written
 * down in NOT_EXPORTED with the reason, every row that names the student comes
 * back, and no row that names anybody else does.
 */
import assert from "node:assert/strict";
import test from "node:test";

import {
  EXPORT_SELECTS,
  EXPORT_TABLES,
  NOT_EXPORTED,
  buildAccountExport,
  type ExportTable,
} from "../lib/account-export";
import { PAGE_SIZE } from "../lib/paged";
import { sources, tablesNamed } from "./source-scan";

import type { SupabaseClient } from "@supabase/supabase-js";

const ME = "11111111-1111-1111-1111-111111111111";
const SOMEONE_ELSE = "22222222-2222-2222-2222-222222222222";

type Row = Record<string, unknown>;

/** One `.from(...)` chain, as the export built it. */
type Ask = { table: string; select: string; filters: string[] };

function columnsOf(table: ExportTable): string[] {
  return EXPORT_SELECTS[table].split(",").map((c) => c.trim());
}

/**
 * Enough of PostgREST to answer honestly: it filters, it projects to the
 * selected columns, and it pages. Nothing here knows which table it is looking
 * at, so a filter the export gets wrong shows up as rows that came back rather
 * than as an assertion about the call.
 */
function fakeDb(
  tables: Record<string, Row[]>,
  asks: Ask[],
  broken: { table?: string; mode?: "error" | "throw" } = {},
): SupabaseClient {
  const db = {
    from(table: string) {
      if (broken.table === table && broken.mode === "throw") throw new Error("connection lost");
      const ask: Ask = { table, select: "", filters: [] };
      asks.push(ask);
      let rows = [...(tables[table] ?? [])];
      const q = {
        select(cols: string) {
          ask.select = cols;
          return q;
        },
        eq(col: string, value: unknown) {
          ask.filters.push(`eq:${col}`);
          rows = rows.filter((r) => r[col] === value);
          return q;
        },
        // PostgREST's own spelling: `col.eq.value`, terms separated by commas.
        or(expr: string) {
          ask.filters.push(`or:${expr}`);
          const terms = [...expr.matchAll(/([a-z_]+)\.eq\.([^,]*)/g)].map((m) => [m[1], m[2]]);
          rows = rows.filter((r) => terms.some(([col, value]) => String(r[col]) === value));
          return q;
        },
        order(col: string) {
          rows.sort((a, b) => String(a[col]).localeCompare(String(b[col])));
          return q;
        },
        range(from: number, to: number) {
          if (broken.table === table && broken.mode === "error") {
            return Promise.resolve({ data: null, error: { message: "read failed" } });
          }
          const cols = ask.select.split(",").map((c) => c.trim());
          const page = rows.slice(from, to + 1).map((r) => {
            const out: Row = {};
            for (const c of cols) if (c in r) out[c] = r[c];
            return out;
          });
          return Promise.resolve({ data: page, error: null });
        },
      };
      return q;
    },
  };
  return db as unknown as SupabaseClient;
}

/**
 * A row per exported table with the student's id in every column that can name
 * a person, plus the same row belonging to somebody else. Built from
 * EXPORT_SELECTS rather than written out, so a table added tomorrow is covered
 * the day it is added.
 */
function fixtures(owner: string, other: string): Record<string, Row[]> {
  const tables: Record<string, Row[]> = {};
  for (const table of EXPORT_TABLES) {
    const cols = columnsOf(table);
    const mine: Row = { id: `${table}-mine` };
    const theirs: Row = { id: `${table}-theirs` };
    for (const col of cols) {
      if (col === "id") continue;
      const personal = col === "user_id" || col === "friend_id";
      mine[col] = personal ? owner : `${table}.${col}`;
      theirs[col] = personal ? other : `${table}.${col}`;
    }
    // A table whose select never names a person is still filtered by user_id,
    // which the projection then drops — so the fixture has to carry the column
    // whether the file shows it or not.
    if (!("user_id" in mine)) {
      mine.user_id = owner;
      theirs.user_id = other;
    }
    tables[table] = [mine, theirs];
  }
  return tables;
}

const user = { id: ME, email: "me@example.com" };
const profile = { username: "me", plan: "free", language: "en" };

test("every table the app puts a student's rows in is either in the copy or written down as left out", () => {
  const named = tablesNamed(sources());
  assert.ok(named.size >= 10, `the scan found only ${named.size} tables, so it is not reading the app`);

  const exported = new Set<string>(EXPORT_TABLES);
  const unaccounted: string[] = [];
  for (const [table, files] of named) {
    if (exported.has(table) || table in NOT_EXPORTED) continue;
    unaccounted.push(`${table} (${files.slice(0, 3).join(", ")})`);
  }
  assert.deepEqual(
    unaccounted,
    [],
    "a table the app writes to is neither exported nor named in NOT_EXPORTED, so a copy of the account silently leaves it out:\n  " +
      unaccounted.join("\n  "),
  );

  for (const table of exported) {
    assert.ok(
      !(table in NOT_EXPORTED),
      `${table} is both exported and listed as not exported, so the file contradicts itself`,
    );
  }

  for (const [table, reason] of Object.entries(NOT_EXPORTED)) {
    assert.ok(
      named.has(table),
      `NOT_EXPORTED still explains ${table}, which the app no longer touches — a stale reason reads as a considered decision`,
    );
    assert.ok(
      reason.trim().length >= 60,
      `${table} is left out of a student's own data with ${reason.trim().length} characters of reason; say why`,
    );
  }
});

test("every row that names the student is in the copy, and no row that names anybody else", async () => {
  const asks: Ask[] = [];
  const { bundle, missing } = await buildAccountExport(
    fakeDb(fixtures(ME, SOMEONE_ELSE), asks),
    user,
    profile,
  );

  assert.deepEqual(missing, [], "nothing failed, so nothing should be named as missing");
  for (const table of EXPORT_TABLES) {
    const rows = bundle.data[table];
    assert.equal(
      rows.length,
      1,
      `${table}: the copy has ${rows.length} rows where one of the two fixtures is the student's`,
    );
    const got = JSON.stringify(rows[0]);
    assert.ok(!got.includes(SOMEONE_ELSE), `${table}: a copy of one account carries another account's row`);
  }
});

test("a friend list is whole in both directions", async () => {
  // The rule, not the column: a row that can name the student in more than one
  // place has to be looked for in all of them. `friends` is that shape — the
  // requests you sent are `user_id`, the ones you received are `friend_id` —
  // and filtering on the first alone drops every person who reached out first.
  const rows: Row[] = [
    { id: "sent", user_id: ME, friend_id: SOMEONE_ELSE, status: "accepted" },
    { id: "received", user_id: SOMEONE_ELSE, friend_id: ME, status: "pending" },
    { id: "strangers", user_id: SOMEONE_ELSE, friend_id: "33333333-3333-3333-3333-333333333333", status: "accepted" },
  ];
  const tables = { ...fixtures(ME, SOMEONE_ELSE), friends: rows };
  const asks: Ask[] = [];
  const { bundle } = await buildAccountExport(fakeDb(tables, asks), user, profile);

  const ids = bundle.data.friends.map((r) => (r as Row).id).sort();
  assert.deepEqual(ids, ["received", "sent"], "the copy is missing a side of the friend list");

  for (const table of EXPORT_TABLES) {
    const cols = columnsOf(table);
    const namesAPerson = cols.filter((c) => c === "user_id" || c === "friend_id");
    if (namesAPerson.length < 2) continue;
    const ask = asks.find((a) => a.table === table);
    assert.ok(ask, `${table} was never read`);
    for (const col of namesAPerson) {
      assert.ok(
        ask.filters.some((f) => f.includes(col)),
        `${table} can name the student in ${col} and the export never looks there`,
      );
    }
  }
});

test("the copy asks for what it says it asks for, one student at a time", async () => {
  const asks: Ask[] = [];
  await buildAccountExport(fakeDb(fixtures(ME, SOMEONE_ELSE), asks), user, profile);

  for (const table of EXPORT_TABLES) {
    const ask = asks.find((a) => a.table === table);
    assert.ok(ask, `${table} is in EXPORT_TABLES and was never read`);
    assert.equal(ask.select, EXPORT_SELECTS[table], `${table} was read with a different select`);
    assert.ok(ask.filters.length > 0, `${table} was read unfiltered — that is every account's rows, not this one's`);
    assert.ok(
      ask.filters.every((f) => f.includes("user_id") || f.includes("friend_id")),
      `${table} is filtered by something that is not a person: ${ask.filters.join(" ")}`,
    );
  }

  const read = new Set(asks.map((a) => a.table));
  for (const table of read) {
    assert.ok(
      (EXPORT_TABLES as readonly string[]).includes(table),
      `the export read ${table}, which is not one of the tables the file says it contains`,
    );
  }
});

test("an id in the copy that the copy cannot explain is not a copy", () => {
  // `card_progress`, `exam_dates` and `deepdives` are all rows about a pack.
  // A student who joined a shared pack owns none of it, so `packs` — filtered
  // to what they created — cannot account for those ids on its own, and a file
  // full of pack_ids that appear nowhere else is a file they cannot read.
  const referencesPack = EXPORT_TABLES.filter((t) => columnsOf(t).includes("pack_id"));
  if (referencesPack.length === 0) return;
  for (const needed of ["packs", "pack_members"] as const) {
    assert.ok(
      (EXPORT_TABLES as readonly string[]).includes(needed),
      `${referencesPack.join(", ")} carry pack ids and ${needed} is not in the copy, so nothing in the file says which packs those are`,
    );
  }
});

test("a table that did not come back whole is named, in the file and to the screen", async () => {
  for (const mode of ["error", "throw"] as const) {
    for (const table of EXPORT_TABLES) {
      const asks: Ask[] = [];
      const { bundle, missing } = await buildAccountExport(
        fakeDb(fixtures(ME, SOMEONE_ELSE), asks, { table, mode }),
        user,
        profile,
      );
      assert.deepEqual(missing, [table], `a ${mode} on ${table} was not reported as missing`);
      assert.deepEqual(bundle.incomplete, [table], `the file itself does not say ${table} is short`);
      assert.deepEqual(bundle.data[table], [], `${table} failed and the file still shows rows for it`);
      for (const other of EXPORT_TABLES) {
        if (other === table) continue;
        assert.equal(
          bundle.data[other].length,
          1,
          `one table failing took ${other} down with it — the tables that did answer should still be in the file`,
        );
      }
    }
  }
});

test("a table longer than one page is not cut off at one page", async () => {
  const many: Row[] = Array.from({ length: PAGE_SIZE + 7 }, (_, i) => ({
    id: `s${String(i).padStart(5, "0")}`,
    user_id: ME,
    studied_at: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`,
  }));
  const asks: Ask[] = [];
  const { bundle, missing } = await buildAccountExport(
    fakeDb({ ...fixtures(ME, SOMEONE_ELSE), study_sessions: many }, asks),
    user,
    profile,
  );
  assert.deepEqual(missing, []);
  assert.equal(
    bundle.data.study_sessions.length,
    PAGE_SIZE + 7,
    "a year of study days came back as the first page and the file said nothing",
  );
});
