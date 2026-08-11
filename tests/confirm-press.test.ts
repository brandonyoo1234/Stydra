/**
 * The armed press nobody could disarm.
 *
 * Two destructive controls on the pack screen ask twice in the same place — the
 * Remove button beside each classmate's name, and Leave on a pack somebody
 * shared with you. The first press turned the button red; the second did the
 * thing; and nothing anywhere put it back. An owner who pressed Remove next to
 * the wrong name had no Cancel, and that row stayed one press from removing
 * that person for as long as the screen was open, including while the panel was
 * collapsed and the row was nowhere to be seen.
 *
 * The second press also lands on the same pixels as the first, so two quick
 * taps — what a phone that hasn't visibly reacted yet gets — is a removal. The
 * delete-a-pack flow, the most destructive control in the app, is deliberately
 * not built that way: its confirmation is a separate button beside a Cancel.
 *
 * The decision is a pure function of (what's armed, what was pressed, when), so
 * it is tested directly; the screen is checked by reading it, as everything
 * else in this repo's UI is.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIRM_SETTLE_MS, isArmed, pressConfirm, type Armed } from "../lib/confirm-press";

const PAGE = readFileSync(join(import.meta.dirname, "../app/pack/[id]/page.tsx"), "utf8");

const T0 = 1_000_000;

test("the first press arms and removes nobody", () => {
  const press = pressConfirm(null, "mira", T0);
  assert.equal(press.act, false, "one press takes a classmate out of the pack");
  assert.deepEqual(press.armed, { target: "mira", at: T0 });
});

test("the second press is the one that acts", () => {
  const armed = pressConfirm(null, "mira", T0).armed;
  assert.equal(pressConfirm(armed, "mira", T0 + CONFIRM_SETTLE_MS).act, true);
});

test("a double tap is one press, not two", () => {
  // The whole reason the window exists: the confirmation is drawn where the
  // first press landed, and an impatient tap on a phone that hasn't repainted
  // arrives as a second click a few dozen milliseconds later.
  const armed = pressConfirm(null, "mira", T0).armed;
  const quick = pressConfirm(armed, "mira", T0 + 60);
  assert.equal(quick.act, false, "a double tap removes a classmate");
  assert.deepEqual(quick.armed, armed, "the swallowed press also disarmed it");
});

test("the window is short enough to be meant and long enough to be a tap", () => {
  // Bounds rather than the number: below a browser's double-tap interval, and
  // nowhere near long enough for a deliberate second press to be ignored.
  assert.ok(CONFIRM_SETTLE_MS >= 200, "a double tap gets through");
  assert.ok(CONFIRM_SETTLE_MS <= 500, "somebody who means it presses again and nothing happens");
});

test("pressing another name moves the confirmation rather than removing anyone", () => {
  // In a list of names this is the sharp one: the press that changes your mind
  // about who you meant must not be the press that acts on who you didn't.
  const armed = pressConfirm(null, "mira", T0).armed;
  const other = pressConfirm(armed, "sam", T0 + 5_000);
  assert.equal(other.act, false, "picking a different classmate removed the first one");
  assert.deepEqual(other.armed, { target: "sam", at: T0 + 5_000 });
});

test("a confirmed press stays armed until the caller clears it", () => {
  // A removal that failed leaves the name on the list, and that row's button
  // has to still say Confirm: pressing it again is the retry.
  const armed = pressConfirm(null, "mira", T0).armed;
  const acted = pressConfirm(armed, "mira", T0 + 5_000);
  assert.equal(acted.act, true);
  assert.deepEqual(acted.armed, armed);
});

test("a re-armed target settles again from the new press", () => {
  // Cancel-then-press is a fresh arming, not a resumption of the old one — so
  // the double-tap window applies to it too.
  const first = pressConfirm(null, "mira", T0).armed;
  const rearmed = pressConfirm(null, "mira", T0 + 60_000).armed;
  assert.notDeepEqual(first, rearmed);
  assert.equal(pressConfirm(rearmed, "mira", T0 + 60_060).act, false);
});

test("a clock that jumped backwards does not act, and Cancel is the way out", () => {
  // Safe direction: an unconfirmable button removes nobody. It is not a dead
  // end either, because Cancel clears the state and the next press arms it
  // against the clock the screen is now running on.
  const armed: Armed<string> = { target: "mira", at: T0 + 60_000 };
  assert.equal(pressConfirm(armed, "mira", T0).act, false);
  const rearmed = pressConfirm(null, "mira", T0).armed;
  assert.equal(pressConfirm(rearmed, "mira", T0 + CONFIRM_SETTLE_MS).act, true);
});

test("nothing is armed when nothing is armed", () => {
  assert.equal(isArmed(null, "mira"), false);
  assert.equal(isArmed({ target: "sam", at: T0 }, "mira"), false);
  assert.equal(isArmed({ target: "mira", at: T0 }, "mira"), true);
});

// ── the screen ────────────────────────────────────────────────────────

test("the remove button decides through the shared rule", () => {
  const at = PAGE.indexOf("void removeMember(m.userId)");
  assert.ok(at > 0, "nothing on the screen removes a member");
  const around = PAGE.slice(Math.max(0, at - 400), at + 200);
  assert.match(
    around, /const press = pressConfirm\(confirmRemove, m\.userId\);/,
    "the row is back to a bare flag, which has no double-tap window and no way back",
  );
  assert.match(around, /if \(press\.act\) void removeMember\(m\.userId\);/, "the press acts unconditionally");
});

test("an armed Remove can be put back", () => {
  const at = PAGE.indexOf("void removeMember(m.userId)");
  const row = PAGE.slice(at, at + 1400);
  assert.match(
    row, /isArmed\(confirmRemove, m\.userId\) && removingId === null && \(/,
    "there is no Cancel beside an armed Remove — the only way out was reloading the page",
  );
  const cancel = row.indexOf("setConfirmRemove(null)");
  assert.ok(cancel > 0, "the Cancel button doesn't clear what's armed");
  assert.match(
    row.slice(cancel, cancel + 320), /t\("common\.cancel"\)/,
    "the button that disarms doesn't say cancel",
  );
});

test("an armed Leave can be put back too", () => {
  const at = PAGE.indexOf("void leavePack()");
  assert.ok(at > 0, "nothing on the screen leaves a pack");
  const around = PAGE.slice(Math.max(0, at - 400), at + 1600);
  assert.match(
    around, /const press = pressConfirm\(confirmLeave, "leave"\);/,
    "leaving is back to a bare flag",
  );
  assert.match(around, /if \(press\.act\) void leavePack\(\);/, "the press leaves unconditionally");
  assert.match(
    around, /isArmed\(confirmLeave, "leave"\) && !leaving && \([\s\S]{0,400}?setConfirmLeave\(null\)/,
    "an armed Leave has no Cancel, and getting back in needs a new invite from the owner",
  );
});

test("collapsing the invite panel disarms the row it was hiding", () => {
  const at = PAGE.indexOf("setShowInvite((v) => !v)");
  assert.ok(at > 0, "the invite panel no longer toggles");
  assert.match(
    PAGE.slice(Math.max(0, at - 400), at), /setConfirmRemove\(null\);/,
    "an armed Remove survives the panel closing, and waits red for the next time it opens",
  );
});

test("a removal that went through leaves nothing armed", () => {
  const at = PAGE.indexOf("async function removeMember(");
  const fn = PAGE.slice(at, at + 900);
  const removed = fn.indexOf("setMembers((prev)");
  const cleared = fn.indexOf("setConfirmRemove(null)");
  assert.ok(removed > 0 && cleared > removed, "the row's Confirm outlives the row");
});
