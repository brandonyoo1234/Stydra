/**
 * A press meant for an answer does not land on Next.
 *
 * The quiz's Next appears on the render that marks the answer, pinned above
 * the tab bar on a phone, and on a short screen it lands over the lowest
 * option. The second tap of a double tap on that option was then a press on
 * Next, and the question was gone before the student saw what was right.
 *
 * The rule is run here; the page's use of it is pinned from its source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { NEXT_PRESS_GUARD_MS, heldKey, nextPressTaken } from "../lib/next-press";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

test("the second tap of a double tap is refused", () => {
  const shownAt = 5_000;
  for (const after of [0, 1, 16, 80, 100, 120, 200, 300]) {
    assert.equal(nextPressTaken(shownAt, shownAt + after), false, `a press ${after} ms after Next appeared skipped the question`);
  }
});

test("a press the student could have meant is taken", () => {
  const shownAt = 5_000;
  for (const after of [NEXT_PRESS_GUARD_MS, 450, 600, 2_000, 150_000]) {
    assert.equal(nextPressTaken(shownAt, shownAt + after), true, `a press ${after} ms after Next appeared did nothing`);
  }
  assert.equal(nextPressTaken(shownAt, shownAt + NEXT_PRESS_GUARD_MS - 1), false);
});

test("the window is longer than a double tap and shorter than anyone waits for a button", () => {
  assert.ok(NEXT_PRESS_GUARD_MS > 300, "a double tap is two taps inside 300 ms");
  assert.ok(NEXT_PRESS_GUARD_MS < 500, "Next is meant to be pressable at once");
});

test("a quiz picked back up on an answered question takes its first press", () => {
  assert.equal(nextPressTaken(null, 0), true);
  assert.equal(nextPressTaken(null, 12.5), true);
});

test("a clock that cannot be read never leaves Next dead", () => {
  assert.equal(nextPressTaken(5_000, 4_000), true);
  assert.equal(nextPressTaken(5_000, Number.NaN), true);
  assert.equal(nextPressTaken(Number.NaN, 5_000), true);
});

test("a held key is one press", () => {
  for (const key of ["Enter", " ", "Spacebar"]) {
    assert.equal(heldKey({ repeat: true, key }), true, `the repeats of a held ${JSON.stringify(key)} pressed Next`);
    assert.equal(heldKey({ repeat: false, key }), false, `the first ${JSON.stringify(key)} on Next did nothing`);
  }
});

test("a key held to read the answer still scrolls with focus on Next", () => {
  // Focus is on Next from the answer on, so these all pass through its handler.
  for (const key of ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", "Tab", "Escape", "j", "Unidentified", ""]) {
    assert.equal(heldKey({ repeat: true, key }), false, `the repeats of a held ${JSON.stringify(key)} were swallowed`);
    assert.equal(heldKey({ repeat: false, key }), false);
  }
});

const PAGE = withoutComments(src("app/quiz/[id]/page.tsx"));

test("the page stamps the press that answers and asks the rule before Next does anything", () => {
  // Stamped by the press itself, after the guard that turns a second one away:
  // a refused second tap on an option must not restart the window.
  assert.match(PAGE, /async function runHandleAnswer\(optionIndex: number\) \{\s*if \(selected !== null\) return;\s*nextShownAt\.current = pressClock\(\);/);
  assert.match(PAGE, /const nextShownAt = useRef<number \| null>\(null\);/);
  const stamps = PAGE.match(/nextShownAt\.current = /g) ?? [];
  assert.equal(stamps.length, 2, "the stamp is written somewhere new; a resumed run must still read as null");

  // The rule is the first statement of the handler, on the same clock.
  assert.match(PAGE, /function handleNext\(\) \{\s*if \(!nextPressTaken\(nextShownAt\.current, pressClock\(\)\)\) return;\s*nextShownAt\.current = null;/);
});

test("Next is still a live button, and a held Enter is not a press on it", () => {
  const at = PAGE.indexOf("<button ref={nextRef} onClick={handleNext}");
  assert.ok(at >= 0, "the Next button moved");
  const tagSrc = PAGE.slice(at, PAGE.indexOf(">", at) + 1);
  assert.doesNotMatch(tagSrc, /disabled/, "the guard came back as a disabled button, which focus cannot be sent to");
  assert.match(tagSrc, /onKeyDown=\{holdNext\}/);
  assert.match(PAGE, /function holdNext\(event: React\.KeyboardEvent\) \{\s*if \(heldKey\(event\)\) event\.preventDefault\(\);\s*\}/);
});
