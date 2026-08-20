/**
 * One person, one row, one tab — on the screen that draws three tabs off one
 * list.
 *
 * A friendship is a row in `friends`, and a pair can own more than one of them:
 * the read that plans an Add and the insert that follows it are two round trips
 * with no unique key underneath them, so two people pressing Add on each other
 * in the same minute end up with a pending row each. lib/friend-request.ts
 * exists because that has already happened, and calls accepting the inbound row
 * "the repair" — but the repair only turns one of the two rows accepted, and
 * nothing ever looks at the other again.
 *
 * app/friends/page.tsx filters one list three ways — accepted, pending inbound,
 * pending outbound — so before this the pair was drawn once per row, and the
 * rows of a duplicated pair rarely say the same thing:
 *
 *   - Alice under "Pending" on the Friends tab (*you asked her*) while the
 *     Requests tab says she asked you and offers Accept, and the tab strip
 *     counts her request; and
 *   - after the request is answered, Alice listed as a friend and, eight lines
 *     below on the same tab, as a request still waiting on an answer.
 *
 * Neither saying is wrong about its own row. The screen is, because a pair is
 * one relationship with one state, and a student reading two answers cannot
 * tell which is stale nor clear it. "Friends (4)" counted her twice as well.
 *
 * The rule this file encodes is not a list of answers:
 *
 *   1. every person the friends list names is drawn exactly once, on at most
 *      one of the three tabs;
 *   2. the row they are drawn from is the strongest row the pair owns — where
 *      "strongest" is the order of the tabs themselves, Friends then Requests
 *      then Sent, ties going to the lowest row id;
 *   3. that answer does not depend on the order the rows arrive in; and
 *   4. it is the same row the search tab one panel down draws its control
 *      from, so the four channels on this screen agree about a pair rather
 *      than each being separately defensible.
 *
 * Nothing here restates the page. The list the tabs filter and the three tab
 * predicates are all lifted out of app/friends/page.tsx and compiled, so a
 * rewiring fails this file instead of passing it by paraphrase. The corpus is
 * seeded and generated, and the discrimination guards at the bottom assert it
 * still holds the shapes that separate the two behaviours — above all pairs
 * whose rows land on two different tabs, which is the defect itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { onePerPair, strongestPairRow, type PairRow } from "../lib/friend-pairs";
import { planSearchRow } from "../lib/friend-request";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PEOPLE = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
  "55555555-5555-4555-8555-555555555555",
];

/** Seeded, so a failure names the same rows every time it is run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

// ── the page's own four channels, lifted ────────────────────────────────────

const PAGE = withoutComments(src("app/friends/page.tsx"));

/**
 * The list the three tabs filter, as an expression over the rows the loader
 * wrote.
 *
 * Compiled rather than asserted as text: what matters is what the tabs are
 * handed, not how the line spelling it is written. `onePerPair` and
 * `strongestPairRow` are put in scope because collapsing a pair is
 * lib/friend-pairs.ts's job and a second copy of that ranking somewhere else on
 * this page would be the defect wearing a fix — the same reason lib/friendship
 * owns the `or()` filter. An expression reaching for anything else throws here
 * rather than quietly ranking by something of its own.
 */
function liftKnown(): { text: string; fn: (rows: PairRow[] | null) => PairRow[] } {
  const decl = "const known = ";
  const at = PAGE.indexOf(decl);
  assert.notEqual(at, -1, "the friends page no longer binds the list its tabs filter to `known`");
  const semi = PAGE.indexOf(";", at);
  assert.notEqual(semi, -1, "`known`'s definition does not end");
  const text = PAGE.slice(at + decl.length, semi).trim();
  assert.match(text, /\bfriends\b/, "`known` is no longer built from the rows the loader read");
  // An annotation would make `new Function` throw rather than silently compile,
  // but one inside the expression would not — and a lift that always answers
  // the same thing is dead code that still passes.
  assert.doesNotMatch(text, /:\s*[A-Za-z]/, "`known`'s definition carries a type annotation");
  const body = `return (function (friends, onePerPair, strongestPairRow) { return (${text}); });`;
  const make = new Function(body)() as (
    rows: PairRow[] | null,
    one: typeof onePerPair,
    strongest: typeof strongestPairRow,
  ) => PairRow[];
  return { text, fn: (rows) => make(rows, onePerPair, strongestPairRow) };
}

const known = liftKnown();

/**
 * One tab's membership test, compiled from the page's source.
 *
 * Lifted rather than restated: these three predicates are the channel the harm
 * is visible in, and a test that restates what a tab *should* say is satisfiable
 * by a paraphrase the page never renders.
 */
function tabPredicate(name: string): (f: PairRow) => boolean {
  const decl = `const ${name} = known.filter(`;
  const at = PAGE.indexOf(decl);
  assert.notEqual(at, -1, `${name} is no longer a filter over the list the tabs are drawn from`);
  const open = at + decl.length - 1;
  let depth = 0;
  let end = -1;
  for (let i = open; i < PAGE.length; i++) {
    if (PAGE[i] === "(") depth++;
    else if (PAGE[i] === ")" && --depth === 0) { end = i; break; }
  }
  assert.notEqual(end, -1, `${name}'s filter does not close`);
  const text = PAGE.slice(open + 1, end).trim();
  assert.match(text, /^\(f\)\s*=>/, `${name}'s filter is no longer a one-argument arrow`);
  assert.doesNotMatch(text, /:\s*[A-Za-z]/, `${name}'s filter carries a type annotation`);
  return new Function(`return (${text});`)() as (f: PairRow) => boolean;
}

const TABS = [
  { name: "acceptedFriends", fn: tabPredicate("acceptedFriends") },
  { name: "pendingReceived", fn: tabPredicate("pendingReceived") },
  { name: "pendingSent", fn: tabPredicate("pendingSent") },
] as const;

/**
 * How much a row settles about the pair, in the order the tabs are drawn in.
 * Higher wins. Built out of the lifted predicates, not out of the module under
 * test, so the two cannot drift into agreement.
 */
const rank = (f: PairRow): number => {
  const at = TABS.findIndex((tab) => tab.fn(f));
  return at === -1 ? 0 : TABS.length - at;
};

/** Which tabs draw this person, by name. */
const tabsHolding = (rows: PairRow[], id: string): string[] =>
  TABS.filter((tab) => rows.some((f) => f.id === id && tab.fn(f))).map((tab) => tab.name);

// ── the corpus ──────────────────────────────────────────────────────────────

/** Statuses the table has held, plus ones this build has never heard of. */
const STATUSES = ["accepted", "pending", "pending", "pending", "blocked", "declined", "requested"];

type Case = { rows: PairRow[] };

function corpus(): Case[] {
  const rand = rng(20260820);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const cases: Case[] = [];
  let nextId = 1;

  for (let i = 0; i < 400; i++) {
    // How many people this list names, and how many rows each of them owns.
    const people = shuffle([...PEOPLE], rand).slice(0, 1 + Math.floor(rand() * PEOPLE.length));
    const plan = people.map((id) => ({ id, rows: 1 + Math.floor(rand() * 3) }));
    const total = plan.reduce((n, p) => n + p.rows, 0);
    // Row ids come from a shuffled pool, so which row about a person is oldest
    // is independent of what it says — otherwise "the strongest row" and "the
    // first row back" would agree by construction and nothing here would
    // separate them.
    const pool = shuffle(Array.from({ length: total }, () => nextId++), rand);
    const rows: PairRow[] = [];
    for (const person of plan) {
      for (let k = 0; k < person.rows; k++) {
        rows.push({
          id: person.id,
          status: pick(STATUSES),
          direction: rand() < 0.5 ? "sent" : "received",
          friend_row_id: pool[rows.length],
        });
      }
    }
    // `readFriendships` pages on the row id, so this is the order the loader
    // hands over — and every rule below has to survive any other.
    cases.push({ rows: rows.sort((a, b) => a.friend_row_id - b.friend_row_id) });
  }
  return cases;
}

const CASES = corpus();

/** Every ordering one case is driven through. */
function orderings(rows: PairRow[]): PairRow[][] {
  const rand = rng(0x0f1e2d3c);
  const byId = [...rows].sort((a, b) => a.friend_row_id - b.friend_row_id);
  return [rows, byId, [...byId].reverse(), ...Array.from({ length: 5 }, () => shuffle([...rows], rand))];
}

/** The people a case names, in no particular order. */
const namesIn = (c: Case) => [...new Set(c.rows.map((f) => f.id))];

// ── the rule ────────────────────────────────────────────────────────────────

test("every person the list names is drawn exactly once", () => {
  for (const c of CASES) {
    const drawn = known.fn(c.rows);
    const ids = drawn.map((f) => f.id);
    assert.equal(new Set(ids).size, ids.length,
      `a person is drawn twice: ${JSON.stringify(ids)}`);
    assert.deepEqual([...new Set(ids)].sort(), namesIn(c).sort(),
      "the tabs are drawn from a different set of people than the list names");
    // Every drawn row is one the read actually returned, not a merge of two.
    for (const row of drawn) assert.ok(c.rows.includes(row), "a drawn row is not one of the rows read");
  }
});

test("no person is drawn on two tabs at once", () => {
  for (const c of CASES) {
    const drawn = known.fn(c.rows);
    for (const id of namesIn(c)) {
      const on = tabsHolding(drawn, id);
      assert.ok(on.length <= 1, `${id} is on ${on.join(" and ")} at the same time`);
      // And once per tab, not twice down one of them.
      for (const tab of TABS) {
        assert.ok(drawn.filter((f) => f.id === id && tab.fn(f)).length <= 1,
          `${id} is listed twice on ${tab.name}`);
      }
    }
  }
});

test("the row a person is drawn from is the strongest row the pair owns", () => {
  for (const c of CASES) {
    const drawn = known.fn(c.rows);
    for (const id of namesIn(c)) {
      const mine = c.rows.filter((f) => f.id === id);
      const top = Math.max(...mine.map(rank));
      const want = mine
        .filter((f) => rank(f) === top)
        .reduce((a, b) => (a.friend_row_id <= b.friend_row_id ? a : b));
      const got = drawn.find((f) => f.id === id);
      assert.deepEqual(got, want, `${id} is drawn from row ${got?.friend_row_id} rather than ${want.friend_row_id}`);
    }
  }
});

test("the answer does not depend on the order the rows arrive in", () => {
  for (const c of CASES) {
    const first = known.fn(c.rows);
    const shape = (rows: PairRow[]) =>
      JSON.stringify([...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
    for (const order of orderings(c.rows)) {
      assert.equal(shape(known.fn(order)), shape(first),
        "re-ordering the rows the read returned changes who is drawn from what");
    }
    // And the people keep the places the read put them in: the loader pages by
    // row id, and re-sorting here would move a card for a reason nothing on the
    // screen can name.
    const byArrival = [...new Set(c.rows.map((f) => f.id))];
    assert.deepEqual(first.map((f) => f.id), byArrival, "the drawn list re-orders the people");
  }
});

test("the search tab draws the same pair from the same row the tabs do", () => {
  for (const c of CASES) {
    const drawn = known.fn(c.rows);
    for (const id of namesIn(c)) {
      const control = planSearchRow(c.rows, id);
      const row = drawn.find((f) => f.id === id);
      assert.ok(row, `${id} is named by the list and drawn nowhere`);
      assert.deepEqual(strongestPairRow(c.rows, id), row,
        "the search control and the tabs answer about different rows of one pair");
      if (control.kind === "accept") {
        assert.deepEqual(tabsHolding(drawn, id), ["pendingReceived"],
          "the search offers Accept for somebody the tabs do not have waiting");
        assert.equal(control.rowId, row.friend_row_id,
          "the search would accept a different row than the Requests tab shows");
      }
      if (control.kind === "status") {
        assert.equal(control.status, row.status,
          "the search names a status off a different row than the tabs draw");
      }
      assert.notEqual(control.kind, "add",
        "the search offers to add somebody the friends list already names");
    }
  }
});

test("a person whose rows say nothing this build knows is drawn on no tab", () => {
  const unknownOnly = CASES.filter((c) =>
    namesIn(c).some((id) => c.rows.filter((f) => f.id === id).every((f) => rank(f) === 0)));
  assert.ok(unknownOnly.length >= 20, `only ${unknownOnly.length} cases hold a person with nothing to say`);
  for (const c of unknownOnly) {
    const drawn = known.fn(c.rows);
    for (const id of namesIn(c)) {
      if (!c.rows.filter((f) => f.id === id).every((f) => rank(f) === 0)) continue;
      assert.deepEqual(tabsHolding(drawn, id), [],
        `${id} is on a tab off rows that say nothing the tabs ask about`);
    }
  }
});

test("a read that never landed is still an unread list, not an empty one", () => {
  // `friends === null` is what the page's own empty states and its search
  // control ask about, and collapsing must not turn it into a list.
  assert.deepEqual(known.fn(null), [], "a null friends list does not collapse to nothing");
  assert.equal(planSearchRow(null, PEOPLE[0]).kind, "unknown",
    "the search tab stopped telling a failed read from an empty one");
});

// ── discrimination guards ───────────────────────────────────────────────────

test("the corpus holds the pairs that made the tabs contradict each other", () => {
  // The defect itself: one person whose rows land on two different tabs.
  const contradicting = CASES.filter((c) => namesIn(c).some((id) => tabsHolding(c.rows, id).length > 1));
  assert.ok(contradicting.length >= 40,
    `only ${contradicting.length} cases draw one person on two tabs before collapsing`);

  // The one this app actually makes: a friend who is also a request you are
  // still waiting on, both on the Friends tab.
  const friendAndPending = CASES.filter((c) => namesIn(c).some((id) => {
    const on = tabsHolding(c.rows, id);
    return on.includes("acceptedFriends") && on.includes("pendingSent");
  }));
  assert.ok(friendAndPending.length >= 10,
    `only ${friendAndPending.length} cases list a friend as a pending request as well`);

  // Both halves of the two-people-press-Add duplicate, before either answers.
  const bothWaiting = CASES.filter((c) => namesIn(c).some((id) => {
    const on = tabsHolding(c.rows, id);
    return on.includes("pendingReceived") && on.includes("pendingSent");
  }));
  assert.ok(bothWaiting.length >= 10,
    `only ${bothWaiting.length} cases have a pair waiting on each other`);

  // A tab whose count was a count of rows wearing the word for people.
  const overcounted = CASES.filter((c) =>
    TABS.some((tab) => {
      const on = c.rows.filter(tab.fn);
      return new Set(on.map((f) => f.id)).size < on.length;
    }));
  assert.ok(overcounted.length >= 20, `only ${overcounted.length} cases counted a person twice on a tab`);

  // The oldest row disagreeing with the strongest one, which is what makes
  // "collapse" different from "keep the first row back".
  const oldestWrong = CASES.filter((c) => namesIn(c).some((id) => {
    const mine = c.rows.filter((f) => f.id === id).sort((a, b) => a.friend_row_id - b.friend_row_id);
    return mine.length > 1 && rank(mine[0]) !== Math.max(...mine.map(rank));
  }));
  assert.ok(oldestWrong.length >= 40,
    `only ${oldestWrong.length} cases have a pair whose oldest row is not its strongest`);

  // Ties on strength decided by the row id, which is the half of the ranking
  // `pairStrength` alone cannot settle.
  const tied = CASES.filter((c) => namesIn(c).some((id) => {
    const mine = c.rows.filter((f) => f.id === id);
    const top = Math.max(...mine.map(rank));
    return mine.filter((f) => rank(f) === top).length > 1;
  }));
  assert.ok(tied.length >= 40, `only ${tied.length} cases need the row-id tie-break`);
});

test("the three tabs are three different questions, and each of them fires", () => {
  for (const tab of TABS) {
    const drawn = CASES.flatMap((c) => known.fn(c.rows)).filter(tab.fn);
    assert.ok(drawn.length >= 50, `${tab.name} draws only ${drawn.length} rows across the whole corpus`);
  }
  // Disjoint: a row on two of them would make "one row per person" too weak a
  // rule to stop the contradiction on its own.
  const overlapping = CASES.flatMap((c) => c.rows).filter((f) => TABS.filter((tab) => tab.fn(f)).length > 1);
  assert.deepEqual(overlapping, [], "one row is drawn on two tabs, so collapsing rows cannot be the whole rule");
  // And every case carries somebody: an empty corpus satisfies everything above.
  assert.ok(CASES.every((c) => c.rows.length > 0), "a case names nobody");
  assert.ok(CASES.some((c) => namesIn(c).length === PEOPLE.length), "no case names everybody");
});
