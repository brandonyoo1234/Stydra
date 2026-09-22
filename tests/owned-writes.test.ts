/**
 * A write that only knows a row's id doesn't know whose row it is.
 *
 * Six writes in the browser were filtered by `id` alone: two that rewrite a
 * pack, one that publishes a pack to the open internet, one that deletes a deep
 * dive, and the two that accept and end a friendship. Every one of them leaned
 * entirely on a row-level-security policy — and those policies were set up in
 * the Supabase dashboard, so `db/` holds this branch's migrations and not one
 * line of them. Nothing in this repo has ever been able to say what they allow.
 *
 * The accept was the plainest of the six: `id = <row>` and nothing else, so what
 * made a request the recipient's to answer rather than the sender's was a policy
 * nobody here has read. This app's one two-party action was one filter term away
 * from being a one-party one.
 *
 * `lib/pack-invite.ts` already put the principle in a docblock — "here the
 * filter says out loud which rows are meant to match" — and `lib/pack-delete.ts`
 * and `lib/pack-members.ts` already follow it. This makes it the rule.
 *
 * Naming the owner is not a replacement for the policy. It is the half of the
 * pair this repo can see: with both, a mistaken id matches nothing here *and*
 * there, and because every one of these writes goes through `wroteNothing`,
 * matching nothing is a message on screen rather than silence.
 *
 * Inserts were outside all of this until now, and they are more than half the
 * writes in the app: fifteen of twenty-eight. An insert has no filter to get
 * wrong, so the failure it has instead is a row with no owner in it — a pack
 * belonging to nobody, which every later `.eq("user_id", …)` then misses. All
 * fourteen into owned tables were already right; what was missing was anything
 * saying they had to be.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

import { eitherSide } from "../lib/friendship";
import { tablesNamed } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/** Any real user id will do — what's wanted is the columns `eitherSide` names. */
const SOME_UID = "11111111-2222-3333-4444-555555555555";

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(e.name)) out.push(full);
  }
  return out;
}

const SOURCES = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "lib"))];

/**
 * Tables whose rows belong to one student. `anon_try_usage` is deliberately
 * absent: its rows belong to a visitor with no account, which is the whole
 * point of the free demo.
 *
 * `reminders` used to be in here. There is no such table — db/reminders.sql adds
 * two columns to `profiles` — so it was a name this guard would have been
 * checking writes to forever, and a reader's evidence for a table that does not
 * exist. The test below is what makes that a failure rather than a wrong
 * comment: every name in here has to be a table the app actually names.
 */
const OWNED = new Set([
  "packs", "deepdives", "friends", "card_progress", "exam_dates",
  "study_sessions", "profiles", "pack_members", "pack_invites",
  "api_usage", "feedback",
]);

/** Columns that answer "whose row is this?". `friends` has two. */
const OWNER_COLUMNS = ["user_id", "friend_id", "created_by"];

type Write = { file: string; table: string; op: string; chunk: string; source: string };

/** `lib/rate-limit.ts:delete:api_usage` — a file, an operation and a table. */
const writeKey = (w: Write) => `${w.file}:${w.op.slice(1, -1)}:${w.table}`;

/**
 * The writes scoped by something other than an owner column, and why each one
 * is allowed to be. Keyed by `writeKey` — a different operation on the same
 * table in the same file is not covered by an entry made for this one, and nor
 * is a second write of the same kind, but that is the correct sort of
 * imprecision: it fails closed, loudly, on the next write somebody adds. The op
 * belongs in the key because `lib/rate-limit.ts` writes `api_usage` twice, and
 * only one of the two is what this excuses.
 */
const SCOPED_OTHERWISE: Record<string, string> = {
  // Aimed by an id that came out of a select filtered on `user_id` and `route`
  // eight lines earlier, so the row is the caller's most recent by
  // construction. The read is what scopes it; the delete only carries the id.
  "lib/rate-limit.ts:delete:api_usage": "deletes the id an owner-scoped read returned",
  // The one write in the app that is *meant* to land on somebody else's row: a
  // classmate opening a shared link adds one to the sender's open count, and
  // the classmate usually has no account at all, so there is no owner to name
  // and naming the reader would be naming the wrong person.
  //
  // What aims it is the share id, which is not a row id: it is a random secret
  // that exists only in the link its owner chose to publish, so holding it is
  // the permission. `readShareOpens` runs first and refuses unless the id
  // matches exactly one pack — the same limit(2) the pack read uses — so a
  // colliding or absent share id produces no write rather than a write to two
  // strangers' rows. And the payload is a single integer counter, not the
  // student's own content: the worst a held link can do to a pack is make its
  // owner's own feedback number too high.
  "lib/shared-pack.ts:update:packs": "aimed by the share secret, after a read that proved it matches one pack",
};

/**
 * Every write aimed at a named table.
 *
 * A chain is taken from `.from("table")` to the semicolon that ends the
 * statement, which is what every one of them is written as. Chains built on a
 * table held in a variable are not found, which leaves out two: `lib/upsert.ts`,
 * whose filters come from its caller — tests/exam-dates and tests/profile check
 * those — and `deletePackChildren`, which loops over PACK_CHILD_TABLES and is
 * scoped by `pack_id` after `readPackOwner` has established the packs are the
 * caller's. Neither can be written in the shape this scans for.
 *
 * `.delete(` rather than `.delete()`: every delete in the tree takes no
 * argument today, and matching the empty parens meant the one that took
 * `{ count: "exact" }` would have been not a failure but an absence — a delete
 * this guard doesn't know exists. The `.from("…")` in the same statement is what
 * keeps a `Map`'s `.delete(key)` out, and there are two of those.
 */
function writes(): Write[] {
  const found: Write[] = [];
  for (const file of SOURCES) {
    const s = withoutComments(readFileSync(file, "utf8"));
    for (const m of s.matchAll(/\.from\(\s*"([a-z_]+)"\s*\)/g)) {
      const end = s.indexOf(";", m.index);
      const chunk = s.slice(m.index, end === -1 ? s.length : end);
      const op = [".update(", ".delete(", ".upsert(", ".insert("].find((o) => chunk.includes(o));
      if (op) found.push({ file: relative(ROOT, file), table: m[1], op, chunk, source: s });
    }
  }
  return found;
}

/**
 * Does this chain say whose row it is — as an `eq`, or inside an `or`?
 *
 * The `or` half has two shapes now. It used to be written out at the call site,
 * columns and id together, so the columns were right there in the chain. The two
 * friendship writes get their filter from `eitherSide` instead, and `.or(mine)`
 * names no column at all — which this read as an unscoped write, correctly, on
 * the evidence in front of it. So a filter held in a variable is resolved: the
 * columns come from calling the function that produced it, not from a second
 * copy of the pair written down here. A variable assigned from anything else is
 * still no proof of anything, and still fails.
 */
function namesAnOwner(chunk: string, source: string): boolean {
  if (OWNER_COLUMNS.some(
    (col) => chunk.includes(`.eq("${col}"`) || new RegExp(`\\.or\\([^)]*${col}\\.eq\\.`).test(chunk),
  )) return true;
  for (const m of chunk.matchAll(/\.or\((\w+)\)/g)) {
    if (!new RegExp(`(?:const|let)\\s+${m[1]}\\s*=\\s*eitherSide\\(`).test(source)) continue;
    const columns = eitherSide(SOME_UID)!.split(",").map((term) => term.split(".")[0]);
    if (columns.every((col) => OWNER_COLUMNS.includes(col))) return true;
  }
  return false;
}

/**
 * Does this chain put an owner *in* the row?
 *
 * A filter is the wrong question to ask an insert: there is nothing to filter,
 * and `.eq()` after `.insert()` is not a thing PostgREST does. What an insert
 * can get wrong is leaving the column out, so the row lands owned by nobody and
 * every read that scopes by `user_id` steps over it — the pack is gone, and no
 * request failed.
 *
 * A key, not a mention: `.select("user_id")` and `.eq("user_id", …)` both
 * contain the name and neither writes it. An insert of several rows at once
 * passes on one of them having the column, which is a real gap and not one
 * worth guessing at — the app inserts one row at a time everywhere, and the
 * floor below is what notices if that changes.
 */
function carriesAnOwner(chunk: string): boolean {
  return OWNER_COLUMNS.some((col) => new RegExp(`\\b${col}\\s*:`).test(chunk));
}

/**
 * Which of the two questions this write has to answer.
 *
 * A write that *finds* a row says whose row in the filter; a write that
 * *supplies* one says it in the payload. An update has a payload too, and
 * naming the owner in it would prove nothing — the filter is what chooses the
 * row — so update and delete stay on `namesAnOwner`.
 *
 * `.upsert(` matches nothing in the tree: `lib/upsert.ts` does an update and
 * then an insert precisely because a bare upsert with no conflict target
 * duplicates rows. It is in the op list so the first real one is judged rather
 * than unseen, and it is grouped with insert because it supplies a row. That
 * makes it the one op here with no live example — unlike a phantom *table*,
 * which is a rule about something that cannot exist, this is a rule waiting for
 * something that can, and the branch it lands on is the one fourteen inserts
 * already exercise.
 */
function saysWhoseRow(w: Write): boolean {
  return w.op === ".insert(" || w.op === ".upsert("
    ? carriesAnOwner(w.chunk)
    : namesAnOwner(w.chunk, w.source);
}

test("every write to a student's own row says which student it belongs to", () => {
  const unscoped = writes()
    .filter((w) => OWNED.has(w.table))
    .filter((w) => !saysWhoseRow(w))
    .filter((w) => !(writeKey(w) in SCOPED_OTHERWISE))
    .map((w) => `${w.file} ${w.op} ${w.table}`);
  assert.deepEqual(
    unscoped, [],
    "these are aimed by a row id and nothing else, so what stops them reaching " +
    "somebody else's row is a policy that isn't in this repo",
  );
});

test("the sweep for those writes actually finds them", () => {
  // Without this the guard above passes loudest when it is broken: a regex that
  // matches nothing reports every write in the app as correctly scoped.
  // Counted, not estimated. A loose floor is a scanner that can lose half the
  // writes in the app and still report the other half as the whole of it.
  const found = writes();
  const owned = found.filter((w) => OWNED.has(w.table));
  const inserts = found.filter((w) => w.op === ".insert(");
  assert.ok(found.length >= 28, `only ${found.length} writes found — the chain scanner stopped matching`);
  assert.ok(owned.length >= 26, `only ${owned.length} writes to owned tables found`);
  // Inserts are the majority and were the blind spot, so they get their own
  // floor: a scan that keeps finding thirteen updates and no inserts at all
  // reads exactly like the version of this file that never looked.
  assert.ok(inserts.length >= 15, `only ${inserts.length} inserts found — the insert op stopped matching`);
  assert.ok(
    inserts.filter((w) => OWNED.has(w.table)).length >= 14,
    "the inserts found are all into tables nobody owns, which is not what the app does",
  );
  // And all three branches have to work: the friends table is scoped by `or`,
  // the other updates by `eq`, and every insert by its payload.
  assert.ok(owned.some((w) => w.chunk.includes(".or(")), "no or-scoped write found — the or branch is untested");
  assert.ok(owned.some((w) => w.chunk.includes('.eq("user_id"')), "no eq-scoped write found");
  assert.ok(inserts.some((w) => carriesAnOwner(w.chunk)), "no insert names an owner — the payload branch is untested");
});

test("an insert is judged by what it writes, not by a filter it cannot have", () => {
  // The two halves are asked different questions, and each has to be able to
  // answer no. Without this, a payload check that returned true for anything
  // would report the same clean sweep on the same fourteen inserts.
  const owned = { file: "app/notes/page.tsx", table: "packs", source: "" };
  const insert = (chunk: string) => saysWhoseRow({ ...owned, op: ".insert(", chunk });

  assert.equal(insert('.from("packs").insert({ user_id: userId, title })'), true);
  assert.equal(insert('.from("friends").insert({ friend_id: other })'), true);
  assert.equal(insert('.from("packs").insert({ created_by: userId })'), true);
  // The column named but not written: a read that selects it, and a filter that
  // matches on it. Neither puts an owner in the row.
  assert.equal(insert('.from("packs").insert({ title }).select("user_id")'), false);
  assert.equal(insert('.from("packs").insert({ title }).eq("user_id", userId)'), false);
  assert.equal(insert('.from("packs").insert({ title, flashcards })'), false);
  // And the filter half doesn't accept a payload, because an update's payload
  // says nothing about which row it lands on.
  assert.equal(
    saysWhoseRow({ ...owned, op: ".update(", chunk: '.from("packs").update({ user_id: userId }).eq("id", id)' }),
    false,
  );
});

test("every table this guard watches is a table the app has", () => {
  // `reminders` was in the set above for as long as the set existed, and there
  // has never been such a table — db/reminders.sql adds two columns to
  // `profiles`. A name in here that nothing uses is a rule with nothing under
  // it: it reads as coverage, it can never fail, and the next person to look
  // for the table it names won't find one.
  const named = tablesNamed();
  const phantom = [...OWNED].filter((table) => !named.has(table));
  assert.deepEqual(phantom, [], "these are watched but never used — check the name against db/");
});

test("every exemption from that rule still points at a real write", () => {
  // A stale entry here is an exemption nobody granted, waiting for the next
  // write to that table in that file to inherit it.
  const keys = new Set(writes().map(writeKey));
  const dead = Object.keys(SCOPED_OTHERWISE).filter((k) => !keys.has(k));
  assert.deepEqual(dead, [], "these exempt a write that no longer exists");
});

test("only the person a friend request was sent to can accept it", () => {
  const fn = body(src("app/friends/page.tsx"), "runAcceptRequest");
  // `friend_id` is the recipient. Accepting is not the sender's to do, and
  // before this the only thing saying so was a policy in the dashboard.
  assert.match(fn, /\.eq\("friend_id", userId\)/, "the accept doesn't say who is accepting");
  assert.match(fn, /if \(!userId\) return;/, "an accept with nobody signed in still goes out");
  assert.ok(fn.indexOf("if (!userId) return;") < fn.indexOf(".update("), "the guard is after the write");
});

test("either side of a friendship can end it", () => {
  const fn = body(src("app/friends/page.tsx"), "runRemoveFriend");
  // Not `.eq("user_id", …)`: that would let the sender remove and leave the
  // recipient with a row they can see and no button that works. The filter used
  // to be written out here; `eitherSide` is the two-sided one, and that it names
  // both columns is tests/friendship.test.ts's first assertion.
  assert.match(fn, /const mine = eitherSide\(userId\);/, "the filter is built somewhere else now");
  assert.match(fn, /\.or\(mine\)/, "the delete names one side or neither");
  assert.doesNotMatch(fn, /\.eq\("user_id"/, "only the sender can end the friendship");
});

test("a filter from anywhere but eitherSide proves nothing about an owner", () => {
  // The resolver above is the only reason `.or(mine)` counts as owner-scoped, and
  // the tree contains exactly one shape of it — so nothing here exercises the
  // rejection. Without this, a resolver that accepted any variable at all would
  // report the same answer on the same two writes and the guard would go quiet:
  // the next `.or(somethingElse)` on an owned table would read as scoped.
  const chunk = '.from("friends").delete().eq("id", rowId).or(mine)';
  assert.equal(namesAnOwner(chunk, "const mine = eitherSide(userId);"), true);
  for (const source of [
    "const mine = `user_id.eq.${userId}`;", // written out by hand again
    "const mine = someoneElsesFilter();", // a filter, from somewhere else
    "const other = eitherSide(userId);", // never assigned at all
  ]) {
    assert.equal(namesAnOwner(chunk, source), false, `${source} passed for an owner check`);
  }
});

/**
 * Variables reaching a filter string unchecked, in a chain that writes.
 *
 * The tree has none today, because nothing interpolates into an `or()` any
 * more — tests/friendship.test.ts holds the stronger line, that an `or()`
 * argument is a plain variable and never an expression. This stays as the
 * write-side half of that rule, and takes its input as an argument so it can be
 * shown a violation: a scan whose only run finds nothing is a scan that would
 * report a regression as a pass.
 */
function uncheckedInFilters(files: [string, string][]): string[] {
  const found: string[] = [];
  for (const [rel, raw] of files) {
    const s = withoutComments(raw);
    for (const m of s.matchAll(/\.or\(`[^`]*\$\{(\w+)\}[^`]*`\)/g)) {
      const chain = s.slice(Math.max(0, m.index - 400), m.index);
      if (!/\.(delete|update|upsert)\(/.test(chain)) continue;
      if (new RegExp(`isUuid\\(${m[1]}\\)`).test(s.slice(0, m.index))) continue;
      found.push(`${rel}: ${m[1]} reaches a delete's filter string unchecked`);
    }
  }
  return found;
}

test("an id spliced into a filter string is checked before it goes in", () => {
  // A value passed to `.eq()` is a value. A value pasted into an `or()`
  // expression is syntax, and syntax that widens the filter it sits in.
  assert.deepEqual(
    uncheckedInFilters(SOURCES.map((file) => [relative(ROOT, file), readFileSync(file, "utf8")])),
    [],
  );

  // The delete-account route as it stood, which is the line this was written
  // for, and the same line with the check restored.
  const bad = 'admin.from("friends").delete().or(`user_id.eq.${uid},friend_id.eq.${uid}`);';
  assert.equal(uncheckedInFilters([["route.ts", bad]]).length, 1);
  assert.deepEqual(uncheckedInFilters([["route.ts", `if (isUuid(uid)) { ${bad} }`]]), []);
});

test("the study screen won't save a pack without knowing who is saving it", () => {
  const fn = body(src("app/pack/[id]/page.tsx"), "saveEdits");
  assert.match(fn, /\.eq\("user_id", userId\)/, "the save is aimed by pack id alone");
  // `!pack` joins it because the save now filters on pack.id — the primary key
  // of the row this screen actually read — rather than on a second parse of
  // the URL. See lib/pack-id.ts.
  assert.match(fn, /if \(!userId \|\| !pack\) \{ setWriteError/, "a save with no user falls through to an unscoped write");
  // Silence is the wrong refusal here: this screen has a Save button and the
  // student is watching it. See the same function's own comment about staying
  // in edit mode — losing the write and the message loses the work.
  assert.ok(fn.indexOf("setWriteError") < fn.indexOf(".update("), "the guard doesn't run before the write");
});

test("the upload screen's autosave names the pack and the account", () => {
  // Both halves moved when the autosave became a debounce with a flush behind
  // it: the guard is `pendingWrite` refusing a draft with no target or no
  // owner, and the filter is `sendEdits` — the one writer every path goes
  // through. See tests/autosave.test.ts for the guard itself.
  const fn = body(src("app/upload/page.tsx"), "sendEdits");
  assert.match(fn, /\.eq\("id", w\.target\)\s*\n\s*\.eq\("user_id", w\.owner\)/, "the autosave is aimed by pack id alone");
  assert.match(
    src("lib/autosave.ts"),
    /if \(!draft\.target \|\| !draft\.owner\) return null;/,
    "an autosave with no pack or no account still reaches a write",
  );
});

test("a deep dive is only deleted when the delete can say whose it is", () => {
  const fn = body(src("app/deepdive/page.tsx"), "runRegenerate");
  assert.match(fn, /\.eq\("id", previous\.id\)\.eq\("user_id", userId\)/, "the delete is aimed by article id alone");
  // The replacement is written first — see the function's own comment — so
  // bailing here costs a duplicate in the library, not the student's article.
  assert.match(fn, /!previous\?\.id \|\| !userId/, "a regenerate with no user still issues the delete");
});

/** The body of `async function <name>()`, brace-balanced. */
function body(source: string, name: string): string {
  const at = source.indexOf(`async function ${name}(`);
  assert.ok(at > 0, `${name} is gone`);
  const open = source.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(open, i);
  }
  throw new Error(`${name} never closes`);
}
