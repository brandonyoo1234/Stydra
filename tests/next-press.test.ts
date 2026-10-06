/**
 * A press meant for an answer does not land on Next.
 *
 * The quiz's Next appears on the render that marks the answer, pinned above
 * the tab bar on a phone, and on a short screen it lands over the lowest
 * option. The second tap of a double tap on that option was then a press on
 * Next, and the question was gone before the student saw what was right.
 *
 * The rule is run here; the page's use of it is pinned from its source.
 *
 * Both ends of the rule are timed by the tap itself (`event.timeStamp`). They
 * were timed by the handlers, and on a page held up for 600 ms after the
 * answer a second tap made 144 ms after the first was handled about 680 ms
 * after it, read as a deliberate press, and skipped the question (measured in
 * headless Chrome at 375x667 before this was changed).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { NEXT_PRESS_GUARD_MS, heldKey, nextPressTaken, pressClock, pressStamp, pressTime } from "../lib/next-press";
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

test("the window ends at 400 ms exactly: 399 is still the double tap, 400 is a press", () => {
  // Written out as numbers, not as the constant: a window quietly shortened to
  // the bare 300 ms of a double tap moves with the constant and passes any
  // test that reads it.
  assert.equal(NEXT_PRESS_GUARD_MS, 400);
  assert.equal(nextPressTaken(5_000, 5_399), false, "a press 399 ms after Next appeared skipped the question");
  assert.equal(nextPressTaken(5_000, 5_399.9), false);
  assert.equal(nextPressTaken(5_000, 5_400), true, "a press 400 ms after Next appeared did nothing");
  assert.equal(nextPressTaken(0, 399), false);
  assert.equal(nextPressTaken(0, 400), true);
});

test("a press is timed by when the finger came down, not by when the page heard of it", () => {
  // The handler runs at 9 000; the event says the tap was made at 8 150.
  assert.equal(pressTime({ timeStamp: 8_150 }, 9_000), 8_150);
  assert.equal(pressTime({ timeStamp: 8_999.5 }, 9_000), 8_999.5);
  assert.equal(pressTime({ timeStamp: 9_000 }, 9_000), 9_000);
});

test("an event with no usable time falls back to the handler's clock", () => {
  const now = 9_000;
  assert.equal(pressTime({ timeStamp: 0 }, now), now, "an event built by hand carries 0");
  assert.equal(pressTime({}, now), now);
  assert.equal(pressTime(null, now), now);
  assert.equal(pressTime(undefined, now), now);
  assert.equal(pressTime({ timeStamp: Number.NaN }, now), now);
  assert.equal(pressTime({ timeStamp: -5 }, now), now);
  // An engine that still stamps events with the wall clock: far later than now.
  assert.equal(pressTime({ timeStamp: 1_790_000_000_000 }, now), now);
  // And with nothing handed in, the clock itself.
  const before = pressClock();
  const read = pressTime({ timeStamp: 0 });
  assert.ok(read >= before && read <= pressClock());
});

test("a double tap handled late is still a double tap", () => {
  // What a slow phone does: the answering tap comes down at 1 000 and the
  // second at 1 150, and the page, busy drawing the marked options, runs the
  // second one's handler at 1 830. Timed by the handlers the wait was 680 ms
  // and the question was skipped; timed by the taps it is 150.
  let now = 0;
  const stamp = pressStamp(() => now);
  now = 1_010;
  stamp.note({ timeStamp: 1_000 });
  const shownAt = stamp.take();
  now = 1_830;
  stamp.note({ timeStamp: 1_150 });
  const pressed = stamp.take();
  assert.equal(shownAt, 1_000);
  assert.equal(pressed - shownAt, 150);
  assert.equal(nextPressTaken(shownAt, pressed), false, "a second tap 150 ms after the first, handled 680 ms late, skipped the question");
  // And a deliberate press, handled just as late, is still taken.
  now = 2_100;
  stamp.note({ timeStamp: 1_400 });
  assert.equal(nextPressTaken(shownAt, stamp.take()), true);
});

test("a noted press is used once, and never stands in for a later one", () => {
  let now = 50;
  const stamp = pressStamp(() => now);
  stamp.note({ timeStamp: 40 });
  assert.equal(stamp.take(), 40);
  now = 900;
  assert.equal(stamp.take(), 900, "a press that is over was read again");
  // The newest note wins: every click on the question is noted, pressed or not.
  stamp.note({ timeStamp: 100 });
  stamp.note({ timeStamp: 200 });
  assert.equal(stamp.take(), 200);
  // An event with no time of its own is timed by the clock, as it always was.
  stamp.note({ timeStamp: 0 });
  assert.equal(stamp.take(), 900);
  // With no clock handed in it is the page's.
  const before = pressClock();
  const read = pressStamp().take();
  assert.ok(read >= before && read <= pressClock());
});

const PAGE = withoutComments(src("app/quiz/[id]/page.tsx"));
const RULE = withoutComments(src("lib/next-press.ts"));

test("the page stamps the press that answers and asks the rule before Next does anything", () => {
  // Stamped by the press itself, after the guard that turns a second one away:
  // a refused second tap on an option must not restart the window.
  assert.match(PAGE, /async function runHandleAnswer\(optionIndex: number\) \{\s*if \(selected !== null\) return;\s*nextShownAt\.current = press\.current\.take\(\);/);
  assert.match(PAGE, /const nextShownAt = useRef<number \| null>\(null\);/);
  const stamps = PAGE.match(/nextShownAt\.current = /g) ?? [];
  assert.equal(stamps.length, 2, "the stamp is written somewhere new; a resumed run must still read as null");

  // The rule is the first statement of the handler, on the same clock.
  assert.match(PAGE, /function handleNext\(\) \{\s*if \(!nextPressTaken\(nextShownAt\.current, press\.current\.take\(\)\)\) return;\s*nextShownAt\.current = null;/);
});

test("both ends of the rule read the time on the tap, not a clock of their own", () => {
  // The page never reads the clock itself: a handler that did would time the
  // press by when the main thread reached it.
  assert.doesNotMatch(PAGE, /pressClock|performance\.now\(\)|Date\.now\(\)\s*-\s*nextShownAt/);
  assert.match(PAGE, /const press = useRef\(pressStamp\(\)\);/);
  // Every click on the question is noted on its way down, before any button's
  // own handler runs, and Next's row is inside that element.
  assert.match(PAGE, /function notePress\(event: React\.MouseEvent\) \{\s*press\.current\.note\(event\);\s*\}/);
  const question = PAGE.indexOf("{asking && (");
  assert.match(PAGE.slice(question), /^\{asking && \(\s*<div onClickCapture=\{notePress\}>/);
  const results = PAGE.indexOf("{finished && (");
  for (const inside of ["onClick={() => handleAnswer(i)}", "<button ref={nextRef} onClick={handleNext}"]) {
    const at = PAGE.indexOf(inside);
    assert.ok(at > question && at < results, `${inside} is outside the element that notes the press`);
  }
  // And the note is the event's own time.
  assert.match(RULE, /const at = event\?\.timeStamp;/);
  assert.match(RULE, /note\(event\) \{\s*at = pressTime\(event, clock\(\)\);\s*\}/);
});

test("Next is still a live button, and a held Enter is not a press on it", () => {
  const at = PAGE.indexOf("<button ref={nextRef} onClick={handleNext}");
  assert.ok(at >= 0, "the Next button moved");
  const tagSrc = PAGE.slice(at, PAGE.indexOf(">", at) + 1);
  assert.doesNotMatch(tagSrc, /disabled/, "the guard came back as a disabled button, which focus cannot be sent to");
  assert.match(tagSrc, /onKeyDown=\{holdNext\}/);
  assert.match(PAGE, /function holdNext\(event: React\.KeyboardEvent\) \{\s*if \(heldKey\(event\)\) event\.preventDefault\(\);\s*\}/);
});
