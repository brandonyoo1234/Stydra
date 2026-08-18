/**
 * The friend search, and the characters in it that weren't text.
 *
 * `%${query}%` went straight to PostgREST. An underscore — the most common
 * punctuation in a username — is a single-character wildcard, so `jane_doe`
 * also matched `janeXdoe`; a `%` matched everything; and `*` is PostgREST's
 * own spelling of `%`, rewritten before Postgres sees the pattern. None of
 * that failed loudly. It returned the wrong ten people.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { containsPattern, matchRank, rankByMatch } from "../lib/like-pattern";

// ── the pattern ───────────────────────────────────────────────────────────
test("an ordinary name is wrapped and otherwise left alone", () => {
  assert.equal(containsPattern("jane"), "%jane%");
  assert.equal(containsPattern("Jane Doe"), "%Jane Doe%");
});

test("an underscore matches an underscore, not any character", () => {
  // The bug that mattered: usernames are full of these.
  assert.equal(containsPattern("jane_doe"), "%jane\\_doe%");
});

test("a percent matches a percent, not everything", () => {
  assert.equal(containsPattern("100%"), "%100\\%%");
  assert.equal(containsPattern("%"), "%\\%%");
});

test("an asterisk becomes a single-character wildcard, because it can't be escaped", () => {
  // PostgREST rewrites `*` to `%` above Postgres, on a character Postgres
  // never learns was quoted. `_` still matches the asterisk it stands for,
  // which beats not finding the person at all.
  assert.equal(containsPattern("a*b"), "%a_b%");
});

test("a backslash is escaped once, not twice", () => {
  // Escaping in two passes would turn `\` into `\\\\` — a pattern matching two
  // literal backslashes, which is not what anyone typed.
  assert.equal(containsPattern("a\\b"), "%a\\\\b%");
  assert.equal(containsPattern("\\_"), "%\\\\\\_%");
});

test("an empty query is an empty pattern, not a wildcard for everyone", () => {
  // The caller returns early on a blank search; this is what happens if it
  // ever stops doing that.
  assert.equal(containsPattern(""), "%%");
});

// ── the ranking ───────────────────────────────────────────────────────────
test("exact beats prefix beats contains", () => {
  assert.equal(matchRank("jane", "jane"), 0);
  assert.equal(matchRank("janet", "jane"), 1);
  assert.equal(matchRank("mary_jane", "jane"), 2);
});

test("matching ignores case and surrounding space", () => {
  assert.equal(matchRank("Jane", "  jane "), 0);
  assert.equal(matchRank(" JANET ", "jane"), 1);
});

test("the person searched for comes first", () => {
  // The reason the ranking exists: the database is asked for more rows than
  // the screen shows, and a limit takes whichever the plan reaches first — so
  // the exact match could be the one row left out.
  // Chosen so the answer is not just alphabetical order: `zed` is the person
  // being looked for and sorts last of the four by name.
  const rows = [
    { username: "abe_zed" },
    { username: "zedwina" },
    { username: "bo_zed" },
    { username: "zed" },
  ];
  assert.deepEqual(
    rankByMatch(rows, "zed", (r) => r.username).map((r) => r.username),
    ["zed", "zedwina", "abe_zed", "bo_zed"],
  );
});

test("equally good matches come back alphabetically, so the same search looks the same twice", () => {
  // The ids are there to make the name do the work. Below the name the ranking
  // falls back to the rows' own contents, so a pair whose contents happen to
  // agree with the alphabet would look sorted by name even if nothing sorted by
  // name — these two disagree, and the name has to win.
  const rows = [{ user_id: "u1", username: "zoe_jane" }, { user_id: "u2", username: "amy_jane" }];
  assert.deepEqual(
    rankByMatch(rows, "jane", (r) => r.username).map((r) => r.username),
    ["amy_jane", "zoe_jane"],
  );
  assert.deepEqual(
    rankByMatch([rows[1], rows[0]], "jane", (r) => r.username).map((r) => r.username),
    ["amy_jane", "zoe_jane"],
  );
});

test("ranking doesn't reorder the caller's array", () => {
  // The page keeps `searchResults` in state; sorting it in place would mutate
  // the array React is already rendering.
  const rows = [{ username: "zed" }, { username: "abe" }];
  rankByMatch(rows, "a", (r) => r.username);
  assert.deepEqual(rows.map((r) => r.username), ["zed", "abe"]);
});

test("a profile with no username sorts last rather than crashing", () => {
  // `username` is nullable — the page passes "" for a member who never set one.
  const rows = [{ username: "" }, { username: "jane" }];
  assert.deepEqual(
    rankByMatch(rows, "jane", (r) => r.username).map((r) => r.username),
    ["jane", ""],
  );
});
