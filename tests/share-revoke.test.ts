/**
 * Sharing a pack used to be a one-way door.
 *
 * `share_id` was written in exactly one place — `generateShareLink` on the
 * study screen — and cleared nowhere. A pack, once shared, stayed readable by
 * anyone holding the URL for as long as it existed: the header button flipped
 * to "copy link", the banner showed the address, and there was no control
 * anywhere in the app that took it back. The link a student sent one classmate
 * kept working after it was forwarded, and after the group chat it landed in
 * was screenshotted.
 *
 * These check both halves of putting that right. The write is checked against
 * `fakeWriteClient` because what matters is the decision — which row, what
 * value, and whether the screen is entitled to believe it worked. The screen's
 * half is checked against its own source: a revoke that changed no row must
 * leave the link on screen, and there is no DOM here to press the button in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PostgrestError } from "@supabase/supabase-js";
import { newShareId, writeShareId } from "../lib/share-link";
import { fakeWriteClient } from "./fake-write-client";
import { withoutComments } from "./strip-comments";

const PAGE = readFileSync(join(import.meta.dirname, "../app/pack/[id]/page.tsx"), "utf8");

/** Whoever is signed in. Every one of these writes is scoped to them. */
const OWNER = "11111111-2222-3333-4444-555555555555";

const denied = new PostgrestError({
  message: "permission denied for table packs",
  details: "row-level security policy",
  hint: "",
  code: "42501",
});

/** The body of `async function <name>()`, brace-balanced. */
function body(source: string, name: string): string {
  const at = source.indexOf(`async function ${name}(`);
  assert.ok(at > 0, `${name} is gone from the study screen`);
  const open = source.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(open, i);
  }
  throw new Error(`${name} never closes`);
}

test("a revoke aims at one pack and sets its share id to null", async () => {
  const { client, calls } = fakeWriteClient([{ data: [{ id: 42 }] }]);
  assert.equal(await writeShareId(client, 42, OWNER, null), true);

  assert.deepEqual(calls.map((c) => c.op), ["update"]);
  assert.equal(calls[0].table, "packs");
  assert.deepEqual(calls[0].payload, { share_id: null }, "null is what makes the link stop resolving");
  assert.deepEqual(
    calls[0].filters, [["id", 42], ["user_id", OWNER]],
    "without both filters this is a write at a pack id, aimed by nothing else",
  );
});

test("a revoke that changed no row is reported as failed", async () => {
  // The one that matters. PostgREST answers an UPDATE matching nothing with
  // 200 and an empty array, so a row-level-security policy filtering out a
  // collaborator's write is indistinguishable from a write that worked —
  // unless the caller looks at the rows, which is what wroteNothing is for.
  const { client } = fakeWriteClient([{ data: [], error: null }]);
  assert.equal(await writeShareId(client, 42, OWNER, null), false);
});

test("a revoke the database refused is reported as failed", async () => {
  const { client } = fakeWriteClient([{ data: null, error: denied }]);
  assert.equal(await writeShareId(client, 42, OWNER, null), false);
});

test("a revoke that never reached the database is reported as failed", async () => {
  const chain: { eq: () => typeof chain; select: () => Promise<never> } = {
    eq: () => chain,
    select: () => Promise.reject(new Error("offline")),
  };
  const thrower = { from: () => ({ update: () => chain }) } as never;
  assert.equal(await writeShareId(thrower, 42, OWNER, null), false);
});

test("a share write with nobody signed in is not sent at all", async () => {
  // The alternative is a filter one term short — `id = 42` and nothing else —
  // aimed at the table that decides which packs the whole internet can read.
  const { client, calls } = fakeWriteClient([{ data: [{ id: 42 }] }]);
  assert.equal(await writeShareId(client, 42, null, "abc123"), false);
  assert.deepEqual(calls, [], "an unscoped share write reached the database");
});

test("sharing writes the id it was given", async () => {
  const { client, calls } = fakeWriteClient([{ data: [{ id: 7 }] }]);
  assert.equal(await writeShareId(client, 7, OWNER, "abc123"), true);
  assert.deepEqual(calls[0].payload, { share_id: "abc123" });
  assert.deepEqual(calls[0].filters, [["id", 7], ["user_id", OWNER]]);
});

test("the study screen keeps the link on screen when the revoke fails", () => {
  // Of the two ways this can be wrong, telling a student they are private
  // while the link still resolves is the one they cannot recover from: they
  // stop thinking about it. So the banner comes down strictly after the row
  // says the id is gone.
  const fn = body(PAGE, "stopSharing");
  const checked = fn.indexOf("writeShareId(supabase, pack.id, userId, null)");
  const cleared = fn.indexOf("setShareUrl(null)");
  assert.ok(checked > 0, "stopSharing no longer goes through writeShareId");
  assert.ok(cleared > 0, "stopSharing doesn't take the banner down at all");
  assert.ok(
    checked < cleared,
    "stopSharing clears the share link before it knows the row changed — a student " +
    "whose revoke was refused would be told they are private while the link still works",
  );
  assert.match(fn, /unshareFailed/, "a failed revoke says nothing to the student");
});

test("the share banner offers a way to stop sharing", () => {
  // The call site, not the declaration: a stopSharing nothing calls is the
  // state this whole task started from, one function further along.
  assert.match(PAGE, /void stopSharing\(\)/, "nothing on the screen calls stopSharing");
  assert.match(PAGE, /t\("pack\.stopSharing"\)/, "the button has no label");
  assert.match(
    PAGE, /t\("pack\.stopSharingBlurb"\)/,
    "nothing tells the student the link they already sent will stop working",
  );
});

test("only the pack's owner is offered the stop sharing button", () => {
  // A collaborator's update matches no row, so the button would do nothing but
  // produce a failure message they can't act on.
  const at = PAGE.indexOf("void stopSharing()");
  assert.ok(at > 0, "nothing on the screen calls stopSharing");
  const gate = PAGE.lastIndexOf("{isOwner && (", at);
  assert.ok(gate > 0 && gate < at, "the stop sharing button is not behind an isOwner check");
  // …and that check has to still be open when the button appears. The header
  // above has its own `{isOwner && (`, so "there is one earlier in the file"
  // is satisfied by a gate that closed hundreds of lines before this.
  assert.doesNotMatch(
    PAGE.slice(gate, at), /\)\}/,
    "the nearest isOwner check closes before the stop sharing button — the button is not inside it",
  );
});

test("a share id is twelve characters a student can read back", () => {
  const id = newShareId();
  assert.equal(id.length, 12);
  assert.match(id, /^[0-9abcdefghjkmnpqrstvwxyz]{12}$/, "i, l, o and u are left out on purpose");
});

test("two share ids are not the same share id", () => {
  const ids = new Set(Array.from({ length: 2000 }, newShareId));
  assert.equal(ids.size, 2000);
});

test("share ids come from the crypto random source, not Math.random", () => {
  // They are bearer tokens: the URL is the only thing between a pack and
  // anyone on the internet. Math.random is a plain PRNG whose state can be
  // recovered from a handful of outputs, which for a token generator means the
  // next id is related to the last one.
  // Comments stripped: the file explains why it doesn't use Math.random, and
  // an explanation is not a call.
  const lib = withoutComments(
    readFileSync(join(import.meta.dirname, "../lib/share-link.ts"), "utf8"),
  );
  assert.doesNotMatch(lib, /Math\.random/, "share ids are minted from a predictable PRNG");
  assert.match(lib, /crypto\.getRandomValues/);
  assert.doesNotMatch(PAGE, /Math\.random\(\)\.toString\(36\)/, "the old id generator is still on the screen");
});

test("every character of a share id is equally likely", () => {
  // 256 % 32 is 0, so the byte-to-character step is uniform. With a 36-letter
  // alphabet four characters would come up 1/8 more often than the other 32 —
  // not fatal, but it is entropy paid for and thrown away.
  const counts = new Map<string, number>();
  for (const c of Array.from({ length: 4000 }, newShareId).join("")) {
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  assert.equal(counts.size, 32, "some character never appears");
  const expected = (4000 * 12) / 32;
  for (const [c, n] of counts) {
    assert.ok(Math.abs(n - expected) < expected * 0.25, `'${c}' appeared ${n} times, expected about ${expected}`);
  }
});
