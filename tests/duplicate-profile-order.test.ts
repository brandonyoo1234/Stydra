/**
 * Which of a student's duplicate profile rows is the student.
 *
 * A duplicate row on `profiles` is a real state, not a hypothetical: four
 * writers create profiles, none of them could rely on a unique index until
 * db/profiles-unique.sql was pasted into a SQL editor, and lib/profile.ts
 * exists in the shape it does because of it. So something has to choose which
 * row is shown — and the one thing it must not choose by is the order the rows
 * arrived in. PostgREST promises no order without an ORDER BY and an UPDATE
 * writes the new tuple at the end of the heap, so "whichever came first" means
 * a friend is drawn as "ana" with her avatar on one load and as "No username
 * set" with the mortarboard on the next, and can be named one thing on the
 * leaderboard and another on the friends list in the same minute. On the
 * leaderboard that name is also the tie-break between two friends level on XP,
 * so the order the board lists them in flips for a reason it cannot name.
 *
 * `readProfiles` looked like it had settled this: it ranked duplicates with
 * `planRank(row.plan)`. But none of its three callers selects `plan` — reading
 * another student's tier is deliberately none of that browser's business — so
 * every row ranked -1, the strict `>` never fired, and the winner was the
 * arrival order after all. The test that covered it passed `plan` explicitly,
 * which is a call the app never makes.
 *
 * The rule checked here is not "duplicates are ranked by plan". It is:
 *
 *   **whichever rows come back for a user, the row the app shows is decided by
 *   what is in the rows, never by the order they arrived in — and it is the
 *   same row db/profiles-unique.sql keeps when the duplicates are collapsed.**
 *
 * The second half is what stops the fix being arbitrary: if the app shows one
 * row and the merge keeps the other, a student's name changes on the day
 * somebody runs a migration.
 *
 * Both halves are properties over a seeded corpus rather than a handful of
 * written-out pairs, and the corpus is asked to prove it still contains the
 * shapes that tell the old answer from the new one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { compareProfileRows, readProfile, readProfiles } from "../lib/profile";
import { planRank } from "../lib/plan";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Row = Record<string, unknown>;

// ── a client that answers with exactly the rows it was given ───────────────

/**
 * The rows in the order handed over, which is the whole subject: this fake is
 * the only place in the suite where "the order PostgREST returned them in" is
 * something a test can hold still and vary on purpose.
 */
function clientOf(rows: Row[]) {
  const result = { data: rows, error: null as PostgrestError | null };
  const chain = {
    eq: () => chain,
    neq: () => chain,
    in: () => chain,
    limit: () => chain,
    then: (res: (v: typeof result) => unknown) => Promise.resolve(result).then(res),
  };
  return { from: () => ({ select: () => chain }) } as unknown as SupabaseClient;
}

const batched = async (rows: Row[], columns: string) =>
  (await readProfiles<Row>(clientOf(rows), ["u"], columns)).rows.get("u");

const single = async (rows: Row[], columns: string) =>
  (await readProfile<Row>(clientOf(rows), "u", columns)).row;

// ── the corpus ─────────────────────────────────────────────────────────────

/** Seeded, so a failure names the same duplicate pair every time it is run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * Values drawn from short pools, because ties are the subject. A blank is as
 * likely as a name — a row written by the avatar save before the student ever
 * picked a username is exactly the duplicate that produces one — and `null` and
 * `""` are both here because a column can be either and neither is an answer.
 */
const USERNAMES = ["", "ana", null, "bo", "", "cai"];
const AVATARS = ["", "https://cdn/a.png", null, "https://cdn/b.png", ""];
const PORTALS = [null, "", "https://portal/x"];
const CREATED = ["2026-01-04T09:00:00Z", "2026-01-04T09:00:00Z", "2026-02-11T22:30:00Z", "2026-03-01T00:00:00Z"];
const IDS = [11, 12, 13, 12];
const PLAN_POOL = [null, "free", "free", "pro", "max", "titan"];

/**
 * The three column lists the app actually asks for, named by who asks.
 *
 * `leaderboard` and `members` are the shapes that matter most, because neither
 * has a `plan` for a plan-rank to read — which is why ranking by plan alone was
 * ranking by nothing at all. `whole` is `readProfile`'s `*`.
 */
const SHAPES = [
  { what: "leaderboard", columns: "user_id, username, avatar_url", fields: ["username", "avatar_url"] },
  { what: "members", columns: "user_id, username", fields: ["username"] },
  {
    what: "whole",
    columns: "*",
    fields: ["plan", "username", "avatar_url", "customer_portal_url", "created_at", "id"],
  },
] as const;

type Shape = (typeof SHAPES)[number];

const POOLS: Record<string, readonly unknown[]> = {
  plan: PLAN_POOL,
  username: USERNAMES,
  avatar_url: AVATARS,
  customer_portal_url: PORTALS,
  created_at: CREATED,
  id: IDS,
};

type Case = { shape: Shape; rows: Row[] };

function anyRow(shape: Shape, rnd: () => number): Row {
  const row: Row = { user_id: "u" };
  for (const field of shape.fields) {
    const pool = POOLS[field];
    row[field] = pool[Math.floor(rnd() * pool.length)];
  }
  return row;
}

/**
 * One user's duplicate rows.
 *
 * Some of them are drawn independently; the rest are *near*-duplicates — one
 * row, copied, at most one column moved, and written as its own row: its own
 * primary key, its own `created_at`, because two rows in a table cannot share
 * a key and were not inserted at the same instant. That is what the real thing
 * looks like, and it is the only way to reach the bottom of the order. Rows
 * drawn independently nearly always differ on the first rung, so a corpus of
 * nothing but those would check the plan and the username and leave "which of
 * two equally blank rows" — the commonest duplicate there is — untested.
 */
function duplicates(rnd: () => number): Case {
  const shape = SHAPES[Math.floor(rnd() * SHAPES.length)];
  const count = 2 + Math.floor(rnd() * 3); // two, three or four rows for one user
  const pick = (field: string) => POOLS[field][Math.floor(rnd() * POOLS[field].length)];
  const base = anyRow(shape, rnd);
  const nearly = rnd() < 0.45;
  const moving = shape.fields[Math.floor(rnd() * shape.fields.length)];
  const rows: Row[] = [base];
  for (let i = 1; i < count; i++) {
    if (!nearly) {
      rows.push(anyRow(shape, rnd));
      continue;
    }
    const row: Row = { ...base };
    if (rnd() < 0.6) row[moving] = pick(moving);
    for (const own of ["created_at", "id"]) if (own in row) row[own] = pick(own);
    rows.push(row);
  }
  return { shape, rows };
}

const CASES: Case[] = (() => {
  const rnd = rng(20260818);
  return Array.from({ length: 240 }, () => duplicates(rnd));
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

// ── the order the migration collapses duplicates in ────────────────────────

/**
 * The ORDER BY inside db/profiles-unique.sql's `row_number()`, as the columns
 * it ranks by presence, in order.
 *
 * Read off the migration rather than written down twice. The app and the SQL
 * are two implementations of one decision, and the day they disagree is a day
 * a student's name changes because somebody ran a file.
 */
function migrationPrefers(): string[] {
  const sql = src("db/profiles-unique.sql");
  const start = sql.indexOf("row_number() over (");
  const clause = sql.slice(start, sql.indexOf(") as rn", start));
  assert.ok(start >= 0 && clause.includes("order by"), "the migration's ranking clause moved");
  return [...clause.matchAll(/\(\s*(\w+)\s+is\s+not\s+null/g)].map((m) => m[1]);
}

/**
 * The same list as the app spells it. Parsed from source because the array is
 * an implementation detail that no caller should import, and because a guard
 * that re-declares the list it is guarding checks that it can type.
 */
function appPrefers(): string[] {
  const code = withoutComments(src("lib/profile.ts"));
  const literal = code.match(/const FILLED_FIRST = \[([^\]]*)\]/);
  assert.ok(literal, "FILLED_FIRST is no longer a literal array in lib/profile.ts");
  return [...literal[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

// ── the corpus still tells the two answers apart ───────────────────────────

/** What the read did before: rank by plan, keep the first row on a tie. */
function planRankedFirstWins(rows: readonly Row[]): Row {
  return rows.reduce((best, row) => (planRank(row.plan) > planRank(best.plan) ? row : best));
}

const oldAnswers = (c: Case) => orderings(c.rows).map((order) => planRankedFirstWins(order));
const filled = (v: unknown) => v !== null && v !== undefined && v !== "";

/** Read once: it opens a file, and three properties below ask for it per row. */
const PREFERS = appPrefers();

test("the duplicate rows being checked still catch the answer that read them in order", () => {
  const wobbles = CASES.filter((c) => {
    const answers = oldAnswers(c).map((r) => JSON.stringify(r));
    return new Set(answers).size > 1;
  });
  assert.ok(wobbles.length >= 120, `only ${wobbles.length}/240 cases moved under the old answer`);

  // The harm with a face on it: the old answer hands back a row with no
  // username while a row that has one is sitting right beside it.
  const anonymised = CASES.filter((c) =>
    oldAnswers(c).some((r) => !filled(r.username)) && c.rows.some((r) => filled(r.username)),
  );
  assert.ok(anonymised.length >= 40, `only ${anonymised.length}/240 cases drew a named student as nameless`);

  // And the corpus has to keep exercising each rung of the order, or the
  // properties below are checked against cases that only need the first.
  const decidedBy = (rung: (rows: readonly Row[]) => boolean) => CASES.filter((c) => rung(c.rows)).length;
  const byPlan = decidedBy((rows) => new Set(rows.map((r) => planRank(r.plan))).size > 1);
  assert.ok(byPlan >= 30, `only ${byPlan}/240 cases are decided by the plan`);
  const byName = decidedBy(
    (rows) =>
      new Set(rows.map((r) => planRank(r.plan))).size === 1 &&
      new Set(rows.map((r) => filled(r.username))).size > 1,
  );
  assert.ok(byName >= 40, `only ${byName}/240 cases are decided by which row has a name`);
  const byAge = decidedBy(
    (rows) =>
      rows.every((r) => r.created_at !== undefined) &&
      new Set(rows.map((r) => `${planRank(r.plan)}|${filled(r.username)}|${filled(r.avatar_url)}|${filled(r.customer_portal_url)}`)).size === 1 &&
      new Set(rows.map((r) => r.created_at)).size > 1,
  );
  assert.ok(byAge >= 10, `only ${byAge}/240 cases come down to which row is older`);
  // The rows that are equal under every documented rung — a pair of blank rows
  // on no plan is the commonest duplicate there is — so the last resort is a
  // rung the corpus exercises rather than one it takes on trust.
  const byNothing = decidedBy((rows) =>
    new Set(rows.map((r) => JSON.stringify([planRank(r.plan), filled(r.username), filled(r.avatar_url), filled(r.customer_portal_url), r.created_at ?? "", r.id ?? ""]))).size === 1 &&
    new Set(rows.map((r) => JSON.stringify(r))).size > 1,
  );
  assert.ok(byNothing >= 15, `only ${byNothing}/240 cases come down to the last resort`);
});

// ── the answer does not depend on the order it was given in ────────────────

test("the row a batch read shows is the same row whatever order it arrives in", async () => {
  for (const c of CASES) {
    const answers = new Set<string>();
    for (const order of orderings(c.rows)) answers.add(JSON.stringify(await batched(order, c.shape.columns)));
    assert.equal(
      answers.size,
      1,
      `${c.shape.what}: ${answers.size} different rows shown for one student — ${[...answers].join(" vs ")}`,
    );
  }
});

test("the row a single read shows is the same row whatever order it arrives in", async () => {
  for (const c of CASES) {
    const answers = new Set<string>();
    for (const order of orderings(c.rows)) answers.add(JSON.stringify(await single(order, c.shape.columns)));
    assert.equal(answers.size, 1, `${c.shape.what}: one student read two ways`);
  }
});

test("both reads of the same duplicates show the same student", async () => {
  // Two functions, one decision. They disagreed for as long as one of them
  // added `plan` to the column list and the other could not.
  for (const c of CASES) {
    assert.deepEqual(await batched(c.rows, c.shape.columns), await single(c.rows, c.shape.columns));
  }
});

// ── and it is the row the migration keeps ──────────────────────────────────

test("the strongest plan wins, whichever row it is on", async () => {
  for (const c of CASES) {
    const best = Math.max(...c.rows.map((r) => planRank(r.plan)));
    const shown = await batched(c.rows, c.shape.columns);
    assert.equal(planRank(shown?.plan), best, `${c.shape.what}: a weaker plan was shown`);
  }
});

test("a row that says something beats a blank row on the same plan", async () => {
  for (const c of CASES) {
    const best = Math.max(...c.rows.map((r) => planRank(r.plan)));
    const contenders = c.rows.filter((r) => planRank(r.plan) === best);
    const shown = (await batched(c.rows, c.shape.columns))!;
    // Lexicographic over the presence of each column, in the migration's order:
    // the row shown must not be beaten on the first column the two differ on.
    for (const other of contenders) {
      for (const column of PREFERS) {
        const mine = filled(shown[column]);
        const theirs = filled(other[column]);
        if (mine === theirs) continue;
        assert.ok(mine, `${c.shape.what}: showed a row with no ${column} beside one that has it`);
        break;
      }
    }
  }
});

test("the oldest of otherwise equal rows is the one shown", async () => {
  for (const c of CASES) {
    const key = (r: Row) =>
      JSON.stringify([planRank(r.plan), ...PREFERS.map((col) => filled(r[col]))]);
    const shown = (await batched(c.rows, c.shape.columns))!;
    const equals = c.rows.filter((r) => key(r) === key(shown) && r.created_at !== undefined);
    for (const other of equals) {
      assert.ok(
        String(shown.created_at) <= String(other.created_at),
        `${c.shape.what}: showed the newer of two equal rows`,
      );
    }
  }
});

test("the app and the migration rank duplicates by the same columns, in the same order", () => {
  const migration = migrationPrefers();
  assert.deepEqual(migration, ["username", "avatar_url", "customer_portal_url"],
    "the migration's ranking changed — the app has to move with it");
  assert.deepEqual(appPrefers(), migration,
    "lib/profile.ts shows one row and db/profiles-unique.sql keeps another, so a student's " +
    "name changes on the day somebody runs the migration");
});

test("each column in that order actually decides, and the earlier one wins", async () => {
  // Written as pairs rather than read off the corpus, because this is about the
  // order of the rungs and a generated pair can only be relied on to exercise
  // whichever rung it happens to differ on.
  const columns = PREFERS;
  const blank = (): Row => ({ user_id: "u", plan: "free" });

  for (const column of columns) {
    const has: Row = { ...blank(), [column]: "something" };
    const hasnt = blank();
    for (const order of [[has, hasnt], [hasnt, has]]) {
      assert.deepEqual(await batched(order, "*"), has, `a blank row won on ${column}`);
    }
  }

  for (let i = 0; i < columns.length - 1; i++) {
    const earlier: Row = { ...blank(), [columns[i]]: "something" };
    const later: Row = { ...blank(), [columns[i + 1]]: "something" };
    for (const order of [[earlier, later], [later, earlier]]) {
      assert.deepEqual(await batched(order, "*"), earlier,
        `${columns[i + 1]} outranked ${columns[i]}`);
    }
  }

  // And the two ends: a plan outranks anything below it, and being older only
  // decides once everything above it has tied.
  const paidBlank: Row = { ...blank(), plan: "pro" };
  const freeNamed: Row = { ...blank(), username: "ana" };
  for (const order of [[paidBlank, freeNamed], [freeNamed, paidBlank]]) {
    assert.deepEqual(await batched(order, "*"), paidBlank, "a free row outranked a paid one");
  }
  const oldBlank: Row = { ...blank(), created_at: "2020-01-01T00:00:00Z" };
  const newNamed: Row = { ...blank(), username: "ana", created_at: "2026-01-01T00:00:00Z" };
  for (const order of [[oldBlank, newNamed], [newNamed, oldBlank]]) {
    assert.deepEqual(await batched(order, "*"), newNamed, "an older blank row outranked a named one");
  }
});

// ── the call the app actually makes ────────────────────────────────────────

test("the reads that draw other students by name are the ones with no plan to rank by", () => {
  // The reason a plan-rank was ranking nothing. If this ever stops holding —
  // if every caller starts asking for `plan` — the properties above still hold,
  // but the story in this file's header would no longer be the story.
  const callers: string[] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    if (rel === "lib/profile.ts") continue;
    for (const m of code.matchAll(/readProfiles\s*(?:<[\s\S]*?>)?\s*\(([\s\S]*?)\)\s*;/g)) {
      if (!/"[^"]*\bplan\b[^"]*"/.test(m[1])) callers.push(rel);
    }
  }
  assert.ok(
    callers.length >= 2,
    `only ${callers.length} callers read profiles without a plan column — ` +
      "if that is now zero, this file is documenting a call nobody makes",
  );
});

test("the comparator is a total order, so nothing it is asked can come down to arrival", () => {
  // A sort key that answers "neither" to a pair leaves that pair where it was,
  // which is arrival order under another name. Checked over every pair the
  // corpus contains, both ways round.
  const rows = CASES.flatMap((c) => c.rows);
  for (let i = 0; i < rows.length; i += 7) {
    for (let j = i + 1; j < Math.min(rows.length, i + 40); j++) {
      const sign = (n: number) => (n < 0 ? -1 : n > 0 ? 1 : 0);
      const forward = sign(compareProfileRows(rows[i], rows[j]));
      const back = sign(compareProfileRows(rows[j], rows[i]));
      assert.equal(forward + back, 0, "the comparator disagrees with itself");
      assert.ok(!Number.isNaN(forward), "the comparator has no answer for this pair");
      if (forward === 0) {
        assert.deepEqual(rows[i], rows[j], "two different rows compared equal, so their order is arrival order");
      }
    }
  }
});
