/**
 * A pack could not be deleted.
 *
 * Not from the study screen, not from the dashboard, not from anywhere:
 * `grep -rn '\.delete()' app lib` returned eight call sites and none of them
 * named `packs`. A student who uploaded the wrong file, or made a pack to see
 * what the app did with it, or put something personal into one, had exactly one
 * remedy — delete the entire account. Everything else in this app can be undone
 * by now; the object the whole app is built around could not be.
 *
 * The two things worth being sure of are that it deletes the right pack and that
 * it says so honestly. Deleting somebody else's pack is the one mistake here
 * that cannot be walked back, so ownership is checked in three places and each
 * of them is tested. The other half is what the caller is allowed to believe: a
 * cleanup that half-finished still deleted the pack, and a pack that could not
 * be read was not deleted at all, and those two must never be confused.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PostgrestError } from "@supabase/supabase-js";
import { PACK_CHILD_TABLES, deletePack, deletePackChildren } from "../lib/pack-delete";

const PAGE = readFileSync(join(import.meta.dirname, "../app/pack/[id]/page.tsx"), "utf8");
const ROUTE = readFileSync(join(import.meta.dirname, "../app/api/pack/[id]/route.ts"), "utf8");
const DIVES = readFileSync(join(import.meta.dirname, "../app/deepdive/page.tsx"), "utf8");

const denied = new PostgrestError({
  message: "permission denied", details: "", hint: "", code: "42501",
});

/** What one statement answers with. `throws` is a connection that isn't there. */
type Answer = { data?: unknown; error?: PostgrestError | null; throws?: boolean };

/** One statement the code under test issued. */
type Op = {
  op: "select" | "delete";
  table: string;
  columns: string | null;
  filters: [string, unknown][];
};

/**
 * A Supabase stand-in that answers per table, in the order asked.
 *
 * Per table rather than one flat queue because `packs` is read and then written
 * while five other tables are only written, and a queue would make every test
 * depend on the exact position of every statement before it. What these tests
 * are about is which rows each statement was aimed at and in what order the
 * tables were touched, and `ops` records both.
 */
function fakeDb(answers: Record<string, Answer[]>) {
  const ops: Op[] = [];

  const client = {
    from(table: string) {
      const build = (op: Op["op"], columns: string | null) => {
        const answer = (answers[table] ?? []).shift() ?? { data: [] };
        if (answer.throws) throw new TypeError("fetch failed");
        const settled = { data: answer.data ?? null, error: answer.error ?? null };
        const record: Op = { op, table, columns, filters: [] };
        ops.push(record);

        const chain = {
          eq(col: string, val: unknown) { record.filters.push([col, val]); return chain; },
          limit() { return chain; },
          select(cols: string) { record.columns = cols; return chain; },
          then: (res: (v: unknown) => unknown) => Promise.resolve(settled).then(res),
        };
        return chain;
      };
      return {
        select: (columns: string) => build("select", columns),
        delete: () => build("delete", null),
      };
    },
  } as unknown as SupabaseClient;

  return { client, ops };
}

/** An owner read that says the pack belongs to `userId`. */
const ownedBy = (userId: string): Answer => ({ data: [{ user_id: userId }] });

/** The delete of the pack row itself, having removed one row. */
const oneRowGone: Answer = { data: [{ id: 7 }] };

// ── who is allowed to delete a pack ───────────────────────────────────

test("the owner's own pack is deleted", async () => {
  const { client } = fakeDb({ packs: [ownedBy("u1"), oneRowGone] });
  assert.deepEqual(await deletePack(client, 7, "u1"), { ok: true, removed: 1, orphans: [] });
});

test("somebody else's pack is not deleted", async () => {
  const { client, ops } = fakeDb({ packs: [ownedBy("owner"), oneRowGone] });
  assert.deepEqual(await deletePack(client, 7, "someone-else"), { ok: false, reason: "not_owner" });
  // The refusal has to happen before the statement, not instead of trusting it.
  assert.equal(ops.filter((o) => o.op === "delete").length, 0, "nothing was deleted");
});

test("a pack nobody owns is not deleted", async () => {
  // No row came back: the pack is gone, or the id was never a pack.
  const { client, ops } = fakeDb({ packs: [{ data: [] }, oneRowGone] });
  assert.deepEqual(await deletePack(client, 7, "u1"), { ok: false, reason: "not_owner" });
  assert.equal(ops.filter((o) => o.op === "delete").length, 0, "nothing was deleted");
});

test("a caller with no id cannot delete a pack", async () => {
  // Two empty strings are equal, and an owner column that came back empty must
  // not make a caller who isn't signed in into the owner of anything.
  const { client } = fakeDb({ packs: [{ data: [{ user_id: "" }] }, oneRowGone] });
  assert.deepEqual(await deletePack(client, 7, ""), { ok: false, reason: "not_owner" });
});

test("a pack that could not be read is not deleted", async () => {
  const { client, ops } = fakeDb({ packs: [{ error: denied }, oneRowGone] });
  // Not "not_owner": we do not know whose it is, and the route answers 503 to
  // that rather than telling the owner their own pack isn't theirs.
  assert.deepEqual(await deletePack(client, 7, "u1"), { ok: false, reason: "unreadable" });
  assert.equal(ops.filter((o) => o.op === "delete").length, 0, "nothing was deleted");
});

// ── the delete itself ─────────────────────────────────────────────────

test("the delete names the pack and its owner, not just the pack", async () => {
  const { client, ops } = fakeDb({ packs: [ownedBy("u1"), oneRowGone] });
  await deletePack(client, 7, "u1");
  const del = ops.find((o) => o.op === "delete" && o.table === "packs");
  // The ownership `if` above is one line and one line can be edited out. This
  // filter is the second check, made by the database itself.
  assert.deepEqual(del?.filters, [["id", 7], ["user_id", "u1"]]);
});

test("the delete asks for the deleted rows back", async () => {
  const { client, ops } = fakeDb({ packs: [ownedBy("u1"), oneRowGone] });
  await deletePack(client, 7, "u1");
  // PostgREST reports a DELETE that matched nothing as a success, so without a
  // select() there is no way to count what went.
  assert.equal(ops.find((o) => o.op === "delete" && o.table === "packs")?.columns, "id");
});

test("a pack that went between the check and the delete still counts as deleted", async () => {
  const { client } = fakeDb({ packs: [ownedBy("u1"), { data: [] }] });
  // Zero rows is success here, unlike lib/pack-members.ts: the pack was
  // verifiably theirs a moment ago and is verifiably gone now, which is what
  // was asked for. Removing a member matched nothing means they are still in.
  assert.deepEqual(await deletePack(client, 7, "u1"), { ok: true, removed: 0, orphans: [] });
});

test("a delete the database refused deleted nothing", async () => {
  const { client, ops } = fakeDb({ packs: [ownedBy("u1"), { error: denied }] });
  assert.deepEqual(await deletePack(client, 7, "u1"), { ok: false, reason: "failed" });
  // And the children are left alone: they are all that is left of the pack.
  assert.deepEqual(ops.filter((o) => o.table !== "packs"), []);
});

test("a delete that never reached the database deleted nothing", async () => {
  const { client } = fakeDb({ packs: [ownedBy("u1"), { throws: true }] });
  assert.deepEqual(await deletePack(client, 7, "u1"), { ok: false, reason: "failed" });
});

// ── everything that hangs off a pack ──────────────────────────────────

test("the pack row goes before anything that hangs off it", async () => {
  const { client, ops } = fakeDb({ packs: [ownedBy("u1"), oneRowGone] });
  await deletePack(client, 7, "u1");
  // Deliberately this way round. Cleaning up first means a failure on the third
  // table has already destroyed the card progress for a pack the student still
  // has — data loss caused by an operation that then reports it failed.
  assert.deepEqual(ops.map((o) => `${o.op} ${o.table}`).slice(0, 3), [
    "select packs", "delete packs", "delete card_progress",
  ]);
});

test("every table that carries a pack_id is cleaned up", async () => {
  const { client, ops } = fakeDb({ packs: [ownedBy("u1"), oneRowGone] });
  await deletePack(client, 7, "u1");
  assert.deepEqual(
    ops.filter((o) => o.table !== "packs").map((o) => o.table),
    [...PACK_CHILD_TABLES],
  );
});

test("the tables cleaned up are the ones the live schema says have a pack_id", async () => {
  // Established by asking PostgREST for that column on each table: an unknown
  // column is a 42703 at parse time, so the schema is probe-able read-only.
  // `study_sessions` answered 400 and is not here for that reason.
  assert.deepEqual([...PACK_CHILD_TABLES], [
    "card_progress", "exam_dates", "deepdives", "pack_members", "pack_invites",
  ]);
  assert.equal(PACK_CHILD_TABLES.includes("packs" as never), false, "packs has no pack_id");
});

test("each child delete names the pack it is cleaning up after", async () => {
  const { client, ops } = fakeDb({ packs: [ownedBy("u1"), oneRowGone] });
  await deletePack(client, 7, "u1");
  for (const op of ops.filter((o) => o.table !== "packs")) {
    // An unfiltered delete here empties the table for every user in the app.
    assert.deepEqual(op.filters, [["pack_id", 7]], `${op.table} was aimed at one pack`);
  }
});

test("a child table that refuses does not fail the deletion", async () => {
  const { client } = fakeDb({ packs: [ownedBy("u1"), oneRowGone], deepdives: [{ error: denied }] });
  // The student asked for the pack to go, and it has gone. Telling them it
  // didn't work would be false, and they would press it again.
  assert.deepEqual(await deletePack(client, 7, "u1"), {
    ok: true, removed: 1, orphans: ["deepdives"],
  });
});

test("a child table that refuses does not stop the ones after it", async () => {
  const { client, ops } = fakeDb({
    packs: [ownedBy("u1"), oneRowGone], exam_dates: [{ error: denied }],
  });
  await deletePack(client, 7, "u1");
  assert.equal(ops.some((o) => o.table === "pack_invites"), true, "the last table was still tried");
});

test("a child delete that never reached the database is an orphan, not a crash", async () => {
  const orphans = await deletePackChildren(
    fakeDb({ pack_members: [{ throws: true }] }).client, 7,
  );
  assert.deepEqual(orphans, ["pack_members"]);
});

test("every table that refused is named, not just the first", async () => {
  const orphans = await deletePackChildren(
    fakeDb({ card_progress: [{ error: denied }], pack_invites: [{ error: denied }] }).client, 7,
  );
  assert.deepEqual(orphans, ["card_progress", "pack_invites"]);
});

test("nothing is reported left behind when every table agrees", async () => {
  assert.deepEqual(await deletePackChildren(fakeDb({}).client, 7), []);
});

// ── the route ─────────────────────────────────────────────────────────

test("the route makes the caller prove who they are before it deletes anything", () => {
  const auth = ROUTE.indexOf("requireAuth(req)");
  const del = ROUTE.indexOf("deletePack(db,");
  assert.ok(auth > 0 && del > auth, "requireAuth runs first, and its user is what gets checked");
  assert.match(ROUTE, /deletePack\(db, packId, user\.id\)/);
});

test("the route refuses a pack id that isn't one", () => {
  // parseInt("12abc") is 12; a route that quietly reinterprets its own path is
  // a route that can be aimed somewhere the caller didn't name.
  assert.match(ROUTE, /Number\(raw\)/);
  assert.match(ROUTE, /Number\.isSafeInteger\(id\) && id > 0/);
});

test("the route answers a stranger differently from a database it couldn't reach", () => {
  assert.match(ROUTE, /reason === "not_owner"[\s\S]{0,200}not_pack_owner[\s\S]{0,80}status: 403/);
  assert.match(ROUTE, /pack_delete_failed[\s\S]{0,80}status: 503/);
  // Neither way of failing may answer as though it worked: a 2xx here tells the
  // screen the pack has gone, and it navigates away from one that is still there.
  assert.equal(/status: 2\d\d/.test(ROUTE), false, "no failure answers a success code");
  assert.equal((ROUTE.match(/status: 503/g) ?? []).length, 2, "both failure paths answer 503");
});

test("the route never deletes rows itself", () => {
  // All of it lives in lib/pack-delete.ts, where the order is documented and
  // the ownership check cannot be skipped by a route that forgot it.
  assert.equal(ROUTE.includes(".delete()"), false);
});

test("rows left behind by a half-finished cleanup are written down somewhere", () => {
  // Nothing reads them and nothing will ever notice them; this line is the only
  // record that they exist.
  assert.match(ROUTE, /result\.orphans\.length > 0[\s\S]{0,200}console\.error/);
});

// ── the screen ────────────────────────────────────────────────────────

test("the pack screen offers a way to delete a pack", () => {
  assert.match(PAGE, /t\("pack\.deletePack"\)/);
  assert.match(PAGE, /fetch\(`\/api\/pack\/\$\{packId\}`, \{\s*method: "DELETE"/);
});

test("only the pack's owner is offered the delete", () => {
  // Everything else on this screen a collaborator may do; this is not that.
  assert.match(PAGE, /\{isOwner && !editMode && \(/);
});

test("deleting a pack takes two presses", () => {
  assert.match(PAGE, /\{!confirmDeletePack \? \([\s\S]{0,400}setConfirmDeletePack\(true\)/);
  assert.match(PAGE, /deleteThisPack\(\)[\s\S]{0,400}setConfirmDeletePack\(false\)/);
});

test("the student is told what else goes before they are asked to confirm", () => {
  // The blurb sits in the confirming branch, above the button, so the sentence
  // about card progress and deep dives is read while changing one's mind is
  // still free.
  assert.match(PAGE, /t\("pack\.deletePackBlurb"\)[\s\S]{0,600}t\("pack\.deletePackConfirm"\)/);
});

test("deleting waits for the server before sending the student away", () => {
  // The `return` is the whole of it: without it a pack that is demonstrably
  // still there scrolls off under a dashboard that no longer lists it, and the
  // error banner explaining why is on a screen nobody is looking at any more.
  assert.match(
    PAGE,
    /requestPackDeletion\(id\);\s*if \(!result\.ok\) \{[^}]*\breturn;\s*\}\s*window\.location\.href = "\/dashboard";/,
  );
});

test("a deep dive whose pack is gone is not listed", () => {
  // The title of a dive comes from its pack, so an orphan drew a blank heading
  // over a link to a pack that answers "not found".
  assert.match(DIVES, /const livePackIds = new Set\(/);
  assert.match(DIVES, /\.filter\(\(d\) => livePackIds\.has\(d\.pack_id\)\)/);
});
