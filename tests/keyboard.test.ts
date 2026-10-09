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
import { isShortcutBlocked, quizAdvanceKey, quizOptionKey, QUIZ_KEY_OPTIONS } from "../lib/keyboard";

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

// ── The quiz's keys ────────────────────────────────────────────────────────
// A quiz draws A to D on its options and, until these, could only be answered
// with a pointer or a Tab to each one.

test("1 to 4 pick the first four options of a quiz, by the key's place", () => {
  for (let n = 1; n <= 4; n++) {
    assert.equal(quizOptionKey({ key: String(n), code: `Digit${n}` }, 4), n - 1);
    assert.equal(quizOptionKey({ key: String(n), code: `Numpad${n}` }, 4), n - 1);
    // No `code` at all (an on-screen keyboard): the character is enough.
    assert.equal(quizOptionKey({ key: String(n) }, 4), n - 1);
  }
  // AZERTY: the top row types "&", "é", the quote marks; the place is still 1 to 4.
  assert.equal(quizOptionKey({ key: "&", code: "Digit1" }, 4), 0);
  assert.equal(quizOptionKey({ key: "é", code: "Digit2" }, 4), 1);
  assert.equal(quizOptionKey({ key: "'", code: "Digit4" }, 4), 3);
});

test("A to D pick the option with that letter on it, by the letter typed", () => {
  for (const [i, letter] of ["a", "b", "c", "d"].entries()) {
    assert.equal(quizOptionKey({ key: letter, code: `Key${letter.toUpperCase()}` }, 4), i);
    assert.equal(quizOptionKey({ key: letter.toUpperCase(), code: `Key${letter.toUpperCase()}` }, 4), i, "Caps Lock");
    assert.equal(quizOptionKey({ key: letter }, 4), i);
  }
  // AZERTY: "a" is typed from the key QWERTY calls Q, and "q" from the one it calls A.
  assert.equal(quizOptionKey({ key: "a", code: "KeyQ" }, 4), 0);
  assert.equal(quizOptionKey({ key: "q", code: "KeyA" }, 4), null);
  // A layout with no Latin letters: the key in A's place is A.
  assert.equal(quizOptionKey({ key: "ㅁ", code: "KeyA" }, 4), 0);
  assert.equal(quizOptionKey({ key: "ㅊ", code: "KeyC" }, 4), 2);
  assert.equal(quizOptionKey({ key: "ㄷ", code: "KeyE" }, 4), null);
});

test("a key past the options picks nothing", () => {
  for (const [key, code] of [["5", "Digit5"], ["0", "Digit0"], ["9", "Numpad9"], ["e", "KeyE"], ["z", "KeyZ"], ["Enter", "Enter"], [" ", "Space"], ["ArrowRight", "ArrowRight"], ["Tab", "Tab"], ["F1", "F1"], ["", ""]]) {
    assert.equal(quizOptionKey({ key, code }, 4), null, `${key} (${code})`);
  }
  // A question with fewer options has fewer keys.
  assert.equal(quizOptionKey({ key: "4", code: "Digit4" }, 3), null);
  assert.equal(quizOptionKey({ key: "d", code: "KeyD" }, 3), null);
  assert.equal(quizOptionKey({ key: "3", code: "Digit3" }, 3), 2);
  assert.equal(quizOptionKey({ key: "1", code: "Digit1" }, 0), null);
  // And one with more has no fifth: the options are lettered A to D.
  assert.equal(QUIZ_KEY_OPTIONS, 4);
  assert.equal(quizOptionKey({ key: "5", code: "Digit5" }, 6), null);
  assert.equal(quizOptionKey({ key: "e", code: "KeyE" }, 6), null);
});

test("Cmd+1 is a browser tab and Ctrl+C a copy, and neither is an answer", () => {
  for (const mod of ["metaKey", "ctrlKey", "altKey"] as const) {
    assert.equal(quizOptionKey({ key: "1", code: "Digit1", [mod]: true }, 4), null, mod);
    assert.equal(quizOptionKey({ key: "c", code: "KeyC", [mod]: true }, 4), null, mod);
  }
  // Shift is not one of them: it is how a capital is typed.
  assert.equal(quizOptionKey({ key: "B", code: "KeyB" }, 4), 1);
});

test("Enter, Space and the right arrow move a quiz on, and nothing else does", () => {
  for (const key of ["Enter", " ", "ArrowRight"]) assert.equal(quizAdvanceKey(key), true, key);
  for (const key of ["ArrowLeft", "ArrowDown", "Tab", "Escape", "1", "a", "n", "Backspace", ""]) assert.equal(quizAdvanceKey(key), false, key);
});
