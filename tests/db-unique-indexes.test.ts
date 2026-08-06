/**
 * The unique indexes in `db/`, held to the app that depends on them.
 *
 * A unique index is the one kind of migration whose absence is invisible. Every
 * other thing in `db/` adds a column, and code that reads a column which isn't
 * there fails loudly the first time anyone looks. An index that was never
 * created fails by *not happening*: the duplicate row it was meant to prevent
 * gets written, and every read carries on returning something.
 *
 * `pack_members` is the case this file was written for, and it is worth being
 * exact about which way it went. The join handler in
 * app/api/invite/[token]/route.ts has always caught Postgres error 23505 — the
 * unique violation — and treated it as "they were already in the pack, which is
 * a success from here". Nothing in `db/` declared a key on that table, which
 * read as a recovery path for a constraint that could not fire. It wasn't: the
 * table was created in the Supabase dashboard with `unique (pack_id, user_id)`
 * on it and has had the key all along. The defect was that the repo had no
 * record of it, and the first fix written from that reading added a *second*
 * unique index on the same two columns — a write on every join, enforcing
 * nothing the first one didn't.
 *
 * So the limit is the lesson, not a footnote to it. This repo is not the whole
 * schema, and "no unique index in `db/`" does not mean "no unique index" — it
 * means nobody can check. A test asserting every table declares its key here
 * would be asserting against a partial view and failing on tables that are
 * fine. The direction that works is the other one: for the rules this repo
 * *does* declare, check they describe the app that exists — right table,
 * columns the app actually uses. An index on a table nobody reads, or on a
 * column named slightly wrong, is a migration that runs clean and enforces
 * nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sources, tablesNamed } from "./source-scan";

const ROOT = join(import.meta.dirname, "..");
const DB = join(ROOT, "db");

type Index = { file: string; name: string; table: string; columns: string[] };

/**
 * Every uniqueness rule `db/` declares, as the thing it actually constrains.
 *
 * Two spellings, because SQL has two and they are not interchangeable. A
 * standalone `create unique index` enforces the rule; `alter table … add
 * constraint … unique` enforces the same rule *and* gives it a name the
 * database will hand back in an error and accept in a later `drop constraint`.
 * Where a table was created outside this repo with its key already on it, the
 * constraint form is the only one that can be written down here without adding
 * a second, redundant index beside the first — which is a mistake this file's
 * own history contains.
 */
function uniqueIndexes(): Index[] {
  const out: Index[] = [];
  // `\s+` rather than a space throughout: these are written across two lines as
  // often as one, and a pattern that only matches the one-line form would find
  // nothing in exactly the file that most needs reading.
  const FORMS = [
    // create unique index [if not exists] <name> on <table> (<columns>)
    { re: /create\s+unique\s+index\s+(?:if\s+not\s+exists\s+)?(\w+)\s+on\s+(\w+)\s*\(([^)]*)\)/gi,
      at: { name: 1, table: 2, columns: 3 } },
    // alter table <table> add constraint <name> unique (<columns>)
    { re: /alter\s+table\s+(?:only\s+)?(\w+)\s+add\s+constraint\s+(\w+)\s+unique\s*\(([^)]*)\)/gi,
      at: { table: 1, name: 2, columns: 3 } },
  ];

  for (const file of readdirSync(DB).filter((f) => f.endsWith(".sql"))) {
    const sql = readFileSync(join(DB, file), "utf8");
    for (const { re, at } of FORMS) {
      for (const m of sql.matchAll(re)) {
        const columns = m[at.columns]
          .split(",")
          // `order by`-style modifiers are legal inside an index and carry no
          // column name: `(next_review asc nulls last)` is one column, not four.
          .map((c) => c.trim().split(/\s+/)[0])
          .filter(Boolean);
        out.push({ file, name: m[at.name], table: m[at.table], columns });
      }
    }
  }
  return out;
}

test("every unique index in db/ constrains a table this app uses", () => {
  const tables = tablesNamed();
  const orphans = uniqueIndexes()
    .filter((i) => !tables.has(i.table))
    .map((i) => `db/${i.file}: ${i.name} is on "${i.table}", which no .from() names`);
  assert.deepEqual(orphans, []);
});

test("every unique index in db/ names columns the app actually uses", () => {
  // Checked against the files that name the table, not the whole tree: `plan`
  // and `token` and `user_id` appear all over this codebase, so a tree-wide
  // search would confirm any column name that happens to exist somewhere and
  // catch nothing. The files that touch a table are where its column names have
  // to be real.
  //
  // A column counts as used if it is filtered on, selected, or written — all
  // three are the app agreeing the column exists under that name. Getting this
  // wrong is the quiet failure: `create unique index … on card_progress
  // (user_id, pack_id, card_idx)` runs without complaint against a table whose
  // column is `card_index`… except it doesn't, it errors — but a column that
  // exists and is simply not the one the app keys by, like indexing
  // study_sessions on `created_at` when the app writes `studied_at`, applies a
  // constraint that is real, wrong, and silent.
  const tables = tablesNamed();
  const byFile = new Map(sources());
  const wrong: string[] = [];

  for (const index of uniqueIndexes()) {
    const files = tables.get(index.table);
    if (!files) continue; // reported by the test above; not this test's failure
    const text = files.map((f) => byFile.get(f) ?? "").join("\n");
    for (const column of index.columns) {
      if (new RegExp(`\\b${column}\\b`).test(text)) continue;
      wrong.push(
        `db/${index.file}: ${index.name} keys "${index.table}" by "${column}", ` +
          `which never appears in ${files.join(", ")}`,
      );
    }
  }
  assert.deepEqual(wrong, []);
});

test("the index scan is still finding the indexes", () => {
  // The two tests above are both "nothing was wrong" assertions, and an empty
  // list satisfies those whether the scan read five indexes or none. If the way
  // these files are written drifts past the pattern — a `create unique index
  // concurrently`, a quoted "table" name, a constraint written as `alter table
  // … add unique` instead — both go green while checking nothing.
  //
  // So: every db/ file that mentions creating a unique index has to yield one.
  // That is the same claim, made where it can fail.
  const parsed = uniqueIndexes();
  // Both spellings, or the check only guards the spelling it already reads: a
  // file rewritten from `create unique index` to `alter table … add constraint
  // … unique` drops out of the population *and* out of the results, so the
  // comparison holds between two empty sets and reports nothing. Uniqueness
  // declared in SQL this scan cannot parse is the failure being described.
  const declares = /create\s+unique\s+index|alter\s+table[\s\S]{0,200}?\bunique\s*\(/i;
  const declaring = readdirSync(DB)
    .filter((f) => f.endsWith(".sql"))
    .filter((f) => declares.test(readFileSync(join(DB, f), "utf8")));

  const silent = declaring.filter((f) => !parsed.some((i) => i.file === f));
  assert.deepEqual(silent, [], "a db/ file declares uniqueness in a form the scan can't read");
  assert.ok(declaring.length > 0, "no db/ file declares a unique index — the pattern stopped matching");
});

test("the tables the app de-duplicates by hand are the ones with a key", () => {
  // The narrow version of the thing this file exists for, aimed at the one
  // table it caught. `pack_members` is keyed by the pair the invite route
  // inserts and the roster reads; if that key is dropped or renamed away, the
  // 23505 branch in the join handler goes dead and the only sign is a
  // membership list that de-duplicates rows nobody expected.
  //
  // Exactly one, not at least one, and that is the half this test learned the
  // hard way: `db/` briefly declared the same pair twice, once as a constraint
  // and once as an index beside it. Two rules that agree are not twice the
  // safety, they are one rule and one write on every join.
  const members = uniqueIndexes().filter((i) => i.table === "pack_members");
  assert.equal(members.length, 1, "pack_members should be keyed once in db/, not zero or twice");
  assert.deepEqual(
    [...members[0].columns].sort(),
    ["pack_id", "user_id"],
    "pack_members' key has to be the pair the invite route joins on",
  );
});
