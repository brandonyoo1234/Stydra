/**
 * The board, and the reason it moved to the server.
 *
 * It used to be built in the browser: read `packs` for me and everyone I'm
 * friends with, count the cards, sort. That read can only ever return my own
 * packs — a pack is readable by its owner and its members, and a friend is
 * neither — so every friend scored 0 XP off 0 packs and whoever was looking
 * came first, every time, forever. Nothing threw and nothing logged; the board
 * rendered exactly as designed around an empty answer.
 *
 * No test here can check a row-level security policy. What it can check is the
 * arithmetic, and that the read hasn't quietly moved back into the page.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { boardIds, tally } from "../lib/leaderboard";

const ROOT = join(import.meta.dirname, "..");
const ME = "me-uuid";

const pack = (user_id: string, cards: number) => ({
  user_id,
  flashcards: Array.from({ length: cards }, (_, i) => ({ question: `q${i}`, answer: `a${i}` })),
});

// ── who is on the board ───────────────────────────────────────────────────
test("I am on my own board, first", () => {
  assert.deepEqual(boardIds([], ME), [ME]);
});

test("a friend counts from either side of the pair", () => {
  // Whoever sent the request is `user_id`; the board must not depend on that.
  assert.deepEqual(boardIds([{ user_id: ME, friend_id: "a" }], ME), [ME, "a"]);
  assert.deepEqual(boardIds([{ user_id: "a", friend_id: ME }], ME), [ME, "a"]);
});

test("two people who both sent a request appear once", () => {
  // Both rows can be accepted. Listed twice, the same person shows up with the
  // same score sorted next to themselves — which reads as a rendering bug.
  const rows = [
    { user_id: ME, friend_id: "a" },
    { user_id: "a", friend_id: ME },
  ];
  assert.deepEqual(boardIds(rows, ME), [ME, "a"]);
});

test("a row that isn't mine puts nobody on my board", () => {
  // The query filters on me, so this shouldn't arrive — but the cost of it
  // arriving is a stranger's name and score on a private page.
  assert.deepEqual(boardIds([{ user_id: "a", friend_id: "b" }], ME), [ME]);
});

test("a row naming me twice doesn't list me twice", () => {
  assert.deepEqual(boardIds([{ user_id: ME, friend_id: ME }], ME), [ME]);
});

// ── the tally ─────────────────────────────────────────────────────────────
test("cards and packs are counted per person", () => {
  const ids = [ME, "a"];
  const rows = [pack(ME, 3), pack(ME, 4), pack("a", 10)];
  assert.deepEqual(tally(ids, rows), [
    { userId: ME, cards: 7, packs: 2 },
    { userId: "a", cards: 10, packs: 1 },
  ]);
});

test("a friend who hasn't started still gets a line", () => {
  // Dropping them would take them off the board rather than put them at the
  // bottom, which reads as "they aren't your friend any more".
  assert.deepEqual(tally([ME, "a"], [pack(ME, 1)]), [
    { userId: ME, cards: 1, packs: 1 },
    { userId: "a", cards: 0, packs: 0 },
  ]);
});

test("a pack belonging to nobody on the board is not counted", () => {
  // Otherwise a query that matched more than it was asked for credits a
  // stranger's cards to whoever happens to sort next to them.
  assert.deepEqual(tally([ME], [pack(ME, 2), pack("stranger", 500)]), [
    { userId: ME, cards: 2, packs: 1 },
  ]);
});

test("a row whose flashcards aren't a list counts as a pack with no cards", () => {
  // `.length` on the raw column would have scored a stray string by its
  // characters — a one-word pack worth more XP than a real one.
  const rows = [
    { user_id: ME, flashcards: null },
    { user_id: ME, flashcards: "not a list" },
    { user_id: ME, flashcards: { question: "one card, unwrapped" } },
  ];
  assert.deepEqual(tally([ME], rows), [{ userId: ME, cards: 0, packs: 3 }]);
});

test("a row that came back counted scores the same as one that came back with cards", () => {
  // The two shapes the read can answer in. Which one arrives depends on
  // whether db/pack-card-count.sql has been run, and a board that could tell
  // the difference would move every friend's XP the day somebody pastes it.
  const counted = [{ user_id: ME, card_count: 3 }, { user_id: ME, card_count: 4 }];
  assert.deepEqual(tally([ME], counted), [{ userId: ME, cards: 7, packs: 2 }]);
  assert.deepEqual(tally([ME], counted), tally([ME], [pack(ME, 3), pack(ME, 4)]));
  // An empty pack is still a pack, from either column.
  assert.deepEqual(tally([ME], [{ user_id: ME, card_count: 0 }]), [{ userId: ME, cards: 0, packs: 1 }]);
});

test("the order asked for is the order returned", () => {
  // The page sorts by XP afterwards, but `me` leading is what marks the row
  // as yours before that happens.
  const ids = [ME, "a", "b", "c"];
  assert.deepEqual(
    tally(ids, []).map((s) => s.userId),
    ids,
  );
});

// ── and it stays on the server ────────────────────────────────────────────
test("the page does not read packs from the browser", () => {
  // The whole bug in one line. If this comes back, the board silently returns
  // to scoring every friend zero, and no test above would notice.
  const page = readFileSync(join(ROOT, "app/leaderboard/page.tsx"), "utf8");
  const reads = page.match(/from\(\s*["']packs["']\s*\)/g) ?? [];
  assert.deepEqual(reads, [], "packs must be read by app/api/leaderboard/route.ts");
});

test("the route takes the friend list from the token, not the caller", () => {
  // It reads with the service role, which can read anyone. The only thing
  // stopping it reading a stranger's packs is that the id it uses comes from
  // the verified user rather than from the request.
  const route = readFileSync(join(ROOT, "app/api/leaderboard/route.ts"), "utf8");
  assert.match(route, /requireAuth\(req\)/);
  assert.match(route, /const me = user\.id/);
  assert.doesNotMatch(route, /searchParams|req\.json\(\)/);
  // And that `me` is the id the friend list is actually read for. Checking where
  // the variable comes from and not where it goes leaves the middle of the chain
  // unpinned: the board would be built for whatever else was passed instead.
  assert.match(route, /readFriendships<FriendRow>\(\s*\(\) =>[^;]*?,\s*me,\s*\)/);
});

test("the cards it never renders are cards it never asks for", () => {
  // `PackRow` has said "Never the cards themselves" since it was written,
  // while the request under it named `flashcards` and pulled every question
  // and answer of every friend's every pack through this function to call
  // `.length`. The column comes from `readCounted` now — see
  // lib/pack-counts.ts — so the select can't name either column directly.
  const route = readFileSync(join(ROOT, "app/api/leaderboard/route.ts"), "utf8");
  assert.match(route, /readCounted\(/);
  assert.match(route, /\.select\(`user_id, \$\{column\}`\)/);
  const lib = readFileSync(join(ROOT, "lib/leaderboard.ts"), "utf8");
  assert.match(lib, /standing\.cards \+= cardCount\(row\);/);
});
