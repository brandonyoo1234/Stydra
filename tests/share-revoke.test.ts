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

// What a share id is made of besides its pack's number, which is in front of
// it since tests/share-id-bound.test.ts. These tests are about the random part.
const random = (): string => newShareId(42).slice("42-".length);

test("a share id ends in twelve characters a student can read back", () => {
  const id = random();
  assert.equal(id.length, 12);
  assert.match(id, /^[0-9abcdefghjkmnpqrstvwxyz]{12}$/, "i, l, o and u are left out on purpose");
});

test("two share ids are not the same share id", () => {
  const ids = new Set(Array.from({ length: 2000 }, random));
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
  for (const c of Array.from({ length: 4000 }, random).join("")) {
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  assert.equal(counts.size, 32, "some character never appears");
  const expected = (4000 * 12) / 32;
  for (const [c, n] of counts) {
    assert.ok(Math.abs(n - expected) < expected * 0.25, `'${c}' appeared ${n} times, expected about ${expected}`);
  }
});

/**
 * The three presses that kill a link somebody may be holding are asked twice.
 *
 * Stop sharing, New link and Cancel this link each acted on the first press,
 * and none can be put back: the next link is a different address, and the one
 * in the group chat is dead. Each now arms on the first press and acts on the
 * second (lib/confirm-press.ts, whose timing tests/confirm-press.test.ts
 * holds). These read the screen for the wiring: the destructive call is only
 * reachable through `press.act`, and nothing stays armed once it has run or
 * its panel has left the screen.
 */
const CODE = withoutComments(PAGE);

/** The `onClick={…}` handler that contains `call`, brace-balanced. */
function handlerOf(call: string): string {
  const at = CODE.indexOf(call);
  assert.ok(at > 0, `nothing on the screen reads ${call}`);
  const open = CODE.lastIndexOf("onClick={", at) + "onClick=".length;
  let depth = 0;
  for (let i = open; i < CODE.length; i++) {
    if (CODE[i] === "{") depth++;
    else if (CODE[i] === "}" && --depth === 0) {
      assert.ok(i > at, `${call} is not inside the onClick before it`);
      return CODE.slice(open, i + 1);
    }
  }
  throw new Error(`the handler holding ${call} never closes`);
}

const count = (needle: string) => CODE.split(needle).length - 1;

const ASKED_TWICE = [
  { what: "Stop sharing", call: "void stopSharing()", fn: "stopSharing", state: "confirmStopShare", set: "setConfirmStopShare", target: '"stop"' },
  { what: "New link", call: "void generateInviteLink()", fn: "generateInviteLink", state: "confirmNewLink", set: "setConfirmNewLink", target: '"new"' },
  { what: "Cancel this link", call: "void revokeInviteLink()", fn: "revokeInviteLink", state: "confirmRevoke", set: "setConfirmRevoke", target: '"revoke"' },
] as const;

for (const { what, call, fn, state, set, target } of ASKED_TWICE) {
  test(`${what} arms on the first press and only acts on the second`, () => {
    const handler = handlerOf(call);
    const press = `const press = pressConfirm(${state}, ${target});`;
    assert.ok(handler.includes(press), `${what} does not go through pressConfirm`);
    assert.ok(handler.includes(`${set}(press.armed);`), `${what} never arms`);
    assert.ok(handler.includes(`if (press.act) ${call};`), `${what} reaches ${fn} without the second press`);
    assert.ok(handler.indexOf(press) < handler.indexOf(call));
    // One way in. A second call site would be a second, unasked, button.
    assert.equal(count(`${fn}()`), 2, `${fn} is declared once and called from one place`);
  });

  test(`${what} reads Confirm in red while armed, with Cancel beside it`, () => {
    const armed = `isArmed(${state}, ${target})`;
    assert.ok(CODE.includes(`style={${armed} ? { color: "#F87171" } : undefined}`), "the armed button is not the colour Remove and Leave turn");
    assert.ok(CODE.includes(`${armed} ? t("common.confirm") : `), "the armed button does not read Confirm");
    assert.ok(CODE.includes(`<button onClick={() => ${set}(null)}`), "there is no way back out of the armed state");
  });

  test(`${what} is not left armed once it has run, whether it worked or not`, () => {
    const fin = body(CODE, fn);
    assert.ok(fin.slice(fin.lastIndexOf("} finally {")).includes(`${set}(null);`));
  });
}

test("making the first invite link is still one press", () => {
  // Nothing is lost by it: there is no link yet for it to replace.
  assert.equal(count("onClick={generateInviteLink}"), 1);
  const at = CODE.indexOf("onClick={generateInviteLink}");
  assert.match(CODE.slice(at, at + 400), /t\("pack\.generateInviteLink"\)/);
  assert.doesNotMatch(CODE.slice(at, at + 400), /pack\.newLink/);
});

test("a question armed on a panel that leaves the screen is not waiting when it comes back", () => {
  // The invite panel's one toggle.
  const toggle = handlerOf("setShowInvite((v) => !v)");
  assert.match(toggle, /setConfirmNewLink\(null\);/);
  assert.match(toggle, /setConfirmRevoke\(null\);/);
  // Editing hides the share banner and the invite panel both.
  const tail = CODE.slice(0, CODE.indexOf("setEditMode(true);")).slice(-260);
  for (const set of ["setConfirmStopShare", "setConfirmNewLink", "setConfirmRevoke"]) {
    assert.ok(tail.includes(`${set}(null);`), `${set} is not put back when the editor opens`);
  }
  // And the two invite questions are one question: arming one puts the other back.
  assert.match(handlerOf("void generateInviteLink()"), /setConfirmRevoke\(null\);/);
  assert.match(handlerOf("void revokeInviteLink()"), /setConfirmNewLink\(null\);/);
});
