/**
 * A click dropped because "one is already running" has to be about the run
 * that is already running.
 *
 * `singleFlight` holds one flag for the whole screen, and its silence is
 * justified by one sentence in its own docblock: "the first one is already
 * running and about to change the screen". That is true of a Generate button —
 * one control, one action, and the screen visibly busy the moment it is
 * pressed. It stops being true the moment the control is drawn once per row and
 * the click says which row.
 *
 * /friends is made of those controls: Add on every search result, Accept and
 * Decline on every request, Remove on every friend. None of those writes
 * conflicts with any other — they are different rows about different people —
 * and `HoverButton` has no disabled state, so the whole list stays pressable
 * for the length of a call that reads, then writes, then reloads. Accepting
 * Alice and then Bob is two adjacent rows and well inside that window. Bob's
 * accept was swallowed, nothing was said, and the reload came back with Alice a
 * friend and Bob sitting exactly where he was.
 *
 * So the rule these check is not "one at a time" and not "one per screen". It
 * is: the guard is held per subject, and the subject is whatever the click
 * named. Same person twice is still one call — that is the duplicate friend
 * request the guard was added for. Two people is two calls.
 *
 * The last two tests read /friends itself, because a helper nothing uses fixes
 * nothing: every control there that names a person has to go through the keyed
 * guard, and its key has to be derived from the person it named.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { keyedSingleFlight, type Keys } from "../lib/single-flight";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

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

const keys = (): Keys => ({ current: new Set<string>() });

/**
 * A wrapper whose every call hangs until that call is released by name — one
 * row's round trip, held open the way a real one is while the student's finger
 * moves to the next row.
 */
function heldRunner() {
  const calls: string[] = [];
  const gates: { subject: string; resolve: () => void }[] = [];
  const running = keys();
  const run = keyedSingleFlight<[string]>(running, (subject) => subject, async (subject) => {
    calls.push(subject);
    const gate = deferred();
    gates.push({ subject, resolve: gate.resolve });
    await gate.promise;
  });
  const release = (subject: string) => {
    const at = gates.findIndex((g) => g.subject === subject);
    assert.notEqual(at, -1, `nothing is in flight for ${subject}`);
    gates.splice(at, 1)[0].resolve();
  };
  return { calls, run, release, running };
}

test("two rows clicked in the same window are two calls", async () => {
  // The defect itself. Accept on Alice, then Accept on Bob before Alice's
  // round trip has come back: Bob's is the only thing that was ever going to
  // happen to Bob's row, and it went nowhere.
  const h = heldRunner();
  const alice = h.run("alice");
  const bob = h.run("bob");
  assert.deepEqual(h.calls, ["alice", "bob"]);

  h.release("alice");
  h.release("bob");
  await Promise.all([alice, bob]);
});

test("the same row clicked twice in that window is one call", async () => {
  // The guard this file exists for, unchanged: a second Add on one person
  // inserted a second identical request row, and the other person got asked
  // twice by somebody who pressed a button once.
  const h = heldRunner();
  const first = h.run("alice");
  void h.run("alice");
  void h.run("alice");
  assert.deepEqual(h.calls, ["alice"]);

  h.release("alice");
  await first;
});

test("a row finishing does not unlock a row that is still out", async () => {
  // A guard that emptied the set on every completion would be the old one-flag
  // screen with more steps: the short call frees the long one's row, and the
  // duplicate write is back on the row still waiting.
  const h = heldRunner();
  const alice = h.run("alice");
  void h.run("bob");

  h.release("alice");
  await alice;

  void h.run("bob");
  assert.deepEqual(h.calls, ["alice", "bob"], "bob's call is still out — a second must not start");

  const again = h.run("alice");
  assert.deepEqual(h.calls, ["alice", "bob", "alice"], "alice's row is free again and must work");

  h.release("bob");
  h.release("alice");
  await again;
});

test("once a row's call is done, that row can be pressed again", async () => {
  // A key never released is a row that is dead for the rest of the visit, with
  // nothing on screen to say so — strictly worse than the bug being fixed.
  let calls = 0;
  const run = keyedSingleFlight<[string]>(keys(), (subject) => subject, async () => {
    calls++;
  });

  await run("alice");
  await run("alice");
  assert.equal(calls, 2);
});

test("a throw releases that row and no other", async () => {
  // These handlers surface their own failures and the student's answer to a
  // failure is to press the button again. A `finally` is what makes that
  // possible, and it must free one row rather than all of them.
  const running = keys();
  const held = deferred();
  const run = keyedSingleFlight<[string]>(running, (subject) => subject, async (subject) => {
    if (subject === "alice") throw new Error("the write was refused");
    await held.promise;
  });

  const bob = run("bob");
  await assert.rejects(run("alice"), /refused/);
  assert.deepEqual([...running.current], ["bob"], "bob's call is still out and still claimed");

  held.resolve();
  await bob;
  assert.deepEqual([...running.current], []);
});

test("the row is claimed before the click handler returns", async () => {
  // The whole reason this is a ref and not React state. A claim that lands a
  // tick later leaves the second click on the same row inside the gap the
  // guard exists to close.
  const running = keys();
  const held = deferred();
  const seen: string[][] = [];
  const run = keyedSingleFlight<[string]>(running, (subject) => subject, async () => {
    seen.push([...running.current]);
    await held.promise;
  });

  const first = run("alice");
  assert.deepEqual([...running.current], ["alice"], "claimed synchronously");
  assert.deepEqual(seen, [["alice"]], "and claimed before the action itself runs");

  held.resolve();
  await first;
  assert.deepEqual([...running.current], [], "and released when it is done");
});

test("the key decides, not the order the clicks arrived in", async () => {
  // Alice, Bob, Alice: the third is the repeat and the second is not. A guard
  // that counted calls instead of naming them would drop the wrong one.
  const h = heldRunner();
  const alice = h.run("alice");
  const bob = h.run("bob");
  void h.run("alice");
  assert.deepEqual(h.calls, ["alice", "bob"]);

  h.release("alice");
  h.release("bob");
  await Promise.all([alice, bob]);
});

test("arguments reach the action untouched", async () => {
  // The row id is what the write is matched on. A guard that read the click's
  // subject and then called the action without it would accept the wrong
  // request, or none.
  const seen: unknown[][] = [];
  const run = keyedSingleFlight<[number, string]>(
    keys(),
    (rowId) => String(rowId),
    async (...args) => {
      seen.push(args);
    },
  );

  await run(41, "alice");
  assert.deepEqual(seen, [[41, "alice"]]);
});

test("the dropped call resolves rather than throwing", async () => {
  // Every call site is `onClick={() => void acceptRequest(id)}`. A rejection
  // from the ignored click would land in the console as an unhandled rejection
  // on a screen where nothing went wrong.
  const h = heldRunner();
  const first = h.run("alice");
  await assert.doesNotReject(h.run("alice"));

  h.release("alice");
  await first;
});

/**
 * Every single-flight wrapper /friends declares, as `name → keyed or not`,
 * alongside the key expression when it has one.
 */
function friendsGuards(code: string) {
  const keyed = new Map<string, { params: string; body: string; action: string }>();
  for (const m of code.matchAll(
    /const\s+([A-Za-z_$][\w$]*)\s*=\s*useKeyedSingleFlight\(\s*\(([^)]*)\)\s*=>\s*([\s\S]{0,200}?),\s*([A-Za-z_$][\w$]*)\s*\)/g,
  )) {
    keyed.set(m[1], { params: m[2], body: m[3], action: m[4] });
  }
  const unkeyed = new Set<string>();
  for (const m of code.matchAll(
    /const\s+([A-Za-z_$][\w$]*)\s*=\s*useSingleFlight\(/g,
  )) {
    unkeyed.add(m[1]);
  }
  return { keyed, unkeyed };
}

test("every /friends control that names a person is guarded per person", () => {
  // The rule on the screen it is about. A wrapper called with an argument is a
  // wrapper whose click named its subject — Add on this person, Accept on this
  // request — and a subject named by the click cannot be guarded by a flag
  // that is not.
  const code = withoutComments(src("app/friends/page.tsx"));
  const { keyed, unkeyed } = friendsGuards(code);
  assert.ok(keyed.size + unkeyed.size > 0, "no single-flight guards found — the scan stopped matching");

  const withSubject: string[] = [];
  for (const name of [...keyed.keys(), ...unkeyed]) {
    const called = new RegExp(`\\b${name}\\(\\s*([^)]*)\\)`, "g");
    for (const call of code.matchAll(called)) {
      if (!call[1].trim()) continue;
      withSubject.push(name);
      assert.ok(
        !unkeyed.has(name),
        `${name}(${call[1].trim()}) names what it is about, but one flag guards the whole screen — a click on another row is dropped in silence`,
      );
      break;
    }
  }

  assert.ok(
    withSubject.length >= 3,
    `expected the per-row controls (add, accept, remove) to be found; saw ${withSubject.join(", ") || "none"}`,
  );
});

test("each /friends key is derived from the subject its click named", () => {
  // A keyed guard whose key is a constant is the one-flag guard wearing the
  // new helper's name, and it would pass the test above while dropping exactly
  // the clicks that test is about.
  const code = withoutComments(src("app/friends/page.tsx"));
  const { keyed } = friendsGuards(code);
  assert.ok(keyed.size > 0, "no keyed guards found — the scan stopped matching");

  for (const [name, { params, body }] of keyed) {
    const param = params.split(":")[0].trim();
    assert.ok(param, `${name}'s key takes no argument, so every row shares one key`);
    assert.ok(
      body.includes(param),
      `${name}'s key ignores ${param}, so every row shares one key`,
    );
  }
});
