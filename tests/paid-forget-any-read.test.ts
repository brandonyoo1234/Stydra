/**
 * A paid plan read on any screen ends the receipt's record.
 *
 * The record (lib/paid-arrival.ts) turns every buy button into "Payment
 * received" for an hour, and only the receipt home dropped it. A buyer who
 * left the home before the webhook landed was read as Pro on Upload or a pack
 * by the plan read every screen runs, and the record stood for the rest of
 * the hour on an account whose plan had arrived.
 *
 * Three things are held here: the rule itself with a fake store and a counted
 * notifier, the hook that applies it (the real `usePlanRefresh`, over the
 * stand-ins of tests/plan-refresh-stub.ts), and the way the news reaches the
 * links drawn in the same tab, which `storage` does not tell.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { useState } from "react";

import {
  PAID_ARRIVAL_FORGOTTEN,
  PAID_ARRIVAL_KEY,
  PAID_ARRIVAL_TTL_MS,
  paidArrivalStands,
  recordPaidArrival,
  type ArrivalStore,
} from "../lib/paid-arrival";
import { forgetOnPaidPlan } from "../lib/paid-forget";
import { buyBlocked } from "../lib/paid-pending";
import { scopedKey } from "../lib/user-scope";
import { hookHost } from "./hook-host";
import { USER, db, freshTab, installPlanStub, removePlanStub, settle, tabReturn } from "./plan-refresh-stub";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const T0 = Date.UTC(2026, 9, 14, 12, 0, 0);

function tab(): ArrivalStore & { held: Map<string, string> } {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (k) => held.get(k) ?? null,
    setItem: (k, v) => void held.set(k, String(v)),
    removeItem: (k) => void held.delete(k),
  };
}

before(installPlanStub);
after(removePlanStub);

// ── the rule ─────────────────────────────────────────────────────────────

test("a paid plan drops the account's record and says so, once", () => {
  for (const plan of ["pro", "max"]) {
    const store = tab();
    recordPaidArrival(ALICE, T0, store);
    assert.equal(buyBlocked(ALICE, T0, store), true, "the control: the record stands and the buttons are a sentence");
    let told = 0;
    assert.equal(forgetOnPaidPlan(ALICE, plan, store, () => void told++), true);
    assert.equal(paidArrivalStands(ALICE, T0, store), false, `a read of ${plan} left the record standing`);
    assert.equal(buyBlocked(ALICE, T0, store), false);
    assert.deepEqual([...store.held.keys()], []);
    assert.equal(told, 1, "the links drawn in this tab were not told, or were told twice");
  }
});

test("free, no plan, a name this build does not know and no account each leave the record alone and say nothing", () => {
  const cases: [who: string | null | undefined, plan: unknown][] = [
    [ALICE, "free"],
    [ALICE, null],
    [ALICE, undefined],
    [ALICE, ""],
    // The home's rule is `isPlan(plan) &&`: a tier this build has not heard of
    // is not this file's to read as the purchase landing.
    [ALICE, "enterprise"],
    [ALICE, 2],
    [null, "pro"],
    [undefined, "max"],
    ["", "pro"],
  ];
  for (const [who, plan] of cases) {
    const store = tab();
    recordPaidArrival(ALICE, T0, store);
    let told = 0;
    assert.equal(forgetOnPaidPlan(who, plan, store, () => void told++), false, `${String(who)} on ${String(plan)} forgot a record`);
    assert.equal(paidArrivalStands(ALICE, T0, store), true, `${String(who)} on ${String(plan)} dropped the record`);
    assert.equal(told, 0, `${String(who)} on ${String(plan)} told the links of nothing`);
  }
});

test("another account's record on the same browser is not this read's to end", () => {
  const store = tab();
  recordPaidArrival(ALICE, T0, store);
  recordPaidArrival(BOB, T0, store);
  forgetOnPaidPlan(ALICE, "pro", store, () => {});
  assert.deepEqual([...store.held.keys()], [scopedKey(PAID_ARRIVAL_KEY, BOB)]);
  assert.equal(buyBlocked(BOB, T0, store), true, "Bob paid and his plan has not arrived: his buttons are still the sentence");
});

test("a store that refuses, or no store at all, is not a crash on the screen that learned the plan", () => {
  const refusing: ArrivalStore = {
    getItem() { throw new Error("SecurityError"); },
    setItem() { throw new Error("SecurityError"); },
    removeItem() { throw new Error("SecurityError"); },
  };
  assert.equal(forgetOnPaidPlan(ALICE, "pro", refusing, () => {}), true);
  assert.equal(forgetOnPaidPlan(ALICE, "pro", null, () => {}), true);
  // And the notifier nobody named: this process's `window` takes no events.
  assert.equal(forgetOnPaidPlan(ALICE, "pro", tab()), true);
});

// ── the news, in the tab that wrote ──────────────────────────────────────

test("the links drawn in this tab are told by name, and through nothing a browser fires for its own reasons", async (t) => {
  const g = globalThis as Record<string, unknown>;
  const was = (["window", "document"] as const).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)] as const);
  const win = new EventTarget();
  const seen: string[] = [];
  const dispatch = win.dispatchEvent.bind(win);
  win.dispatchEvent = (e: Event) => { seen.push(e.type); return dispatch(e); };
  Object.defineProperty(globalThis, "window", { value: win, configurable: true, writable: true });
  Object.defineProperty(globalThis, "document", { value: new EventTarget(), configurable: true, writable: true });
  t.after(() => {
    for (const [k, d] of was) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete g[k];
    }
  });
  // The client's URL is the stub's, pinned by `installPlanStub` above.
  const { subscribePaidPending } = await import("../components/CheckoutLink");

  let asked = 0;
  let askedGone = 0;
  const leave = subscribePaidPending(() => void asked++);
  subscribePaidPending(() => void askedGone++)();

  const store = tab();
  recordPaidArrival(ALICE, T0, store);
  forgetOnPaidPlan(ALICE, "free", store);
  assert.equal(asked, 0, "a read that said free told the links the record was gone");
  forgetOnPaidPlan(ALICE, "pro", store);
  assert.equal(asked, 1, "a link drawn in the tab that forgot the record still says the payment is on its way");
  assert.equal(askedGone, 0, "a link that left the screen is still being told");
  // One event, its own: a made-up `storage` or `pageshow` would also wake
  // every other listener on the window for a thing that did not happen.
  assert.deepEqual(seen, [PAID_ARRIVAL_FORGOTTEN]);

  leave();
  forgetOnPaidPlan(ALICE, "pro", store);
  assert.equal(asked, 1, "the listener outlived the link it re-renders");
});

// ── the hook ─────────────────────────────────────────────────────────────

/** The hook fetches the rule when it is first owed; wait for what that does, within reason. */
async function until(done: () => boolean): Promise<void> {
  for (let n = 0; n < 50 && !done(); n++) await settle();
}

/**
 * Let every fetch of the rule that a test started land before the next test
 * writes a record: under tsx an `import()` comes back tens of turns later,
 * and one that lands late would end a record it was never about.
 */
async function drained(): Promise<void> {
  for (let n = 0; n < 10; n++) await settle();
}

/** A screen as thirteen of them are written: a plan in state, the hook beside it. */
async function screen(handed: string | null, userId: string | null = USER) {
  const { usePlanRefresh } = await import("../lib/use-plan-refresh");
  const host = hookHost(() => {
    const [plan, setPlan] = useState<string | null>(handed);
    usePlanRefresh(userId, plan, setPlan);
    return plan;
  });
  host.render({});
  return host;
}

test("a screen handed a paid plan ends the record without being the home", async () => {
  for (const plan of ["pro", "max"]) {
    freshTab(plan);
    recordPaidArrival(USER);
    recordPaidArrival(BOB);
    assert.equal(buyBlocked(USER), true);
    const host = await screen(plan);
    await until(() => !paidArrivalStands(USER));
    assert.equal(paidArrivalStands(USER), false, `a screen that knows the account is on ${plan} left the receipt's record standing for its hour`);
    assert.equal(buyBlocked(USER), false);
    assert.equal(paidArrivalStands(BOB), true, "another account's record went with it");
    assert.equal(db.reads, 0, "the record was ended by a read this test did not ask for, so the handed plan is not what is under test");
    host.unmount();
    await drained();
  }
});

test("a screen that starts on free ends the record when its own read says paid", async () => {
  // Settings and the profile start on a "free" that is only a starting value,
  // and the webhook lands while the buyer is on them.
  freshTab("free");
  recordPaidArrival(USER);
  const host = await screen("free");
  await settle();
  assert.equal(paidArrivalStands(USER), true, "a screen on free dropped the record of a payment that has not arrived");

  // Back to the tab on free: read, still free, the record stands.
  await new Promise((r) => setTimeout(r, 5));
  tabReturn();
  await settle();
  assert.equal(paidArrivalStands(USER), true);

  db.plan = "pro";
  // The hook only re-reads a plan that has had time to go stale, and this
  // test does not move the clock: the record's own moment is what it moves.
  const realNow = Date.now;
  Date.now = () => realNow() + 10 * 60_000;
  try {
    tabReturn();
    await until(() => !paidArrivalStands(USER));
  } finally {
    Date.now = realNow;
  }
  assert.ok(db.reads >= 1, "the tab return read nothing, so nothing here is under test");
  assert.equal(paidArrivalStands(USER), false, "the read that found Pro left the record standing");
  assert.equal(host.flush(), "pro");
  host.unmount();
  await drained();
});

test("a screen that keeps no plan of its own still ends the record on the read that says paid", async () => {
  // The hook is told the plan by its caller and tells it back through
  // `onPlan`; a caller that does nothing with the answer is never handed a
  // paid plan, and the read is the only moment anything knows.
  const { usePlanRefresh } = await import("../lib/use-plan-refresh");
  freshTab("max");
  recordPaidArrival(USER);
  let heard: string | null = null;
  const host = hookHost(() => usePlanRefresh(USER, null, (plan) => void (heard = plan)));
  host.render({});
  await drained();
  assert.equal(paidArrivalStands(USER), true, "the record went before anything read a plan");

  const realNow = Date.now;
  Date.now = () => realNow() + 10 * 60_000;
  try {
    tabReturn();
    await until(() => !paidArrivalStands(USER));
  } finally {
    Date.now = realNow;
  }
  assert.equal(heard, "max", "the read did not answer, so nothing here is under test");
  assert.equal(paidArrivalStands(USER), false, "the read found Max and the record stands: only a screen that re-renders with the plan ends it");
  host.unmount();
  await drained();
});

test("a free account, and a screen with nobody signed in, keep the record for its hour", async () => {
  freshTab("free");
  recordPaidArrival(USER);
  const free = await screen("free");
  const nobody = await screen("pro", null);
  const unread = await screen(null);
  await drained();
  assert.equal(paidArrivalStands(USER), true);
  assert.equal(buyBlocked(USER), true, "w61's promise: a paid account whose plan has not arrived is sold nothing");
  // And it still ends by itself.
  assert.equal(paidArrivalStands(USER, Date.now() + PAID_ARRIVAL_TTL_MS + 1), false);
  free.unmount();
  nobody.unmount();
  unread.unmount();
});

// ── the source ───────────────────────────────────────────────────────────

test("the hook in every page's first scripts fetches the rule and does not carry it", () => {
  const hook = withoutComments(src("lib/use-plan-refresh.ts"));
  const statics = [...hook.matchAll(/^import [^;]*? from "([^"]+)";/gm)].map((m) => m[1]);
  assert.ok(statics.length >= 5, "the scan found no imports to check");
  for (const heavy of ["paid-arrival", "paid-forget", "paid-pending", "user-scope"]) {
    assert.ok(!statics.some((s) => s.endsWith(`/${heavy}`)), `lib/use-plan-refresh.ts imports ${heavy} at the top: the root layout's loading wrapper mounts this hook, so that is every page's first scripts`);
  }
  // With a catch: a tab older than a deploy cannot fetch the chunk, and an
  // unhandled rejection on every plan read is worse than a record that runs
  // out its hour.
  assert.match(hook, /function paidKnown\(id: string, plan: string \| null \| undefined\): void \{\s*if \(planRank\(plan\) <= planRank\("free"\)\) return;\s*void import\("\.\/paid-forget"\)\.then\(\(m\) => m\.forgetOnPaidPlan\(id, plan\)\)\.catch\(\(\) => \{\}\);\s*\}/);
  // Both ways the hook comes to know a plan: handed one, and reading one.
  assert.match(hook, /const paid = planRank\(plan\) > planRank\("free"\);\s*useEffect\(\(\) => \{\s*if \(userId && paid\) paidKnown\(userId, planRef\.current\);\s*\}, \[userId, paid\]\);/);
  assert.match(hook, /const next = row\.plan;\s*lastReadAt = Date\.now\(\);\s*paidKnown\(id, next\);/);
  assert.equal([...hook.matchAll(/paidKnown\(/g)].length, 3, "the definition and its two callers");

  // The rule is the home's, word for word, and the home still applies its own.
  const rule = withoutComments(src("lib/paid-forget.ts"));
  assert.match(rule, /if \(!userId \|\| !isPlan\(plan\) \|\| planRank\(plan\) <= planRank\("free"\)\) return false;\s*forgetPaidArrival\(userId, store\);\s*notify\(\);\s*return true;/);
  assert.match(withoutComments(src("app/signed-in-home.tsx")), /const paidFromCheckout = fromCheckout && isPlan\(plan\) && planRank\(plan\) > planRank\("free"\);/);
  assert.ok(!/["'`](storage|pageshow|focus|visibilitychange)["'`]/.test(rule), "the news is sent as an event the browser fires for reasons of its own");
});

test("signing out is not said to forget the record, because it does not", () => {
  const arrival = src("lib/paid-arrival.ts");
  assert.ok(!/or they signed out/.test(arrival), "lib/paid-arrival.ts still says signing out drops the record");
  assert.ok(!withoutComments(src("lib/sign-out.ts")).includes("forgetPaidArrival"), "sign-out now forgets the record: say so in lib/paid-arrival.ts and drop this test");
  assert.ok(!/the home's to write and to forget/.test(src("lib/paid-pending.ts")), "lib/paid-pending.ts still says only the home forgets the record");
});
