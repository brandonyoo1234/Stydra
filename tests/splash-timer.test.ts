/**
 * The rule: the in-app splash shows the logo for at least 750 ms from the
 * moment the student asked for the page, and not for 750 ms after React has
 * finished hydrating it.
 *
 * The splash is in the server's HTML, so it has been on screen for the whole
 * download and hydrate before the wrapper's mount effect runs. That effect used
 * to start a fresh 750 ms there. Every signed-in hard load — the home-screen
 * icon, a reminder link, a reload — waited out its own load and then the full
 * splash again, with the page drawn underneath at opacity 0.
 *
 * There is no DOM in this suite, so the rule is held in two places: the
 * arithmetic, on the helper, and the wiring, by reading the wrapper.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { SPLASH_FADE_MS, SPLASH_MIN_MS, sinceNavigation, splashTimers } from "../lib/splash-timer";

const WRAPPER = withoutComments(src("app/loading-wrapper.tsx"));

test("a load that hydrates at once still shows the logo for the full 750 ms", () => {
  assert.deepEqual(splashTimers(0), { exitIn: 750, doneIn: 1200 });
});

test("time already spent loading comes off the wait, not on top of it", () => {
  assert.deepEqual(splashTimers(500), { exitIn: 250, doneIn: 700 });
  assert.deepEqual(splashTimers(749), { exitIn: 1, doneIn: 451 });
});

test("a load that took longer than the splash starts the fade at once", () => {
  assert.deepEqual(splashTimers(750), { exitIn: 0, doneIn: 450 });
  assert.deepEqual(splashTimers(3000), { exitIn: 0, doneIn: 450 });
  assert.deepEqual(splashTimers(Number.MAX_SAFE_INTEGER), { exitIn: 0, doneIn: 450 });
});

test("the logo is never taken down before 750 ms from navigation", () => {
  for (let now = 0; now <= 2000; now += 7) {
    const { exitIn } = splashTimers(now);
    assert.ok(exitIn >= 0, `a negative wait at ${now} ms`);
    assert.ok(now + exitIn >= SPLASH_MIN_MS, `the fade would start ${now + exitIn} ms after navigation`);
    // …and not a millisecond later than it has to be.
    assert.equal(now + exitIn, Math.max(now, SPLASH_MIN_MS));
  }
});

test("the crossfade always runs in full, however late the page hydrated", () => {
  for (const now of [0, 1, 400, 749, 750, 751, 1200, 9000]) {
    const { exitIn, doneIn } = splashTimers(now);
    assert.equal(doneIn - exitIn, SPLASH_FADE_MS);
  }
  assert.equal(SPLASH_FADE_MS, 450);
  assert.equal(SPLASH_MIN_MS, 750);
});

test("a clock that says nothing useful gets the old, full wait", () => {
  for (const bad of [Number.NaN, -1, -5000, Number.NEGATIVE_INFINITY]) {
    assert.deepEqual(splashTimers(bad), { exitIn: 750, doneIn: 1200 }, `for ${bad}`);
  }
});

test("the time since navigation is the browser's own clock, and 0 without one", () => {
  const real = Object.getOwnPropertyDescriptor(globalThis, "performance");
  try {
    Object.defineProperty(globalThis, "performance", { configurable: true, value: { now: () => 1234.5 } });
    assert.equal(sinceNavigation(), 1234.5);
    Object.defineProperty(globalThis, "performance", { configurable: true, value: {} });
    assert.equal(sinceNavigation(), 0);
    Object.defineProperty(globalThis, "performance", { configurable: true, value: undefined });
    assert.equal(sinceNavigation(), 0);
  } finally {
    if (real) Object.defineProperty(globalThis, "performance", real);
  }
});

test("the wrapper's splash timers are the helper's, read off the navigation clock", () => {
  assert.match(
    WRAPPER,
    /const\s*\{\s*exitIn\s*,\s*doneIn\s*\}\s*=\s*splashTimers\(\s*sinceNavigation\(\)\s*\)/,
    "app/loading-wrapper.tsx no longer asks splashTimers(sinceNavigation()) how long to wait",
  );
  const exit = /setTimeout\(\s*\(\)\s*=>\s*setSplash\("exit"\)\s*,\s*([^)]+)\)/.exec(WRAPPER);
  const done = /setTimeout\(\s*\(\)\s*=>\s*setSplash\("done"\)\s*,\s*([^)]+)\)/.exec(WRAPPER);
  assert.notEqual(exit, null, 'no timer moves the splash to "exit"');
  assert.notEqual(done, null, 'no timer moves the splash to "done"');
  assert.equal(exit![1].trim(), "exitIn", "the fade starts on a wait that is not the helper's");
  assert.equal(done![1].trim(), "doneIn", "the splash unmounts on a wait that is not the helper's");
});

test("nothing else in the wrapper moves the splash on a clock of its own", () => {
  // Every setSplash call is one of the two timers above. A third, with its own
  // number, would be the hydration clock coming back.
  const calls = [...WRAPPER.matchAll(/setSplash\(\s*"(\w+)"\s*\)/g)].map((m) => m[1]);
  assert.deepEqual(calls.sort(), ["done", "exit"]);
});

test("a page with no splash still starts no timer", () => {
  assert.match(WRAPPER, /const exitTimer = skipSplash \? undefined : setTimeout\(/);
  assert.match(WRAPPER, /const doneTimer = skipSplash \? undefined : setTimeout\(/);
});
