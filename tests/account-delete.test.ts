/**
 * When somebody asks us to forget them, all of it has to go.
 *
 * app/api/delete-account/route.ts is the only code in this app that answers that
 * request, and it has been incomplete three times. `deepdives` was missing, so
 * full AI-written articles outlived every account that had one. `pack_invites`
 * was missing, because it is keyed `created_by` and the loop only knew about
 * `user_id`. And the avatar sweep dropped its listing error, so a storage blip
 * left a photo public in a bucket whose URLs are derived from the user id —
 * moments before the profile row that recorded whose file it was went too.
 *
 * All three were found by reading the route. That is not a process, so this file
 * is: the list of tables lives in lib/account-delete.ts and is held against the
 * tables the app actually names, in both directions, and the sweep lives in
 * lib/avatar-store.ts where a fake bucket can fail on demand.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  ANONYMISED,
  anonymiseKept,
  isCleanedUp,
  KEPT_TABLES,
  OTHERWISE_SCOPED,
  USER_SCOPED_TABLES,
} from "../lib/account-delete";
import { fakeWriteClient } from "./fake-write-client";
import { EXPORT_TABLES } from "../lib/account-export";
import {
  AVATAR_TYPES,
  avatarKeys,
  isAvatarKey,
  sweepAvatars,
  type AvatarBucket,
} from "../lib/avatar-store";
import { eitherSide } from "../lib/friendship";
import { PACK_CHILD_TABLES } from "../lib/pack-delete";
import { block, src, tablesNamed } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROUTE = "app/api/delete-account/route.ts";
const UID = "11111111-2222-3333-4444-555555555555";

// ── the list against the app ────────────────────────────────────────────────

test("every table the app writes is reached when an account is deleted", () => {
  // The one guard the `deepdives` bug needed. A table added to the app is a
  // table with somebody's rows in it, and if the deletion doesn't name it those
  // rows survive the person — silently, because a deletion that skips a table
  // reports exactly the same success as one that doesn't.
  const missed = [...tablesNamed().keys()]
    .filter((table) => !(table in KEPT_TABLES))
    .filter((table) => !isCleanedUp(table))
    .sort();
  assert.deepEqual(
    missed, [],
    "these hold rows the app writes and account deletion never reaches — add them " +
    "to USER_SCOPED_TABLES, or to KEPT_TABLES with the reason",
  );
});

test("every table in the cleanup list is a table the app has", () => {
  // The other direction, and the one that had a name in it: `podcast_usage` was
  // replaced by `api_usage` and left here, so every deletion issued a DELETE
  // against a table that isn't there and logged a cleanup failure for it — in
  // the one log that exists to record real ones.
  const named = tablesNamed();
  const phantom = [...USER_SCOPED_TABLES, ...Object.keys(OTHERWISE_SCOPED), ...Object.keys(KEPT_TABLES)]
    .filter((table) => !named.has(table))
    .sort();
  assert.deepEqual(phantom, [], "the app never names these — a DELETE against each, on every deletion");
});

test("anything a student can download is something deletion reaches", () => {
  // /settings offers a copy of the account and a button that deletes it. A
  // table in the export and not in the deletion is data we hand over as theirs
  // and then keep.
  const kept = EXPORT_TABLES.filter((table) => !isCleanedUp(table));
  assert.deepEqual(kept, [], "these are exported as the student's own but survive the deletion");
});

test("the route still clears every table the list names", () => {
  // The list is only worth checking if the route is what reads it. A copy of
  // the array pasted back into the route would pass every test above.
  const route = src(ROUTE);
  assert.match(route, /for \(const table of USER_SCOPED_TABLES\)/, "the route no longer loops over the list");
  assert.match(route, /from\(table\)\.delete\(\)\.eq\("user_id", uid\)/, "the loop's delete isn't scoped by user_id");
  // The two that can't ride in that loop, each written out. `OTHERWISE_SCOPED`
  // records the columns; the set it records has to be the set the route filters
  // on — equal, not merely overlapping. One direction catches a delete that
  // stopped naming a column: `friends` by `user_id` alone left every friend of a
  // deleted account a row pointing at nobody. The other catches the list being
  // quietly trimmed to match a route that is already wrong.
  for (const [table, columns] of Object.entries(OTHERWISE_SCOPED)) {
    const at = route.indexOf(`.from("${table}")`);
    assert.ok(at > 0, `${table} is in OTHERWISE_SCOPED but the route never touches it`);
    assert.deepEqual(
      filtersOn(route.slice(at, route.indexOf(";", at)), route),
      columns.split(",").map((c) => c.trim()).sort(),
      `${table}: the columns the route filters on aren't the ones OTHERWISE_SCOPED records`,
    );
  }
});

/**
 * The columns a PostgREST chain filters on, whether named by `.eq()`, spliced
 * into an `.or()` expression, or held in a variable an `or()` is given. Sorted,
 * because a set is what the caller compares.
 *
 * The third case is `friends`: its filter comes from `eitherSide` now rather
 * than being written out here, so the chain names no column and this returned
 * nothing for it. The columns are read back off that function instead of copied
 * into this file, which would be the third place the pair is written down.
 */
function filtersOn(chain: string, source: string): string[] {
  const found = new Set<string>();
  for (const m of chain.matchAll(/\.eq\("(\w+)"/g)) found.add(m[1]);
  for (const m of chain.matchAll(/\.or\(`([^`]+)`\)/g)) {
    for (const term of m[1].split(",")) found.add(term.split(".")[0]);
  }
  for (const m of chain.matchAll(/\.or\((\w+)\)/g)) {
    // Only a filter this route asked `eitherSide` for. Any other variable is a
    // filter whose columns this can't know, and reporting none is the honest
    // answer — the caller compares sets, so it fails.
    if (!new RegExp(`(?:const|let)\\s+${m[1]}\\s*=\\s*eitherSide\\(`).test(source)) continue;
    for (const term of eitherSide(UID)!.split(",")) found.add(term.split(".")[0]);
  }
  return [...found].sort();
}

test("a filter the route didn't ask eitherSide for names no columns", () => {
  // The resolver is what makes `.or(mine)` name two columns, and the route holds
  // one instance of it — so its rejection is never reached from the tree. A
  // resolver that credited any variable at all would answer `["user_id",
  // "friend_id"]` for a filter built from anything, including the hand-written
  // template this replaced, and the comparison above would pass on a chain that
  // no longer proves what it is read as proving.
  const chain = '.from("friends").delete().or(mine)';
  assert.deepEqual(filtersOn(chain, "const mine = eitherSide(uid);"), ["friend_id", "user_id"]);
  assert.deepEqual(filtersOn(chain, "const mine = buildFriendsFilter(uid);"), []);
  assert.deepEqual(filtersOn(chain, "const other = eitherSide(uid);"), []);
});

test("the cleanup check can say no", () => {
  // Without this, `return true` passes all three guards above: every table the
  // app writes reads as reached, and the one list that could be wrong is never
  // consulted. The tables it must answer no for are the deliberate ones.
  assert.equal(isCleanedUp("anon_try_usage"), false, "the demo's anonymous rows have no owner to delete by");
  assert.equal(isCleanedUp("feedback"), false, "a bug report is kept, with its user_id nulled");
  assert.equal(isCleanedUp("packs_but_not_really"), false);
  assert.equal(isCleanedUp(""), false);
  // And yes for one of each kind, so both branches are live.
  assert.ok(isCleanedUp("profiles"), "user-scoped");
  assert.ok(isCleanedUp("pack_invites"), "scoped by another column");
  // Every table in KEPT_TABLES has to be one this says no to, or the entry is a
  // reason written down next to a table that is deleted anyway.
  for (const table of Object.keys(KEPT_TABLES)) {
    assert.equal(isCleanedUp(table), false, `${table} is documented as kept and deleted anyway`);
  }
});

test("a pack's children are deleted by user too, not only by pack", () => {
  // `deletePackChildren` is aimed at the ids `readOwnedPackIds` returned, so it
  // reaches a table's rows only under packs this account owns. A student's
  // progress on a pack a friend shared with them — or a deep dive they generated
  // from it — has their `user_id` and a `pack_id` that isn't theirs, and the pack
  // sweep never sees it.
  //
  // So every pack child needs its own reason to be deleted. Without this,
  // dropping `deepdives` from USER_SCOPED_TABLES leaves every deep dive a student
  // wrote on somebody else's pack behind, and no guard here notices.
  const onlyByPack = PACK_CHILD_TABLES.filter((table) => !isCleanedUp(table));
  assert.deepEqual(
    onlyByPack, [],
    "these are only cleared under the account's own packs — rows they own under a " +
    "shared pack survive them",
  );
});

test("the table scan reads code, not prose", () => {
  // Without this the two guards above pass loudest when broken: a scan that
  // finds nothing reports every table as handled and every list entry as live.
  const named = tablesNamed();
  assert.ok(named.size >= 10, `only ${named.size} tables found — the scan stopped matching`);
  assert.ok(named.get("packs")!.length > 1, "packs is named in one file — the scan is only reading one");

  // A bucket is not a table. `avatars` reaching the list would fail the first
  // guard forever, on a thing that has no rows and its own cleanup.
  assert.equal(named.has("avatars"), false, "the storage bucket is being counted as a table");

  const hand: [string, string][] = [
    ["a.ts", 'await db.from("widgets").select("id");'],
    ["b.ts", '// the old code was db.from("gone").delete()'],
    ["c.ts", 'await admin.storage.from("photos").remove(["x"]);'],
  ];
  assert.deepEqual([...tablesNamed(hand).keys()], ["widgets"]);
});

// ── the rows that are kept, and must stop naming anybody ────────────────────

const DB = join(import.meta.dirname, "..", "db");

/**
 * The column definitions of `create table [if not exists] <table> (…)` as `db/`
 * declares it, one entry per column, definition and all.
 *
 * Read from the SQL rather than listed here, because a list here would be the
 * second copy of the schema and the column that gets added next month goes into
 * the first one. That is the whole failure this section is about: `feedback`
 * grew an `email` column beside the `user_id` the foreign key nulls, and the
 * repo's own account of the table went on saying a deletion anonymises it.
 */
function columnsOf(table: string): { name: string; definition: string }[] {
  const declaration = new RegExp(`create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?${table}\\s*\\(`, "i");
  for (const file of readdirSync(DB).filter((f) => f.endsWith(".sql"))) {
    // Comments out first, and before anything counts a bracket or a comma.
    // These files explain themselves at length in prose that contains both, so
    // a walker reading them as SQL splits a column list into English words.
    const sql = readFileSync(join(DB, file), "utf8").replace(/--[^\n]*/g, "");
    const opened = declaration.exec(sql);
    if (!opened) continue;

    // Walk to the matching paren: a column can carry its own parens
    // (`references auth.users (id)`, `numeric(10, 2)`), so the first `)` is the
    // wrong end and splitting on it silently truncates the column list.
    const from = opened.index + opened[0].length;
    let depth = 1;
    let at = from;
    for (; at < sql.length && depth > 0; at++) {
      if (sql[at] === "(") depth++;
      else if (sql[at] === ")") depth--;
    }

    const parts: string[] = [];
    let current = "";
    depth = 0;
    for (const ch of sql.slice(from, at - 1)) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      if (ch === "," && depth === 0) {
        parts.push(current);
        current = "";
      } else current += ch;
    }
    parts.push(current);

    return parts
      .map((part) => part.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .map((definition) => ({ name: definition.split(" ")[0], definition }));
  }
  return [];
}

/**
 * Does this column name a person?
 *
 * A name test and not a type test, because every one of these is `text` or
 * `uuid` and the type says nothing. It is deliberately generous: the cost of a
 * false positive is one line in ANONYMISED or one word in a comment, and the
 * cost of a false negative is somebody's address sitting in a table they were
 * told they had left.
 */
const NAMES_A_PERSON = /(^|_)(email|mail|name|username|phone|ip|address|handle|contact|author)($|_)/i;

test("a kept row keeps no column that names the account it belonged to", () => {
  // The rule, and the one it caught. db/feedback.sql rests the entire decision
  // on `on delete set null` — "deleting an account should anonymise a bug
  // report, not destroy it" — and that foreign key clears exactly one column.
  // `email` sits beside it holding the address the student was signed in with,
  // on a row app/settings/page.tsx writes from the leaving-reason box seconds
  // before it asks this route to delete them.
  //
  // Derived from the schema, so a column added to a kept table fails here
  // rather than quietly outliving the next account.
  const uncleared: string[] = [];

  for (const table of Object.keys(KEPT_TABLES)) {
    const columns = columnsOf(table);
    assert.ok(columns.length > 0, `db/ no longer declares ${table} — the schema scan found nothing to check`);

    // Only a table an account can be found in. `anon_try_usage` has no user id
    // in it at all, which is exactly what its KEPT_TABLES entry says, and there
    // is no filter that could reach one visitor's rows to clear them.
    const owner = columns.find((c) => /references\s+auth\.users/i.test(c.definition));
    if (!owner) {
      assert.equal(
        table in ANONYMISED, false,
        `${table} has no link to an account, so ANONYMISED can't aim a statement at one`,
      );
      continue;
    }

    const entry = ANONYMISED[table];
    assert.ok(entry, `${table} keeps rows that name an account and nothing clears them`);
    assert.equal(entry.by, owner.name, `${table}: ANONYMISED finds its rows by a column db/ doesn't declare`);
    // The owning column is the one exception, and only because the database
    // clears it. A cascade would delete the row instead, and a plain reference
    // would leave it pointing at nobody-in-particular forever.
    assert.match(
      owner.definition, /on\s+delete\s+set\s+null/i,
      `${table}.${owner.name} is not nulled by the schema, so keeping the row keeps the account id`,
    );

    for (const column of columns) {
      if (column.name === owner.name || !NAMES_A_PERSON.test(column.name)) continue;
      if (entry.clear.includes(column.name)) continue;
      uncleared.push(`${table}.${column.name}`);
    }
  }

  assert.deepEqual(
    uncleared, [],
    "these survive a deletion still naming the person — add them to ANONYMISED's `clear`",
  );
});

test("every table ANONYMISED touches is one the deletion keeps and the app has", () => {
  // The other direction. An entry for a table that is deleted anyway is an
  // UPDATE issued on every single deletion against rows about to stop existing,
  // and an entry for a table nobody has is the `podcast_usage` failure again:
  // a statement that fails every time, in the one log that records real ones.
  const named = tablesNamed();
  for (const table of Object.keys(ANONYMISED)) {
    assert.ok(table in KEPT_TABLES, `${table} is anonymised but also deleted — the update is a statement about nothing`);
    assert.ok(named.has(table), `the app never names ${table}`);
    assert.ok(ANONYMISED[table].clear.length > 0, `${table} is listed with nothing to clear`);
  }
});

test("the naming test can say yes and no", () => {
  // Without this, a pattern that matched nothing would report every kept table
  // clean and the guard above would pass on the defect it was written for.
  assert.ok(NAMES_A_PERSON.test("email"));
  assert.ok(NAMES_A_PERSON.test("ip_hash"));
  assert.ok(NAMES_A_PERSON.test("full_name"));
  assert.ok(NAMES_A_PERSON.test("contact"));
  assert.ok(NAMES_A_PERSON.test("author_handle"));
  assert.equal(NAMES_A_PERSON.test("message"), false);
  assert.equal(NAMES_A_PERSON.test("created_at"), false);
  // And it says no to the whole word, not to a substring of one: a pattern that
  // matched anywhere would flag `id` in every primary key and `type` in this
  // very table, and a list that flags everything gets read as noise and turned
  // off — which is the same blindness as a pattern that flags nothing.
  assert.equal(NAMES_A_PERSON.test("id"), false);
  assert.equal(NAMES_A_PERSON.test("type"), false);
  // And the parser is reading real columns, not an empty list that agrees with
  // everything.
  assert.deepEqual(
    columnsOf("feedback").map((c) => c.name),
    ["id", "user_id", "email", "type", "message", "created_at"],
  );
});

test("the deletion blanks each named column, on the rows that are still that account's", async () => {
  const { client, calls } = fakeWriteClient([]);
  assert.deepEqual(await anonymiseKept(client, UID), []);

  assert.deepEqual(calls.map((c) => c.table), Object.keys(ANONYMISED));
  for (const call of calls) {
    const { by, clear } = ANONYMISED[call.table];
    assert.equal(call.op, "update", `${call.table} is deleted, not anonymised — the report was meant to survive`);
    assert.deepEqual(call.filters, [[by, UID]], `${call.table} is not aimed at this account alone`);
    assert.deepEqual(
      call.payload, Object.fromEntries(clear.map((c) => [c, null] as const)),
      `${call.table}: the columns written aren't the ones ANONYMISED names, or aren't nulled`,
    );
  }
});

test("every table in the plan gets its own statement, and every column in it is nulled", async () => {
  // The rule rather than today's single entry. ANONYMISED holds one table with
  // one column in it, so a loop that blanked the first column of the first
  // table and stopped would pass the test above unchanged — and the guard meant
  // to catch the second `feedback` column, or the second kept table, would have
  // been blind from the day it was written. The plan is a parameter so this can
  // ask for two of each.
  const plan = {
    letters: { by: "author_id", clear: ["email", "author_name"] },
    parcels: { by: "sender_id", clear: ["address", "phone"] },
  } as const;
  const { client, calls } = fakeWriteClient([]);
  assert.deepEqual(await anonymiseKept(client, UID, plan), []);

  assert.deepEqual(calls.map((c) => c.table), ["letters", "parcels"], "a table in the plan went untouched");
  for (const call of calls) {
    const { by, clear } = plan[call.table as keyof typeof plan];
    assert.equal(call.op, "update", `${call.table} is deleted, not anonymised — the row was meant to survive`);
    assert.deepEqual(call.filters, [[by, UID]], `${call.table} is not aimed at this account alone`);
    assert.deepEqual(
      call.payload, Object.fromEntries(clear.map((c) => [c, null] as const)),
      `${call.table}: a column the plan names went unwritten, or was written with something other than null`,
    );
  }
});

test("one table refusing is one table named, not all of them and not none", async () => {
  // Best-effort per table, and the report has to be per table too. Reporting
  // every table on one failure sends somebody looking at a row that is fine;
  // reporting none is the address left in a table nobody knows to look at.
  const plan = {
    letters: { by: "author_id", clear: ["email"] },
    parcels: { by: "sender_id", clear: ["address"] },
  } as const;
  const { client } = fakeWriteClient([{ error: null }, { error: { message: "no" } }]);
  assert.deepEqual(await anonymiseKept(client, UID, plan), ["parcels"]);
});

test("a blanking that fails is named rather than reported clean", async () => {
  const { client } = fakeWriteClient(
    Object.keys(ANONYMISED).map(() => ({ error: { message: "no" } })),
  );
  assert.deepEqual(await anonymiseKept(client, UID), Object.keys(ANONYMISED));
});

test("a blanking that throws is named too", async () => {
  const client = {
    from: () => ({ update: () => ({ eq: () => { throw new Error("network"); } }) }),
  } as unknown as Parameters<typeof anonymiseKept>[0];
  assert.deepEqual(await anonymiseKept(client, UID), Object.keys(ANONYMISED));
});

test("the route blanks them while the account is still there to match on", () => {
  const route = withoutComments(src(ROUTE));
  const blank = route.indexOf("anonymiseKept(admin, uid)");
  assert.ok(blank > 0, "the route no longer clears the columns on the rows it keeps");

  // Before `deleteUser`, and that is the whole ordering. The foreign key nulls
  // `feedback.user_id` on that call, so afterwards there is no filter left that
  // finds this account's rows and the email beside it stays forever.
  const gone = route.indexOf("deleteUser(uid)");
  assert.ok(gone > blank, "the columns are blanked after the account is deleted, when nothing matches any more");

  // Named when it fails, and not a reason to abandon the deletion — the same
  // bargain every other cleanup step in this route makes.
  const at = route.indexOf("if (named.length > 0) {");
  assert.ok(at > 0, "a failed blanking goes unrecorded");
  assert.match(block(route, route.indexOf("{", at)), /console\.error\(/);
  // Any return at all between the two, not one at a particular indent. The
  // realistic way this goes wrong is a `return` added inside the `if` that
  // reports the failure — which is indented past a top-level one, and which
  // would leave an account that can still be logged into after the student was
  // told it was gone. Nothing legitimate returns between these two lines.
  assert.doesNotMatch(
    route.slice(blank, gone), /\breturn\b/,
    "a failed blanking now abandons the deletion",
  );
});

// ── the avatar, which is not a row ──────────────────────────────────────────

test("a key belongs to the account whose id it starts with, and no other", () => {
  assert.ok(isAvatarKey(UID, UID));
  assert.ok(isAvatarKey(`${UID}.png`, UID));
  assert.ok(isAvatarKey(`${UID}.webp`, UID));
  // A different account whose id merely starts the same way. Supabase's `search`
  // is a prefix match, so this is what comes back next to the real one.
  assert.equal(isAvatarKey(`${UID}9.png`, UID), false);
  assert.equal(isAvatarKey(`other-${UID}.png`, UID), false);
  // An empty uid must not claim the bucket. On this path that is every
  // account's photo, deleted on behalf of one signed-in request.
  assert.equal(isAvatarKey("someone.png", ""), false);
  assert.equal(isAvatarKey("", ""), false);
});

test("the derivable keys cover every extension an upload can produce", () => {
  const keys = avatarKeys(UID);
  for (const ext of new Set(Object.values(AVATAR_TYPES))) {
    assert.ok(keys.includes(`${UID}.${ext}`), `${ext} is uploadable and not swept`);
  }
  // `prepareAvatar` re-encodes to WebP, so that key exists for accounts that
  // uploaded a PNG. See tests/avatar.test.ts.
  assert.ok(keys.includes(`${UID}.webp`));
  assert.ok(keys.every((key) => isAvatarKey(key, UID)), "a derived key the sweep wouldn't recognise");
  assert.deepEqual(avatarKeys(""), [], "an empty uid derives keys belonging to nobody");

  // The two have to be the same fact in both directions. A key `isAvatarKey`
  // claims and `avatarKeys` doesn't derive is a photo the fallback path leaves
  // behind — the bare `uid`, with no extension, is exactly that shape.
  for (const key of [UID, `${UID}.png`, `${UID}.jpg`, `${UID}.webp`, `${UID}.gif`]) {
    assert.equal(keys.includes(key), isAvatarKey(key, UID), `${key}: the sweep and the fallback disagree about this key`);
  }
});

/** A bucket that records what it was asked, and can fail either half. */
function fakeBucket(names: string[], fail?: "list" | "remove") {
  const asked: { listed: string[]; removed: string[][] } = { listed: [], removed: [] };
  const bucket: AvatarBucket = {
    async list(_path, options) {
      asked.listed.push(options.search);
      if (fail === "list") return { data: null, error: { message: "storage down" } };
      return { data: names.map((name) => ({ name })), error: null };
    },
    async remove(paths) {
      asked.removed.push(paths);
      return { error: fail === "remove" ? { message: "no" } : null };
    },
  };
  return { bucket, asked };
}

test("the sweep removes the account's objects and leaves everybody else's", async () => {
  const { bucket, asked } = fakeBucket([`${UID}.png`, `${UID}.webp`, `${UID}9.png`, "someone-else.png"]);
  const sweep = await sweepAvatars(bucket, UID);

  assert.equal(sweep.listError, null);
  assert.equal(sweep.removeError, null);
  assert.deepEqual(asked.listed, [UID]);
  assert.deepEqual(asked.removed, [[`${UID}.png`, `${UID}.webp`]]);
  assert.deepEqual(sweep.removed, [`${UID}.png`, `${UID}.webp`]);
});

test("a listing that fails still takes the photo down", async () => {
  // The defect. The error was dropped, `mine` came back empty, the remove was
  // skipped as "nothing to remove", and the account was deleted a few lines
  // later — leaving a photo public at a URL derived from the user id, with the
  // profile row that said whose it was now gone.
  const { bucket, asked } = fakeBucket([], "list");
  const sweep = await sweepAvatars(bucket, UID);

  assert.ok(sweep.listError, "the listing failure is still being swallowed");
  assert.equal(asked.removed.length, 1, "a failed listing skipped the remove");
  assert.deepEqual(asked.removed[0], avatarKeys(UID));
  assert.equal(sweep.removeError, null);
});

test("a listing that throws is a failure, not a crash", async () => {
  // The route is a deletion. A rejected promise here means the auth account is
  // never removed and the student is told their deletion failed, on the one
  // step that was already best-effort.
  const bucket: AvatarBucket = {
    async list() { throw new Error("network"); },
    async remove(paths) { return { error: null, paths } as { error: null }; },
  };
  const sweep = await sweepAvatars(bucket, UID);
  assert.ok(sweep.listError instanceof Error);
  assert.deepEqual(sweep.removed, avatarKeys(UID));
});

test("a remove that fails says so instead of reporting a clean sweep", async () => {
  const { bucket } = fakeBucket([`${UID}.png`], "remove");
  const sweep = await sweepAvatars(bucket, UID);
  assert.equal(sweep.listError, null);
  assert.ok(sweep.removeError, "the remove failure is being swallowed");
});

test("a remove that throws is reported too", async () => {
  const bucket: AvatarBucket = {
    async list() { return { data: [{ name: `${UID}.png` }], error: null }; },
    async remove() { throw new Error("network"); },
  };
  const sweep = await sweepAvatars(bucket, UID);
  assert.ok(sweep.removeError instanceof Error);
});

test("an account with no avatar costs no remove", async () => {
  const { bucket, asked } = fakeBucket(["someone-else.png"]);
  const sweep = await sweepAvatars(bucket, UID);
  assert.deepEqual(asked.removed, [], "a remove went out for an account with no photo");
  assert.deepEqual(sweep.removed, []);
  assert.equal(sweep.removeError, null);
});

test("no uid means no sweep at all", async () => {
  const { bucket, asked } = fakeBucket([`${UID}.png`]);
  const sweep = await sweepAvatars(bucket, "");
  assert.deepEqual(asked.listed, [], "the bucket was listed for nobody");
  assert.deepEqual(asked.removed, []);
  assert.deepEqual(sweep.removed, []);
});

test("the route logs both halves of the sweep and keeps going", async () => {
  // Comments out, because the next few lines hand this to `block`. An
  // apostrophe in English prose is a quote to that walker — one `// the user's
  // row` above the sweep and the region it hands back starts somewhere else,
  // while this test goes on passing against whatever happens to be there.
  const route = withoutComments(src(ROUTE));
  assert.match(route, /sweepAvatars\(admin\.storage\.from\("avatars"\), uid\)/, "the route sweeps its own way again");
  // Each half has to be tested and logged. Matching the name alone is not enough:
  // `if (false && sweep.listError)` contains it, and so does a line that only
  // assigns it somewhere. The condition is the thing.
  for (const half of ["listError", "removeError"] as const) {
    const at = route.indexOf(`if (sweep.${half}) {`);
    assert.ok(at > 0, `the route no longer checks sweep.${half} — a failed sweep goes unrecorded`);
    assert.match(
      block(route, route.indexOf("{", at)), /console\.error\(/,
      `sweep.${half} is checked and then nothing is said about it`,
    );
  }
  // Neither is a reason to stop: the account still has to be deleted. A `return`
  // between the sweep and `deleteUser` is an account that can still be logged
  // into because a photo wouldn't move.
  const sweepAt = route.indexOf("sweepAvatars(");
  const deleteAt = route.indexOf("deleteUser(uid)");
  assert.ok(sweepAt > 0 && deleteAt > sweepAt);
  assert.doesNotMatch(
    route.slice(sweepAt, deleteAt), /\n {2}return /,
    "a failed avatar sweep now abandons the deletion",
  );
});
