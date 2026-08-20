/**
 * The row db/profiles-unique.sql *keeps* is the row lib/profile.ts *shows*.
 *
 * tests/duplicate-profile-order.test.ts settled the app's half of this: whatever
 * duplicate rows come back for a student, the one drawn is decided by what is in
 * them and never by the order they arrived in. It checked the migration only for
 * the *columns* it ranks presence by — `["username", "avatar_url",
 * "customer_portal_url"]` — and that left the rest of the ORDER BY unread. Two
 * rungs of it disagreed with the app, and both of them cost the person who paid:
 *
 *   * `case plan when 'max' then 0 when 'pro' then 1 else 2 end` filed every
 *     plan name this build has not heard of with `free`. `planRank` ranks an
 *     unrecognised tier ABOVE max on purpose, and says why: a tier sold after
 *     this code shipped must not be locked out until PLAN_RANK catches up. So
 *     for a subscriber on such a tier with duplicate rows — the state this file
 *     exists to clean up — the app showed the tier and the migration's DELETE
 *     threw it away, keeping a `free` row instead. Permanently, silently, out of
 *     a file whose own header says a merge can never demote someone who paid.
 *   * `else 2` also swept up NULL and `''`, which are an absence rather than a
 *     tier; `planRank` puts those strictly below free, so a blank-plan row and a
 *     free row were tied for the SQL and ordered for the app.
 *
 * And `(customer_portal_url is not null)` was the odd one out among three
 * presence tests, the other two of which say `and <> ''`. An empty portal URL is
 * a link to nowhere, and it outranked a row carrying the student's real name.
 *
 * The consequence of any of these, short of the DELETE, is the one that whole
 * file is about: the app draws the student from one row, the migration keeps the
 * other, and their name and avatar change on the day somebody runs a SQL file.
 *
 * So the rule here is not "the plan is ranked thus". It is:
 *
 *   **for whatever duplicate rows a student has, the row the app shows is
 *   exactly the row the migration's ORDER BY keeps — every rung of it, parsed
 *   out of the migration rather than restated here.**
 *
 * A rung added to, removed from or reordered in the .sql fails this file rather
 * than quietly splitting the two implementations apart.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { compareProfileRows, readProfile } from "../lib/profile";
import { planRank } from "../lib/plan";
import { src } from "./source-scan";

type Row = Record<string, unknown>;

// ── the migration's ORDER BY, parsed ───────────────────────────────────────

/** `case plan …`, as the bucket each plan name falls in. Lower survives. */
type PlanCase = { absent: number; named: Record<string, number>; other: number };
/** `(col is not null [and col <> '']) desc` — the bracket is the whole term. */
type Presence = { column: string; nonEmpty: boolean };
/** The ORDER BY, in the order it is written. */
type Spec = { plan: PlanCase; presence: Presence[]; tail: string[] };

/**
 * The whole ranking clause, split into the terms the comma separates.
 *
 * Split rather than scanned for the pieces it expects, because "the terms are
 * these, in this order, and there are no others" is the claim that makes the
 * rest of this file a comparison of two complete implementations instead of a
 * comparison of the parts one of them happened to look for.
 */
function orderByTerms(): string[] {
  const sql = src("db/profiles-unique.sql");
  const start = sql.indexOf("row_number() over (");
  assert.ok(start >= 0, "the migration's row_number() moved");
  const clause = sql.slice(start, sql.indexOf(") as rn", start));
  const at = clause.indexOf("order by");
  assert.ok(at >= 0, "the migration's ranking clause has no order by");
  return clause
    .slice(at + "order by".length)
    .split(",")
    .map((term) => term.trim().replace(/\s+/g, " "))
    .filter((term) => term.length > 0);
}

function parseSpec(): Spec {
  const terms = orderByTerms();

  const caseTerm = terms[0];
  assert.match(caseTerm, /^case .* end$/, "the migration no longer ranks the plan first");
  const absent = /when plan is null or plan = '' then (\d+)/.exec(caseTerm);
  const other = /else (\d+) end$/.exec(caseTerm);
  assert.ok(absent, "the migration's plan case says nothing about a row with no plan");
  assert.ok(other, "the migration's plan case has no bucket for a name it doesn't know");
  const named: Record<string, number> = {};
  for (const m of caseTerm.matchAll(/when plan = '(\w+)' then (\d+)/g)) named[m[1]] = Number(m[2]);
  assert.ok(Object.keys(named).length > 0, "the migration's plan case names no plan");

  const presence: Presence[] = [];
  const tail: string[] = [];
  for (const term of terms.slice(1)) {
    const has = /^\((\w+) is not null( and \1 <> '')?\) desc$/.exec(term);
    if (has) {
      assert.equal(tail.length, 0, `the migration ranks by ${has[1]} after an asc term`);
      presence.push({ column: has[1], nonEmpty: Boolean(has[2]) });
      continue;
    }
    const asc = /^(\w+) asc$/.exec(term);
    assert.ok(asc, `the migration ranks duplicates by a term this file cannot read: "${term}"`);
    tail.push(asc[1]);
  }

  return { plan: { absent: Number(absent[1]), named, other: Number(other[1]) }, presence, tail };
}

const SPEC = parseSpec();

// ── the migration, run in TypeScript ───────────────────────────────────────

/** Postgres `asc`: NULLS LAST, and a bigint compares as a number. */
function sqlAsc(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (typeof a === "number" && typeof b === "number") return a < b ? -1 : a > b ? 1 : 0;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function planBucket(plan: unknown, spec: PlanCase): number {
  if (typeof plan !== "string" || plan === "") return spec.absent;
  return spec.named[plan] ?? spec.other;
}

/** `(col is not null [and col <> ''])`, exactly as the parsed term spells it. */
const present = (row: Row, term: Presence) =>
  row[term.column] !== null && row[term.column] !== undefined &&
  (!term.nonEmpty || row[term.column] !== "");

/** `row_number() = 1` under `spec`: negative means `a` is the row kept. */
function migrationCompare(a: Row, b: Row, spec: Spec): number {
  const byPlan = planBucket(a.plan, spec.plan) - planBucket(b.plan, spec.plan);
  if (byPlan !== 0) return byPlan;
  for (const term of spec.presence) {
    // `desc` on a boolean: true first, which is 0 before 1 ascending.
    const byPresence = Number(present(b, term)) - Number(present(a, term));
    if (byPresence !== 0) return byPresence;
  }
  for (const column of spec.tail) {
    const byTail = sqlAsc(a[column], b[column]);
    if (byTail !== 0) return byTail;
  }
  return 0;
}

/** The row the DELETE spares, or null when the ORDER BY cannot tell them apart. */
function migrationKeeps(rows: readonly Row[], spec: Spec): Row | null {
  const kept = rows.reduce((best, row) => (migrationCompare(row, best, spec) < 0 ? row : best));
  return rows.some((row) => row !== kept && migrationCompare(row, kept, spec) === 0) ? null : kept;
}

/** The clause as it stood before this unit — the answer that has to be caught. */
const BEFORE: Spec = {
  plan: { absent: 2, named: { max: 0, pro: 1 }, other: 2 },
  presence: [
    { column: "username", nonEmpty: true },
    { column: "avatar_url", nonEmpty: true },
    { column: "customer_portal_url", nonEmpty: false },
  ],
  tail: ["created_at", "id"],
};

// ── a client that answers with exactly the rows it was given ───────────────

function clientOf(rows: Row[]) {
  const result = { data: rows, error: null as PostgrestError | null };
  const chain = {
    eq: () => chain,
    in: () => chain,
    then: (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res),
  };
  return { from: () => ({ select: () => chain }) } as unknown as SupabaseClient;
}

const shows = async (rows: Row[]) => (await readProfile<Row>(clientOf(rows), "u", "*")).row;

// ── the corpus ─────────────────────────────────────────────────────────────

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * `titan` and `ultra` are the point of this pool: a plan name sold after this
 * build shipped is not hypothetical, it is the case lib/plan.ts was written
 * around. `null` and `""` are here because a profile row can carry either and
 * neither is a tier.
 */
const PLANS_POOL = [null, "", "free", "free", "pro", "max", "titan", "ultra"];
const USERNAMES = ["", "ana", null, "bo", "", "cai"];
const AVATARS = ["", "https://cdn/a.png", null, "https://cdn/b.png", ""];
/** Weighted towards `""`, which is the value the two clauses disagree about. */
const PORTALS = [null, "", "", "https://portal/x", null];
/** ISO-8601 UTC, so a string compare is a chronological one. Null: never set. */
const CREATED = [
  "2026-01-04T09:00:00Z", "2026-01-04T09:00:00Z",
  "2026-02-11T22:30:00Z", "2026-03-01T00:00:00Z", null,
];

const POOLS: Record<string, readonly unknown[]> = {
  plan: PLANS_POOL,
  username: USERNAMES,
  avatar_url: AVATARS,
  customer_portal_url: PORTALS,
  created_at: CREATED,
};

const FIELDS = ["plan", "username", "avatar_url", "customer_portal_url", "created_at"];

/**
 * One student's duplicate rows, as the table holds them.
 *
 * Every column, because the migration reads the table rather than a column list
 * — and distinct `id`s, because `id` is the primary key and it is the last rung
 * of the ORDER BY, so real duplicates are always something the SQL can decide.
 *
 * Half of them are near-duplicates: one row, copied, at most one column moved.
 * Rows drawn independently nearly always differ on the plan, so a corpus of
 * those alone would never reach the rungs below it.
 */
function duplicates(rnd: () => number, seq: number): Row[] {
  const pick = (field: string) => POOLS[field][Math.floor(rnd() * POOLS[field].length)];
  const anyRow = (): Row => {
    const row: Row = { user_id: "u" };
    for (const field of FIELDS) row[field] = pick(field);
    return row;
  };

  const count = 2 + Math.floor(rnd() * 3);
  const base = anyRow();
  const nearly = rnd() < 0.5;
  const moving = FIELDS[Math.floor(rnd() * FIELDS.length)];
  const rows: Row[] = [base];
  for (let i = 1; i < count; i++) {
    const row = nearly ? { ...base } : anyRow();
    if (nearly && rnd() < 0.65) row[moving] = pick(moving);
    if (nearly) row.created_at = pick("created_at");
    rows.push(row);
  }
  // Own key each, allocated out of order so `id asc` is not arrival order.
  const ids = rows.map((_, i) => (seq * 100 + i * 7) % 97 + 3);
  return rows.map((row, i) => ({ ...row, id: ids[i] }));
}

const CASES: Row[][] = (() => {
  const rnd = rng(20260819);
  return Array.from({ length: 260 }, (_, i) => duplicates(rnd, i + 1));
})();

/** Every order the rows could have come back in. Four rows is 24 of them. */
function orderings<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i++) {
    for (const rest of orderings(items.filter((_, j) => j !== i))) out.push([items[i], ...rest]);
  }
  return out;
}

// ── the corpus still tells the two answers apart ───────────────────────────

test("the migration's ranking clause is read whole, not in the parts this file expected", () => {
  // Otherwise "the two agree" is a claim about the rungs this parser happened
  // to look for, and a rung added to the .sql splits them in silence.
  const terms = orderByTerms();
  assert.equal(
    terms.length,
    1 + SPEC.presence.length + SPEC.tail.length,
    `the migration ranks duplicates by ${terms.length} terms and this file reads ` +
      `${1 + SPEC.presence.length + SPEC.tail.length} of them`,
  );
  assert.deepEqual(SPEC.presence.map((p) => p.column), ["username", "avatar_url", "customer_portal_url"]);
  assert.deepEqual(SPEC.tail, ["created_at", "id"]);
  // Each presence term tests for emptiness, not merely for a NULL. `''` in any
  // of the three is a column that says nothing, and the app has always read it
  // that way; `customer_portal_url` was the one that didn't.
  assert.deepEqual(SPEC.presence.map((p) => p.nonEmpty), [true, true, true]);
});

test("the duplicates being checked still catch the clause that shipped before this", () => {
  const moved = CASES.filter((rows) => {
    const now = migrationKeeps(rows, SPEC);
    const before = migrationKeeps(rows, BEFORE);
    return now !== null && before !== null && JSON.stringify(now) !== JSON.stringify(before);
  });
  assert.ok(moved.length >= 60, `only ${moved.length}/260 cases were merged differently before`);

  // Each edge separately, so a corpus that drifts can't satisfy the total by
  // exercising one of them twice as hard.
  const decidedByPlanBefore = (rows: readonly Row[], keep: (a: number, b: number) => boolean) =>
    rows.some((a) => rows.some((b) => keep(planBucket(a.plan, BEFORE.plan), planBucket(b.plan, BEFORE.plan))));

  const unrecognised = CASES.filter(
    (rows) =>
      rows.some((r) => typeof r.plan === "string" && r.plan !== "" && planRank(r.plan) > planRank("max")) &&
      rows.some((r) => planRank(r.plan) <= planRank("max")) &&
      // and the old clause could not tell them apart, or preferred the wrong one
      decidedByPlanBefore(rows, (a, b) => a === b),
  );
  assert.ok(unrecognised.length >= 40, `only ${unrecognised.length}/260 cases hold a tier this build doesn't know`);

  const absent = CASES.filter(
    (rows) =>
      rows.some((r) => r.plan === null || r.plan === "") && rows.some((r) => r.plan === "free"),
  );
  assert.ok(absent.length >= 25, `only ${absent.length}/260 cases put a blank plan beside a free one`);

  // The rung the two clauses disagreed about, with the plan tied above it.
  const portal = CASES.filter((rows) => {
    const contenders = rows.filter((r) => planBucket(r.plan, SPEC.plan) === Math.min(...rows.map((x) => planBucket(x.plan, SPEC.plan))));
    const same = (col: string) => new Set(contenders.map((r) => present(r, { column: col, nonEmpty: true }))).size === 1;
    return contenders.length > 1 && same("username") && same("avatar_url") &&
      contenders.some((r) => r.customer_portal_url === "") && contenders.some((r) => r.customer_portal_url === null);
  });
  assert.ok(portal.length >= 8, `only ${portal.length}/260 cases come down to an empty portal URL beside a missing one`);

  // And the rungs below, or the tail is being taken on trust.
  const key = (r: Row) => JSON.stringify([planBucket(r.plan, SPEC.plan), ...SPEC.presence.map((p) => present(r, p))]);
  const byAge = CASES.filter((rows) => {
    const tied = rows.filter((r) => key(r) === key(migrationKeeps(rows, SPEC)!));
    return tied.length > 1 && new Set(tied.map((r) => String(r.created_at))).size > 1;
  });
  assert.ok(byAge.length >= 20, `only ${byAge.length}/260 cases come down to which row is older`);
  const byId = CASES.filter((rows) => {
    const tied = rows.filter((r) => key(r) === key(migrationKeeps(rows, SPEC)!));
    return tied.length > 1 && new Set(tied.map((r) => String(r.created_at))).size === 1;
  });
  assert.ok(byId.length >= 10, `only ${byId.length}/260 cases come down to the primary key`);
});

test("every generated case is one the migration can actually decide", () => {
  // `id` is the last rung and it is a primary key, so a tie all the way down is
  // a case the corpus invented rather than one the table can hold. If any
  // appeared, "the app agrees with the migration" would be vacuous for them.
  for (const rows of CASES) {
    assert.equal(new Set(rows.map((r) => r.id)).size, rows.length, "two rows share a primary key");
    assert.notEqual(migrationKeeps(rows, SPEC), null, "the migration cannot choose between these rows");
  }
});

// ── the rule ───────────────────────────────────────────────────────────────

test("the row the app shows is the row the migration keeps", async () => {
  for (const rows of CASES) {
    const kept = migrationKeeps(rows, SPEC)!;
    for (const order of orderings(rows)) {
      assert.deepEqual(
        await shows(order),
        kept,
        "lib/profile.ts draws the student from one row and db/profiles-unique.sql keeps another, " +
          "so their name and avatar change on the day somebody runs the migration",
      );
    }
  }
});

test("the comparator and the migration order every pair of rows the same way", async () => {
  // The stronger form: not just which row wins, but the whole order. A merge
  // keeping row 1 while the app shows row 1 can still disagree about rows 2 and
  // 3, and `readProfiles` hands the loser to a caller that re-ranks it.
  const sign = (n: number) => (n < 0 ? -1 : n > 0 ? 1 : 0);
  for (const rows of CASES) {
    for (const a of rows) {
      for (const b of rows) {
        if (a === b) continue;
        assert.equal(
          sign(compareProfileRows(a, b)),
          sign(migrationCompare(a, b, SPEC)),
          `the app and the migration order these two rows differently: ${JSON.stringify([a, b])}`,
        );
      }
    }
  }
});

test("the merge never throws away the row on the strongest plan", async () => {
  // The harm with a face on it, stated in the app's own terms rather than in
  // the SQL's buckets — `planRank` is what decides whether a student gets what
  // they paid for, and a tier it doesn't recognise ranks above max on purpose.
  let wouldHaveDemoted = 0;
  for (const rows of CASES) {
    const strongest = rows.reduce((best, r) => (planRank(r.plan) > planRank(best.plan) ? r : best));
    const kept = migrationKeeps(rows, SPEC)!;
    assert.equal(
      planRank(kept.plan),
      planRank(strongest.plan),
      `the merge keeps ${JSON.stringify(kept.plan)} and deletes ${JSON.stringify(strongest.plan)}`,
    );
    const before = migrationKeeps(rows, BEFORE);
    if (before && planRank(before.plan) < planRank(strongest.plan)) wouldHaveDemoted++;
  }
  assert.ok(
    wouldHaveDemoted >= 30,
    `only ${wouldHaveDemoted}/260 cases were a demotion before, so this property has no teeth`,
  );
});

test("the plan buckets in the SQL and planRank are the same ordering", () => {
  // Read both ways round over every plan value the app can meet, because the
  // numbers are deliberately different — the SQL ranks ascending and keeps the
  // lowest, `planRank` ranks ascending and keeps the highest — and it is only
  // the ordering the two have to share.
  const values = [...PLANS_POOL, "max", "pro", "free", "enterprise", undefined];
  // `planRank` answers Infinity for a name it doesn't know, and Infinity minus
  // Infinity is NaN — which is neither less than nor greater than zero. So the
  // two ranks are compared rather than subtracted, the same way lib/profile.ts
  // does it, or the pairs this test exists for would compare "no answer".
  const sign = (n: number) => (n < 0 ? -1 : n > 0 ? 1 : 0);
  const opposite = (n: number) => (n === 0 ? 0 : -n);
  for (const a of values) {
    for (const b of values) {
      const sql = sign(planBucket(a, SPEC.plan) - planBucket(b, SPEC.plan));
      const app = planRank(a) < planRank(b) ? -1 : planRank(a) > planRank(b) ? 1 : 0;
      assert.equal(sql, opposite(app), `the SQL and planRank disagree about ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
    }
  }
  // And the two edges named in lib/plan.ts, so the sweep above cannot be
  // satisfied by a pool that never contains them.
  assert.ok(planBucket("titan", SPEC.plan) < planBucket("max", SPEC.plan), "an unknown tier ranks below max in the SQL");
  assert.ok(planBucket(null, SPEC.plan) > planBucket("free", SPEC.plan), "no plan ranks level with free in the SQL");
});
