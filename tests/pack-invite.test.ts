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
import { inviteIsOwners, replaceInvite, revokeInvites } from "../lib/pack-invite";
import { fakeWriteClient } from "./fake-write-client";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";

const PAGE = readFileSync(join(import.meta.dirname, "../app/pack/[id]/page.tsx"), "utf8");
const ROUTE = readFileSync(join(import.meta.dirname, "../app/api/invite/[token]/route.ts"), "utf8");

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
  assert.deepEqual(await replaceInvite(client, 42, "user-1"), { ok: true, token: "tok-2" });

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
  // `kept`, because nothing was deleted: the link the owner already has still
  // resolves, and the panel must go on showing it.
  assert.deepEqual(await replaceInvite(client, 42, "user-1"), { ok: false, previous: "kept" });
  assert.deepEqual(calls.map((c) => c.op), ["delete"], "it inserted anyway");
});

test("a first link is created even though there was nothing to delete", async () => {
  // Zero rows deleted is the ordinary case here — nobody has an invite open
  // the first time — so this is the one place it must not read as failure.
  const { client, calls } = fakeWriteClient([{ data: [] }, { data: [{ token: "tok-1" }] }]);
  assert.deepEqual(await replaceInvite(client, 42, "user-1"), { ok: true, token: "tok-1" });
  assert.deepEqual(calls.map((c) => c.op), ["delete", "insert"]);
});

test("an insert that came back with no token is not a link", async () => {
  const { client } = fakeWriteClient([{ data: [] }, { data: [] }]);
  assert.deepEqual(await replaceInvite(client, 42, "user-1"), { ok: false, previous: "gone" });
});

test("an insert that came back with an empty token is not a link either", async () => {
  // `origin + "/invite/" + ""` is `/invite/`, which is a different route
  // entirely. The panel would show it as the link to send.
  const { client } = fakeWriteClient([{ data: [] }, { data: [{ token: "" }] }]);
  assert.deepEqual(await replaceInvite(client, 42, "user-1"), { ok: false, previous: "gone" });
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

test("a failed insert after a successful revoke says the old link is gone", async () => {
  // The sharp case. The delete went through, so the token the panel is still
  // printing was deleted a moment ago; the insert that was meant to replace it
  // didn't happen. Reporting this the same as a failed revoke would leave a
  // dead link on screen for the owner to copy and send.
  const { client, calls } = fakeWriteClient([{ data: [{ id: 1 }] }, { data: null, error: denied }]);
  assert.deepEqual(await replaceInvite(client, 42, "user-1"), { ok: false, previous: "gone" });
  assert.deepEqual(calls.map((c) => c.op), ["delete", "insert"], "it never got as far as the insert");
});

test("the two failures are told apart, because the owner is in opposite situations", async () => {
  // Guards the distinction itself rather than either branch: a refactor that
  // collapsed both back to one value would still pass every other test here.
  const refused = fakeWriteClient([{ data: null, error: denied }]);
  const halfDone = fakeWriteClient([{ data: [{ id: 1 }] }, { data: null, error: denied }]);
  const a = await replaceInvite(refused.client, 42, "user-1");
  const b = await replaceInvite(halfDone.client, 42, "user-1");
  assert.equal(a.ok, false);
  assert.equal(b.ok, false);
  assert.notDeepEqual(a, b, "both failures report the same thing, so the panel can't tell them apart");
});

test("the panel takes a link off screen once it stops resolving", () => {
  // pack.revokeInviteFailed promises "It still works". That promise is what
  // makes the other branch dangerous: the same panel, the same button, and a
  // link that specifically does not still work.
  const fn = PAGE.slice(PAGE.indexOf("async function generateInviteLink"));
  const body = fn.slice(0, fn.indexOf("\n  }"));
  assert.match(body, /previous === "gone"/, "the panel treats both failures alike again");
  assert.match(body, /setInviteUrl\(null\)/, "the revoked token stays on screen");
  assert.match(body, /t\("pack\.inviteReplaceFailed"\)/, "it reuses the message that says the link survived");
});

test("the message for a lost link says the old one stopped working", async () => {
  // Both halves matter: the reassurance in revokeInviteFailed must not be
  // copied here, and the sentence has to say what to do next.
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    const s = translate(locale, "pack.inviteReplaceFailed");
    assert.notEqual(s, "pack.inviteReplaceFailed", `${locale} has no inviteReplaceFailed`);
    assert.notEqual(
      s,
      translate(locale, "pack.revokeInviteFailed"),
      `${locale} reuses the message that promises the link still works`,
    );
  }
});

test("an insert that never reached the database also loses the old link", async () => {
  // A dropped connection between the delete and the insert leaves exactly the
  // same wreckage as a refused insert: the row is gone and nothing replaced it.
  // The catch has to report it that way rather than as the harmless failure.
  const halfDone = {
    from: () => ({
      delete: () => ({ eq: () => ({ eq: () => ({ select: () => Promise.resolve({ data: [{ id: 1 }], error: null }) }) }) }),
      insert: () => ({ select: () => ({ single: () => Promise.reject(new Error("offline")) }) }),
    }),
  } as never;
  assert.deepEqual(await replaceInvite(halfDone, 42, "user-1"), { ok: false, previous: "gone" });
});

test("the branch where a link was lost leaves a trace of why", async () => {
  // This was the swallowed one: `const { data } = await db...` discarded the
  // insert's error entirely. It is the single path in this module where
  // somebody ends up with less than they started with, and it was the only one
  // that said nothing about it anywhere.
  const seen: unknown[][] = [];
  const real = console.error;
  console.error = (...args: unknown[]) => void seen.push(args);
  try {
    const { client } = fakeWriteClient([{ data: [{ id: 1 }] }, { data: null, error: denied }]);
    await replaceInvite(client, 42, "user-1");
  } finally {
    console.error = real;
  }
  assert.equal(seen.length, 1, "the insert failure was swallowed again");
  assert.match(String(seen[0][0]), /pack-invite/, "the log doesn't say where it came from");
  // The PostgrestError itself, not just a sentence about it — "permission
  // denied" vs a dropped connection are different problems to go and fix.
  assert.equal(seen[0][1], denied, "the log throws away the error it was handed");
});

test("the ordinary paths stay quiet", async () => {
  // A log on every successful New link press would bury the one that matters.
  const seen: unknown[][] = [];
  const real = console.error;
  console.error = (...args: unknown[]) => void seen.push(args);
  try {
    const ok = fakeWriteClient([{ data: [{ id: 1 }] }, { data: [{ token: "tok-2" }] }]);
    await replaceInvite(ok.client, 42, "user-1");
    // A refused revoke, too: nothing was lost, and revokeInvites already
    // reports it to a caller that acts on it.
    const refused = fakeWriteClient([{ data: null, error: denied }]);
    await replaceInvite(refused.client, 42, "user-1");
  } finally {
    console.error = real;
  }
  assert.deepEqual(seen, [], "a path where nothing was lost is logging as though something was");
});

/**
 * An invite is a door into somebody's pack, and nothing checked whose door.
 *
 * db/invite-tokens.sql took joining out of the browser because "anyone could
 * join any pack by posting a row with the id they wanted". It closed that on
 * `pack_members` and left the identical shape one table over. The insert policy
 * it wrote for `pack_invites` is `with check (created_by = auth.uid())` — who is
 * named as the creator, and not one word about which pack. The publishable key
 * ships inside the client bundle and pack ids are small positive integers, so a
 * signed-in student could post an invite naming somebody else's pack, read the
 * token back through the creator-reads policy, and walk it through this route,
 * which asked only that the invite existed, hadn't expired, and wasn't their own
 * pack. Membership is what `packs` grants read on: every card, the study guide,
 * quiz mode. And the owner could not take it back, because `revokeInvites`
 * filters on `created_by` and their Cancel button doesn't match a stranger's row.
 *
 * The route is the only thing that can write `pack_members`, so the check below
 * is what actually shuts the door; the policy is the layer under it.
 */

test("an invite somebody else opened is not an invite", () => {
  assert.equal(inviteIsOwners("user-1", "user-2"), false, "the whole exploit, in one call");
  assert.equal(inviteIsOwners("user-1", "user-1"), true, "a real invite has to keep working");
});

test("two absent owners are not the same owner", () => {
  // The reason this is a predicate and not a `!==` at the call site. `created_by`
  // is nullable on rows written before it was required, and PostgREST hands the
  // embedded pack back with `user_id` optional — and `null !== null` is false, so
  // the plain spelling reads two missing values as a match and admits the row.
  assert.equal(inviteIsOwners(null, null), false);
  assert.equal(inviteIsOwners(undefined, undefined), false);
  assert.equal(inviteIsOwners("", ""), false);
  assert.equal(inviteIsOwners(null, undefined), false);
  assert.equal(inviteIsOwners(undefined, "user-1"), false);
  assert.equal(inviteIsOwners(null, "user-1"), false);
  assert.equal(inviteIsOwners("user-1", null), false);
  assert.equal(inviteIsOwners("user-1", undefined), false);
  assert.equal(inviteIsOwners("user-1", ""), false);
});

test("a lookalike owner is not the owner", () => {
  // No prefix or case games: these are uuids, and every one of these pairs is
  // two different people.
  assert.equal(inviteIsOwners("user-1", "user-10"), false);
  assert.equal(inviteIsOwners("user-1", "User-1"), false);
  assert.equal(inviteIsOwners("user-1", " user-1"), false);
  assert.equal(inviteIsOwners("user-1", 1 as unknown), false, "a number is not a uuid");
  assert.equal(inviteIsOwners(true, true), false, "two identical non-strings are not a person");
  assert.equal(inviteIsOwners({ id: "user-1" }, { id: "user-1" }), false);
});

test("the route asks the database who created the invite", () => {
  // A guard that compares a column nobody selected compares `undefined` — and
  // this one is written to refuse that, so the symptom would be every invite
  // link in the project going dead rather than the hole staying open. Either
  // way the select is load-bearing.
  const select = ROUTE.slice(ROUTE.indexOf('.from("pack_invites")'));
  assert.match(
    select.slice(0, 200), /select\(`pack_id, expires_at, created_by,/,
    "created_by isn't in the column list, so the owner check has nothing to read",
  );
});

test("the owner check runs before an invite is handed to either verb", () => {
  // Inside loadInvite, which is the one thing GET and POST share. A check bolted
  // onto POST alone would still leak a stranger's pack title and card count to
  // anyone who forged a token, and this app has answered that with a 404 since
  // the day the route was written.
  const at = ROUTE.indexOf("async function loadInvite");
  assert.ok(at > 0, "loadInvite is gone — the two verbs no longer share their checks");
  const body = ROUTE.slice(at, ROUTE.indexOf("export async function GET"));
  const checked = body.indexOf("inviteIsOwners(");
  const handedOver = body.indexOf("return { failure: null");
  assert.ok(checked > 0, "loadInvite hands back an invite without asking whose pack it opens");
  // Both arguments named, because the two ways to get this wrong both typecheck
  // and both read fine: comparing the column to itself, or to the pack id.
  assert.match(
    body, /if \(!inviteIsOwners\(data\.created_by, pack\.user_id\)\)/,
    "the check compares something other than the invite's creator against the pack's owner",
  );
  assert.ok(
    checked < handedOver,
    "the owner check sits after the invite has already been returned",
  );
  assert.equal(
    (ROUTE.match(/return \{ failure: null/g) ?? []).length, 1,
    "there is a second way to hand back an invite, and it doesn't pass this check",
  );
});

test("a forged invite is a dead link, not a refusal", () => {
  // 404, the same answer as a token that never existed. A distinct status would
  // confirm to whoever minted it that the pack id they guessed is real.
  const at = ROUTE.indexOf("inviteIsOwners(");
  const after = ROUTE.slice(at, at + 400);
  assert.match(after, /return \{ failure: notFound\(\) \}/, "the refusal is distinguishable");
  assert.match(after, /console\.error\(/, "nothing records that somebody tried");
});

test("the database won't accept an invite to a pack you don't own", () => {
  // Both files, because db/invite-tokens.sql drops every policy on this table
  // before recreating them: running it again after the fix would put the weak
  // one back. Whichever order a project runs them in, it ends up with this.
  for (const file of ["invite-tokens.sql", "invite-owner.sql"]) {
    const sql = readFileSync(join(import.meta.dirname, "../db", file), "utf8")
      .split("\n")
      .filter((l) => !l.trimStart().startsWith("--"))
      .join("\n");
    const at = sql.indexOf('create policy "invites: creator creates"');
    assert.ok(at > 0, `db/${file} no longer declares who may create an invite`);
    const policy = sql.slice(at, sql.indexOf(";", at));
    assert.match(policy, /created_by = auth\.uid\(\)/, `db/${file}: anyone can name any creator`);
    assert.match(
      policy, /packs\.id = pack_invites\.pack_id/,
      `db/${file}: the policy says nothing about which pack the invite opens`,
    );
    assert.match(
      policy, /packs\.user_id = auth\.uid\(\)/,
      `db/${file}: the pack the invite opens doesn't have to be yours`,
    );
  }
});
