/**
 * One row per pair of people, and the button that says so.
 *
 * `friends` holds a row per relationship, direction and all: `user_id` asked,
 * `friend_id` was asked. Nothing enforces that a pair gets one — the unique
 * index that would is not in this repo, and adding it is the user's to run —
 * so the only thing standing between two people and two contradictory rows is
 * what app/friends/page.tsx does before it writes one.
 *
 * Until now that was nothing. `useSingleFlight` closed the double-click, and
 * the search results hide Add once the page knows about a row, but the page
 * learns that at load and never again: no subscription, no refetch. A request
 * that lands while the tab is open leaves the button live, and pressing it
 * writes the mirror of a request already waiting.
 *
 * Two rows is not a cosmetic duplicate. Each side then holds a pending sent and
 * a pending received; accepting one leaves the other pending forever, so the
 * Requests tab keeps offering a request from somebody who is already a friend,
 * and the friends list shows a stranger. The two presses are on two devices, so
 * no flag on either one can see the other.
 *
 * These check the rules (lib/friend-request.ts, pure) and that the page still
 * asks before it writes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { planFriendRequest, planSearchRow, type FriendRow } from "../lib/friend-request";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ME = "11111111-1111-4111-8111-111111111111";
const THEM = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

const row = (id: number, from: string, to: string, status = "pending"): FriendRow => ({
  id, user_id: from, friend_id: to, status,
});

// ── the rules ──────────────────────────────────────────────────────────────

test("with nothing between them, Add sends the request", () => {
  assert.deepEqual(planFriendRequest(ME, THEM, []), { kind: "send" });
});

test("Add on somebody who already asked you answers them instead", () => {
  // The whole defect: this used to be a second row.
  assert.deepEqual(
    planFriendRequest(ME, THEM, [row(7, THEM, ME)]),
    { kind: "accept", rowId: 7 },
  );
});

test("a request already sent is not sent again", () => {
  assert.deepEqual(planFriendRequest(ME, THEM, [row(7, ME, THEM)]), { kind: "nothing" });
});

test("people who are already friends stay one row", () => {
  for (const existing of [row(7, ME, THEM, "accepted"), row(7, THEM, ME, "accepted")]) {
    assert.deepEqual(planFriendRequest(ME, THEM, [existing]), { kind: "nothing" });
  }
});

test("a pair that already went both ways is settled by answering the inbound one", () => {
  // The repair path, for the duplicates made before any of this existed:
  // accepting the request they sent makes the pair friends, and the mirror row
  // stops being a request either screen offers.
  assert.deepEqual(
    planFriendRequest(ME, THEM, [row(7, ME, THEM), row(9, THEM, ME)]),
    { kind: "accept", rowId: 9 },
  );
});

test("which of two inbound rows gets answered doesn't depend on the read's order", () => {
  const rows = [row(12, THEM, ME), row(4, THEM, ME)];
  assert.deepEqual(planFriendRequest(ME, THEM, rows), { kind: "accept", rowId: 4 });
  assert.deepEqual(planFriendRequest(ME, THEM, [...rows].reverse()), { kind: "accept", rowId: 4 });
});

test("a status this build doesn't know is still a row, so still not a second one", () => {
  // Fail closed. Whatever a future `blocked` means, it does not mean "insert".
  assert.deepEqual(planFriendRequest(ME, THEM, [row(7, THEM, ME, "blocked")]), { kind: "nothing" });
});

test("rows about other people are not this pair", () => {
  // The read is two `in`s, which is the pair filter plus the two self-rows —
  // and a widened read must not be able to talk the button out of sending.
  const strangers = [row(1, ME, OTHER), row(2, OTHER, ME), row(3, OTHER, THEM)];
  assert.deepEqual(planFriendRequest(ME, THEM, strangers), { kind: "send" });
});

test("nobody sends themselves a friend request", () => {
  // A self-row reads as inbound and outbound at once. Ruled out here so the
  // rest of the plan never has to be right about it.
  assert.deepEqual(planFriendRequest(ME, ME, []), { kind: "nothing" });
  assert.deepEqual(planFriendRequest("", THEM, []), { kind: "nothing" });
});

// ── the page still asks before it writes ───────────────────────────────────

const PAGE = "app/friends/page.tsx";
const page = withoutComments(src(PAGE));

/** The body of `async function <name>(`, braces balanced. */
function body(name: string): string {
  const at = page.indexOf(`async function ${name}(`);
  assert.ok(at > 0, `${name} is gone from ${PAGE}`);
  const open = page.indexOf("{", page.indexOf(")", at));
  let depth = 0;
  for (let i = open; i < page.length; i++) {
    if (page[i] === "{") depth++;
    else if (page[i] === "}" && --depth === 0) return page.slice(open, i);
  }
  throw new Error(`${name} never closes`);
}

test("the request is planned against the server before a row is written", () => {
  const fn = body("runSendRequest");
  const plan = fn.indexOf("planFriendRequest(");
  // The insert itself moved into lib/friendship.ts, which is the only place
  // allowed to name a sender — see tests/friends-owner.test.ts. What stays here
  // is the order: the pair is asked about before the row is asked for.
  const insert = fn.indexOf("sendFriendRequest(");
  assert.ok(plan !== -1, "runSendRequest inserts on nothing but what the screen remembers");
  assert.ok(insert !== -1, "runSendRequest no longer sends a request at all");
  assert.ok(plan < insert, "the plan is made after the row it was supposed to prevent");
  const between = fn.slice(plan, insert);
  assert.match(between, /runAcceptRequest\(plan\.rowId\)/, "an inbound request is not answered");
  assert.ok(
    (between.match(/\breturn;/g) ?? []).length >= 2,
    "the accept and the already-there paths fall through to the insert anyway",
  );
});

test("the read it plans against looks in both directions", () => {
  // A read filtered on `user_id.eq.me` only sees the requests this student
  // sent, which is precisely the half that was never the problem.
  const fn = body("runSendRequest");
  assert.match(fn, /\.in\("user_id", \[userId, toUserId\]\)/, "the pair read is one-directional");
  assert.match(fn, /\.in\("friend_id", \[userId, toUserId\]\)/, "the pair read is one-directional");
});

test("a read that failed doesn't leave the button doing nothing", () => {
  // Failing to check is not evidence of a duplicate, and a friend request
  // nobody can send is worse than a duplicate two people can clear.
  const fn = body("runSendRequest");
  assert.match(fn, /readError\s*\n?\s*\?\s*\(\{ kind: "send" \} as const\)/);
});

test("the only insert into friends is the one that planned for it", () => {
  const inserts: string[] = [];
  for (const [file, source] of sources()) {
    const s = withoutComments(source);
    for (const m of s.matchAll(/\.from\(\s*"friends"\s*\)/g)) {
      const end = s.indexOf(";", m.index);
      if (s.slice(m.index, end === -1 ? s.length : end).includes(".insert(")) inserts.push(file);
    }
  }
  // In lib/friendship.ts rather than in the page since db/friends-owner.sql: a
  // row naming a sender is the thing that file's policy is about, so the app
  // writes one from one module. The page still plans the pair before calling
  // it — the test above is that half, and it is why this is one sweep and not
  // two rules.
  assert.deepEqual(inserts, ["lib/friendship.ts"], "a second place writes friend rows without planning the pair");
  assert.match(page, /sendFriendRequest\(supabase, \{ sender: userId,/, "the page names somebody else as the sender");
});

test("the search results offer Accept to somebody who has already asked you", () => {
  // The pill here read "Pending" for both directions — which on their request
  // means "you asked, sit tight", the one thing it isn't. The student searched
  // this person on purpose; the answer belongs where they are looking.
  //
  // The decision moved into `planSearchRow` (see tests/friend-search-claims),
  // so it is checked as a value here rather than as a shape in the page; what
  // the page still owes is wiring that Accept to the row the plan named.
  assert.deepEqual(
    planSearchRow([{ id: THEM, status: "pending", direction: "received", friend_row_id: 7 }], THEM),
    { kind: "accept", rowId: 7 },
    "the search results still treat a request you received like one you sent",
  );
  assert.deepEqual(
    planSearchRow([{ id: THEM, status: "pending", direction: "sent", friend_row_id: 7 }], THEM),
    { kind: "status", status: "pending" },
    "a request you sent is offered back to you as one you can accept",
  );
  assert.match(page, /acceptRequest\(control\.rowId\)/, "the Accept there does nothing");
});
