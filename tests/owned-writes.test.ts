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
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";

import { eitherSide } from "../lib/friendship";
import { tablesNamed } from "./source-scan";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/** Any real user id will do — what's wanted is the columns `eitherSide` names. */
const SOME_UID = "11111111-2222-3333-4444-555555555555";

/** Docblocks here quote the writes they describe. Only code counts. */
function withoutComments(s: string) {
  return s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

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

/**
 * The writes scoped by something other than an owner column, and why each one
 * is allowed to be. Keyed `file:table` — a new write to the same table in the
 * same file is not covered by an entry made for a different one, but that is
 * the correct kind of imprecision here: it fails closed, loudly, on the next
 * write somebody adds.
 */
const SCOPED_OTHERWISE: Record<string, string> = {
  // A refund of a row this same request inserted a moment earlier, by the id
  // that insert handed back. There is no other row it could reach.
  "lib/rate-limit.ts:api_usage": "refunds the row it just wrote, by returned id",
};

type Write = { file: string; table: string; op: string; chunk: string; source: string };

/**
 * Every `.update()`, `.delete()` and `.upsert()` aimed at a named table.
 *
 * A chain is taken from `.from("table")` to the semicolon that ends the
 * statement, which is what every one of them is written as. Chains built on a
 * table held in a variable are not found, which leaves out two: `lib/upsert.ts`,
 * whose filters come from its caller — tests/exam-dates and tests/profile check
 * those — and `deletePackChildren`, which loops over PACK_CHILD_TABLES and is
 * scoped by `pack_id` after `readPackOwner` has established the packs are the
 * caller's. Neither can be written in the shape this scans for.
 */
function writes(): Write[] {
  const found: Write[] = [];
  for (const file of SOURCES) {
    const s = withoutComments(readFileSync(file, "utf8"));
    for (const m of s.matchAll(/\.from\(\s*"([a-z_]+)"\s*\)/g)) {
      const end = s.indexOf(";", m.index);
      const chunk = s.slice(m.index, end === -1 ? s.length : end);
      const op = [".update(", ".delete()", ".upsert("].find((o) => chunk.includes(o));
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

test("every write to a student's own row says which student it belongs to", () => {
  const unscoped = writes()
    .filter((w) => OWNED.has(w.table))
    .filter((w) => !namesAnOwner(w.chunk, w.source))
    .filter((w) => !(`${w.file}:${w.table}` in SCOPED_OTHERWISE))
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
  assert.ok(found.length >= 13, `only ${found.length} writes found — the chain scanner stopped matching`);
  assert.ok(owned.length >= 12, `only ${owned.length} writes to owned tables found`);
  // And the two halves of `namesAnOwner` both have to work, because the friends
  // table is scoped one way and everything else the other.
  assert.ok(owned.some((w) => w.chunk.includes(".or(")), "no or-scoped write found — the or branch is untested");
  assert.ok(owned.some((w) => w.chunk.includes('.eq("user_id"')), "no eq-scoped write found");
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
  const keys = new Set(writes().map((w) => `${w.file}:${w.table}`));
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
