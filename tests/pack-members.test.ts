/**
 * Joining a pack was permanent, in both directions.
 *
 * The invite panel counted the people who had accepted — "3 joined" — and that
 * was all it ever did. The owner could not see who the three were and could not
 * remove one; the three could not leave. Cancelling the invite link stops the
 * next person and does nothing about the ones already in, and unsharing a pack
 * closes a different door entirely. So the one kind of access a student granted
 * to a named individual was the one they could never take back.
 *
 * The rule about who may remove whom is the security-carrying part and it is a
 * pure function, so it is tested directly. The reads and writes are checked
 * against fakes: what matters is which rows each statement is aimed at, and
 * what the caller is allowed to believe when a statement changes nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PostgrestError } from "@supabase/supabase-js";
import {
  deleteMember,
  mayRemoveMember,
  membersPanel,
  parseMembers,
  readMembers,
  readPackOwner,
  toMemberList,
} from "../lib/pack-members";
import { fakeWriteClient } from "./fake-write-client";

const PAGE = readFileSync(join(import.meta.dirname, "../app/pack/[id]/page.tsx"), "utf8");
const ROUTE = readFileSync(
  join(import.meta.dirname, "../app/api/pack/[id]/members/route.ts"), "utf8",
);

const denied = new PostgrestError({
  message: "permission denied", details: "", hint: "", code: "42501",
});

type Answer = { data?: unknown; error?: PostgrestError | null };

/** A read-only stand-in, answering per table in the order asked. */
function fakeReadClient(byTable: Record<string, Answer[]>) {
  const asked: { table: string; columns: string; filters: [string, unknown][] }[] = [];
  const client = {
    from(table: string) {
      return {
        select(columns: string) {
          const answer = (byTable[table] ?? []).shift() ?? { data: [] };
          const settled = { data: answer.data ?? null, error: answer.error ?? null };
          const record = { table, columns, filters: [] as [string, unknown][] };
          asked.push(record);
          const chain = {
            eq(col: string, val: unknown) { record.filters.push([col, val]); return chain; },
            in(col: string, val: unknown) { record.filters.push([col, val]); return chain; },
            limit() { return chain; },
            // The roster read is paged, so it arrives as `.order(…).range(…)`
            // rather than as an awaited builder. One answer per `select()` and
            // a short page ends the paging, so a stubbed table still answers
            // once however the caller chose to ask.
            order() { return chain; },
            range: () => Promise.resolve(settled),
            then: (res: (v: unknown) => unknown) => Promise.resolve(settled).then(res),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client, asked };
}

// ── who may remove whom ───────────────────────────────────────────────

test("the pack's owner can remove somebody", () => {
  assert.equal(mayRemoveMember("owner-1", "owner-1", "member-9"), true);
});

test("a member can remove themselves, which is what leaving is", () => {
  // Nobody should need the owner's cooperation to stop being in a study group.
  assert.equal(mayRemoveMember("owner-1", "member-9", "member-9"), true);
});

test("a stranger holding a pack id cannot remove somebody", () => {
  assert.equal(mayRemoveMember("owner-1", "someone-else", "member-9"), false);
});

test("nobody is removed from a pack that could not be read", () => {
  // A null owner is "the pack is gone, or the read failed". Neither is a
  // licence to delete rows, and the second one is a database having a bad
  // minute — which must not be the moment anyone can remove anyone.
  assert.equal(mayRemoveMember(null, "owner-1", "member-9"), false);
  // Including the member themselves: the route answers 503 to that, and "ask
  // again" is the truth, where a delete would be a guess.
  assert.equal(mayRemoveMember(null, "member-9", "member-9"), false);
});

test("two empty ids are not the same person", () => {
  // `callerId === targetId` is true for two empty strings, which would make an
  // unauthenticated caller their own target.
  assert.equal(mayRemoveMember("owner-1", "", ""), false);
  assert.equal(mayRemoveMember("owner-1", "owner-1", ""), false);
});

// ── the list a screen renders ─────────────────────────────────────────

test("a member with no profile row is still in the list", () => {
  // Dropping them hides a person who is in the pack from the only screen that
  // could remove them — this whole file's bug, reintroduced by a missing row.
  const list = toMemberList(
    [{ user_id: "a", created_at: "2026-01-01" }, { user_id: "b", created_at: "2026-01-02" }],
    new Map([["a", { username: "mira" }]]),
  );
  assert.deepEqual(list.map((m) => m.userId), ["a", "b"]);
  assert.equal(list[1].username, null);
});

test("a duplicated membership draws one row, not two", () => {
  // Two identical entries means two Remove buttons, of which the second looks
  // broken: the first delete already took both rows.
  const list = toMemberList(
    [{ user_id: "a", created_at: "2026-01-01" }, { user_id: "a", created_at: "2026-03-01" }],
    new Map(),
  );
  assert.equal(list.length, 1);
  assert.equal(list[0].joinedAt, "2026-01-01", "the later row overwrote the join date");
});

test("members are listed oldest first, and an unknown date sorts last", () => {
  const list = toMemberList(
    [
      { user_id: "c" },
      { user_id: "b", created_at: "2026-02-01" },
      { user_id: "a", created_at: "2026-01-01" },
    ],
    new Map(),
  );
  assert.deepEqual(list.map((m) => m.userId), ["a", "b", "c"]);
});

test("a row with no user id is not a member", () => {
  const list = toMemberList([{ user_id: 42 }, { user_id: "" }, {}], new Map());
  assert.deepEqual(list, []);
});

test("an empty username reads as no username", () => {
  const list = toMemberList([{ user_id: "a" }], new Map([["a", { username: "" }]]));
  assert.equal(list[0].username, null);
});

// ── the response the page trusts ──────────────────────────────────────

test("a response that isn't ours produces no members", () => {
  // Each entry's userId is what the next DELETE asks to remove, so nothing here
  // is taken on trust.
  assert.deepEqual(parseMembers(null), []);
  assert.deepEqual(parseMembers({}), []);
  assert.deepEqual(parseMembers({ members: "everyone" }), []);
  assert.deepEqual(parseMembers({ members: { userId: "a" } }), []);
  assert.deepEqual(parseMembers({ members: [null, 7, "x"] }), []);
});

test("an entry with no user id is dropped rather than rendered", () => {
  const list = parseMembers({
    members: [
      { userId: 42, username: "mira" },
      { userId: "", username: "nobody" },
      { userId: "b", username: "sam" },
    ],
  });
  assert.deepEqual(list.map((m) => m.userId), ["b"]);
});

test("a username that isn't a string is no username", () => {
  const list = parseMembers({ members: [{ userId: "a", username: 7 }] });
  assert.equal(list[0].username, null);
});

// ── reading who owns a pack ───────────────────────────────────────────

test("a failed owner read is not the same as no such pack", () => {
  // The route answers 503 for one and 403 for the other. Collapsing them tells
  // an owner they don't own their own pack whenever the database is slow.
  return readPackOwner(fakeReadClient({ packs: [{ error: denied }] }).client, 42)
    .then((r) => assert.deepEqual(r, { ok: false, ownerId: null }));
});

test("an owner read that never reached the database is not no such pack", async () => {
  const thrower = {
    from: () => ({ select: () => ({ eq: () => ({ limit: () => Promise.reject(new Error("offline")) }) }) }),
  } as never;
  assert.deepEqual(await readPackOwner(thrower, 42), { ok: false, ownerId: null });
});

test("an owner read that found nothing is a pack nobody owns", async () => {
  const { client, asked } = fakeReadClient({ packs: [{ data: [] }] });
  assert.deepEqual(await readPackOwner(client, 42), { ok: true, ownerId: null });
  assert.deepEqual(
    asked[0].filters, [["id", 42]],
    "an unfiltered read hands back whichever pack came first, and its owner",
  );
});

// ── reading the members ───────────────────────────────────────────────

test("the member read asks for one pack and one pack only", async () => {
  const { client, asked } = fakeReadClient({
    pack_members: [{ data: [{ user_id: "a", created_at: "2026-01-01" }] }],
    profiles: [{ data: [{ user_id: "a", username: "mira" }] }],
  });
  const { ok, members } = await readMembers(client, 42);
  assert.equal(ok, true);
  assert.deepEqual(asked[0].filters, [["pack_id", 42]]);
  assert.deepEqual(members, [{ userId: "a", username: "mira", joinedAt: "2026-01-01" }]);
});

test("a name that was never set is still a member with a name we can show", async () => {
  // The honest half of the pair below. One person in the pack never picked a
  // username, and "no username set" is the true thing to say about them.
  const { client } = fakeReadClient({
    pack_members: [{ data: [{ user_id: "a" }, { user_id: "b" }] }],
    profiles: [{ data: [{ user_id: "a", username: "mira" }] }],
  });
  const { ok, members } = await readMembers(client, 42);
  assert.equal(ok, true);
  assert.deepEqual(members.map((m) => m.username), ["mira", null]);
});

test("a failed name lookup is a failure, not a panel of strangers", async () => {
  // This used to answer ok, on the reasoning that an owner who can't be told a
  // name is a better screen than an owner who can't be told anyone is there.
  // That trade is real for one member with no username. It isn't the trade
  // being made when the read itself drops: every row falls back to the same
  // "no username set", so the owner gets a panel of interchangeable strangers
  // with a Remove button beside each one, and nothing on screen saying the
  // names are missing rather than absent. The route turns this into a 503 the
  // owner can retry, which is the true answer — we know who is in the pack and
  // can't say who they are.
  const { client } = fakeReadClient({
    pack_members: [{ data: [{ user_id: "a" }] }],
    profiles: [{ error: denied }],
  });
  assert.deepEqual(await readMembers(client, 42), { ok: false, members: [] });
});

test("a failed member read is a failure, not an empty pack", async () => {
  const { client } = fakeReadClient({ pack_members: [{ error: denied }] });
  assert.deepEqual(await readMembers(client, 42), { ok: false, members: [] });
});

test("a member read that never reached the database is not an empty pack", async () => {
  const thrower = {
    from: () => ({
      select: () => ({
        eq: () => ({ order: () => ({ range: () => Promise.reject(new Error("offline")) }) }),
      }),
    }),
  } as never;
  assert.deepEqual(await readMembers(thrower, 42), { ok: false, members: [] });
});

// ── the removal itself ────────────────────────────────────────────────

test("a removal says which pack and which person", async () => {
  const { client, calls } = fakeWriteClient([{ data: [{ id: 1 }] }]);
  assert.deepEqual(await deleteMember(client, 42, "member-9"), { ok: true, removed: 1 });
  assert.equal(calls[0].op, "delete");
  assert.equal(calls[0].table, "pack_members");
  assert.deepEqual(
    calls[0].filters, [["pack_id", 42], ["user_id", "member-9"]],
    "user_id alone would remove them from every pack they have ever joined",
  );
});

test("a delete that matched nothing removed nobody", async () => {
  // PostgREST reports it as a success. The count is the only thing that knows.
  const { client } = fakeWriteClient([{ data: [] }]);
  assert.deepEqual(await deleteMember(client, 42, "member-9"), { ok: true, removed: 0 });
});

test("a removal the database refused removed nobody", async () => {
  // The row is still there and the pack is still on their dashboard. Rounding
  // this to success is how an owner comes to believe someone lost access.
  const { client } = fakeWriteClient([{ data: null, error: denied }]);
  assert.deepEqual(await deleteMember(client, 42, "member-9"), { ok: false, removed: 0 });
});

test("a removal that never reached the database removed nobody", async () => {
  const thrower = {
    from: () => ({
      delete: () => ({ eq: () => ({ eq: () => ({ select: () => Promise.reject(new Error("offline")) }) }) }),
    }),
  } as never;
  assert.deepEqual(await deleteMember(thrower, 42, "member-9"), { ok: false, removed: 0 });
});

// ── the route ─────────────────────────────────────────────────────────

test("the listing is refused to anyone but the owner", () => {
  const at = ROUTE.indexOf("export async function GET(");
  assert.ok(at > 0);
  const get = ROUTE.slice(at, ROUTE.indexOf("export async function DELETE("));
  assert.match(get, /requireAuth\(req\)/, "the member list is readable without signing in");
  assert.match(
    get, /owner\.ownerId !== user\.id/,
    "the list of who is in a pack goes to anyone who asks for it by id",
  );
  assert.ok(
    get.indexOf("owner.ownerId !== user.id") < get.indexOf("readMembers"),
    "the members are read before the caller is checked",
  );
});

test("a removal the route could not verify is refused, not performed", () => {
  const del = ROUTE.slice(ROUTE.indexOf("export async function DELETE("));
  assert.match(del, /requireAuth\(req\)/, "anyone can remove anyone");
  assert.match(del, /mayRemoveMember\(owner\.ownerId, user\.id, target\)/,
    "the route decides for itself instead of using the one rule with tests on it");
  assert.ok(
    del.indexOf("mayRemoveMember") < del.indexOf("deleteMember"),
    "the delete runs before the caller is allowed to make it",
  );
});

test("the route treats a removal that matched nothing as a failure", () => {
  const del = ROUTE.slice(ROUTE.indexOf("export async function DELETE("));
  assert.match(
    del, /removed === 0/,
    "a delete PostgREST filtered to nothing answers 200, and the page would say they're out",
  );
});

// ── the screen ────────────────────────────────────────────────────────

test("the screen never writes pack_members itself", () => {
  // db/invite-tokens.sql leaves the table with select policies only, on
  // purpose: the browser used to insert its own membership into any pack it
  // liked. Every change to it goes through the route.
  assert.doesNotMatch(
    PAGE, /from\("pack_members"\)/,
    "the study screen is touching pack_members directly again",
  );
});

test("the panel keeps the name on the list when the removal fails", () => {
  const at = PAGE.indexOf("async function removeMember(");
  assert.ok(at > 0, "there is no way to remove a member");
  const fn = PAGE.slice(at, at + 800);
  const checked = fn.indexOf("if (!result.ok)");
  // Not `prev.filter`: `members` is nullable now — a list that never arrived is
  // not an empty one — so the removal reads `prev?.filter`. What is being
  // pinned is the order of these two lines, not the punctuation between them.
  const dropped = fn.indexOf("m.userId !== memberId");
  assert.ok(checked > 0 && dropped > 0, "the button doesn't go through the route");
  assert.ok(
    checked < dropped,
    "the name comes off the list before the server confirms the row went — the owner " +
    "is told somebody lost access while they still have the pack",
  );
});

test("the panel offers a way to remove a member", () => {
  assert.match(PAGE, /void removeMember\(m\.userId\)/, "nothing on the screen calls removeMember");
  // Present in the file is not the same as reachable on the screen: the list
  // has to be drawn when there are members, which is the whole of the fix.
  // "There are members" is now the server's answer rather than the state's —
  // `roster` is loading, stale or a list, and only the last two have names in
  // them to draw. See `membersPanel` in lib/pack-members.ts.
  assert.match(
    PAGE, /\{roster\.state !== "loading" && roster\.members\.length > 0 && \(\s*<>\s*<ul/,
    "the member list is behind a condition that isn't 'there are members'",
  );
  assert.match(PAGE, /t\("pack\.remove"\)/, "the remove button has no label");
  // Two presses, with a way back between them and a window that swallows the
  // second half of a double tap — see tests/confirm-press.test.ts, which is
  // where that rule and the Cancel beside it are pinned.
  assert.match(
    PAGE,
    /const press = pressConfirm\(confirmRemove, m\.userId\);\s+setConfirmRemove\(press\.armed\);\s+if \(press\.act\) void removeMember\(m\.userId\);/,
    "one press removes a classmate — in a list of names that is a mis-click",
  );
});

test("a member is offered a way out of a pack that isn't theirs", () => {
  assert.match(PAGE, /void leavePack\(\)/, "nothing on the screen calls leavePack");
  const at = PAGE.indexOf("void leavePack()");
  const gate = PAGE.lastIndexOf("{!isOwner && userId && (", at);
  assert.ok(gate > 0, "the leave button isn't gated to people who aren't the owner");
  assert.doesNotMatch(
    PAGE.slice(gate, at), /\)\}/,
    "the gate above the leave button closes before reaching it",
  );
});

test("leaving waits for the server before sending the student away", () => {
  const at = PAGE.indexOf("async function leavePack(");
  const fn = PAGE.slice(at, at + 700);
  assert.ok(
    fn.indexOf("if (!result.ok)") < fn.indexOf("window.location.href"),
    "the page navigates away before knowing the membership went, so a refused " +
    "leave looks exactly like one that worked",
  );
});

// ── what the panel may say about who has joined ───────────────────────
//
// The list arrives from the route after the screen is up, and it used to land
// in a `PackMember[]` that started empty. A request that never came back
// therefore drew the panel for a pack nobody has joined — the pitch to go and
// share it — and took the list of names, and with it every Remove button, off
// the screen. On a first load those two situations were indistinguishable, and
// the one they were confused for is the only place an owner can withdraw a
// named person's access.

const mira = { userId: "a", username: "mira", joinedAt: "2026-01-01" };

test("a list that hasn't arrived is not a pack nobody joined", () => {
  const panel = membersPanel(null, false);
  assert.equal(panel.state, "loading");
  // Deliberately nothing to count: a zero here would be read as "nobody has
  // joined" by the next person to touch this file, which is the whole bug.
  assert.ok(!("members" in panel), "there is a count to misread while loading");
});

test("a request that didn't land says so rather than emptying the pack", () => {
  assert.deepEqual(membersPanel(null, true), { state: "stale", members: [] });
});

test("a failed refresh keeps the names it already had", () => {
  // A minute out of date beats a blank panel: the owner came here to remove
  // somebody, and the removal is checked against the server anyway.
  assert.deepEqual(membersPanel([mira], true), { state: "stale", members: [mira] });
});

test("a pack the server says is empty is an empty pack", () => {
  assert.deepEqual(membersPanel([], false), { state: "list", members: [] });
});

test("a failure outranks the list it failed to replace", () => {
  // Otherwise the retry button never appears for the one student who has a
  // stale list and needs it refreshed before removing somebody.
  assert.equal(membersPanel([mira], true).state, "stale");
  assert.equal(membersPanel([mira], false).state, "list");
});

test("the screen's member state starts unknown, not empty", () => {
  assert.match(
    PAGE, /useState<PackMember\[\] \| null>\(null\)/,
    "the list is back to starting empty, which reads as 'nobody has joined'",
  );
});

test("nothing on the screen counts the raw state", () => {
  // `members` is nullable and `roster` is the thing that knows what a zero
  // means. A `members.length` anywhere is that distinction being skipped.
  assert.doesNotMatch(
    PAGE, /(?<!roster\.)members\??\.length/,
    "a count is being taken from the state instead of from the panel",
  );
});

test("a member read that failed on the way in is recorded, not swallowed", () => {
  // Scoped to the load effect on purpose. This is the request that fails on a
  // first visit, when there is no earlier list to fall back on and nothing has
  // ever set the flag — miss it here and the panel spends the whole visit
  // saying the pack is empty, which is the bug.
  const at = PAGE.indexOf("fetchMembers(packId,");
  assert.ok(at > 0, "the screen no longer reads the member list when it loads");
  assert.match(
    PAGE.slice(at, at + 900), /setMembersFailed\(list === null\)/,
    "a dropped member list leaves no trace, so the panel can't say so or retry",
  );
});

test("the pitch to go and share waits for the server to say the pack is empty", () => {
  const at = PAGE.indexOf('t("pack.inviteBlurb")');
  assert.ok(at > 0, "the invite panel lost its blurb");
  assert.match(
    PAGE.slice(at - 80, at),
    /roster\.state === "list"\s*\?\s*$/,
    "the 'share this pack' pitch is drawn from an absence of members again",
  );
});

test("a panel that couldn't get the list offers to ask again", () => {
  assert.match(PAGE, /void retryMembers\(\)/, "nothing on the screen retries the list");
  const at = PAGE.indexOf("async function retryMembers(");
  assert.ok(at > 0, "there is no retry");
  const fn = PAGE.slice(at, at + 600);
  assert.match(fn, /fetchMembers\(pack\.id/, "the retry doesn't ask for the members again");
  assert.match(
    fn, /setMembersFailed\(list === null\)/,
    "a retry that fails leaves the panel claiming the pack is fine",
  );
  assert.match(
    PAGE, /t\("pack\.membersUnavailable"\)/,
    "the panel never says the list is the thing that's missing",
  );
  // Reachable, not merely present: the button belongs to the state that has
  // something to retry. Behind `loading` it never appears at all, and behind
  // `list` it appears when nothing went wrong.
  assert.match(
    PAGE, /\{roster\.state === "stale" && \(\s*<div[\s\S]{0,500}?void retryMembers\(\)/,
    "the retry button isn't drawn in the state that needs it",
  );
});
