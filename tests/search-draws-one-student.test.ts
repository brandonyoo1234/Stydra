/**
 * Who a username search draws, and where it draws them.
 *
 * The friends search is the one read in the app that cannot be keyed by id: it
 * matches with `ilike` on `username`, so it gets back whatever rows the pattern
 * found, in no order at all — PostgREST promises none without an ORDER BY, and
 * an UPDATE writes the new tuple at the end of the heap. A student with
 * duplicate profile rows therefore arrives as two rows for one person, and the
 * screen collapses them with `oneRowPerUser` before ranking the survivors by
 * how well the name answers the query and cutting the list to ten.
 *
 * That collapse used to keep the first row it walked. The surviving row is not
 * a detail: it is the avatar and the name on the card, and it is the name the
 * ranking reads. So one search showed "ana" with her photo and the next showed
 * the same person as "No username set" with the mortarboard; the friends list
 * one panel down, which goes through `readProfiles`, showed a third thing at
 * the same moment; and because the rank is computed from whichever row won,
 * the person whose name was typed exactly could survive as their own partial
 * match and be cut below ten people who are not them — the exact failure
 * `rankByMatch` exists to prevent, reached from inside the de-duplication.
 *
 * The rule checked here is not "keep the first" or "keep the last":
 *
 *   **whichever rows come back for a person, and in whatever order, the row the
 *   search draws them from is decided by what is in the rows — it is the row
 *   `readProfiles` draws them from everywhere else in the app, and the row
 *   db/profiles-unique.sql keeps when the duplicates are collapsed.**
 *
 * Everything below is a property over a seeded corpus of searches, and the
 * corpus is made to prove it still holds the shapes that tell the old answer
 * from the new one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { SEARCH_COLUMNS, compareProfileRows, oneRowPerUser, readProfiles } from "../lib/profile";
import { containsPattern, rankByMatch } from "../lib/like-pattern";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Row = { user_id: string; username: string | null; avatar_url: string | null };

// ── what the screen actually does, read off the screen ─────────────────────

const FRIENDS = withoutComments(src("app/friends/page.tsx"));

/**
 * The columns the search asks for. The corpus is built to that shape.
 *
 * The read itself lives in lib/profile.ts as `searchProfiles`, which selects
 * SEARCH_COLUMNS — tests/public-profiles.test.ts runs it against a recording
 * stub and holds it to that. What is checked here is that the screen still
 * goes through it, so those are still the columns the screen gets.
 */
function searchColumns(): string[] {
  assert.match(
    FRIENDS,
    /const \{ data, error \} = await searchProfiles<\w+>\(/,
    "the friends search's profiles read moved — this file is testing a call nobody makes",
  );
  assert.doesNotMatch(FRIENDS, /\.ilike\(/, "the friends search reads profiles by hand again, not through searchProfiles");
  return SEARCH_COLUMNS.split(",").map((c) => c.trim());
}

/** How many of the ranked rows are drawn. Everyone below it is not shown at all. */
function resultLimit(): number {
  const m = FRIENDS.match(/rankByMatch\([\s\S]{0,200}?\)\s*\.slice\(\s*0\s*,\s*(\d+)\s*\)/);
  assert.ok(m, "the search no longer ranks then slices — the properties below assume it does");
  return Number(m[1]);
}

const COLUMNS = searchColumns();
const LIMIT = resultLimit();

/**
 * The screen, in one line, because that is what it is: collapse the duplicates,
 * rank what is left by the name, keep the top of the list.
 */
const screen = (rows: readonly Row[], query: string): Row[] =>
  rankByMatch(oneRowPerUser(rows), query, (row) => row.username ?? "").slice(0, LIMIT);

/** The same screen with the answer it used to give: whoever arrived first. */
function firstArrivalWins(rows: readonly Row[]): Row[] {
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const row of rows) {
    if (typeof row.user_id !== "string" || !row.user_id || seen.has(row.user_id)) continue;
    seen.add(row.user_id);
    out.push(row);
  }
  return out;
}

const oldScreen = (rows: readonly Row[], query: string): Row[] =>
  rankByMatch(firstArrivalWins(rows), query, (row) => row.username ?? "").slice(0, LIMIT);

// ── the friends list beside it, through the read every other screen uses ───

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

const asFriendsList = async (rows: Row[], userId: string) =>
  (await readProfiles<Row>(clientOf(rows), [userId], COLUMNS.join(", "))).rows.get(userId);

// ── the corpus ─────────────────────────────────────────────────────────────

/** Seeded, so a failure names the same search every time it is run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const QUERIES = ["ana", "bo", "kim"];
const BEFORE = ["", "", "x", "the", "c"];
const AFTER = ["", "", "_", "2", "beth", "_old"];
/** Blank as often as filled: a row written by the avatar save before the
 *  student ever picked a picture is exactly the duplicate that produces one. */
const AVATARS = [null, "", "https://cdn/one.png", "https://cdn/two.png", null, ""];

type Case = { query: string; rows: Row[]; people: Map<string, Row[]> };

/**
 * One search: several people whose names all contain the query, some of them
 * carrying more than one profile row.
 *
 * Every name here is letters, digits and underscores, and the underscore is
 * why `containsPattern` exists — but a search for a plain word is the one the
 * screen is used for, so that is what is generated, and the corpus asserts the
 * pattern is the query verbatim.
 */
function search(rnd: () => number): Case {
  const query = QUERIES[Math.floor(rnd() * QUERIES.length)];
  const pick = <T,>(pool: readonly T[]) => pool[Math.floor(rnd() * pool.length)];
  const nameFor = () => `${pick(BEFORE)}${query}${pick(AFTER)}`;

  const count = 3 + Math.floor(rnd() * 12); // three to fourteen people
  const people = new Map<string, Row[]>();
  const rows: Row[] = [];

  for (let i = 0; i < count; i++) {
    const user_id = `u${i}`;
    // Most people have one row. The ones who have two or three are the subject,
    // and one of their rows is often the query typed exactly — the person the
    // student is looking for, sitting beside their own near-miss.
    const copies = rnd() < 0.55 ? 1 : 2 + Math.floor(rnd() * 2);
    const exact = rnd() < 0.5;
    const mine: Row[] = [];
    for (let c = 0; c < copies; c++) {
      const username = c === 0 && exact ? query : nameFor();
      mine.push({ user_id, username, avatar_url: pick(AVATARS) });
    }
    people.set(user_id, mine);
    rows.push(...mine);
  }

  // The read has no ORDER BY, so the rows arrive shuffled, not grouped.
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return { query, rows, people };
}

const CASES: Case[] = (() => {
  const rnd = rng(20260818);
  return Array.from({ length: 200 }, () => search(rnd));
})();

/** Orders the rows could have come back in. Not every one: there are far too
 *  many, and a handful of shuffles is enough to catch an answer that moves. */
function arrivals(c: Case, howMany = 6): Row[][] {
  const rnd = rng(7 + c.rows.length * 31);
  return Array.from({ length: howMany }, () => {
    const order = [...c.rows];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return order;
  });
}

const shown = (rows: readonly Row[]) => JSON.stringify(rows);
const filled = (v: unknown) => v !== null && v !== undefined && v !== "";

// ── the order the migration collapses duplicates in ────────────────────────

/**
 * The columns db/profiles-unique.sql ranks a duplicate by presence, in order,
 * narrowed to the ones this read actually asks for.
 *
 * Read off the migration rather than written down twice: the app and the SQL
 * are two implementations of one decision, and the day they disagree is the day
 * a student's name changes because somebody ran a file.
 */
function migrationPrefers(): string[] {
  const sql = src("db/profiles-unique.sql");
  const start = sql.indexOf("row_number() over (");
  const clause = sql.slice(start, sql.indexOf(") as rn", start));
  assert.ok(start >= 0 && clause.includes("order by"), "the migration's ranking clause moved");
  return [...clause.matchAll(/\(\s*(\w+)\s+is\s+not\s+null/g)].map((m) => m[1]);
}

const PREFERS = migrationPrefers().filter((column) => COLUMNS.includes(column));

// ── the corpus still tells the two answers apart ───────────────────────────

test("the searches being checked still catch the answer that read the rows in order", () => {
  assert.deepEqual(COLUMNS, ["user_id", "username", "avatar_url"], "the search reads different columns now");
  assert.ok(PREFERS.length >= 2, `the migration and this read share only ${PREFERS.length} column(s)`);
  assert.ok(LIMIT >= 1 && LIMIT <= 50, `a result limit of ${LIMIT} is not a screenful`);
  for (const c of CASES) {
    assert.equal(containsPattern(c.query), `%${c.query}%`, "the generated query needs escaping, so it is not this search");
  }

  // Searches whose whole result list moved when the same rows arrived in a
  // different order — the same student, searching the same name twice.
  const moved = CASES.filter((c) => new Set(arrivals(c).map((o) => shown(oldScreen(o, c.query)))).size > 1);
  assert.ok(moved.length >= 100, `only ${moved.length}/200 searches moved under the old answer`);

  // Somebody drawn with a different face and name between two loads.
  const twoFaced = CASES.filter((c) => {
    const byUser = new Map<string, Set<string>>();
    for (const order of arrivals(c)) {
      for (const row of oldScreen(order, c.query)) {
        const drawn = byUser.get(row.user_id) ?? new Set<string>();
        drawn.add(`${row.username}|${row.avatar_url}`);
        byUser.set(row.user_id, drawn);
      }
    }
    return [...byUser.values()].some((drawn) => drawn.size > 1);
  });
  assert.ok(twoFaced.length >= 90, `only ${twoFaced.length}/200 searches drew somebody two ways`);

  // And the worst of it: a person in the list on one load and not in it on the
  // next, because the row that won decided how well they matched.
  const cutOut = CASES.filter((c) => {
    const lists = arrivals(c).map((o) => oldScreen(o, c.query).map((r) => r.user_id).sort().join(","));
    return new Set(lists).size > 1;
  });
  assert.ok(cutOut.length >= 25, `only ${cutOut.length}/200 searches dropped somebody out of the results`);

  // The harm with a face on it: drawn blank beside a row that isn't.
  const facelessCases = CASES.filter((c) =>
    arrivals(c).some((order) =>
      oldScreen(order, c.query).some((row) =>
        !filled(row.avatar_url) && (c.people.get(row.user_id) ?? []).some((r) => filled(r.avatar_url)),
      ),
    ),
  );
  assert.ok(facelessCases.length >= 80, `only ${facelessCases.length}/200 searches drew a student without their avatar`);

  // The corpus has to keep containing the shapes the properties are about.
  const withDuplicates = CASES.filter((c) => [...c.people.values()].some((rows) => rows.length > 1));
  assert.ok(withDuplicates.length >= 130, `only ${withDuplicates.length}/200 searches contain a duplicate row`);
  const overflowing = CASES.filter((c) => c.people.size > LIMIT);
  assert.ok(overflowing.length >= 30, `only ${overflowing.length}/200 searches find more people than fit`);
  const exactBeside = CASES.filter((c) =>
    [...c.people.values()].some((rows) => rows.length > 1 && rows.some((r) => r.username === c.query)),
  );
  assert.ok(exactBeside.length >= 40, `only ${exactBeside.length}/200 searches hold an exact match beside a duplicate`);
  // Two students holding one username: nothing in the schema stops it, and the
  // ranking below them answers "neither", which is arrival order under a name.
  const sharedName = CASES.filter((c) => {
    const holders = new Map<string, Set<string>>();
    for (const row of c.rows) {
      const held = holders.get(row.username ?? "") ?? new Set<string>();
      held.add(row.user_id);
      holders.set(row.username ?? "", held);
    }
    return [...holders.values()].some((held) => held.size > 1);
  });
  assert.ok(sharedName.length >= 140, `only ${sharedName.length}/200 searches find one username on two students`);
  const decidedByAvatar = CASES.filter((c) =>
    [...c.people.values()].some((rows) => new Set(rows.map((r) => filled(r.avatar_url))).size > 1),
  );
  assert.ok(decidedByAvatar.length >= 60, `only ${decidedByAvatar.length}/200 searches turn on which row has an avatar`);
});

// ── the search does not depend on the order the rows arrived in ────────────

test("the same search twice draws the same people, in the same order, with the same faces", () => {
  for (const c of CASES) {
    const answers = new Set(arrivals(c).map((order) => shown(screen(order, c.query))));
    assert.equal(answers.size, 1, `searching "${c.query}" twice showed ${answers.size} different lists`);
  }
});

test("nobody's place in the results moves because a duplicate row of theirs did", () => {
  for (const c of CASES) {
    const places = arrivals(c).map((order) => screen(order, c.query).map((r) => r.user_id).join(","));
    assert.equal(new Set(places).size, 1, `searching "${c.query}" listed the same people in different places`);
  }
});

test("two students holding one username are listed in an order their rows decide", () => {
  // The names tie, so the ranking has nothing left to say — and what it said
  // instead was the order the rows were handed over in, on a read with no ORDER
  // BY, in a list that is then cut to ten. One of these two was shown and the
  // other was not, and which one changed between two searches of the same name.
  const withFace: Row = { user_id: "u1", username: "ana", avatar_url: "https://cdn/one.png" };
  const without: Row = { user_id: "u2", username: "ana", avatar_url: null };
  assert.deepEqual(
    screen([withFace, without], "ana"),
    screen([without, withFace], "ana"),
    "two students with one username were listed in the order the rows arrived",
  );
  assert.equal(screen([withFace, without], "ana").length, 2, "one of the two was collapsed into the other");
});

test("a tie the names cannot break is broken the way the rest of the app breaks it", () => {
  // Two students, one username, nothing else to tell them apart. Every list in
  // this app that runs out of things to say falls back to the rows' own
  // contents, ascending — `compareProfileRows` does, and so does the
  // leaderboard's ranking. Breaking one tie in two directions is two screens
  // giving two answers about the same pair of people, which is the defect this
  // file is about wearing different clothes.
  const one: Row = { user_id: "u1", username: "ana", avatar_url: "https://cdn/one.png" };
  const two: Row = { user_id: "u2", username: "ana", avatar_url: "https://cdn/one.png" };
  const settled = compareProfileRows(one, two) < 0 ? [one, two] : [two, one];
  assert.deepEqual(screen([one, two], "ana"), settled, "the search settles a tie its own way");
  assert.deepEqual(screen([two, one], "ana"), settled, "the tie came down to the arrival order");
});

test("equally good matches are listed by name, not by whatever else the row holds", () => {
  // `u1` sorts before `u2` by content, so if the name stopped deciding, the
  // last resort under it would quietly take over and the list would still look
  // alphabetical for as long as nobody wrote a pair where the two disagree.
  const zoe: Row = { user_id: "u1", username: "zoe_ana", avatar_url: null };
  const amy: Row = { user_id: "u2", username: "amy_ana", avatar_url: null };
  for (const order of [[zoe, amy], [amy, zoe]]) {
    assert.deepEqual(screen(order, "ana").map((r) => r.username), ["amy_ana", "zoe_ana"]);
  }
});

// ── and it is the same person the rest of the app draws ────────────────────

test("the card and the friends list beside it draw a student from the same row", async () => {
  for (const c of CASES) {
    for (const row of screen(c.rows, c.query)) {
      assert.deepEqual(
        row,
        await asFriendsList(c.people.get(row.user_id)!, row.user_id),
        `"${row.username}" is one person in the search and another on the friends list`,
      );
    }
  }
});

test("the row drawn is the one the migration would keep", () => {
  for (const c of CASES) {
    for (const row of screen(c.rows, c.query)) {
      for (const other of c.people.get(row.user_id)!) {
        // Lexicographic over the presence of each column, in the migration's
        // order: the row drawn must not be beaten on the first one they differ
        // on. `plan` is above these and this read has none, deliberately.
        for (const column of PREFERS) {
          const mine = filled(row[column as keyof Row]);
          const theirs = filled(other[column as keyof Row]);
          if (mine === theirs) continue;
          assert.ok(mine, `drew a student with no ${column} beside a row of theirs that has one`);
          break;
        }
      }
    }
  }
});

test("a student is never drawn nameless or faceless while a row of theirs says otherwise", () => {
  for (const c of CASES) {
    for (const row of screen(c.rows, c.query)) {
      const mine = c.people.get(row.user_id)!;
      for (const column of ["username", "avatar_url"] as const) {
        if (mine.some((r) => filled(r[column]))) {
          assert.ok(filled(row[column]), `a student with a ${column} was drawn without one`);
        }
      }
    }
  }
});

// ── and each of them exactly once, out of their own rows ───────────────────

test("every person found is drawn once, in the order they were first seen, from a row of their own", () => {
  for (const c of CASES) {
    const collapsed = oneRowPerUser(c.rows);
    assert.deepEqual(
      collapsed.map((r) => r.user_id),
      [...new Set(c.rows.map((r) => r.user_id))],
      "the people came back in a different order, or somebody was drawn twice",
    );
    for (const row of collapsed) {
      assert.ok(
        c.people.get(row.user_id)!.some((r) => r.username === row.username && r.avatar_url === row.avatar_url),
        "a card was drawn from a row that is not one of that person's",
      );
    }
  }
});

test("collapsing the duplicates leaves the caller's list alone", () => {
  const c = CASES[0];
  const before = shown(c.rows);
  oneRowPerUser(c.rows);
  assert.equal(shown(c.rows), before, "the search's own rows were reordered underneath it");
});

// ── the screen still works this way ────────────────────────────────────────

test("the search collapses the duplicates before it ranks them", () => {
  assert.match(
    FRIENDS,
    /const found = oneRowPerUser\(data \?\? \[\]\);[\s\S]{0,200}?rankByMatch\(found,/,
    "the friends search no longer collapses duplicate rows before ranking them",
  );
  assert.doesNotMatch(FRIENDS, /rankByMatch\(\s*data/, "the search ranks rows it has not collapsed");
  // The drawn row is the name and the face on the card, which is why which row
  // it is was worth a file.
  assert.match(FRIENDS, /<Avatar url=\{user\.avatar_url\}/, "the search card no longer draws the row's avatar");
  assert.match(FRIENDS, /displayName\(user\.username\)/, "the search card no longer draws the row's username");
});
