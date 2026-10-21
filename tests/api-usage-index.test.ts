/**
 * The index every metered request in this app counts against.
 *
 * `api_usage` is the whole of the fair-use limiter: three predicates, one row
 * per API call, nothing ever deleted. Two things about that are worth a guard,
 * and neither shows up in a type check or in a test with a fake database.
 *
 * The first is that the index has to exist at all. db/api-usage-index.sql is a
 * file somebody pastes, so the only thing tying it to the code is that both are
 * in this repository — and the code is what changes. A fourth `.eq()` added to
 * the count tomorrow leaves the index a prefix of what the query needs, and
 * nothing anywhere says so; the count still returns the right number, it just
 * reads the table to get there.
 *
 * The second is the column order, which is not a matter of taste. A btree can
 * use a column only while every column before it was matched by equality — once
 * the scan becomes a range, everything after it is checked row by row. So
 * `(user_id, route, created_at)` answers the limiter's question by seeking
 * straight to it, and `(created_at, user_id, route)`, which looks like the same
 * index, starts at a moment and hand-filters everything since. Both are green in
 * every other sense.
 *
 * So both are derived: the predicates from the chains in lib/, the columns from
 * the DDL underneath the migration's prose. The prose explains the ordering at
 * some length, which is exactly why it is stripped before the match — a file can
 * argue for one order and then declare another.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { skipString, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TABLE = "api_usage";
const MIGRATION = "db/api-usage-index.sql";

/**
 * The rest of the statement beginning at `from` — up to the first `;` that is
 * neither inside a string nor inside a bracket the chain opened for itself.
 *
 * A fixed slice would do for the three chains in the tree today and would stop
 * doing it the moment one of them grew a line, which is a scan that reads less
 * than it was asked to and passes. A chain that is itself an argument ends at
 * the bracket that closes around it rather than at a `;` it never reaches.
 */
function statement(code: string, from: number): string {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "(" || c === "[" || c === "{") { depth++; continue; }
    if (c === ")" || c === "]" || c === "}") { if (--depth < 0) return code.slice(from, i); continue; }
    if (c === ";" && depth === 0) return code.slice(from, i);
  }
  return code.slice(from);
}

/** One read of the usage table, and the columns it constrains. */
type Read = {
  file: string;
  /**
   * Columns matched exactly — `.eq`, and also `.in` against a short fixed list.
   *
   * The route filter became an `.in` when a spent attempt whose output never
   * reached the student started being parked under a second route name instead
   * of deleted: the plan quota counts the one name, these two caps count both.
   * That is still an equality as far as this index is concerned. PostgreSQL
   * plans `col = ANY(array)` as a btree seek per value rather than a range, so
   * the column keeps its place ahead of the `created_at` bound below. Reading
   * only `.eq` scored this read as counting every route in the app at once and
   * failed the rule it was passing.
   */
  equals: string[];
  /** Columns used as a range bound or a sort order — the ones an index must carry last. */
  scans: string[];
};

/**
 * Every counting read of `api_usage` in the app.
 *
 * Reads only. The insert is the row being written and constrains nothing, and
 * the refund's delete finds its row by primary key — neither has anything to
 * say about this index, and both would enter the population below with an empty
 * predicate list and satisfy every rule in it by having no columns to check.
 */
function reads(): Read[] {
  const out: Read[] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(new RegExp(String.raw`\.from\(\s*"${TABLE}"\s*\)`, "g"))) {
      const chain = statement(code, m.index + m[0].length);
      if (!/\.select\(/.test(chain)) continue;
      out.push({
        file: rel,
        equals: [...chain.matchAll(/\.(?:eq|in)\(\s*"(\w+)"/g)].map((f) => f[1]),
        scans: [...chain.matchAll(/\.(?:gte|gt|lte|lt|order)\(\s*"(\w+)"/g)].map((f) => f[1]),
      });
    }
  }
  return out;
}

/**
 * The migration's statements, with the paragraphs above them removed.
 *
 * That file explains the column order in prose and shows the retention DELETE it
 * declines to run, both in comments. Reading it whole would let the statement
 * underneath order the columns some other way and still match, and would read a
 * destructive example as a destructive statement.
 */
const ddl = () => src(MIGRATION).split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

/** The index the migration creates, by name and by column order. */
function indexed(): { name: string; columns: string[] } {
  const m = /create index if not exists\s+(\w+)\s+on\s+public\.(\w+)\s*\(([^)]*)\)/.exec(ddl());
  assert.ok(m, `${MIGRATION} no longer creates an index`);
  assert.equal(m[2], TABLE, `the index is on ${m[2]}, which is not the table the limiter counts`);
  return { name: m[1], columns: m[3].split(",").map((c) => c.trim()).filter(Boolean) };
}

test("the scanner reads a chain and stops at the end of it", () => {
  // Every rule below is over whatever this returns, so a version of it that
  // returned the rest of the file — or nothing — would pass them all without
  // looking at anything. These are the inputs whose answers differ.
  const ask = (code: string) => statement(code, 0);
  assert.equal(ask('.eq("a", 1);.eq("b", 2)'), '.eq("a", 1)');
  assert.equal(ask('.eq("a", ";");x'), '.eq("a", ";")', "a semicolon inside a string is not the end");
  assert.equal(ask('.eq("a", f(1;2));x'), '.eq("a", f(1;2))', "nor one inside the call's own parens");
  assert.equal(ask('.eq("a", 1))'), '.eq("a", 1)', "a chain that is an argument ends at its own bracket");
  assert.equal(ask('.eq("a", 1)'), '.eq("a", 1)', "and one with no terminator is all of it");
});

test("the scan sees every count of the usage table, and no write", () => {
  // The floor. A rename that made this return nothing would leave every rule
  // below quietly true of an empty list.
  const found = reads();
  assert.ok(found.length >= 3, `only ${found.length} counting reads of ${TABLE} — the scan is not scanning`);
  for (const file of ["lib/rate-limit.ts", "lib/usage-month.ts"]) {
    assert.ok(found.some((r) => r.file === file), `${file} counts ${TABLE} and the scan didn't see it`);
  }

  // And what every one of them is: a count scoped to one account on one route.
  // A count missing either equality is a cap shared across every route in the
  // app, or across every account in it — both refuse people who did nothing.
  // It is also what makes the index below the right shape rather than a guess.
  //
  // One read is across every account on purpose, and it is not anybody's
  // allowance: the day's rows that lib/ai-budget.ts prices (w56). It is read
  // with the service role, remembered for 30 seconds, given 1.5 s and then
  // gone without, and the only people it can refuse are on the free plan on a
  // day the whole product has overspent. The index below does not lead with a
  // column it filters on, which is why it carries that deadline. A list of one,
  // like the all-time read further down: a second wide count has to argue for
  // itself here.
  //
  // Since w57 it reads the rows (route and account) a page at a time rather
  // than counting them, so it can leave paying accounts out and hold any one
  // account to a share. The pages are in `created_at` order, which is the
  // second mention of that column and still no column the index lacks.
  const wide = found.filter((r) => !r.equals.includes("user_id"));
  assert.deepEqual(
    wide.map((r) => [r.file, r.equals, r.scans]),
    [["lib/rate-limit.ts", ["route"], ["created_at", "created_at"]]],
    "the counts that name no account are not exactly the day budget's one",
  );
  for (const r of found.filter((r) => !wide.includes(r))) {
    assert.deepEqual([...r.equals].sort(), ["route", "user_id"], `${r.file} counts something wider`);
  }

  // Every count that decides an allowance is also over a window, because a cap
  // without one refuses somebody in September for what they did in March.
  //
  // Exactly one read is allowed to skip it, and it is not a cap: neverGenerated
  // asks whether this account has ever generated anything, which is a fact about
  // its whole history — a monthly window there would hand out a Pro-size first
  // pack every January. It is scoped by the same two equalities as the others,
  // so the index below serves it as a seek on its leading columns; it simply
  // stops before the third. It lives in lib/usage-month.ts, not beside the
  // limiter, because the server's isFirstFreePack and the pack screen's offer
  // both ask it. Anything else counting the whole table is a cap that has lost
  // its window, so this is a list of one rather than a rule relaxed.
  //
  // Since w67 there is a second, and it is not a cap either: boardAllowance
  // asks whether a free account has ever been shown a whole whiteboard, its
  // one, which is a fact about its whole history in the same way. Same two
  // equalities (user_id, route = 'board'), so the same seek. Nothing is
  // refused by it: the answer is a locked board under a reply that arrives.
  const allTime = found.filter((r) => !r.scans.includes("created_at"));
  assert.deepEqual(
    allTime.map((r) => r.file),
    ["lib/rate-limit.ts", "lib/usage-month.ts"],
    `${allTime.map((r) => r.file).join(", ")} counts with no window`,
  );
});

test("the index covers every predicate those counts apply, equalities first", () => {
  const { name, columns } = indexed();
  const at = (col: string) => columns.indexOf(col);

  for (const r of reads()) {
    for (const col of [...r.equals, ...r.scans]) {
      assert.notEqual(at(col), -1, `${r.file} constrains ${col} and ${name} doesn't carry it`);
    }
    // See the docblock. Once the scan is a range, what follows it in the index
    // is along for the ride and gets checked a row at a time — so a range column
    // ahead of an equality one is an index that looks complete and reads the
    // table anyway.
    for (const eq of r.equals) {
      for (const scan of r.scans) {
        assert.ok(
          at(eq) < at(scan),
          `${name} puts ${scan} before ${eq}, so ${r.file}'s count filters ${eq} by hand`,
        );
      }
    }
  }
});

test("the index carries no column those counts never ask about", () => {
  // The other direction. A column nobody filters on is width in every entry, on
  // an insert that happens once per API call, buying nothing.
  const asked = new Set(reads().flatMap((r) => [...r.equals, ...r.scans]));
  const { name, columns } = indexed();
  assert.deepEqual(
    columns.filter((c) => !asked.has(c)),
    [],
    `${name} indexes columns nothing filters on`,
  );
});

test("the migration is one a person can paste twice", () => {
  const file = src(MIGRATION);
  const sql = ddl();
  assert.match(file, /Safe to run more than once/);
  assert.match(sql, /create index if not exists/);

  // The way back out has to name the index the statement below it creates, or
  // it is a line somebody pastes at the wrong moment that quietly does nothing.
  const { name } = indexed();
  assert.match(file, new RegExp(String.raw`Reversible: drop index if exists public\.${name};`));

  // And nothing it runs destroys anything. The retention DELETE this file
  // describes is deliberately left as prose: those rows are the counter, and
  // removing one a count is still reading hands somebody back an attempt they
  // spent.
  assert.doesNotMatch(sql, /\b(?:delete|drop|truncate)\b/i, "an uncommented destructive statement");
});
