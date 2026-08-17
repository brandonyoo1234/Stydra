/**
 * "Add friend", offered to a student's friend of six months.
 *
 * app/friends/page.tsx holds its friends as `Friend[] | null`, and the null is
 * load-bearing: a read of the `friends` table that never landed — a denied
 * policy, a dropped connection, a page of rows that came back short — is not a
 * student with no friends. Both empty states on the other two tabs ask which of
 * the two they are looking at before they say anything. The third tab did not.
 *
 * The search results looked the person up in `known`, which is `friends ?? []`,
 * and an empty list is a complete answer about everybody in it. So over a
 * failed read every result came back a stranger, and the row drew the control a
 * stranger gets. The student searched their friend by name and the screen
 * offered to add them — a claim that there is nothing between these two, made
 * by the one thing on the page that had just failed to find out. Worse for the
 * person whose request was waiting: the Accept that would have answered them
 * was replaced by Add, and their request was already invisible on the requests
 * tab for the same reason. Three tabs, one unread list, nowhere left to see it.
 *
 * The rule is the same one the tabs already follow, and it is about the state
 * rather than about this button: a control is a claim, and a claim about a pair
 * may only be drawn from a list that was actually read. Null draws nothing at
 * all — the failure banner and its Retry are then the whole of what the screen
 * says about a pair it cannot describe.
 *
 * The decision is `planSearchRow` in lib/friend-request.ts, pure, so the four
 * answers can be checked without a database or a browser; the page is checked
 * for asking it about the right list and for drawing nothing when it says so.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { planSearchRow, type FriendListing } from "../lib/friend-request";
import { src, blockEnd, guardsAt } from "./source-scan";
import { withoutComments } from "./strip-comments";

const THEM = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

const listing = (
  id: string,
  status: string,
  direction: "sent" | "received",
  friend_row_id = 1,
): FriendListing => ({ id, status, direction, friend_row_id });

// ── the rule ───────────────────────────────────────────────────────────────

test("a list nobody read says nothing about anybody", () => {
  // The defect, as a value. Whoever the row is about, an unread list is not
  // evidence that this pair are strangers.
  for (const who of [THEM, OTHER, ""]) {
    assert.deepEqual(planSearchRow(null, who), { kind: "unknown" });
  }
});

test("a list that was read and holds nobody is a different answer", () => {
  // The whole distinction: `[]` is a student with no friends, and Add is then
  // the honest control. Collapsing the two — either way round — is the bug.
  assert.deepEqual(planSearchRow([], THEM), { kind: "add" });
  assert.notDeepEqual(planSearchRow([], THEM), planSearchRow(null, THEM));
});

test("somebody who already asked you is offered the answer, by row", () => {
  assert.deepEqual(
    planSearchRow([listing(THEM, "pending", "received", 7)], THEM),
    { kind: "accept", rowId: 7 },
  );
});

test("a request you sent is not something you can accept", () => {
  // Same status, other direction. This is the pill, not the button.
  assert.deepEqual(
    planSearchRow([listing(THEM, "pending", "sent", 7)], THEM),
    { kind: "status", status: "pending" },
  );
});

test("people already friends are reported as they are, either way round", () => {
  for (const direction of ["sent", "received"] as const) {
    assert.deepEqual(
      planSearchRow([listing(THEM, "accepted", direction, 7)], THEM),
      { kind: "status", status: "accepted" },
    );
  }
});

test("a status this build doesn't know is still a row", () => {
  // Fail toward "there is something here". Whatever a future `blocked` means,
  // it does not mean these two have never met.
  const plan = planSearchRow([listing(THEM, "blocked", "received", 7)], THEM);
  assert.deepEqual(plan, { kind: "status", status: "blocked" });
});

test("a list that was read always has an answer in it", () => {
  // The converse, and the reason `unknown` is a fourth kind rather than a
  // fallback: having read the list is having an answer about everybody, so
  // nothing an array can hold may come back as "we don't know".
  const rows = [
    listing(OTHER, "accepted", "sent", 1),
    listing(THEM, "pending", "received", 9),
    listing(THEM, "blocked", "sent", 4),
  ];
  for (const who of [THEM, OTHER, "", "nobody"]) {
    for (const list of [[], rows, rows.slice(1), rows.slice(0, 2)]) {
      assert.notEqual(
        planSearchRow(list, who).kind,
        "unknown",
        `a read list said it hadn't been read, about ${JSON.stringify(who)}`,
      );
    }
  }
});

test("the row that answers is the row about the person searched", () => {
  // Rows about other people are in the same list, and the friend list of
  // somebody with friends is mostly other people.
  const rows = [
    listing(OTHER, "accepted", "sent", 1),
    listing(THEM, "pending", "received", 9),
    listing("44444444-4444-4444-8444-444444444444", "pending", "sent", 3),
  ];
  assert.deepEqual(planSearchRow(rows, THEM), { kind: "accept", rowId: 9 });
  assert.deepEqual(planSearchRow(rows.slice(0, 1), THEM), { kind: "add" });
});

// ── the screen asks the right list, and draws nothing when it can't ────────

const PAGE = "app/friends/page.tsx";
const page = withoutComments(src(PAGE));

/** The body of the callback that draws one search result. */
function searchRow(): { text: string; at: number } {
  const map = page.indexOf("searchResults.map(");
  assert.ok(map > 0, `the search results are no longer mapped in ${PAGE}`);
  const open = page.indexOf("{", page.indexOf("=>", map));
  assert.ok(open > map, "the search result callback has no body");
  return { text: page.slice(open, blockEnd(page, open)), at: open };
}

test("the plan is made from the list that can admit it was never read", () => {
  // `known` is `friends ?? []` and cannot say "unknown" — handing it here is
  // the defect written as one word, and it type-checks.
  // Both arguments: the list that can say "never read", and the person this
  // row is about. Asking about anything else — the name shown, the row index —
  // finds no row and draws the stranger's control again, by a different route
  // to the same screen.
  const { text } = searchRow();
  assert.match(
    text,
    /planSearchRow\(friends, user\.user_id\)/,
    "the search row plans against something other than this list and this person",
  );
  assert.doesNotMatch(text, /\bknown\b/, "the search row still consults the list with the null flattened out");
  assert.match(
    page,
    /const \[friends, setFriends\] = useState<Friend\[\] \| null>\(null\)/,
    "the list the plan is made from opens on an empty list rather than on no list",
  );
});

test("nothing the row can say about a pair escapes the guard that knows", () => {
  // Every sentence and control in this row that describes the two people —
  // counted by looking for them rather than by naming the branches, so a
  // fourth answer added later has to sit under the same guard or fail here.
  const { text, at } = searchRow();
  const claims = [...text.matchAll(/t\("friends\.(addFriend|accept|friendsStatus|pending)"\)/g)];
  assert.equal(claims.length, 4, `${claims.length} relationship claims in the search row, expected 4`);
  for (const claim of claims) {
    const guards = guardsAt(page, at + claim.index);
    assert.ok(
      guards.some((g) => /kind === "unknown"/.test(g)),
      `${claim[0]} is drawn without asking whether the friend list was read: ${JSON.stringify(guards)}`,
    );
  }
});

test("what an unread list draws is nothing, not a quieter claim", () => {
  // The banner above is already saying why. A placeholder pill here would be a
  // second thing on the screen talking about a pair nobody read.
  const { text } = searchRow();
  assert.match(text, /control\.kind === "unknown" \? null/, "the unknown branch renders something");
});
