/**
 * Noticing that a student paid.
 *
 * Every upgrade button is `target="_blank"`, so checkout happens in a second
 * tab and the Stydra tab is never navigated. Eight screens read `plan` once on
 * mount and nothing re-read it — so the tab a student came back to after paying
 * still said Free, with the upgrade wall still in front of the feature they had
 * just bought. There is no browser event for "the purchase completed": the
 * webhook lands on our server, whenever Lemon Squeezy sends it.
 *
 * The cost of getting this wrong is asymmetric, and the tests are weighted the
 * same way. Missing a purchase looks to the student like the payment failed.
 * Wrongly clearing the mark, or matching a hostile href, is cheap by comparison.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import {
  BILLING_DOMAIN,
  CHECKOUT_RETURN_DELAYS,
  MARK_TTL_MS,
  RETRY_DELAYS,
  STALE_MS,
  UPGRADE_KEY,
  isBillingHref,
  isStale,
  markUpgradeStarted,
  scheduleReads,
  takeUpgradeStarted,
} from "../lib/plan-refresh";
import { MANAGE_SUBSCRIPTION, checkoutUrl } from "../lib/checkout";
import { writtenWithin } from "../lib/dates";

const ROOT = join(import.meta.dirname, "..");

// ── Which links mean "a plan is about to change" ───────────────────────────

test("every link lib/checkout.ts hands out is recognised", () => {
  // Every link the app can render carries the buyer's id as a query string —
  // lib/checkout.ts no longer has a way to produce one without it.
  for (const href of [checkoutUrl("pro", "u1"), checkoutUrl("max", "u1", "a@b.co"), MANAGE_SUBSCRIPTION]) {
    assert.ok(isBillingHref(href), href);
  }
  // And the signed portal URL stored per profile, which is where a Pro
  // subscriber switches to Max — the same staleness in the other direction.
  assert.ok(isBillingHref(`https://stydra.${BILLING_DOMAIN}/billing?expires=1&signature=ab`));
});

test("an app link is never mistaken for a checkout", () => {
  for (const href of ["/settings", "/checkout/buy/abc", "https://stydra.app/upgrade", "#buy"]) {
    assert.equal(isBillingHref(href), false, href);
  }
});

test("a lookalike host doesn't start a poll", () => {
  for (const href of [
    `https://evil-${BILLING_DOMAIN}/checkout`,
    `https://${BILLING_DOMAIN}.example.net/checkout`,
    `https://notlemonsqueezy.com/x`,
  ]) {
    assert.equal(isBillingHref(href), false, href);
  }
});

test("nothing, and nonsense, are not links", () => {
  for (const href of [null, undefined, "", "   ", "http://", "://x"]) {
    assert.equal(isBillingHref(href), false, String(href));
  }
});

test("the host is matched case-insensitively, like a browser does", () => {
  assert.ok(isBillingHref(`https://Stydra.LemonSqueezy.COM/checkout/buy/x`));
});

// ── The mark that says "this tab sent someone to pay" ──────────────────────

/** A sessionStorage that behaves, plus a switch for Safari private mode. */
function fakeStorage() {
  const map = new Map<string, string>();
  let blocked = false;
  return {
    map,
    block: (on: boolean) => { blocked = on; },
    store: {
      getItem(k: string) { if (blocked) throw new Error("SecurityError"); return map.get(k) ?? null; },
      setItem(k: string, v: string) { if (blocked) throw new Error("QuotaExceededError"); map.set(k, v); },
      removeItem(k: string) { if (blocked) throw new Error("SecurityError"); map.delete(k); },
    },
  };
}

let fake: ReturnType<typeof fakeStorage>;

beforeEach(() => {
  fake = fakeStorage();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = fake.store;
});

test("a checkout click is remembered until the student comes back", () => {
  markUpgradeStarted(1_000);
  assert.equal(takeUpgradeStarted(4_000), true);
});

test("one purchase attempt gets one retry schedule", () => {
  markUpgradeStarted(1_000);
  assert.equal(takeUpgradeStarted(2_000), true);
  assert.equal(takeUpgradeStarted(3_000), false, "every later tab switch polls again");
  assert.equal(fake.map.has(UPGRADE_KEY), false, "the mark outlived its schedule");
});

test("no click means no poll", () => {
  assert.equal(takeUpgradeStarted(5_000), false);
});

test("a checkout abandoned overnight doesn't poll in the morning", () => {
  markUpgradeStarted(0);
  assert.equal(takeUpgradeStarted(MARK_TTL_MS + 1), false);
  assert.equal(fake.map.has(UPGRADE_KEY), false, "an expired mark has to be cleared too");
});

test("a mark just inside the window still counts", () => {
  markUpgradeStarted(0);
  assert.equal(takeUpgradeStarted(MARK_TTL_MS - 1), true);
});

test("a clock that moved backwards doesn't produce a mark from the future", () => {
  markUpgradeStarted(10_000);
  assert.equal(takeUpgradeStarted(5_000), false);
});

test("junk in storage is ignored rather than thrown", () => {
  for (const junk of ["", "abc", "NaN", "Infinity", "{}"]) {
    fake.map.set(UPGRADE_KEY, junk);
    assert.equal(takeUpgradeStarted(1_000), false, junk);
  }
});

test("private mode degrades to the slower path instead of crashing", () => {
  fake.block(true);
  assert.doesNotThrow(() => markUpgradeStarted(1_000));
  assert.equal(takeUpgradeStarted(2_000), false);
});

test("a tab with no storage at all doesn't take the app down", () => {
  delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  assert.doesNotThrow(() => markUpgradeStarted(1_000));
  assert.equal(takeUpgradeStarted(2_000), false);
});

// ── The rule under the mark, which one other screen reinvented wrong ───────

/**
 * `writtenWithin` reads a moment *this app* wrote down: `String(Date.now())`,
 * handed back by web storage as a string or not at all. It is tested here
 * because the mark above is where it came from — `takeUpgradeStarted` had the
 * three conditions spelled out inline, and components/UpgradeNudge.tsx, doing
 * the same job over a seven-day window instead of an hour, got two of them
 * wrong.
 *
 * Which mattered more than this one does. `Number(localStorage.getItem(key) ||
 * 0)` answers 0 for a mark that was never set — the epoch, not the absence of a
 * mark — and NaN for a corrupted one, and every comparison against NaN is
 * false. So a single unreadable byte in a student's browser hid the only screen
 * in the app that asks them to pay: not for a week, for good, one line above a
 * `catch` that fails open on the same question.
 *
 * The parser is separate from `deadlinePassed` on purpose. That one reads a
 * moment Postgres wrote, which arrives as an ISO string, and
 * `new Date("1736899200000")` is not the moment this one means.
 */
test("a moment we wrote down is inside the window, or it isn't", () => {
  assert.equal(writtenWithin("1000", 500, 1_000), true, "written this instant");
  assert.equal(writtenWithin("1000", 500, 1_200), true, "written 200ms ago");
  assert.equal(writtenWithin("1000", 500, 1_499), true, "one ms inside");
  assert.equal(writtenWithin("1000", 500, 1_500), false, "the window is half-open");
});

test("nothing written down is not a mark set at the epoch", () => {
  // The two shapes storage answers with when the key was never set, and what
  // `Number` makes of both: 0 — a mark from 1970, which is inside any window a
  // test picks and outside every window in production. The nudge read that as
  // "already dismissed", which is why it is asserted at both extremes.
  for (const nothing of [null, undefined, "", "   "]) {
    assert.equal(writtenWithin(nothing, 500, 1_200), false, String(nothing));
    assert.equal(writtenWithin(nothing, Number.MAX_SAFE_INTEGER, 1_200), false, String(nothing));
  }
});

test("a mark nobody can read is not a mark", () => {
  for (const junk of ["abc", "NaN", "Infinity", "-Infinity", "12px", "{}", "[]", "1e999"]) {
    assert.equal(writtenWithin(junk, 500, 1_200), false, junk);
  }
});

test("a mark from the future is a clock that moved, not a thing that happened", () => {
  // Without this, a value a day ahead snoozes the nudge for eight days and one
  // written in 2050 snoozes it for good — a corrupted clock costing every
  // upgrade prompt that browser would ever have shown.
  assert.equal(writtenWithin("2000", 500, 1_000), false);
  assert.equal(writtenWithin(String(2 ** 42), 7 * 24 * 60 * 60 * 1_000, 1_000), false);
});

test("a moment passed as a number reads like one passed as text", () => {
  // Storage only ever answers with strings; nothing stops a caller handing over
  // what it just wrote, and surrounding space is how a string gets written.
  assert.equal(writtenWithin(1_000, 500, 1_200), true);
  assert.equal(writtenWithin(" 1000 ", 500, 1_200), true);
  assert.equal(writtenWithin(NaN, 500, 1_200), false);
  assert.equal(writtenWithin(Infinity, 500, 1_200), false);
});

test("the upgrade nudge asks that reader rather than a second Number()", () => {
  const src = readFileSync(join(ROOT, "components", "UpgradeNudge.tsx"), "utf8");
  // The component needs a DOM to run, so the regression is pinned where it was
  // written: one call, over a value the app can't trust it wrote.
  assert.match(src, /writtenWithin\(localStorage\.getItem\(/);
  assert.ok(!/Number\(\s*localStorage/.test(src), "reading storage with Number() again");
});

// ── When an ordinary tab switch is worth a read ────────────────────────────

test("flipping tabs doesn't re-query on every switch", () => {
  assert.equal(isStale(1_000, 1_000 + STALE_MS - 1), false);
  assert.equal(isStale(1_000, 1_000 + STALE_MS), true);
});

test("the retry schedule is front-loaded and finite", () => {
  assert.equal(RETRY_DELAYS[0], 0, "the first read after coming back should be immediate");
  const total = RETRY_DELAYS.reduce<number>((a, b) => a + b, 0);
  assert.ok(total > 20_000, `gives up after ${total}ms — a slow webhook would be missed`);
  assert.ok(total < 60_000, `polls for ${total}ms after an abandoned checkout`);
  for (let i = 1; i < RETRY_DELAYS.length; i++) {
    assert.ok(RETRY_DELAYS[i] >= RETRY_DELAYS[i - 1], "the gaps should widen, not narrow");
  }
});

// ── The wiring, which is the part that silently rots ───────────────────────

function tsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) tsxFiles(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

test("every screen that shows a plan is told when it changes", () => {
  const missing: string[] = [];
  for (const file of tsxFiles(join(ROOT, "app")).concat(tsxFiles(join(ROOT, "components")))) {
    const src = readFileSync(file, "utf8");
    if (!/\[\s*plan\s*,\s*setPlan\s*\]\s*=\s*useState/.test(src)) continue;
    // useCheckoutPlanRefresh (app/upgrade/use-checkout-plan.ts) is this hook
    // with an unread plan handed over as Free; tests/checkout-plan-refresh runs it.
    if (!/\b(usePlanRefresh|useCheckoutPlanRefresh)\(/.test(src)) missing.push(relative(ROOT, file));
  }
  // A ninth screen holding its own plan without this is the whole bug back
  // again, on that screen only, which is exactly how it hid the first time.
  assert.deepEqual(missing, [], "these show a stale plan after a purchase");
});

test("the hook stays out of the root layout's critical path", () => {
  const src = readFileSync(join(ROOT, "lib", "use-plan-refresh.ts"), "utf8");
  // app/loading-wrapper.tsx is in the root layout and deliberately loads the
  // 230 KB auth SDK on demand; a static import here would undo that for every
  // marketing page, for visitors who have no session at all.
  assert.ok(
    !/^import\s+\{[^}]*\}\s+from\s+"@\/lib\/supabase"/m.test(src),
    "static import of the Supabase client",
  );
  assert.match(src, /loadSupabase/);
});

test("a failed read never downgrades anyone", () => {
  const src = readFileSync(join(ROOT, "lib", "use-plan-refresh.ts"), "utf8");
  // readPlanAndPortal, like readPlan, answers null for "the query failed" and
  // a "free" plan for a real free account. Collapsing those with `?? "free"`
  // here would put the upgrade wall in front of a paying subscriber whose
  // connection blipped.
  assert.ok(!/readPlan(?:AndPortal)?\([^)]*\)[^;]*\?\?\s*"free"/.test(src), 'a failed read defaulted to "free"');
  assert.ok(!/row\?\.plan/.test(src), "a failed read's missing row is read for a plan");
  assert.match(src, /if \(cancelled \|\| row === null\) return false;/, "the failed read is not distinguished at all");
});

/**
 * A clock the test drives, standing in for setTimeout.
 *
 * `delays` is what the schedule asked for, in order, which is the part worth
 * asserting on — the alternative is waiting 29 real seconds to find out.
 */
function fakeClock() {
  const pending = new Map<number, () => void>();
  const delays: number[] = [];
  const cleared: number[] = [];
  let next = 1;
  return {
    delays,
    cleared,
    get waiting() {
      return pending.size;
    },
    setTimer(fn: () => void, ms: number) {
      const handle = next++;
      pending.set(handle, fn);
      delays.push(ms);
      return handle;
    },
    clearTimer(handle: unknown) {
      cleared.push(handle as number);
      pending.delete(handle as number);
    },
    /** Fire the timer that is waiting, then let the read it starts settle. */
    async tick(): Promise<void> {
      const [handle, fn] = [...pending.entries()][0] ?? [];
      if (fn === undefined) return;
      pending.delete(handle as number);
      fn();
      // Two hops: `read()` is async, and the schedule's own `.then` is a third.
      for (let i = 0; i < 5; i++) await Promise.resolve();
    },
    /**
     * Fire everything the schedule asks for, until it stops asking.
     *
     * The microtask drain comes before the check, not after: a read that
     * resolves outside `tick` — the one a test settles by hand — queues its
     * next timer a microtask later, and a loop that looked at `pending` first
     * would call that an empty schedule and pass.
     */
    async run(limit = 20): Promise<void> {
      for (let i = 0; i < limit; i++) {
        for (let j = 0; j < 5; j++) await Promise.resolve();
        if (!pending.size) return;
        await this.tick();
      }
    },
  };
}

/** A read that answers from a script, and records how many times it was asked. */
function scriptedRead(answers: (boolean | Error)[]) {
  const calls = { n: 0 };
  return {
    calls,
    read: async () => {
      const answer = answers[calls.n++] ?? false;
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}

test("the schedule stops the moment the plan moves", async () => {
  // The webhook landed. There is nothing left to wait for, and the student is
  // looking at the feature they bought.
  const clock = fakeClock();
  const { read, calls } = scriptedRead([false, false, true]);
  scheduleReads(read, { setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  await clock.run();
  assert.equal(calls.n, 3);
  assert.equal(clock.waiting, 0, "still waiting to read again after the plan moved");
});

test("the reads come at the delays they were given, in order", async () => {
  const clock = fakeClock();
  const { read } = scriptedRead([]);
  scheduleReads(read, { delays: [0, 5, 50], setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  await clock.run();
  assert.deepEqual(clock.delays, [0, 5, 50]);
});

test("the default schedule is the one the module publishes", async () => {
  const clock = fakeClock();
  const { read, calls } = scriptedRead([]);
  scheduleReads(read, { setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  await clock.run();
  assert.deepEqual(clock.delays, [...RETRY_DELAYS]);
  assert.equal(calls.n, RETRY_DELAYS.length);
});

test("a read that throws is a reason to read again, not to stop", async () => {
  // This is the schedule a student who has just paid is sitting in front of,
  // over a network that has just carried them through a payment form and back.
  // One blip used to end it: the paywall stayed up until they thought to switch
  // tabs again, which reads as a payment that didn't work.
  const clock = fakeClock();
  const seen: unknown[] = [];
  const { read, calls } = scriptedRead([false, new Error("offline"), true]);
  scheduleReads(read, {
    onError: (e) => seen.push(e),
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  await clock.run();
  assert.equal(calls.n, 3, "the schedule stopped at the failed read");
  assert.equal(seen.length, 1);
  assert.match(String(seen[0]), /offline/);
});

test("a schedule of nothing but failures still runs to the end", async () => {
  const clock = fakeClock();
  const { read, calls } = scriptedRead([
    new Error("a"), new Error("b"), new Error("c"), new Error("d"), new Error("e"),
  ]);
  scheduleReads(read, { onError: () => {}, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  await clock.run();
  assert.equal(calls.n, RETRY_DELAYS.length);
});

test("a read that failed by answering nothing is also worth repeating", async () => {
  // `read` resolves false both for "still the old plan" and for "the query came
  // back empty". Neither is an answer, and neither ends the wait.
  const clock = fakeClock();
  const { read, calls } = scriptedRead([false, false, false, false, false]);
  scheduleReads(read, { setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  await clock.run();
  assert.equal(calls.n, RETRY_DELAYS.length);
});

test("the schedule gives up rather than polling for ever", async () => {
  const clock = fakeClock();
  const { read, calls } = scriptedRead([]);
  scheduleReads(read, { delays: [0, 1], setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  await clock.run(50);
  assert.equal(calls.n, 2);
  assert.equal(clock.waiting, 0);
});

test("cancelling stops the next read and clears the one that is waiting", async () => {
  // The unmount path. A screen that has gone away must not go on reading, and
  // the timer it left behind must not fire into a dead closure.
  const clock = fakeClock();
  const { read, calls } = scriptedRead([]);
  const cancel = scheduleReads(read, { setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  await clock.tick();
  assert.equal(calls.n, 1);
  cancel();
  assert.equal(clock.cleared.length, 1, "the pending timer was left running");
  await clock.run();
  assert.equal(calls.n, 1);
});

test("a read still in flight when the schedule is cancelled doesn't start another", async () => {
  // Cancelling can't unsend a request. What it has to do is make sure the
  // answer, whenever it turns up, doesn't queue a schedule behind it.
  const clock = fakeClock();
  let settle: ((moved: boolean) => void) | undefined;
  let calls = 0;
  const cancel = scheduleReads(
    () => {
      calls++;
      return new Promise<boolean>((resolve) => {
        settle = resolve;
      });
    },
    { setTimer: clock.setTimer, clearTimer: clock.clearTimer },
  );
  await clock.tick();
  assert.equal(calls, 1);
  cancel();
  settle?.(false);
  await clock.run();
  assert.equal(calls, 1, "a read that resolved after the cancel started another");
});

test("cancelling twice is not an error", async () => {
  const clock = fakeClock();
  const { read } = scriptedRead([]);
  const cancel = scheduleReads(read, { setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  cancel();
  assert.doesNotThrow(cancel);
});

test("a schedule with no delays reads nothing and cancels cleanly", async () => {
  const clock = fakeClock();
  const { read, calls } = scriptedRead([]);
  const cancel = scheduleReads(read, {
    delays: [],
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  await clock.run();
  assert.equal(calls.n, 0);
  assert.doesNotThrow(cancel);
  assert.deepEqual(clock.cleared, [], "cleared a timer that was never set");
});

test("the hook lets the schedule decide when to stop", () => {
  // The retry loop used to be inline in the hook, where it couldn't be run
  // without a DOM — which is why the swallowed error sat there. If it moves
  // back, these tests stop covering the thing they are named after.
  const src = readFileSync(join(ROOT, "lib", "use-plan-refresh.ts"), "utf8");
  assert.match(src, /scheduleReads\(read, \{\s*onError/);
  assert.ok(!/RETRY_DELAYS/.test(src), "the hook is walking the delays itself again");
  assert.ok(!/setTimeout/.test(src), "the hook is scheduling its own reads again");
});

test("starting a second schedule cancels the first", () => {
  // Two schedules over one purchase is two reads per delay, and the second
  // outlives the answer the first already got.
  const src = readFileSync(join(ROOT, "lib", "use-plan-refresh.ts"), "utf8");
  const at = src.indexOf("stopSchedule = scheduleReads");
  assert.ok(at > -1, "the schedule is no longer held for cancelling");
  assert.match(src.slice(Math.max(0, at - 200), at), /stopSchedule\?\.\(\)/);
  assert.match(src, /cancelled = true;\s*\n\s*stopSchedule\?\.\(\)/, "unmount leaves it running");
});

// ── The wait after a receipt ───────────────────────────────────────────────

test("the wait after a receipt keeps asking for nine minutes, not half of one", async () => {
  // `/?upgraded=1` is only reached from Lemon Squeezy's receipt, so a webhook
  // slower than 29 s is a student who paid and still reads as Free. The first
  // five reads are the ordinary ones, then four more at widening gaps.
  assert.deepEqual([...RETRY_DELAYS], [0, 2_000, 4_000, 8_000, 15_000], "the ordinary wait changed");
  assert.deepEqual(CHECKOUT_RETURN_DELAYS.slice(0, RETRY_DELAYS.length), [...RETRY_DELAYS]);

  const clock = fakeClock();
  const { read, calls } = scriptedRead([]);
  scheduleReads(read, { delays: CHECKOUT_RETURN_DELAYS, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  await clock.run(40);
  assert.equal(calls.n, 9);
  let at = 0;
  const times = clock.delays.map((ms) => (at += ms) / 1000);
  assert.deepEqual(times, [0, 2, 6, 14, 29, 59, 119, 239, 539]);
  assert.equal(clock.waiting, 0);
});

test("a webhook that lands at 45 s is seen by the read at 59 s", async () => {
  let now = 0;
  let reads = 0;
  const read = async () => {
    reads++;
    return now >= 45_000;
  };
  const long = fakeClock();
  scheduleReads(read, {
    delays: CHECKOUT_RETURN_DELAYS,
    setTimer: (fn, ms) => long.setTimer(() => { now += ms; fn(); }, ms),
    clearTimer: long.clearTimer,
  });
  await long.run(40);
  assert.equal(now, 59_000);
  assert.equal(reads, 6);
  // On the ordinary wait the same purchase is never seen.
  now = 0;
  reads = 0;
  const short = fakeClock();
  scheduleReads(read, {
    setTimer: (fn, ms) => short.setTimer(() => { now += ms; fn(); }, ms),
    clearTimer: short.clearTimer,
  });
  await short.run(40);
  assert.equal(now, 29_000);
  assert.equal(reads, 5);
});

test("a wait that ran its whole length says so, once, and only then", async () => {
  const clock = fakeClock();
  let exhausted = 0;
  const { read, calls } = scriptedRead([]);
  scheduleReads(read, {
    delays: [0, 5, 50],
    onExhausted: () => exhausted++,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  await clock.tick();
  await clock.tick();
  assert.equal(exhausted, 0, "said so with a read still to come");
  await clock.run();
  assert.equal(calls.n, 3);
  assert.equal(exhausted, 1);
  await clock.run();
  assert.equal(exhausted, 1);
});

test("a last read that throws still ends the wait out loud", async () => {
  const clock = fakeClock();
  let exhausted = 0;
  const { read } = scriptedRead([false, new Error("offline")]);
  scheduleReads(read, { delays: [0, 1], onExhausted: () => exhausted++, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  await clock.run();
  assert.equal(exhausted, 1);
});

test("a wait the purchase ended, or the screen left, never reports running out", async () => {
  // Moved on the last read: the plan is paid, and "still not unlocked" would
  // be said to a student looking at their own Pro.
  const clock = fakeClock();
  let exhausted = 0;
  const landed = scriptedRead([false, true]);
  scheduleReads(landed.read, { delays: [0, 1], onExhausted: () => exhausted++, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  await clock.run();
  assert.equal(landed.calls.n, 2);
  assert.equal(exhausted, 0, "reported a wait the purchase ended");

  // Cancelled with the last read in flight.
  const gone = fakeClock();
  let settle: (moved: boolean) => void = () => {};
  const cancel = scheduleReads(() => new Promise<boolean>((r) => { settle = r; }), {
    delays: [0],
    onExhausted: () => exhausted++,
    setTimer: gone.setTimer,
    clearTimer: gone.clearTimer,
  });
  await gone.tick();
  cancel();
  settle(false);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.equal(exhausted, 0, "reported to a screen that had gone");

  // And nothing to wait for is not a wait that ran out.
  scheduleReads(async () => false, { delays: [], onExhausted: () => exhausted++, setTimer: gone.setTimer, clearTimer: gone.clearTimer });
  assert.equal(exhausted, 0);
});
