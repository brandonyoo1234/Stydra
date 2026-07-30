/**
 * The two rules for reading `friends`, and the two that were applied by memory.
 *
 * A friendship is one row naming two people, so every read of it is
 * `user_id = me OR friend_id = me`. PostgREST takes that as an `or()` expression
 * in the query string, and the commas inside one are syntax — which is why the
 * id's shape is checked before it is pasted in. Four places built that filter
 * and two checked. The value is a verified JWT subject either way, so nothing
 * was exploitable; what was wrong is that the rule had no home, and a rule with
 * no home is one that has already been forgotten twice.
 *
 * The second rule is the one that bites with no attacker at all. Both reads were
 * unpaged and unordered, which PostgREST answers by handing back some thousand
 * rows and no indication there are more. The account whose friend list is a
 * follower count is the account this app is marketed from.
 *
 * So the tests come in two halves. Below, `readFriendships` and `eitherSide` are
 * exercised against a fake table — a filter applied once, every page ordered,
 * a refusal that costs no request. After that the source is read, because the
 * one thing a unit test cannot check is whether some new screen has gone back to
 * writing the filter out by hand.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  eitherSide, readFriendships, NOT_A_USER_ID, type FriendQuery,
} from "../lib/friendship";
import { PAGE_SIZE, type PagedQuery } from "../lib/paged";
import { closeParen, skipString, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const UID = "11111111-2222-3333-4444-555555555555";

/**
 * A fake `friends` table of `total` rows, recording what was asked of it.
 *
 * `failOn` is the 1-based page that answers with an error instead, which is how
 * a caller finds out its list is a prefix.
 */
function friendsTable(total: number, failOn?: number) {
  const filters: string[] = [];
  const orders: string[] = [];
  const ranges: [number, number][] = [];
  const build = (): FriendQuery<{ id: number }> => ({
    or(filter) {
      filters.push(filter);
      const q: PagedQuery<{ id: number }> = {
        order(column) { orders.push(column); return q; },
        range(from, to) {
          ranges.push([from, to]);
          if (failOn !== undefined && ranges.length === failOn) {
            return Promise.resolve({ data: null, error: { message: "read failed" } });
          }
          const rows: { id: number }[] = [];
          for (let i = from; i <= Math.min(to, total - 1); i++) rows.push({ id: i });
          return Promise.resolve({ data: rows, error: null });
        },
      };
      return q;
    },
  });
  return { build, filters, orders, ranges };
}

// ── the filter ────────────────────────────────────────────────────────

test("the filter names both sides of the friendship", () => {
  // Either person may have sent the request, so the row that records it names
  // me in whichever column happened to be free. Asking about one of them is how
  // the leaderboard's own friends came back as strangers.
  assert.equal(eitherSide(UID), `user_id.eq.${UID},friend_id.eq.${UID}`);
});

test("the filter is exactly two terms, and both are equality on my id", () => {
  // The shape check earns its place here: a filter that parsed into three terms
  // would be a third condition nobody wrote, ORed in, on a table where every row
  // names somebody else as well as me.
  const terms = eitherSide(UID)!.split(",");
  assert.deepEqual(terms, [`user_id.eq.${UID}`, `friend_id.eq.${UID}`]);
  for (const term of terms) {
    const [column, op, value] = term.split(".");
    assert.ok(["user_id", "friend_id"].includes(column), `${term}: not a column of friends`);
    assert.equal(op, "eq");
    assert.equal(value, UID);
  }
});

test("a value that isn't a user id gets no filter at all", () => {
  for (const bad of ["", "me", UID.slice(1), `${UID} `, ` ${UID}`, null, undefined, 42, {}, [UID]]) {
    assert.equal(eitherSide(bad), null, `${JSON.stringify(bad)} was allowed into a filter`);
  }
});

test("the refusal is what stops a comma or a quote becoming a condition", () => {
  // The point of the check, spelled out. Each of these is a uuid with something
  // after it that `or()` reads as structure rather than as part of a value: a
  // second term, an early close, a quoted string. None is reachable from a JWT
  // subject — that is what makes it worth pinning down, because "it can't
  // happen here" is the reason two of the four call sites went without.
  const injections = [
    `${UID},friend_id.not.is.null`,
    `${UID}),or=(user_id.not.is.null`,
    `${UID}"`,
    `${UID},status.eq.accepted`,
  ];
  for (const attempt of injections) {
    assert.equal(eitherSide(attempt), null, `${attempt} would have been pasted into a filter`);
  }
});

// ── the read ──────────────────────────────────────────────────────────

test("a friend list longer than one page is read to the end", async () => {
  // The bug: a plain select answers with 1000 of these and no error, so a
  // thousand-and-one-row friend list reads as a thousand-row one and the
  // difference is a person who has silently left your friends screen.
  const t = friendsTable(PAGE_SIZE + 1);
  const { rows, complete, error } = await readFriendships<{ id: number }>(t.build, UID);

  assert.equal(rows.length, PAGE_SIZE + 1);
  assert.equal(complete, true);
  assert.equal(error, null);
  assert.equal(t.ranges.length, 2, "the second page was never asked for");
});

test("every page is filtered and ordered, not just the first", async () => {
  // A filter applied to page one and not page two would read the whole table
  // from row 1000 on: everybody's friendships, not mine. An order applied to one
  // and not the other lets the row on the boundary move between the two reads.
  const t = friendsTable(PAGE_SIZE * 2 + 5);
  await readFriendships<{ id: number }>(t.build, UID);

  assert.equal(t.ranges.length, 3);
  assert.deepEqual(t.filters, Array(3).fill(eitherSide(UID)));
  assert.deepEqual(t.orders, ["id", "id", "id"]);
});

test("a read for a value that isn't a user id makes no request and says so", async () => {
  const t = friendsTable(10);
  const { rows, complete, error } = await readFriendships<{ id: number }>(t.build, "nobody");

  assert.deepEqual(rows, []);
  // Not `complete: true` with an empty list, which is the shape of "you have no
  // friends" — the one answer this must never give by accident. Callers already
  // branch on `complete`, so the refusal needs no branch of its own.
  assert.equal(complete, false, "a refused read passed for an empty friend list");
  assert.equal(error, NOT_A_USER_ID);
  assert.deepEqual(t.ranges, [], "the query was built anyway");
});

test("a page that fails hands back the prefix and admits it is one", async () => {
  const t = friendsTable(PAGE_SIZE * 2, 2);
  const { rows, complete, error } = await readFriendships<{ id: number }>(t.build, UID);

  assert.equal(rows.length, PAGE_SIZE);
  assert.equal(complete, false);
  assert.deepEqual(error, { message: "read failed" });
});

test("an empty friend list is complete, not a failure", async () => {
  const { rows, complete, error } = await readFriendships<{ id: number }>(friendsTable(0).build, UID);
  assert.deepEqual(rows, []);
  assert.equal(complete, true);
  assert.equal(error, null);
});

// ── the source, because a fifth call site is the way this comes back ──

/** Every `.or(` in the app, as [file, the text between its parens]. */
function orFilters(files: [string, string][] = sources()): [string, string][] {
  const found: [string, string][] = [];
  for (const [rel, raw] of files) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(/\.or\s*\(/g)) {
      const open = m.index + m[0].length - 1;
      found.push([rel, code.slice(open + 1, closeParen(code, open) - 1).trim()]);
    }
  }
  return found;
}

/** The `.or(` arguments that are anything other than a plain variable. */
function builtInPlace(files: [string, string][] = sources()): string[] {
  return orFilters(files)
    .filter(([, arg]) => !/^[A-Za-z_$][\w$]*$/.test(arg))
    .map(([rel, arg]) => `${rel}: .or(${arg})`);
}

test("no filter expression is built where it is used", () => {
  const all = orFilters();
  // A floor, because a scan that has stopped finding call sites passes by not
  // looking. Four today: the two friend deletes, `lib/friendship` itself, and
  // `lib/upsert`, which ANDs the webhook's guards onto an UPDATE.
  assert.ok(all.length >= 4, `found only ${all.length} or() filters`);

  // A plain variable is a value some named function decided to return. A
  // template literal is the id and the syntax around it written together, which
  // is the shape all four friend filters used to have — and `x ?? ""` or `x!`
  // would be a refusal talked out of refusing, so those are out too.
  assert.deepEqual(builtInPlace(), []);
});

test("the or() scan catches the two filters it was written for", () => {
  // Both interpolated sites, as they stood. Without this the guard above could
  // be satisfied by a bug in its own paren-walking rather than by the code.
  const leaderboard = '.eq("status", "accepted").or(`user_id.eq.${me},friend_id.eq.${me}`);';
  const page = '.select("id, user_id, friend_id, status").or(`user_id.eq.${uid},friend_id.eq.${uid}`);';

  assert.equal(builtInPlace([["route.ts", leaderboard]]).length, 1);
  assert.equal(builtInPlace([["page.tsx", page]]).length, 1);
  // And the shape they were replaced with, which must pass.
  assert.deepEqual(builtInPlace([["fixed.ts", ".or(mine)\n.or(filter)"]]), []);
  // A refusal coerced back into a filter is the same defect wearing a helper's
  // name, so it fails too.
  assert.equal(builtInPlace([["coerced.ts", '.or(eitherSide(uid) ?? "")']]).length, 1);
});

/** Every `.from("friends")` chain, from the table name to the statement's end. */
function friendsChains(files: [string, string][] = sources()): [string, string][] {
  const found: [string, string][] = [];
  for (const [rel, raw] of files) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(/\.from\(\s*"friends"\s*\)/g)) {
      let i = m.index;
      // To the `;` that ends the statement, stepping over strings so a semicolon
      // inside a select list can't end it early.
      for (; i < code.length; i++) {
        if (code[i] === '"' || code[i] === "'" || code[i] === "`") { i = skipString(code, i); continue; }
        if (code[i] === ";") break;
      }
      found.push([rel, code.slice(m.index, i)]);
    }
  }
  return found;
}

test("neither walker gets lost inside a string", () => {
  // Both scans above step over string literals — `closeParen` so a `)` inside
  // one doesn't end the argument, `skipString` so a `;` inside one doesn't end
  // the statement. Neither shape exists in the tree today, so without a fixture
  // the stepping is never exercised, and a walker that stops early stops finding
  // what it was written to find without failing. A truncated `or()` argument is
  // still not an identifier, so `builtInPlace` would report the same count and
  // nothing would show; a truncated chain loses its own `.or(` and reads as a
  // filterless read, which is the thing the next test is looking for.
  assert.deepEqual(
    orFilters([["fixture.ts", '.or(buildFilter("a)b"))']]),
    [["fixture.ts", 'buildFilter("a)b")']],
  );
  const chain = '.from("friends").select("id;user_id").or(mine).delete()';
  assert.deepEqual(friendsChains([["fixture.ts", `${chain};`]]), [["fixture.ts", chain]]);
});

test("every two-sided read of friends goes through the helper, not its own filter", () => {
  const chains = friendsChains();
  assert.ok(chains.length >= 6, `found only ${chains.length} friends chains`);

  // A chain that carries its own `or()` has to be a write. The two deletes do —
  // "this row, and I am one of the two people on it" is the filter, and a DELETE
  // cannot be paged. A read that carries one has skipped `readFriendships`, and
  // with it the paging: that is exactly the pair of defects this file is about,
  // and they arrived together both times.
  const unpaged = chains
    .filter(([, chain]) => chain.includes(".or(") && !chain.includes(".delete()") && !chain.includes(".update("))
    .map(([rel]) => rel);
  assert.deepEqual(unpaged, [], "a friends read filters by hand instead of through readFriendships");
});

test("both callers treat a partial read as a failure", () => {
  // `complete` is the whole point of paging this table: the helper can page it
  // correctly and a caller that ignores the flag still renders a short list as
  // the truth. So the branch is checked here, per file, by name.
  assert.match(
    withoutComments(src("app/api/leaderboard/route.ts")),
    /if \(friendsError \|\| !friendsComplete\)/,
    "the leaderboard would draw a board from a prefix of the friend list",
  );
  assert.match(
    withoutComments(src("app/friends/page.tsx")),
    /if \(error \|\| !complete\)/,
    "the friends screen would show a prefix of the list as the whole list",
  );
});

test("the two deletes act on the refusal instead of walking past it", () => {
  // `eitherSide` returning null is the only way either of these learns the id is
  // unusable, and in both cases the row is somebody's friendship: on the account
  // deletion it is a row that outlives the person named in it, and on the button
  // it is the dead UI its own comment is about. Neither may fail silently.
  for (const rel of ["app/api/delete-account/route.ts", "app/friends/page.tsx"]) {
    const code = withoutComments(src(rel));
    assert.match(code, /eitherSide\(/, `${rel}: no longer asks for the filter`);
    assert.match(code, /if \(!mine\) \{[^}]*console\.error\(/, `${rel}: a refused filter says nothing`);
  }
});
