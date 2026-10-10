import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { focusIsLost } from "../lib/review-session";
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

test("the next card's focus after a rating is still its own effect, on step", () => {
  assert.match(SOURCE, /if \(focusIsLost\(document\.activeElement, document\.body\)\) firstCard\.current\?\.focus\(\{ preventScroll: true \}\);\s*\}, \[step\]\);/);
});
