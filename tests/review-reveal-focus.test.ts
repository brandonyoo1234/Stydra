import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { focusIsLost } from "../lib/review-session";
import { isShortcutBlocked, pressesAButton, ratingKey } from "../lib/keyboard";
import { withoutComments } from "./strip-comments";

// Show answer pressed from the keyboard, in Daily Review and weak spots.
//
// The button is drawn only while the card is face down, so pressing it removes
// it. Focus was then on <body>: no live region changed, nothing was read, and
// the answer was only the name of a card button the student was not on. The
// session now gives the card focus when the answer turns up and nothing else
// holds it. The card's name is the answer face and it reports expanded, so the
// answer is read once and the ratings are the next tab stops.
//
// The effect is read out of the component and run here against a stand-in
// document, with the real `focusIsLost`, so the test is of what it does and
// not only of how it is spelled.

const SOURCE = withoutComments(readFileSync(join(process.cwd(), "components/ReviewSession.tsx"), "utf8"));

// The one effect that depends on `flipped` alone and touches the card.
const EFFECT = /useEffect\(\(\) => \{((?:(?!useEffect\()[\s\S])*?firstCard(?:(?!useEffect\()[\s\S])*?)\}, \[flipped\]\);/;

type Active = { isConnected: boolean; matches(selector: string): boolean } | null;

function el(over: Partial<{ isConnected: boolean; disabled: boolean }> = {}) {
  return {
    isConnected: over.isConnected ?? true,
    matches: (selector: string) => selector === ":disabled" && (over.disabled ?? false),
  };
}

/** Runs the component's effect once and returns what the card was asked to do. */
function reveal(flipped: boolean, active: (body: Active) => Active, card: "mounted" | "gone" = "mounted") {
  const found = SOURCE.match(EFFECT);
  assert.ok(found, "ReviewSession has an effect on [flipped] that reaches the card");
  const calls: unknown[][] = [];
  const body = el();
  const doc = { body, activeElement: active(body) };
  const firstCard = { current: card === "mounted" ? { focus: (...args: unknown[]) => { calls.push(args); } } : null };
  const run = new Function("flipped", "focusIsLost", "document", "firstCard", found[1]);
  run(flipped, focusIsLost, doc, firstCard);
  return calls;
}

test("Show answer pressed from the keyboard: the card takes the focus the removed button left on the body", () => {
  assert.deepEqual(reveal(true, (body) => body), [[{ preventScroll: true }]]);
});

test("the same when the browser still names the removed button, or nothing at all", () => {
  assert.deepEqual(reveal(true, () => el({ isConnected: false })), [[{ preventScroll: true }]]);
  assert.deepEqual(reveal(true, () => null), [[{ preventScroll: true }]]);
});

test("the card is focused without scrolling the page", () => {
  const [args] = reveal(true, (body) => body);
  assert.deepEqual(args, [{ preventScroll: true }]);
});

test("a student who is somewhere real keeps their place when the answer turns up", () => {
  // The card itself after a press on it, the tutor's field, Exit.
  assert.deepEqual(reveal(true, () => el()), []);
});

test("turning the card face down again moves nothing", () => {
  assert.deepEqual(reveal(false, (body) => body), []);
  assert.deepEqual(reveal(false, () => el({ isConnected: false })), []);
});

test("no card on the page is not an error", () => {
  assert.deepEqual(reveal(true, (body) => body, "gone"), []);
});

test("the effect is spelled as the brief asked: on flipped, under focusIsLost, firstCard, preventScroll", () => {
  assert.match(
    SOURCE,
    /useEffect\(\(\) => \{\s*if \(!flipped\) return;\s*if \(focusIsLost\(document\.activeElement, document\.body\)\) firstCard\.current\?\.focus\(\{ preventScroll: true \}\);\s*\}, \[flipped\]\);/,
  );
});

test("the card it focuses is the one that carries the answer: the ref, the expanded state, and Show answer drawn only face down", () => {
  // One button holds the ref and reports the flip.
  assert.match(SOURCE, /<button key=\{step\} ref=\{firstCard\} type="button" onClick=\{\(\) => setSession\(flipCard\)\} aria-expanded=\{flipped\}/);
  // The answer face is hidden from the name until the card is turned.
  assert.match(SOURCE, /<div aria-hidden=\{!flipped\}[^>]*>[\s\S]{0,400}?t\("review\.answer"\)/);
  // The reason focus is lost at all: the pressed button is in the face-down branch.
  assert.match(SOURCE, /\{flipped \? \([\s\S]*?\) : \(\s*<button onClick=\{\(\) => setSession\(flipCard\)\}[^>]*>\s*\{t\("review\.showAnswer"\)\}\s*<\/button>\s*\)\}/);
});

// A key held down. The answer turned up on the first keydown and the card,
// which had just been given the focus, was then pressed by every repeat the
// keyboard sent: after a second of Enter the card lay on whichever face the
// last repeat left it. On main, at 1280x720, Enter held from Show answer
// through 33 repeats ended with aria-expanded "false" and no ratings drawn,
// and through 32 with "true". The window's handler and the card's own are
// read out of the component and run here with the real lib/keyboard.

const ON_KEY = /function onKey\(e: KeyboardEvent\) \{([\s\S]*?)\n    \}\n    window\.addEventListener\("keydown", onKey\);/;

type Key = { code: string; key: string; repeat: boolean; target: unknown; ctrlKey: boolean; metaKey: boolean; altKey: boolean; isComposing: boolean; prevented: number; preventDefault(): void };
function key(code: string, k: string, repeat: boolean): Key {
  return {
    code, key: k, repeat, target: null, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, prevented: 0,
    preventDefault() { this.prevented++; },
  };
}

/** Runs the window's handler once and returns what it did. */
function press(e: Key, flipped: boolean) {
  const found = SOURCE.match(ON_KEY);
  assert.ok(found, "ReviewSession binds one onKey to the window's keydown");
  const flips: unknown[] = [];
  const rated: unknown[] = [];
  const flipCard = Symbol("flipCard");
  const run = new Function("e", "isShortcutBlocked", "ratingKey", "setSession", "flipCard", "flipped", "rate", found[1]);
  run(e, isShortcutBlocked, ratingKey, (f: unknown) => { flips.push(f); }, flipCard, flipped, (r: unknown) => { rated.push(r); });
  return { flips: flips.length, turned: flips.every((f) => f === flipCard), rated, prevented: e.prevented };
}

test("Space pressed on the page turns the card, once, and the page does not scroll", () => {
  const down = press(key("Space", " ", false), false);
  assert.equal(down.flips, 1);
  assert.equal(down.turned, true);
  assert.equal(down.prevented, 1);
});

test("Space held down does not turn it back: a repeat flips nothing, and still is not the page's to scroll", () => {
  for (const flipped of [false, true]) {
    const held = press(key("Space", " ", true), flipped);
    assert.equal(held.flips, 0);
    assert.equal(held.prevented, 1);
  }
});

test("a rating key held down rates one card, not the run of them", () => {
  assert.equal(press(key("Digit1", "1", false), true).rated.length, 1);
  assert.equal(press(key("Digit1", "1", true), true).rated.length, 0);
  assert.equal(press(key("Digit3", "3", true), true).rated.length, 0);
  // And, as before, nothing is rated face down.
  assert.equal(press(key("Digit1", "1", false), false).rated.length, 0);
});

const CARD_KEYDOWN = /<button key=\{step\} ref=\{firstCard\} type="button" onClick=\{\(\) => setSession\(flipCard\)\} aria-expanded=\{flipped\} onKeyDown=\{\(e\) => \{([^\n]*?)\}\} className=/;

/** Runs the card button's own keydown handler once. */
function onCard(k: string, repeat: boolean): number {
  const found = SOURCE.match(CARD_KEYDOWN);
  assert.ok(found, "the card button has its own onKeyDown, after aria-expanded");
  const e = key(k === "Enter" ? "Enter" : "Space", k, repeat);
  new Function("e", "pressesAButton", found[1])(e, pressesAButton);
  return e.prevented;
}

test("the card is not pressed by a held key: a repeated Enter or Space on it is prevented", () => {
  // Enter clicks a button on every keydown, repeats included, and the window's
  // handler leaves a focused button's Enter and Space to the button.
  assert.equal(onCard("Enter", true), 1);
  assert.equal(onCard(" ", true), 1);
  assert.equal(onCard("Spacebar", true), 1);
});

test("a press on the card is still a press: the first keydown is the browser's, and so is every other key", () => {
  assert.equal(onCard("Enter", false), 0);
  assert.equal(onCard(" ", false), 0);
  // Tab held to leave the card, an arrow held to scroll.
  assert.equal(onCard("Tab", true), 0);
  assert.equal(onCard("ArrowDown", true), 0);
});

test("the next card's focus after a rating is still its own effect, on step", () => {
  assert.match(SOURCE, /if \(focusIsLost\(document\.activeElement, document\.body\)\) firstCard\.current\?\.focus\(\{ preventScroll: true \}\);\s*\}, \[step\]\);/);
});
