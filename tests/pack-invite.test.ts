/**
 * "New link" used to mean "another link".
 *
 * The invite panel shows one link at a time and a **New link** button next to
 * it. The button inserted a second row into `pack_invites`, showed the new
 * token, and left the first one in the table — valid, and resolving, for the
 * rest of its seven days. An owner who pressed it because they had posted the
 * link somewhere they regretted came away with two working links instead of
 * none. Nothing in the app deleted an invite at all, so there was no way to
 * close the door either.
 *
 * The write is checked against `fakeWriteClient`: what matters is the order —
 * the old link goes before the new one exists — and the filters, which are what
 * decide whose invites a delete is allowed to touch.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PostgrestError } from "@supabase/supabase-js";
import { replaceInvite, revokeInvites } from "../lib/pack-invite";
import { fakeWriteClient } from "./fake-write-client";

const PAGE = readFileSync(join(import.meta.dirname, "../app/pack/[id]/page.tsx"), "utf8");

const denied = new PostgrestError({
  message: "permission denied for table pack_invites",
  details: "row-level security policy",
  hint: "",
  code: "42501",
});

test("a new link deletes the old one before it exists", async () => {
  const { client, calls } = fakeWriteClient([
    { data: [{ id: 1 }] },
    { data: [{ token: "tok-2" }] },
  ]);
  assert.equal(await replaceInvite(client, 42, "user-1"), "tok-2");

  assert.deepEqual(
    calls.map((c) => c.op), ["delete", "insert"],
    "the order is the whole fix: insert-then-delete leaves a window, and no delete at all was the bug",
  );
  assert.equal(calls[0].table, "pack_invites");
  assert.deepEqual(calls[1].payload, { pack_id: 42, created_by: "user-1" });
});

test("a delete says which rows it means", async () => {
  const { client, calls } = fakeWriteClient([{ data: [{ id: 1 }] }, { data: [{ token: "t" }] }]);
  await replaceInvite(client, 42, "user-1");
  assert.deepEqual(
    calls[0].filters, [["pack_id", 42], ["created_by", "user-1"]],
    "both columns: pack_id alone would revoke a co-owner's invites, created_by alone every pack's",
  );
});

test("a refused delete stops the new link being created", async () => {
  // Otherwise the error path restores the exact bug: two live links behind a
  // button that says "New link".
  const { client, calls } = fakeWriteClient([{ data: null, error: denied }]);
  assert.equal(await replaceInvite(client, 42, "user-1"), null);
  assert.deepEqual(calls.map((c) => c.op), ["delete"], "it inserted anyway");
});

test("a first link is created even though there was nothing to delete", async () => {
  // Zero rows deleted is the ordinary case here — nobody has an invite open
  // the first time — so this is the one place it must not read as failure.
  const { client, calls } = fakeWriteClient([{ data: [] }, { data: [{ token: "tok-1" }] }]);
  assert.equal(await replaceInvite(client, 42, "user-1"), "tok-1");
  assert.deepEqual(calls.map((c) => c.op), ["delete", "insert"]);
});

test("an insert that came back with no token is not a link", async () => {
  const { client } = fakeWriteClient([{ data: [] }, { data: [] }]);
  assert.equal(await replaceInvite(client, 42, "user-1"), null);
});

test("an insert that came back with an empty token is not a link either", async () => {
  // `origin + "/invite/" + ""` is `/invite/`, which is a different route
  // entirely. The panel would show it as the link to send.
  const { client } = fakeWriteClient([{ data: [] }, { data: [{ token: "" }] }]);
  assert.equal(await replaceInvite(client, 42, "user-1"), null);
});

test("a revoke reports how many links stopped working", async () => {
  const { client } = fakeWriteClient([{ data: [{ id: 1 }, { id: 2 }] }]);
  assert.deepEqual(await revokeInvites(client, 42, "user-1"), { ok: true, removed: 2 });
});

test("a revoke the database refused is not a revoke", async () => {
  // The rows are still there and still resolving. Rounding this to "fine" is
  // how a student ends up believing a link is dead while it is being forwarded.
  const { client } = fakeWriteClient([{ data: null, error: denied }]);
  assert.deepEqual(await revokeInvites(client, 42, "user-1"), { ok: false, removed: 0 });
});

test("a revoke that never reached the database is not a revoke", async () => {
  const thrower = {
    from: () => ({
      delete: () => ({ eq: () => ({ eq: () => ({ select: () => Promise.reject(new Error("offline")) }) }) }),
    }),
  } as never;
  assert.deepEqual(await revokeInvites(thrower, 42, "user-1"), { ok: false, removed: 0 });
});

test("the invite panel keeps the link on screen when the revoke fails", () => {
  const at = PAGE.indexOf("async function revokeInviteLink(");
  assert.ok(at > 0, "there is no way to cancel an invite link");
  const fn = PAGE.slice(at, at + 900);
  const checked = fn.indexOf("revokeInvites(supabase");
  const cleared = fn.indexOf("setInviteUrl(null)");
  assert.ok(checked > 0 && cleared > 0, "the cancel button doesn't go through revokeInvites");
  assert.ok(
    checked < cleared,
    "the panel drops the link before it knows the row is gone — the owner is told the " +
    "link is cancelled while it still lets people into their pack",
  );
  assert.match(fn, /removed === 0/, "zero rows deleted is being read as a successful revoke");
  assert.match(fn, /revokeInviteFailed/, "a failed revoke says nothing to the owner");
});

test("the invite panel offers a way to cancel the link", () => {
  assert.match(PAGE, /void revokeInviteLink\(\)/, "nothing on the screen calls revokeInviteLink");
  assert.match(PAGE, /t\("pack\.revokeInvite"\)/, "the cancel button has no label");
  assert.match(
    PAGE, /t\("pack\.newLinkBlurb"\)/,
    "nothing tells the owner that a new link cancels the one they already sent",
  );
});

test("the screen never inserts an invite behind the model's back", () => {
  // The point of lib/pack-invite.ts is that there is one path to a new invite
  // and it revokes first. A second `.insert` on this table anywhere in the
  // screen is that guarantee gone.
  assert.doesNotMatch(
    PAGE, /from\("pack_invites"\)/,
    "the study screen is writing to pack_invites directly again",
  );
});
