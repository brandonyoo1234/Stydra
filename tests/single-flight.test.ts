/**
 * The guard on every action in this app that spends money.
 *
 * Each of those screens already sets a `loading` flag and disables its button
 * on it, which is why this looked handled for a long time. It isn't: the flag
 * is React state and lands a render after the click, and on /upload the quota
 * check awaits three round-trips before setting it at all. What gets through
 * that gap is a second Anthropic call, a second row against a monthly cap, and
 * on the free plan a second of the three packs a student gets for the month.
 *
 * The interesting cases are all about the flag being wrong in one direction or
 * the other: left set after a throw (the button never works again) or cleared
 * too early (the guard does nothing).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { singleFlight, type Flag } from "../lib/single-flight";

/** A promise plus the handles to settle it, so a call can be held mid-flight. */
function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flag = (): Flag => ({ current: false });

test("a second click while the first is in flight does nothing", () => {
  // The whole point: two calls, one generation.
  let calls = 0;
  const held = deferred();
  const run = singleFlight(flag(), async () => {
    calls++;
    await held.promise;
  });

  void run();
  void run();
  void run();
  assert.equal(calls, 1);
  held.resolve();
});

test("once it finishes, the next click works", async () => {
  // A guard that only ever lets one call through in the lifetime of the page
  // would be a far worse bug than the one it fixes.
  let calls = 0;
  const run = singleFlight(flag(), async () => {
    calls++;
  });

  await run();
  await run();
  assert.equal(calls, 2);
});

test("a failure doesn't wedge the button shut", async () => {
  // The screens catch their own errors, but a stray throw from anywhere in a
  // 130-line handler would otherwise leave "generate" dead until a reload —
  // with the notes still on screen and no way to act on them.
  let calls = 0;
  const run = singleFlight(flag(), async () => {
    calls++;
    throw new Error("the model wouldn't answer");
  });

  await assert.rejects(run(), /wouldn't answer/);
  await assert.rejects(run(), /wouldn't answer/);
  assert.equal(calls, 2);
});

test("the flag is set before the action runs, not after it awaits", async () => {
  // If it were set after the first await, the whole guard would be theatre:
  // the second click happens in exactly that window.
  const seen: boolean[] = [];
  const running = flag();
  const held = deferred();
  const run = singleFlight(running, async () => {
    seen.push(running.current);
    await held.promise;
  });

  const first = run();
  assert.equal(running.current, true, "set synchronously, before the click handler returns");
  assert.deepEqual(seen, [true]);

  held.resolve();
  await first;
  assert.equal(running.current, false, "and cleared once the action is done");
});

test("arguments reach the action untouched", async () => {
  // /podcast passes the pack that was clicked; sending the wrong one would
  // generate a script for something the student didn't ask about.
  const seen: unknown[][] = [];
  const run = singleFlight(flag(), async (...args: unknown[]) => {
    seen.push(args);
  });

  await run({ id: "pack-1" }, 2);
  assert.deepEqual(seen, [[{ id: "pack-1" }, 2]]);
});

test("two separate actions don't block each other", async () => {
  // Each screen holds its own flag. Sharing one would mean saving a pack
  // silently swallowed the click that generates one.
  let a = 0;
  let b = 0;
  const held = deferred();
  const runA = singleFlight(flag(), async () => {
    a++;
    await held.promise;
  });
  const runB = singleFlight(flag(), async () => {
    b++;
  });

  void runA();
  await runB();
  assert.deepEqual([a, b], [1, 1]);
  held.resolve();
});

test("the dropped call resolves rather than throwing", async () => {
  // Callers write `onClick={() => void generate()}`. A rejection from the
  // ignored second click would surface as an unhandled rejection in the
  // console of every student who ever double-tapped.
  const held = deferred();
  const run = singleFlight(flag(), async () => {
    await held.promise;
  });

  void run();
  await assert.doesNotReject(run());
  held.resolve();
});
