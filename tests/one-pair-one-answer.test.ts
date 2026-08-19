/**
 * One pair of people, one answer — and the search tab agreeing with the two
 * tabs beside it.
 *
 * A friendship is a row in `friends`, and a pair can own more than one: the
 * read that plans an Add and the insert that follows it are two round trips
 * with no unique key underneath them, so two people pressing Add on each other
 * in the same minute end up with a pending row each. lib/friend-request.ts
 * exists because that has already happened.
 *
 * app/friends/page.tsx draws three tabs off one list, and each of them filters
 * the whole of it — so a pair holding two rows is drawn on two tabs. The search
 * results did not: `planSearchRow` took `friends.find(...)`, and
 * `readFriendships` pages on `id`, so that is the *oldest* row about the pair,
 * on every load, permanently. The oldest row is the one that says least about
 * where the pair got to. A student who answered a request from the Requests tab
 * had the answered row turn accepted while their own older outbound row stayed
 * pending forever, and searching that friend's name then drew a grey "Pending"
 * pill — "you asked, sit tight" — beside somebody the Friends tab one panel up
 * was listing as a friend.
 *
 * The rule this file encodes is not a list of answers. It is:
 *
 *   1. the answer does not depend on the order the rows arrive in, and
 *   2. it is drawn from the strongest row the pair owns, where "strongest" is
 *      the order of the tabs themselves — Friends, then Requests, then Sent,
 *      then a status this build has never heard of — ties going to the lowest
 *      row id, which is the row `planFriendRequest` would act on.
 *
 * The three ranks are not restated here: they are lifted out of
 * app/friends/page.tsx as the page's own three tab predicates and compiled, so
 * a rewiring of a tab fails this file rather than passing it by paraphrase.
 * The corpus is seeded and generated, and the discrimination guards at the
 * bottom assert it still holds the shapes that separate the two answers —
 * pairs whose oldest row disagrees with their strongest one, pairs listed as
 * friends while an older row of theirs says pending, and requests waiting
 * behind an outbound row.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  planSearchRow,
  planFriendRequest,
  type FriendListing,
  type FriendRow,
  type SearchRowControl,
} from "../lib/friend-request";
import { pairStrength } from "../lib/friend-pairs";
import { src, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ME = "11111111-1111-4111-8111-111111111111";
const THEM = "22222222-2222-4222-8222-222222222222";
const OTHERS = [
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
  "55555555-5555-4555-8555-555555555555",
];

/** Seeded, so a failure names the same pair of rows every time it is run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── the ranking, lifted out of the page's own tabs ──────────────────────────

const PAGE = withoutComments(src("app/friends/page.tsx"));

/**
 * One tab's membership test, compiled from the page's source.
 *
 * Lifted rather than restated: these three predicates are the other channel
 * carrying the same claim, and a test that restates what a tab *should* say is
 * satisfiable by a paraphrase the page never renders.
 */
function tabPredicate(name: string): { text: string; fn: (f: FriendListing) => boolean } {
  const decl = `const ${name} = known.filter(`;
  const at = PAGE.indexOf(decl);
  assert.notEqual(at, -1, `${name} is no longer a filter over the whole friends list`);
  const open = at + decl.length - 1;
  const text = PAGE.slice(open + 1, closeParen(PAGE, open) - 1).trim();
  assert.match(text, /^\(f\)\s*=>/, `${name}'s filter is no longer a one-argument arrow`);
  // A `: Friend` annotation would make `new Function` throw rather than
  // silently compile, but an annotation inside the body would not — and a lift
  // that always answers the same thing is dead code that still passes.
  assert.doesNotMatch(text, /:\s*[A-Za-z]/, `${name}'s filter carries a type annotation`);
  return { text, fn: new Function(`return (${text});`)() as (f: FriendListing) => boolean };
}

const friendsTab = tabPredicate("acceptedFriends");
const requestsTab = tabPredicate("pendingReceived");
const sentTab = tabPredicate("pendingSent");

/**
 * How much a row settles about the pair, in the order the tabs are drawn in.
 * Higher wins. Built out of the lifted predicates, not out of the module under
 * test.
 */
const rank = (f: FriendListing): number =>
  friendsTab.fn(f) ? 3 : requestsTab.fn(f) ? 2 : sentTab.fn(f) ? 1 : 0;

// ── the corpus ──────────────────────────────────────────────────────────────

type Case = { rows: FriendListing[]; them: string };

/** Statuses the table has held, plus ones this build has never heard of. */
const STATUSES = ["accepted", "pending", "pending", "pending", "blocked", "declined", "requested"];

function shuffle<T>(xs: T[], rand: () => number): T[] {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

function corpus(): Case[] {
  const rand = rng(20260819);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const cases: Case[] = [];
  let nextId = 1;

  for (let i = 0; i < 360; i++) {
    const pairRows = Math.floor(rand() * 4); // 0..3 rows about the pair
    const noiseRows = Math.floor(rand() * 5); // rows about somebody else
    // Row ids are handed out from a shuffled pool, so which row is oldest is
    // independent of what it says — otherwise "the strongest row" and "the
    // first row" would agree by construction and nothing here would separate
    // them.
    const pool = shuffle(
      Array.from({ length: pairRows + noiseRows }, () => nextId++),
      rand,
    );
    const rows: FriendListing[] = [];
    for (let k = 0; k < pairRows; k++) {
      rows.push({
        id: THEM,
        status: pick(STATUSES),
        direction: rand() < 0.5 ? "sent" : "received",
        friend_row_id: pool[rows.length],
      });
    }
    for (let k = 0; k < noiseRows; k++) {
      rows.push({
        id: pick(OTHERS),
        status: pick(STATUSES),
        direction: rand() < 0.5 ? "sent" : "received",
        friend_row_id: pool[rows.length],
      });
    }
    cases.push({ rows: shuffle(rows, rand), them: THEM });
  }
  return cases;
}

const CASES = corpus();

/** The rows a case holds about the pair. */
const about = (c: Case) => c.rows.filter((f) => f.id === c.them);

/** The strongest row the pair owns, lowest id first among equals. */
function strongest(c: Case): FriendListing | null {
  const mine = about(c);
  if (mine.length === 0) return null;
  const top = Math.max(...mine.map(rank));
  return mine
    .filter((f) => rank(f) === top)
    .reduce((a, b) => (a.friend_row_id <= b.friend_row_id ? a : b));
}

/** What the old code drew: the first row back, and the read is ordered by id. */
function oldestRow(c: Case): FriendListing | undefined {
  return [...c.rows].sort((a, b) => a.friend_row_id - b.friend_row_id).find((f) => f.id === c.them);
}

/** The same rows as `planFriendRequest` reads them, straight off the table. */
const asTableRows = (c: Case): FriendRow[] =>
  c.rows.map((f) => ({
    id: f.friend_row_id,
    user_id: f.direction === "sent" ? ME : f.id,
    friend_id: f.direction === "sent" ? f.id : ME,
    status: f.status,
  }));

/** Every ordering this test drives one case through. */
function orderings(rows: FriendListing[]): FriendListing[][] {
  const rand = rng(0x0f1e2d3c);
  const byId = [...rows].sort((a, b) => a.friend_row_id - b.friend_row_id);
  return [
    rows,
    byId,
    [...byId].reverse(),
    ...Array.from({ length: 6 }, () => shuffle([...rows], rand)),
  ];
}

// ── the rule ────────────────────────────────────────────────────────────────

test("one pair gets one answer, whatever order the rows arrive in", () => {
  for (const c of CASES) {
    const answers = orderings(c.rows).map((rows) => planSearchRow(rows, c.them));
    for (const answer of answers) {
      assert.deepEqual(
        answer,
        answers[0],
        `the control moved when the rows did: ${JSON.stringify(c.rows)}`,
      );
    }
  }
});

test("the control is drawn from the strongest row the pair owns", () => {
  for (const c of CASES) {
    const best = strongest(c);
    const expected: SearchRowControl = !best
      ? { kind: "add" }
      : rank(best) === 2
        ? { kind: "accept", rowId: best.friend_row_id }
        : { kind: "status", status: best.status };
    assert.deepEqual(
      planSearchRow(c.rows, c.them),
      expected,
      `drawn off the wrong row: ${JSON.stringify(c.rows)}`,
    );
  }
});

test("the search tab never contradicts the tab the pair is drawn on", () => {
  for (const c of CASES) {
    const mine = about(c);
    const control = planSearchRow(c.rows, c.them);

    if (mine.some(friendsTab.fn)) {
      // The Friends tab is listing this person. A pill saying anything else, or
      // a button offering to add or accept them, is the screen disagreeing with
      // itself about one pair.
      assert.deepEqual(control, { kind: "status", status: "accepted" }, JSON.stringify(c.rows));
    } else if (mine.some(requestsTab.fn)) {
      // Their request is waiting on the Requests tab. The answer belongs where
      // the student went looking for them, and it has to name a row that tab
      // actually holds — a row `acceptRequest` can turn accepted.
      assert.equal(control.kind, "accept", JSON.stringify(c.rows));
      const named = mine.find(
        (f) => control.kind === "accept" && f.friend_row_id === control.rowId,
      );
      assert.ok(named && requestsTab.fn(named), `accepts a row the Requests tab hasn't got`);
    } else if (mine.some(sentTab.fn)) {
      assert.deepEqual(control, { kind: "status", status: "pending" }, JSON.stringify(c.rows));
    } else if (mine.length > 0) {
      assert.equal(control.kind, "status", JSON.stringify(c.rows));
    } else {
      assert.deepEqual(control, { kind: "add" }, JSON.stringify(c.rows));
    }
  }
});

test("when it offers Accept it names the row the button will accept", () => {
  for (const c of CASES) {
    const control = planSearchRow(c.rows, c.them);
    if (control.kind !== "accept") continue;
    // planFriendRequest is what the press actually runs against the fresh read.
    // If the two picked different rows, the pill would name one request and the
    // press would answer another.
    assert.deepEqual(
      planFriendRequest(ME, c.them, asTableRows(c)),
      { kind: "accept", rowId: control.rowId },
      `the control and the press disagree about which row: ${JSON.stringify(c.rows)}`,
    );
  }
});

test("the exported ranking is the order the tabs are drawn in", () => {
  // Numbers are the module's business; the ordering is the rule. Asserting the
  // ordering rather than the values means a renumbering that keeps the meaning
  // passes and a reordering fails.
  // Capped: this is quadratic, and the ordering is a property of the two
  // functions rather than of how many rows they are shown.
  const rows = CASES.flatMap(about).slice(0, 400);
  for (const a of rows) {
    for (const b of rows) {
      assert.equal(
        Math.sign(pairStrength(a) - pairStrength(b)),
        Math.sign(rank(a) - rank(b)),
        `${JSON.stringify(a)} vs ${JSON.stringify(b)}`,
      );
    }
  }
});

// ── the corpus is made of the shapes that separate the two answers ──────────

test("the three tabs are three different questions, and each of them fires", () => {
  assert.equal(new Set([friendsTab.text, requestsTab.text, sentTab.text]).size, 3);
  const rows = CASES.flatMap((c) => c.rows);
  for (const [name, tab] of [
    ["Friends", friendsTab],
    ["Requests", requestsTab],
    ["Sent", sentTab],
  ] as const) {
    assert.ok(rows.filter(tab.fn).length >= 20, `${name} matches almost nothing in the corpus`);
  }
  // Mutually exclusive, or "the strongest row" would not be a ranking at all.
  for (const f of rows) {
    assert.ok([friendsTab, requestsTab, sentTab].filter((t) => t.fn(f)).length <= 1);
  }
});

test("the corpus holds the pairs that made the two answers differ", () => {
  let moved = 0;
  let friendCalledPending = 0;
  let requestHiddenBehindYourOwn = 0;
  let multiRow = 0;
  let unknownStatus = 0;
  let strangers = 0;
  const ids = new Set<number>();

  for (const c of CASES) {
    const mine = about(c);
    const old = oldestRow(c);
    const best = strongest(c);
    if (old && best && old.friend_row_id !== best.friend_row_id) moved++;
    if (old && !friendsTab.fn(old) && mine.some(friendsTab.fn)) friendCalledPending++;
    if (old && sentTab.fn(old) && mine.some(requestsTab.fn)) requestHiddenBehindYourOwn++;
    if (mine.length >= 2) multiRow++;
    if (mine.some((f) => rank(f) === 0)) unknownStatus++;
    if (mine.length === 0) strangers++;
    for (const f of c.rows) ids.add(f.friend_row_id);
  }

  // Every row id in the corpus is distinct, so "the lowest id" is never a tie
  // this test resolves by accident.
  assert.equal(ids.size, CASES.flatMap((c) => c.rows).length);

  assert.ok(moved >= 60, `only ${moved} pairs whose oldest row is not their strongest`);
  assert.ok(
    friendCalledPending >= 15,
    `only ${friendCalledPending} pairs the old code drew as anything but friends while the Friends tab listed them`,
  );
  assert.ok(
    requestHiddenBehindYourOwn >= 15,
    `only ${requestHiddenBehindYourOwn} waiting requests sitting behind the student's own outbound row`,
  );
  assert.ok(multiRow >= 90, `only ${multiRow} pairs own more than one row`);
  assert.ok(unknownStatus >= 25, `only ${unknownStatus} pairs hold a status this build can't name`);
  assert.ok(strangers >= 30, `only ${strangers} people the student has no row about`);
});
