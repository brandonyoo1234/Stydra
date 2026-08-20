/**
 * A friendship is only yours to write if you are the one asking.
 *
 * The policies on `friends` were made in the Supabase dashboard and had never
 * been read back into this repo — tests/owned-writes.test.ts has said so since
 * it was written, in the message it raises when a write is aimed by a row id
 * and nothing else: "what stops them reaching somebody else's row is a policy
 * that isn't in this repo". Read back off pg_policies, one of the three turned
 * out to be `for all` with a with_check of
 * `auth.uid() = user_id or auth.uid() = friend_id`, and permissive policies are
 * OR'd, so that one decided. Anyone signed in could POST a `friends` row naming
 * themselves as the `friend_id` and anybody at all as the `user_id`, using the
 * publishable key that ships inside the client bundle — a friendship the other
 * person never asked for, indistinguishable afterwards from one they accepted,
 * and worth /leaderboard: a friends-only board carrying their XP, their pack
 * counts, their username and their avatar.
 *
 * db/friends-owner.sql closes it. The .sql cannot be run from here, so what
 * this file does instead is *read* it: the policies are parsed out, their
 * boolean expressions compiled, and the four questions the database actually
 * asks — may this row be inserted, read, updated, deleted, by this signed-in
 * id — are answered over a seeded corpus of rows. The three policies the file
 * replaces are quoted in its header for reversibility, and they are compiled
 * and driven over the same corpus, which is what makes this a measurement
 * rather than a restatement: the old set has to *admit* the forged row and the
 * new set has to refuse it, or the corpus is not separating anything.
 *
 * Two of the four questions must come out unchanged. Either side of a
 * friendship still reads it and either side still ends it — those are the
 * friends list and the Remove button, and a policy file that tightened them
 * would take a working screen away in exchange for a hole.
 *
 * The other half is the app. `sendFriendRequest` in lib/friendship.ts is the
 * only place that puts a `user_id` into this table, and every row it is driven
 * to write here is fed straight back into the compiled INSERT policy: the code
 * is checked against the rule the .sql states, not against a second copy of it
 * written down in this file. And because a policy cannot compare a row before
 * an update to the row after it, the file closes the retargeting door with a
 * column grant instead — so the columns granted there are checked against every
 * column the app is capable of updating on this table.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { NOT_A_USER_ID, NOT_YOURS, eitherSide, sendFriendRequest } from "../lib/friendship";
import { fakeWriteClient } from "./fake-write-client";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DB = join(import.meta.dirname, "../db");
const FILE = "friends-owner.sql";
const SQL = readFileSync(join(DB, FILE), "utf8");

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

// ── the file, in its two halves ─────────────────────────────────────────────

/** The statements — every line that isn't a comment. */
const BODY = SQL.split("\n").filter((l) => !l.trimStart().startsWith("--")).join("\n");

/**
 * The header, with the comment markers taken off.
 *
 * The three policies this file replaces live in here, because a migration that
 * cannot be undone is one nobody will run. Parsing them from the same place a
 * human reads them is what stops the quote rotting into decoration: change what
 * the file replaces without changing the quote and the discrimination guards
 * below stop separating anything, loudly.
 */
const HEADER = SQL.split("\n").filter((l) => l.trimStart().startsWith("--"))
  .map((l) => l.replace(/^\s*--\s?/, "")).join("\n");

type Op = "select" | "insert" | "update" | "delete";
type Verb = Op | "all";
type Policy = { name: string; verb: Verb; using: string | null; check: string | null };

/** The parenthesised expression starting at `open`, brackets balanced. */
function balanced(s: string, open: number): string {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return s.slice(open + 1, i);
  }
  throw new Error(`db/${FILE}: an expression at ${open} never closes`);
}

/** A clause of one policy, or null when the policy doesn't state that half. */
function clause(text: string, keyword: string): string | null {
  const at = text.indexOf(keyword);
  if (at === -1) return null;
  return balanced(text, text.indexOf("(", at + keyword.length)).trim();
}

/**
 * Every policy `word` declares on this table.
 *
 * `create` reads the statements; `previous` reads the quoted readback in the
 * header. One parser for both, so the two sets are compared on identical terms
 * and neither can be read more generously than the other.
 */
function policies(text: string, word: "create" | "previous"): Policy[] {
  const found: Policy[] = [];
  const decl = new RegExp(`${word} policy "([^"]+)" on friends\\s+for (select|insert|update|delete|all) to authenticated`, "g");
  for (const m of text.matchAll(decl)) {
    const end = text.indexOf(";", m.index);
    const tail = text.slice(m.index + m[0].length, end === -1 ? text.length : end);
    found.push({ name: m[1], verb: m[2] as Verb, using: clause(tail, "using"), check: clause(tail, "with check") });
  }
  return found;
}

const NOW = policies(BODY, "create");
const BEFORE = policies(HEADER, "previous");

// ── the expressions, compiled ───────────────────────────────────────────────

type Row = { user_id: string; friend_id: string };

/**
 * One policy expression as a function of the signed-in id and the row.
 *
 * Every token is checked against the handful this file's policies are written
 * in before anything is compiled. A policy that grew a subquery, a literal or a
 * function call would otherwise be quietly mistranslated into something that
 * still returns a boolean, and every test below would go on passing about a
 * rule that is no longer the one in the file.
 */
const compiled = new Map<string, (uid: string, row: Row) => boolean>();

function compile(expr: string): (uid: string, row: Row) => boolean {
  const held = compiled.get(expr);
  if (held) return held;
  const known = new Set(["auth.uid()", "user_id", "friend_id", "and", "or", "(", ")", "="]);
  for (const token of expr.match(/auth\.uid\(\)|[A-Za-z_][A-Za-z0-9_]*|\S/g) ?? []) {
    assert.ok(known.has(token), `db/${FILE}: \`${token}\` is not something this test can read — the policy is no longer a comparison of ids`);
  }
  const js = expr
    .replace(/auth\.uid\(\)/g, "uid")
    .replace(/\buser_id\b/g, "row.user_id")
    .replace(/\bfriend_id\b/g, "row.friend_id")
    .replace(/\band\b/g, "&&")
    .replace(/\bor\b/g, "||")
    .replace(/=/g, "===");
  const fn = new Function("uid", "row", `return (${js});`) as (uid: string, row: Row) => boolean;
  compiled.set(expr, fn);
  return fn;
}

/**
 * The row a question is asked about: the one already there, or the one being
 * proposed.
 *
 * Postgres checks `using` against the existing row and `with check` against the
 * result, and falls back to `using` when a policy states no check — so an
 * update policy with only a `using` restricts both halves. Written out because
 * the whole point of this file is to answer what the database will do, and
 * "the file says X" is not that.
 */
function clauseOf(p: Policy, kind: "existing" | "proposed"): string | null {
  return kind === "existing" ? p.using : p.check ?? p.using;
}

/**
 * Would the database let `uid` do this?
 *
 * Permissive policies are OR'd — the whole reason the hole existed — so a row
 * is admitted when *any* policy covering the verb admits it. `for all` covers
 * every verb, which is what made one dashboard policy answer four questions.
 */
function admits(set: Policy[], op: Op, kind: "existing" | "proposed", uid: string, row: Row): boolean {
  return set.some((p) => {
    if (p.verb !== op && p.verb !== "all") return false;
    const expr = clauseOf(p, kind);
    return expr !== null && compile(expr)(uid, row);
  });
}

// ── the corpus ──────────────────────────────────────────────────────────────

const PEOPLE = [
  "11111111-1111-4111-8111-111111111111",
  "22222222-2222-4222-8222-222222222222",
  "33333333-3333-4333-8333-333333333333",
  "44444444-4444-4444-8444-444444444444",
];

type Case = { uid: string; row: Row };

/**
 * Signed-in id crossed with a row, including the shapes that matter: the row I
 * sent, the row sent to me, the row I forged naming myself as its recipient,
 * the row between two other people, and the self-row.
 */
const CASES: Case[] = (() => {
  const rand = rng(20260820);
  const out: Case[] = [];
  for (let i = 0; i < 400; i++) {
    const pick = () => PEOPLE[Math.floor(rand() * PEOPLE.length)];
    out.push({ uid: pick(), row: { user_id: pick(), friend_id: pick() } });
  }
  return out;
})();

const onRow = (c: Case) => c.uid === c.row.user_id || c.uid === c.row.friend_id;
const isSender = (c: Case) => c.uid === c.row.user_id;
/** The forgery: I am the recipient of a request I wrote myself. */
const forged = (c: Case) => c.uid === c.row.friend_id && c.uid !== c.row.user_id;

// ── what the file says ──────────────────────────────────────────────────────

test("the parse found both sets of policies", () => {
  // Every measurement below is over these two lists, and two empty lists agree
  // about everything.
  assert.ok(NOW.length >= 4, `only ${NOW.length} policies parsed out of db/${FILE}`);
  assert.ok(BEFORE.length === 3, `the readback quoted in the header is ${BEFORE.length} policies, not the three pg_policies held`);
  assert.deepEqual(
    [...NOW].map((p) => p.verb).sort(),
    ["delete", "insert", "select", "update"],
    "a policy in this file answers more than one verb, which is what the one it replaces did",
  );
  assert.ok(BEFORE.some((p) => p.verb === "all"), "the header no longer quotes the `for all` policy that was the hole");
});

test("nobody can be made your friend by somebody who is not asking", () => {
  for (const c of CASES) {
    assert.equal(
      admits(NOW, "insert", "proposed", c.uid, c.row),
      isSender(c),
      `${c.uid} inserting {user_id: ${c.row.user_id}, friend_id: ${c.row.friend_id}}`,
    );
  }
});

test("the policies this replaces did accept exactly that row", () => {
  // The discrimination guard for the test above, and the reason the header
  // quote has to stay honest: without this, a corpus with no forgery in it and
  // a policy set that refused nothing would look the same from here.
  const admitted = CASES.filter(forged).filter((c) => admits(BEFORE, "insert", "proposed", c.uid, c.row));
  assert.ok(admitted.length >= 40, `only ${admitted.length} forged rows were admitted by the old policies`);
  for (const c of admitted) {
    assert.equal(admits(NOW, "insert", "proposed", c.uid, c.row), false, `${c.uid} can still forge a friendship with ${c.row.user_id}`);
  }
});

test("only the person a request was addressed to can answer it", () => {
  // The other half of the `for all` policy. The sender flipping their own
  // pending row to accepted is this app's one two-party action made a one-party
  // one — the filter app/friends/page.tsx carries on its accept, with something
  // underneath it at last.
  for (const c of CASES) {
    const addressee = c.uid === c.row.friend_id;
    assert.equal(admits(NOW, "update", "existing", c.uid, c.row), addressee, `${c.uid} updating a row they are not the recipient of`);
    assert.equal(admits(NOW, "update", "proposed", c.uid, c.row), addressee, `${c.uid} leaving behind a row they are not the recipient of`);
  }
  const senders = CASES.filter((c) => isSender(c) && c.uid !== c.row.friend_id);
  assert.ok(senders.length >= 40, `only ${senders.length} cases have the sender trying to answer their own request`);
  assert.ok(
    senders.every((c) => admits(BEFORE, "update", "existing", c.uid, c.row)),
    "the old policies did not let a sender accept their own request, so this file changes nothing there",
  );
});

test("both sides can still read and still end a friendship", () => {
  // A policy file that tightened these would trade a hole for a friends list
  // that comes back empty and a Remove button that does nothing — and both
  // failures look, from the screen, exactly like the ones lib/friendship.ts and
  // lib/paged.ts were written to stop.
  for (const c of CASES) {
    assert.equal(admits(NOW, "select", "existing", c.uid, c.row), onRow(c), `${c.uid} reading a row they are on`);
    assert.equal(admits(NOW, "delete", "existing", c.uid, c.row), onRow(c), `${c.uid} ending a friendship they are in`);
    // Unchanged from what the live database already did, which is the claim
    // that makes this file safe to run against a project with students on it.
    assert.equal(admits(BEFORE, "select", "existing", c.uid, c.row), admits(NOW, "select", "existing", c.uid, c.row));
    assert.equal(admits(BEFORE, "delete", "existing", c.uid, c.row), admits(NOW, "delete", "existing", c.uid, c.row));
  }
  assert.ok(CASES.filter(onRow).length >= 100, "the corpus barely contains a row the signed-in student is on");
  assert.ok(CASES.filter((c) => !onRow(c)).length >= 100, "the corpus barely contains a row about two other people");
});

test("the read the friends list actually issues is one the policy admits", () => {
  // Lifted from lib/friendship.ts rather than written out: `eitherSide` is what
  // the screen filters by, and a policy narrower than that filter is a list
  // that silently loses half of itself.
  const columns = eitherSide(PEOPLE[0])!.split(",").map((term) => term.split(".")[0]);
  assert.deepEqual(columns, ["user_id", "friend_id"], "the read no longer asks for both sides");
  for (const col of columns) {
    assert.ok(
      NOW.some((p) => (p.verb === "select" || p.verb === "all") && (p.using ?? "").includes(col)),
      `nothing lets a student read the rows their ${col} names them in`,
    );
  }
});

test("answering a request cannot move whose request it is", () => {
  // A with_check sees only the row an update would leave behind, so "and don't
  // change who is on it" is not a question a policy can ask. The grant is the
  // only place it can be said, and what it may say is exactly what the app
  // writes — no more, so retargeting stays impossible, and no less, or the
  // accept button starts failing with a permission error nothing translates.
  const grant = BODY.match(/grant update \(([^)]*)\) on friends to authenticated/);
  assert.ok(grant, `db/${FILE} grants update on every column, so a row can be retargeted at somebody who never asked`);
  const granted = grant[1].split(",").map((c) => c.trim()).sort();
  assert.ok(
    BODY.indexOf("revoke update on friends from authenticated") !== -1 &&
      BODY.indexOf("revoke update on friends from authenticated") < BODY.indexOf(grant[0]),
    "the column grant is added on top of the table-wide one instead of replacing it",
  );
  for (const col of ["user_id", "friend_id"]) {
    assert.ok(!granted.includes(col), `${col} is still writable, so a pending row can be pointed at somebody else`);
  }

  // Every column the app is capable of writing on this table, from the app.
  const written = new Set<string>();
  let updates = 0;
  for (const [, source] of sources()) {
    const s = withoutComments(source);
    for (const m of s.matchAll(/\.from\(\s*"friends"\s*\)/g)) {
      const end = s.indexOf(";", m.index);
      const chunk = s.slice(m.index, end === -1 ? s.length : end);
      const at = chunk.indexOf(".update(");
      if (at === -1) continue;
      updates++;
      for (const key of balanced(chunk, chunk.indexOf("(", at)).matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g)) written.add(key[1]);
    }
  }
  assert.ok(updates >= 1, "no update of the friends table found — the sweep stopped matching");
  assert.deepEqual([...written].sort(), granted, "the app writes a column this migration does not grant, or grants one it never writes");
});

test("the file can be run twice and put back", () => {
  const statements = BODY.split(";").map((s) => s.trim()).filter(Boolean);
  assert.equal(statements[0], "begin", `db/${FILE} is not wrapped in a transaction, so a failure halfway leaves the table with no policy at all`);
  assert.equal(statements[statements.length - 1], "commit", `db/${FILE} never commits`);
  for (const p of NOW) {
    const drop = BODY.indexOf(`drop policy if exists "${p.name}" on friends`);
    assert.ok(drop !== -1, `"${p.name}" is created without being dropped first, so a re-run fails`);
    assert.ok(drop < BODY.indexOf(`create policy "${p.name}"`), `"${p.name}" is dropped after it is created`);
  }
  for (const p of BEFORE) {
    assert.ok(
      BODY.indexOf(`drop policy if exists "${p.name}" on friends`) !== -1,
      `"${p.name}" is quoted as one of the policies this replaces but is never dropped, so it stays and keeps deciding`,
    );
  }
});

test("nothing else in db/ has an opinion about who may write a friendship", () => {
  // db/ has never held a friends policy — which is the whole reason a weak one
  // went unread for as long as it did. Two files with policies on this table
  // have to agree, the way db/invite-tokens.sql and db/invite-owner.sql do; one
  // file cannot disagree with itself.
  const opinions = readdirSync(DB).filter((f) => f.endsWith(".sql")).filter((f) => {
    const body = readFileSync(join(DB, f), "utf8").split("\n").filter((l) => !l.trimStart().startsWith("--")).join("\n");
    return /create policy "[^"]+" on friends/.test(body);
  });
  assert.deepEqual(opinions, [FILE], "a second file declares policies on friends, and the two can drift apart unread");
});

test("the policy reader refuses to guess at an expression it cannot read", () => {
  // Without this the whitelist is untested, and a whitelist that lets anything
  // through reports the same answers on the same policies while translating a
  // rule it does not understand.
  assert.equal(compile("auth.uid() = user_id")(PEOPLE[0], { user_id: PEOPLE[0], friend_id: PEOPLE[1] }), true);
  assert.equal(compile("auth.uid() = friend_id")(PEOPLE[0], { user_id: PEOPLE[0], friend_id: PEOPLE[1] }), false);
  for (const expr of [
    "user_id = 'someone'",                                    // a literal
    "exists (select 1 from profiles)",                        // a subquery
    "auth.uid() = coalesce(user_id, friend_id)",              // a call
    "auth.uid() <> user_id",                                  // an operator it would drop
  ]) {
    assert.throws(() => compile(expr), `${expr} was compiled into something this test only thinks it understands`);
  }
});

// ── and what the app does ───────────────────────────────────────────────────

const [ME, THEM] = PEOPLE;

test("the row the app writes is one the new policy admits", async () => {
  // The join between the two halves. The payload is not compared to a copy of
  // the rule written down here — it is handed to the compiled policy, signed in
  // as the student who pressed the button.
  const rand = rng(970113);
  let sent = 0;
  for (let i = 0; i < 200; i++) {
    const sender = PEOPLE[Math.floor(rand() * PEOPLE.length)];
    const recipient = PEOPLE[Math.floor(rand() * PEOPLE.length)];
    const { client, calls } = fakeWriteClient([{ data: null, error: null }]);
    const { error } = await sendFriendRequest(client, { sender, recipient });
    if (sender === recipient) {
      assert.equal(calls.length, 0, "a request from somebody to themselves was written");
      assert.equal(error, NOT_YOURS);
      continue;
    }
    sent++;
    assert.equal(error, null);
    assert.equal(calls.length, 1);
    const row = calls[0].payload as unknown as Row;
    assert.equal(admits(NOW, "insert", "proposed", sender, row), true, "the app writes a row its own database will refuse");
    assert.equal(admits(NOW, "insert", "proposed", recipient, row), false, "the row does not say which of the two was asking");
    assert.equal(row.user_id, sender);
    assert.equal(row.friend_id, recipient);
  }
  assert.ok(sent >= 100, `only ${sent} of the drives actually sent a request`);
});

test("the write is one insert of one row and asks for nothing back", async () => {
  const { client, calls } = fakeWriteClient([{ data: null, error: null }]);
  const { error } = await sendFriendRequest(client, { sender: ME, recipient: THEM });
  assert.equal(error, null);
  assert.deepEqual(calls, [{
    op: "insert",
    table: "friends",
    payload: { user_id: ME, friend_id: THEM, status: "pending" },
    filters: [],
    or: [],
  }]);
});

test("a sender the page could not establish writes nothing at all", async () => {
  // A signed-out session is an empty string by the time it reaches a payload,
  // and `undefined` in a template becomes the four letters of the word. Both
  // used to reach the table as a `user_id` and land a row owned by nobody.
  const BAD = [
    "",                                       // signed out by the time it got here
    "   ",
    "undefined",                              // a template literal's four letters
    "null",
    ME.slice(0, -1),                          // one character short
    `${ME} `,                                 // and one too many
    ME.replace("-", ""),                      // the right characters, wrong shape
    "'; delete from friends where 't'='t",    // and the reason the shape is checked
  ];
  for (const bad of BAD) {
    for (const pair of [{ sender: bad, recipient: THEM }, { sender: ME, recipient: bad }]) {
      const { client, calls } = fakeWriteClient([{ data: null, error: null }]);
      const { error } = await sendFriendRequest(client, pair);
      assert.equal(calls.length, 0, `${JSON.stringify(pair)} was written to the table`);
      assert.equal(error, NOT_YOURS, `${JSON.stringify(pair)} was refused without saying so`);
    }
  }
});

test("a refusal reaches the button that has to say something", async () => {
  // `{ error }` and not a throw, because the call site's whole handling of a
  // failed write is `if (error)`. A refusal that came back as a null error
  // would be a button that silently does nothing — the failure mode every
  // other guard on this screen was written to stop.
  assert.ok(NOT_YOURS.message.trim().length > 0, "the refusal has nothing to log");
  assert.notEqual(NOT_YOURS.message, NOT_A_USER_ID.message, "the two refusals are indistinguishable in a log");
  const { error } = await sendFriendRequest(fakeWriteClient([]).client, { sender: "", recipient: THEM });
  assert.ok(error && typeof error.message === "string");
});

test("a database error is passed on rather than swallowed", async () => {
  const failed = { code: "42501", message: "new row violates row-level security policy" };
  const { client, calls } = fakeWriteClient([{ data: null, error: failed }]);
  const { error } = await sendFriendRequest(client, { sender: ME, recipient: THEM });
  assert.equal(calls.length, 1);
  assert.deepEqual(error, failed, "a refusal from the policy this file installs would read as a request that went through");
});

test("one module names the sender of a friendship", () => {
  // The rule the .sql now enforces, standing one layer up. A second place
  // building this payload is a second place that can name the wrong side of it,
  // and it would be as invisible as the policy was.
  const named: string[] = [];
  for (const [file, source] of sources()) {
    const s = withoutComments(source);
    for (const m of s.matchAll(/\.from\(\s*"friends"\s*\)/g)) {
      const end = s.indexOf(";", m.index);
      const chunk = s.slice(m.index, end === -1 ? s.length : end);
      if (/\.(insert|upsert)\(/.test(chunk) || /\buser_id\s*:/.test(chunk)) named.push(file);
    }
  }
  assert.deepEqual(named, ["lib/friendship.ts"], "somewhere else decides who a friend request is from");
});
