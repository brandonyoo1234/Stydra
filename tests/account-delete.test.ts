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

import {
  isCleanedUp,
  KEPT_TABLES,
  OTHERWISE_SCOPED,
  USER_SCOPED_TABLES,
} from "../lib/account-delete";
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
