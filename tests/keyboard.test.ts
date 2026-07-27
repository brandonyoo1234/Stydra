/**
 * Who owns a keystroke: the focused control, or the page-level shortcut.
 *
 * The study screens listen on `window`, and the AI tutor's chat box is mounted
 * over them on every route. Before this guard, a Pro student who opened the
 * tutor mid-session couldn't type a space into it — the handler swallowed the
 * key and flipped the card behind — and the digits in a typed question rated
 * that card, writing junk into the spaced-repetition schedule.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { isShortcutBlocked } from "../lib/keyboard";

/** A keyboard event aimed at an element. The real types are DOM interfaces. */
function press(
  key: string,
  target: Partial<HTMLElement> | null = null,
  extra: Partial<KeyboardEvent> = {}
): KeyboardEvent {
  return { key, target, isComposing: false, metaKey: false, ctrlKey: false, altKey: false, ...extra } as KeyboardEvent;
}

const el = (tagName: string, rest: Partial<HTMLElement> = {}) =>
  ({ tagName, isContentEditable: false, getAttribute: () => null, ...rest }) as unknown as Partial<HTMLElement>;

test("a keystroke in a text box belongs to the text box", () => {
  // The bug: this is the tutor's chat input, open over the study overlay.
  assert.equal(isShortcutBlocked(press(" ", el("INPUT"))), true);
  assert.equal(isShortcutBlocked(press("1", el("INPUT"))), true);
  assert.equal(isShortcutBlocked(press(" ", el("TEXTAREA"))), true);
  assert.equal(isShortcutBlocked(press("ArrowRight", el("TEXTAREA"))), true);
  assert.equal(isShortcutBlocked(press(" ", el("SELECT"))), true);
});

test("a rich-text editor counts as a text box whatever its tag", () => {
  assert.equal(isShortcutBlocked(press(" ", el("DIV", { isContentEditable: true }))), true);
});

test("shortcuts still fire from the page itself", () => {
  assert.equal(isShortcutBlocked(press(" ", el("BODY"))), false);
  assert.equal(isShortcutBlocked(press("1", el("DIV"))), false);
  assert.equal(isShortcutBlocked(press("ArrowLeft", el("SECTION"))), false);
});

test("a keystroke with no element behind it still fires the shortcut", () => {
  // Programmatic events and some synthetic ones arrive with a null target.
  assert.equal(isShortcutBlocked(press(" ", null)), false);
});

test("Space on a focused button presses the button", () => {
  // A keyboard user tabbed to "Easy" means Easy, not "flip the card".
  assert.equal(isShortcutBlocked(press(" ", el("BUTTON"))), true);
  assert.equal(isShortcutBlocked(press("Enter", el("BUTTON"))), true);
  assert.equal(isShortcutBlocked(press(" ", el("SUMMARY"))), true);
  assert.equal(isShortcutBlocked(press(" ", el("DIV", { getAttribute: () => "button" }))), true);
});

test("a button doesn't swallow the keys it has no use for", () => {
  assert.equal(isShortcutBlocked(press("1", el("BUTTON"))), false);
  assert.equal(isShortcutBlocked(press("ArrowRight", el("BUTTON"))), false);
});

test("a browser or OS shortcut is never also an app shortcut", () => {
  // Cmd+Left is "back". Ctrl+Space is an input-source switch on macOS.
  assert.equal(isShortcutBlocked(press("ArrowLeft", el("BODY"), { metaKey: true })), true);
  assert.equal(isShortcutBlocked(press(" ", el("BODY"), { ctrlKey: true })), true);
  assert.equal(isShortcutBlocked(press("1", el("BODY"), { altKey: true })), true);
});

test("keys pressed while composing belong to the IME", () => {
  // Normal typing in the Japanese, Chinese and Hindi locales.
  assert.equal(isShortcutBlocked(press(" ", el("BODY"), { isComposing: true })), true);
});
