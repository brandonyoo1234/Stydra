/**
 * Back from the checkout, a screen waits for a plan above the one the student
 * left with — whatever plan the screen happens to be holding when it asks.
 *
 * `usePlanRefresh` used to count any answer that differed from the plan it was
 * handed as the purchase landing: it cleared the checkout mark and stopped
 * polling. Seven screens hand it `null` until their own read answers (pack,
 * notes, deepdive, podcast, voice-tutor) or a "free" that is only a starting
 * value (settings, profile). A student coming back from the checkout to one of
 * them, on a fresh page, had the hook's first read race the webhook: its "free"
 * was taken for the purchase, the mark went, and the Pro that landed seconds
 * later was never read. A Pro student buying Max had the same thing happen on
 * the first "pro".
 *
 * The hook now records the plan the student had when they left, beside the
 * mark, and while the mark stands only a higher plan than that counts.
 *
 * Run for real: the actual hook, inside a screen that keeps its plan in state
 * the way the pages do, reading through the actual Supabase client and
 * `readPlan`, against the PostgREST stand-in in ./plan-refresh-stub.ts. The
 * clock is node:test's mock, so the ~29-second schedule runs in milliseconds.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { useState } from "react";

import { hookHost } from "./hook-host";
import {
  USER,
  advance,
  db,
  freshTab,
  installPlanStub,
  mockClock,
  press,
  removePlanStub,
  settle,
  tabReturn,
} from "./plan-refresh-stub";
import { MARK_TTL_MS, markUpgradeStarted, upgradeStartedAt } from "../lib/plan-refresh";
import { markArrivedFromCheckout, usePlanRefresh } from "../lib/use-plan-refresh";

before(installPlanStub);
after(removePlanStub);

const CHECKOUT = "https://stydra.lemonsqueezy.com/checkout/buy/abc?checkout[custom][user_id]=x";

/** A screen that holds its plan in state, starting at `initial`, the way the pages do. */
function screen(initial: string | null) {
  const told: string[] = [];
  let own: (plan: string) => void = () => {};
  const host = hookHost((p: { userId: string | null }) => {
    const [plan, setPlan] = useState<string | null>(initial);
    own = setPlan;
    usePlanRefresh(p.userId, plan, (next) => {
      told.push(next);
      setPlan(next);
    });
    return plan;
  });
  host.render({ userId: USER });
  return {
    told,
    /** What the screen shows now, after any state the hook set. */
    shows: () => host.flush(),
    /** The screen's own read of the plan, not the hook's: settings and profile make one. */
    learns: (plan: string) => {
      own(plan);
      host.flush();
    },
    unmount: () => host.unmount(),
  };
}

/** The student, on a screen that knows they are on `plan`, presses a buy link and leaves. */
async function leaveForCheckout(plan: string): Promise<void> {
  const page = screen(plan);
  await settle();
  press(CHECKOUT);
  assert.notEqual(upgradeStartedAt(), null, "the press did not mark the checkout");
  page.unmount();
}

// null: pack, notes, deepdive, podcast, voice-tutor. "free": settings, profile.
for (const holding of [null, "free"] as const) {
  test(`Free → Pro on a fresh screen holding ${holding === null ? "null" : '"free"'}: the Pro that lands after the first read is the one reported`, async (t) => {
    mockClock(t);
    freshTab("free");
    await leaveForCheckout("free");

    // Back on a fresh page; the webhook has not landed.
    const back = screen(holding);
    await advance(t, 0);
    assert.equal(db.reads, 1, "the hook did not read the plan on the way back from checkout");
    assert.notEqual(upgradeStartedAt(), null, "the first read's Free was taken for the purchase landing");
    assert.equal(back.shows(), "free");

    // The webhook lands. The next read in the schedule finds it.
    db.plan = "pro";
    await advance(t, 2_000);
    assert.equal(back.shows(), "pro", "the Pro that landed after the first read never reached the screen");
    assert.deepEqual(back.told.filter((p) => p !== "free"), ["pro"]);
    assert.equal(upgradeStartedAt(), null, "the mark outlived the purchase it was waiting for");

    // And the schedule stopped there.
    const reads = db.reads;
    await advance(t, 30_000);
    assert.equal(db.reads, reads, "the hook kept polling after the purchase landed");
    back.unmount();
  });
}

for (const holding of [null, "free"] as const) {
  test(`Pro → Max on a fresh screen holding ${holding === null ? "null" : '"free"'}: the first "pro" is not the purchase`, async (t) => {
    mockClock(t);
    freshTab("pro");
    await leaveForCheckout("pro");

    const back = screen(holding);
    await advance(t, 0);
    assert.equal(db.reads, 1);
    assert.notEqual(upgradeStartedAt(), null, "the Pro the student already had was taken for the Max they bought");
    assert.equal(back.shows(), "pro", "the screen was not told the plan it read");

    db.plan = "max";
    await advance(t, 2_000);
    assert.equal(back.shows(), "max", "the Max that landed was never read");
    assert.equal(upgradeStartedAt(), null);
    back.unmount();
  });
}

test("a failed read reports nothing and the wait carries on to the purchase", async (t) => {
  mockClock(t);
  freshTab("free");
  await leaveForCheckout("free");

  db.failNext = 2;
  const back = screen(null);
  await advance(t, 0);
  assert.equal(db.reads, 1);
  assert.deepEqual(back.told, [], "a failed read told the screen something");
  assert.equal(back.shows(), null);
  assert.notEqual(upgradeStartedAt(), null, "a failed read ended the wait");

  await advance(t, 2_000);
  assert.equal(db.reads, 2);
  assert.deepEqual(back.told, [], "a second failed read told the screen something");

  db.plan = "pro";
  await advance(t, 4_000);
  assert.equal(db.reads, 3);
  assert.equal(back.shows(), "pro");
  assert.equal(upgradeStartedAt(), null);
  back.unmount();
});

test("a mark older than its hour starts no wait, and the plan it recorded is forgotten with it", async (t) => {
  mockClock(t);
  freshTab("pro");
  await leaveForCheckout("pro");

  // They never finished. An hour and a minute later, a fresh page.
  await advance(t, MARK_TTL_MS + 60_000, 60_000);
  assert.equal(upgradeStartedAt(), null);
  const back = screen(null);
  await advance(t, 30_000);
  assert.equal(db.reads, 0, "an expired mark started the post-checkout schedule");

  // An ordinary tab return once the screen's plan is stale reads it once, and
  // what it reads is simply the plan — not something measured against the
  // plan the expired mark had recorded.
  tabReturn();
  await advance(t, 0);
  assert.equal(db.reads, 1);
  assert.equal(back.shows(), "pro");

  // A second checkout, from a screen that knows they are on Free now, records
  // Free — not the Pro the expired one left behind.
  db.plan = "free";
  back.unmount();
  await leaveForCheckout("free");
  const again = screen(null);
  db.reads = 0;
  await advance(t, 0);
  assert.equal(db.reads, 1);
  db.plan = "pro";
  await advance(t, 2_000);
  assert.equal(again.shows(), "pro", "the Pro was measured against the expired mark's plan");
  assert.equal(upgradeStartedAt(), null);
  again.unmount();
});

test("the press records the highest plan any screen in the tab knew, not the shell's starting Free", async (t) => {
  mockClock(t);
  freshTab("pro");
  // The root layout's wrapper mounts one beside the page. Its plan starts at
  // "free"; the page's own read says "pro".
  const wrapper = screen("free");
  const page = screen("pro");
  await settle();
  press(CHECKOUT);
  wrapper.unmount();
  page.unmount();

  const back = screen(null);
  await advance(t, 0);
  assert.notEqual(upgradeStartedAt(), null, "the wrapper's Free was recorded over the page's Pro");
  db.plan = "max";
  await advance(t, 2_000);
  assert.equal(back.shows(), "max");
  back.unmount();
});

test("a mark written without a press — the /?upgraded=1 arrival — records the plan on first sight", async (t) => {
  mockClock(t);
  freshTab("free");
  // app/signed-in-home.tsx writes the mark itself, before the hook looks.
  markUpgradeStarted();
  const home = screen(null);
  await advance(t, 0);
  assert.equal(db.reads, 1);
  assert.notEqual(upgradeStartedAt(), null, "the first Free was taken for the purchase");
  db.plan = "pro";
  await advance(t, 2_000);
  assert.equal(home.shows(), "pro");
  assert.equal(upgradeStartedAt(), null);
  home.unmount();
});

test("a mark written by a buy button that is not a link records the plan the open screen knows", async (t) => {
  mockClock(t);
  freshTab("pro");
  // A Pro student on a screen that has read its plan presses CheckoutLink's
  // button form, which writes the mark itself and opens the checkout. There
  // is no anchor, so no press listener records anything.
  const page = screen("pro");
  await advance(t, 0);
  markUpgradeStarted();
  // Back on the tab.
  tabReturn();
  await advance(t, 0);
  assert.equal(db.reads, 1);
  assert.notEqual(upgradeStartedAt(), null, "the Pro the student already had was taken for the Max they bought");
  db.plan = "max";
  await advance(t, 2_000);
  assert.equal(page.shows(), "max");
  assert.equal(upgradeStartedAt(), null);
  page.unmount();
});

test("Pro → Max in a webview: the /?upgraded=1 arrival after a long checkout keeps the Pro the press recorded", async (t) => {
  mockClock(t);
  freshTab("pro");
  // In an in-app browser the buy link is a same-tab anchor, so the press, the
  // checkout and Lemon Squeezy's confirmation button all happen in this tab.
  const wrapper = screen("free");
  const page = screen("pro");
  await settle();
  press(CHECKOUT);
  wrapper.unmount();
  page.unmount();

  // Three minutes at the checkout: longer than any slack between a press and
  // its own re-mark.
  await advance(t, 180_000, 60_000);

  // Back at /?upgraded=1. Home writes the arrival mark before the hook looks;
  // the root layout's wrapper starts at "free" before its read, and home is
  // handed "free" on an arrival.
  markArrivedFromCheckout();
  const shell = screen("free");
  const home = screen("free");
  await advance(t, 0);
  assert.notEqual(upgradeStartedAt(), null, "the Pro the student already had was taken for the Max they bought");
  assert.equal(home.shows(), "pro");

  db.plan = "max";
  await advance(t, 30_000);
  assert.equal(home.shows(), "max", "the Max bought in the webview never reached the screen");
  assert.equal(shell.shows(), "max");
  assert.equal(upgradeStartedAt(), null);
  shell.unmount();
  home.unmount();
});

test("a plan recorded for an earlier checkout is not the plan a later one left with", async (t) => {
  mockClock(t);
  freshTab("free");
  // On Free, a buy link opens the checkout in a new tab; this screen stays
  // mounted, waits out its schedule on Free, and the checkout is abandoned.
  // The mark and the Free it recorded stand for the rest of the hour.
  const page = screen("free");
  await settle();
  press(CHECKOUT);
  await advance(t, 60_000);
  assert.notEqual(upgradeStartedAt(), null);

  // Pro is bought on another device, and this screen learns it from its own
  // read of the profile, the way settings and profile do.
  db.plan = "pro";
  page.learns("pro");
  await advance(t, 4 * 60_000, 60_000);

  // Then CheckoutLink's button form, which writes a new mark itself and has no
  // anchor for the press listener to see. Back on the tab:
  markUpgradeStarted();
  tabReturn();
  await advance(t, 0);
  assert.notEqual(upgradeStartedAt(), null, "the Pro was measured against the abandoned checkout's Free");

  db.plan = "max";
  await advance(t, 30_000);
  assert.equal(page.shows(), "max", "the Max never reached the screen");
  assert.equal(upgradeStartedAt(), null);
  page.unmount();
});
