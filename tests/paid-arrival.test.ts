/**
 * "Payment received" outlives the mount that first said it.
 *
 * Seen in a browser, on a build answering Free the way a late webhook does:
 * `/?upgraded=1` drew the payment line and no prices, and one reload later the
 * same account was looking at the header's Upgrade, the plan banner and three
 * checkout links, with the Free pill beside all of it before and after. The
 * home takes `?upgraded=1` out of the address on arrival and nothing else
 * remembered it, and the line shown when the long wait runs out tells the buyer
 * to reload.
 *
 * What is held here: the arrival leaves a record for the account, in the tab,
 * for the hour the checkout mark lives; a later mount reads it and stays
 * pending; a paid read ends it; the wait that ran out stays run out; and a
 * browser that refuses sessionStorage still gets its wait and its ending.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { useState } from "react";

import {
  PAID_ARRIVAL_KEY,
  PAID_ARRIVAL_TTL_MS,
  forgetPaidArrival,
  paidArrivalStands,
  paidArrivalWaitedOut,
  readPaidArrival,
  recordPaidArrival,
  recordWaitedOut,
  type ArrivalStore,
} from "../lib/paid-arrival";
import { CHECKOUT_RETURN_DELAYS, MARK_TTL_MS, RETRY_DELAYS, checkoutPending } from "../lib/plan-refresh";
import { usePlanRefresh, type PlanRefreshOptions } from "../lib/use-plan-refresh";
import { scopedKey } from "../lib/user-scope";
import { hookHost } from "./hook-host";
import { USER, advance, db, freshTab, installPlanStub, mockClock, removePlanStub, storage, tabReturn } from "./plan-refresh-stub";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const T0 = Date.UTC(2026, 9, 5, 12, 0, 0);
const MINUTE = 60_000;

function tab(): ArrivalStore & { held: Map<string, string> } {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (k) => held.get(k) ?? null,
    setItem: (k, v) => void held.set(k, String(v)),
    removeItem: (k) => void held.delete(k),
  };
}

/** Private mode, or a webview that refuses storage: every touch throws. */
const refusing: ArrivalStore = {
  getItem() { throw new Error("SecurityError"); },
  setItem() { throw new Error("SecurityError"); },
  removeItem() { throw new Error("SecurityError"); },
};

// ── the record ───────────────────────────────────────────────────────────

test("a reload inside the hour still finds the arrival, for the account that paid", () => {
  const s = tab();
  assert.equal(paidArrivalStands(ALICE, T0, s), false, "an arrival before there was one");
  recordPaidArrival(ALICE, T0, s);
  // The reload is a new page reading the same tab's storage a little later.
  assert.equal(paidArrivalStands(ALICE, T0 + 5_000, s), true, "the reload forgot the receipt");
  assert.equal(paidArrivalStands(ALICE, T0 + 20 * MINUTE, s), true, "a reload during a second wait forgot the receipt");
  assert.deepEqual(readPaidArrival(ALICE, T0 + 5_000, s), { at: T0, late: false });
  // So the home the reload mounts is pending, as the arrival's was.
  assert.equal(checkoutPending(paidArrivalStands(ALICE, T0 + 5_000, s), "free"), true);
  assert.equal(checkoutPending(paidArrivalStands(ALICE, T0 + 5_000, s), null), true);
});

test("the next account on the same tab has no receipt", () => {
  const s = tab();
  recordPaidArrival(ALICE, T0, s);
  assert.equal(paidArrivalStands(BOB, T0 + 5_000, s), false, "somebody else was told their payment arrived");
  assert.equal(paidArrivalWaitedOut(BOB, T0 + 5_000, s), false);
  // Stored under the account, so nothing Bob's screen does reads or drops Alice's.
  assert.deepEqual([...s.held.keys()], [scopedKey(PAID_ARRIVAL_KEY, ALICE)]);
  forgetPaidArrival(BOB, s);
  recordWaitedOut(BOB, T0 + 6_000, s);
  assert.deepEqual(readPaidArrival(ALICE, T0 + 7_000, s), { at: T0, late: false });
  // And nobody at all is not an account.
  recordPaidArrival(null, T0, s);
  recordPaidArrival("", T0, s);
  assert.equal(s.held.size, 1);
  assert.equal(paidArrivalStands(null, T0, s), false);
  assert.equal(paidArrivalStands(undefined, T0, s), false);
});

test("the arrival is remembered for the hour the mark lives, counted from the receipt", () => {
  // The same hour: past it the mark is gone too and nothing is still asking.
  assert.equal(PAID_ARRIVAL_TTL_MS, MARK_TTL_MS);
  // Longer than one wait, or a reload would run out of record mid-wait.
  assert.ok(PAID_ARRIVAL_TTL_MS > CHECKOUT_RETURN_DELAYS.reduce<number>((a, b) => a + b, 0) * 2);
  const s = tab();
  recordPaidArrival(ALICE, T0, s);
  assert.equal(paidArrivalStands(ALICE, T0 + PAID_ARRIVAL_TTL_MS - 1, s), true);
  assert.equal(paidArrivalStands(ALICE, T0 + PAID_ARRIVAL_TTL_MS, s), false, "an arrival an hour old is still pending");
  assert.equal(paidArrivalStands(ALICE, T0 + 24 * 60 * MINUTE, s), false, "yesterday's receipt hid today's prices");
  // A clock that moved back is not a receipt from the future.
  assert.equal(paidArrivalStands(ALICE, T0 - MINUTE, s), false);
});

test("a read that says paid ends it, and the next reload is an ordinary home", () => {
  const s = tab();
  recordPaidArrival(ALICE, T0, s);
  forgetPaidArrival(ALICE, s);
  assert.equal(paidArrivalStands(ALICE, T0 + 1_000, s), false, "a paid home was still called an arrival");
  assert.equal(s.held.size, 0, "the record was left behind");
});

test("the wait that ran out stays run out across a reload, and keeps the receipt's hour", () => {
  const s = tab();
  recordPaidArrival(ALICE, T0, s);
  assert.equal(paidArrivalWaitedOut(ALICE, T0 + MINUTE, s), false);
  recordWaitedOut(ALICE, T0 + 9 * MINUTE, s);
  assert.equal(paidArrivalWaitedOut(ALICE, T0 + 10 * MINUTE, s), true, "the reload promised a minute again");
  assert.equal(paidArrivalStands(ALICE, T0 + 10 * MINUTE, s), true, "the late line's reload ended the protection");
  // The hour is the receipt's, not restarted by the wait ending.
  assert.deepEqual(readPaidArrival(ALICE, T0 + 10 * MINUTE, s), { at: T0, late: true });
  assert.equal(paidArrivalStands(ALICE, T0 + PAID_ARRIVAL_TTL_MS, s), false);
  // A second receipt is a second arrival, with a wait of its own.
  recordPaidArrival(ALICE, T0 + 30 * MINUTE, s);
  assert.deepEqual(readPaidArrival(ALICE, T0 + 31 * MINUTE, s), { at: T0 + 30 * MINUTE, late: false });
});

test("the wait running out writes nothing where no arrival stands", () => {
  const s = tab();
  recordWaitedOut(ALICE, T0, s);
  assert.equal(s.held.size, 0, "a late mark with no receipt behind it");
  recordPaidArrival(ALICE, T0, s);
  recordWaitedOut(ALICE, T0 + PAID_ARRIVAL_TTL_MS + 1, s);
  assert.equal(s.held.get(scopedKey(PAID_ARRIVAL_KEY, ALICE)!), String(T0), "an expired arrival was written to again");
});

test("anything else in the slot is not a receipt", () => {
  const s = tab();
  const key = scopedKey(PAID_ARRIVAL_KEY, ALICE)!;
  for (const junk of ["", " ", "late", "true", "NaN", "-5", "1e3", `${T0} soon`, `${T0} late late`, `{"at":${T0}}`, `${T0}.5`]) {
    s.held.set(key, junk);
    assert.equal(paidArrivalStands(ALICE, T0 + 1, s), false, `"${junk}" was read as a receipt`);
  }
  s.held.set(key, ` ${T0} late `);
  assert.deepEqual(readPaidArrival(ALICE, T0 + 1, s), { at: T0, late: true });
});

test("a store that throws is no record, and nothing here throws with it", () => {
  assert.doesNotThrow(() => recordPaidArrival(ALICE, T0, refusing));
  assert.doesNotThrow(() => recordWaitedOut(ALICE, T0, refusing));
  assert.doesNotThrow(() => forgetPaidArrival(ALICE, refusing));
  assert.equal(paidArrivalStands(ALICE, T0, refusing), false);
  assert.equal(paidArrivalWaitedOut(ALICE, T0, refusing), false);
  assert.equal(readPaidArrival(ALICE, T0, refusing), null);
  // No store at all: a server render, or a browser where naming it throws.
  assert.doesNotThrow(() => recordPaidArrival(ALICE, T0, null));
  assert.equal(paidArrivalStands(ALICE, T0, null), false);
  // A store that takes reads and refuses writes keeps what it had.
  const s = tab();
  recordPaidArrival(ALICE, T0, s);
  const readOnly: ArrivalStore = { ...s, setItem() { throw new Error("QuotaExceededError"); }, removeItem() { throw new Error("no"); } };
  assert.doesNotThrow(() => recordWaitedOut(ALICE, T0 + 1, readOnly));
  assert.doesNotThrow(() => forgetPaidArrival(ALICE, readOnly));
  assert.equal(paidArrivalStands(ALICE, T0 + 2, readOnly), true);
});

test("with no store named, it is this tab's sessionStorage and not the device's", () => {
  const g = globalThis as { sessionStorage?: unknown; localStorage?: unknown };
  const was = { s: g.sessionStorage, l: g.localStorage };
  const s = tab();
  const l = tab();
  g.sessionStorage = s;
  g.localStorage = l;
  try {
    recordPaidArrival(ALICE);
    assert.equal(paidArrivalStands(ALICE), true);
    assert.equal(s.held.size, 1);
    assert.equal(l.held.size, 0, "a second tab, or tomorrow's visit, would inherit the receipt");
    forgetPaidArrival(ALICE);
    assert.equal(s.held.size, 0);
  } finally {
    g.sessionStorage = was.s;
    g.localStorage = was.l;
  }
});

// ── the home ─────────────────────────────────────────────────────────────

const HOME = withoutComments(src("app/signed-in-home.tsx"));

test("home is an arrival by the address or by the record, read before its first render", () => {
  assert.match(HOME, /const \[fromCheckout\] = useState\(\(\) => arrived \|\| paidArrivalStands\(userId\)\);/);
  // `pending`, the way back and the paid line all still hang off that one name.
  assert.match(HOME, /const pending = checkoutPending\(fromCheckout, plan\);/);
});

test("only the address writes the record, beside the mark, before the hook looks", () => {
  const at = HOME.indexOf("recordPaidArrival(userId);");
  assert.ok(at > 0, "the arrival leaves no record");
  const effect = HOME.slice(HOME.lastIndexOf("useEffect(", at), HOME.indexOf("usePlanRefresh(", at));
  assert.match(effect, /if \(!arrived\) return;\s*markArrivedFromCheckout\(\);\s*recordPaidArrival\(userId\);/,
    "a reload renews the record, so it never runs out");
  assert.equal(HOME.split("recordPaidArrival(").length - 1, 1);
});

test("a paid read drops the record, whether or not there was a page to go back to", () => {
  assert.match(HOME, /useEffect\(\(\) => \{\s*if \(paidFromCheckout\) forgetPaidArrival\(userId\);\s*\}, \[paidFromCheckout, userId\]\);/);
});

test("a reload after the wait ran out says so at once, and a fresh receipt does not", () => {
  assert.match(HOME, /const \[waitedOut, setWaitedOut\] = useState\(\(\) => !arrived && paidArrivalWaitedOut\(userId\)\);/);
  assert.match(HOME, /onExhausted: \(\) => \{ setWaitedOut\(true\); recordWaitedOut\(userId\); \},/);
});

// ── the wait, in a browser that keeps no mark ────────────────────────────

before(installPlanStub);
after(removePlanStub);

/** The home's wiring around the real hook: Free until a read says otherwise. */
function home(options: PlanRefreshOptions | undefined) {
  const out = { plan: null as string | null, ended: 0 };
  const host = hookHost((p: { userId: string }) => {
    const [plan, setPlan] = useState<string | null>(null);
    usePlanRefresh(p.userId, plan ?? "free", setPlan, options && { ...options, onExhausted: () => void out.ended++ });
    out.plan = plan;
    return plan;
  });
  host.render({ userId: USER });
  return { host, out };
}

/** Make the stub's sessionStorage refuse every touch for the length of `run`. */
async function withoutStorage(run: () => Promise<void>): Promise<void> {
  const g = globalThis as { sessionStorage?: unknown };
  const real = g.sessionStorage;
  g.sessionStorage = refusing;
  try {
    await run();
  } finally {
    g.sessionStorage = real;
  }
}

test("sessionStorage refused: the arrival still waits, and the wait still ends in the late line", async (t) => {
  mockClock(t);
  freshTab("free");
  await withoutStorage(async () => {
    const { host, out } = home({ delays: RETRY_DELAYS, startWithoutMark: true });
    await advance(t, 0);
    assert.equal(db.reads, 1, "no mark could be written, so nothing ever read the plan");
    await advance(t, 2_000);
    assert.equal(db.reads, 2);
    assert.equal(out.ended, 0);
    await advance(t, 30_000);
    assert.equal(db.reads, RETRY_DELAYS.length, "the wait is not the whole schedule");
    assert.equal(out.ended, 1, "the wait never ended: 'this can take a minute' stands for good");
    host.unmount();
  });
});

test("sessionStorage refused: the read that finds Pro is taken and the wait stops", async (t) => {
  mockClock(t);
  freshTab("free");
  await withoutStorage(async () => {
    const { host, out } = home({ delays: RETRY_DELAYS, startWithoutMark: true });
    await advance(t, 0);
    db.plan = "pro";
    await advance(t, 2_000);
    host.flush();
    assert.equal(out.plan, "pro");
    const reads = db.reads;
    await advance(t, 60_000);
    assert.equal(db.reads, reads, "it kept asking after the purchase landed");
    assert.equal(out.ended, 0, "the late line for a plan that arrived");
    host.unmount();
  });
});

test("with the mark standing there is one schedule, not the mark's and the owed one", async (t) => {
  mockClock(t);
  freshTab("free");
  // The arrival's effect wrote the mark before the hook's mount check.
  sessionStorage.setItem("stydra-upgrade-started", String(Date.now()));
  const { host, out } = home({ delays: RETRY_DELAYS, startWithoutMark: true });
  await advance(t, 0);
  assert.equal(db.reads, 1, "two schedules over one purchase");
  // Coming back to the tab does not spend the owed start on a second one.
  tabReturn();
  await advance(t, 0);
  assert.equal(db.reads, 1);
  await advance(t, 30_000);
  assert.equal(db.reads, RETRY_DELAYS.length);
  assert.equal(out.ended, 1);
  assert.ok(storage.has("stydra-upgrade-started"), "reads of Free spent the mark a later mount waits on");
  host.unmount();
});

test("a remount with the mark gone still waits: the owed start is per mount", async (t) => {
  mockClock(t);
  freshTab("free");
  const first = home({ delays: RETRY_DELAYS, startWithoutMark: true });
  await advance(t, 0);
  first.host.unmount();
  const reads = db.reads;
  const second = home({ delays: RETRY_DELAYS, startWithoutMark: true });
  await advance(t, 0);
  assert.equal(db.reads, reads + 1, "the reload's home never asked");
  second.host.unmount();
});

test("no other screen is owed a start: without the flag and without a mark, nothing reads", async (t) => {
  mockClock(t);
  freshTab("free");
  const plain = home(undefined);
  await advance(t, 30_000);
  assert.equal(db.reads, 0, "an ordinary mount started a schedule");
  plain.host.unmount();
  const flagless = home({ delays: RETRY_DELAYS });
  await advance(t, 30_000);
  assert.equal(db.reads, 0, "delays alone started a schedule");
  assert.equal(flagless.out.ended, 0);
  flagless.host.unmount();
});
