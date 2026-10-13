/**
 * /solve and the tutor drop their wall when the purchase lands.
 *
 * Both draw an amber box with a buy button when a month is spent, and the buy
 * button opens checkout in another tab. Neither listened for what happened
 * there: /solve read its allowance on mount and at Analyze, the tutor on mount
 * and at the next send. A student who paid came back to the box they had just
 * bought their way past, still selling.
 *
 * The tutor's wiring is run for real: the actual `usePlanRefresh`, given what
 * the tutor gives it, against the PostgREST stand-in in ./plan-refresh-stub.ts.
 * That each file holds that wiring is read from the file.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { useState } from "react";

import { hookHost } from "./hook-host";
import { USER, advance, db, freshTab, installPlanStub, mockClock, removePlanStub, tabReturn } from "./plan-refresh-stub";
import { markUpgradeStarted, upgradeStartedAt } from "../lib/plan-refresh";
import { usePlanRefresh } from "../lib/use-plan-refresh";
import { isPaid } from "../lib/paid-return";
import { liftsSolveWall } from "../lib/solve-wall";
import type { Allowance } from "../lib/usage-month";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const SOLVE = withoutComments(src("app/solve/page.tsx"));
const TUTOR = withoutComments(src("app/ai-tutor-chrome.tsx"));

before(installPlanStub);
after(removePlanStub);

test("the free wall on /solve is answered by any paid plan; the Pro wall only by a plan with no ceiling", () => {
  assert.equal(liftsSolveWall("free", "pro"), true);
  assert.equal(liftsSolveWall("free", "max"), true);
  assert.equal(liftsSolveWall("free", "free"), false, "a second read of Free took the wall down");
  assert.equal(liftsSolveWall("plan", "max"), true);
  assert.equal(liftsSolveWall("plan", "pro"), false, "Pro is the plan that hit the wall");
  assert.equal(liftsSolveWall("plan", "free"), false);
});

test("/solve listens for the plan, and a purchase clears the refusal and re-reads the month", () => {
  const at = SOLVE.indexOf("usePlanRefresh(userId, plan, (next) => {");
  assert.notEqual(at, -1, "/solve never hears that the plan changed");
  const body = SOLVE.slice(at, SOLVE.indexOf("\n  });", at));
  assert.match(body, /setPlan\(next\);/);
  assert.match(body, /if \(upsell && liftsSolveWall\(upsell, next\)\) setError\(null\);/, "the 403's wall outlives the purchase");
  // Dropped before the re-read: the old count belongs to the old ceiling.
  const dropped = body.indexOf("setUsage(null);");
  const reread = body.indexOf('readAllowance(supabase, userId, "solve", PLAN_SOLVE_QUOTA)');
  assert.ok(dropped !== -1 && reread > dropped, "the month is not dropped and read again against the new plan");
  assert.match(body, /if \(ask === allowanceAsk\.current\) setUsage\(allowance\);/);
});

test("the tutor listens for the plan, and a paid plan takes the count and its wall away", () => {
  assert.match(
    TUTOR,
    // What follows the count going is the refused question's Try again:
    // tests/tutor-wall-after-buy.test.ts.
    /usePlanRefresh\(userId, usage \? "free" : null, \(next\) => \{\s*if \(!isPaid\(next\)\) return;\s*setUsage\(null\);/,
    "the tutor never hears that the plan changed",
  );
  // The wall is drawn from the count and nothing else, so no count is no wall.
  assert.match(TUTOR, /usage\.used >= usage\.quota/);
});

/** The tutor's own wiring, around the real hook. */
function tutor(initial: Allowance | null) {
  const host = hookHost((p: { userId: string | null }) => {
    const [usage, setUsage] = useState<Allowance | null>(initial);
    usePlanRefresh(p.userId, usage ? "free" : null, (next) => {
      if (isPaid(next)) setUsage(null);
    });
    return usage;
  });
  host.render({ userId: USER });
  return host;
}

test("back from checkout with the tutor at 10/10: the count goes on the first read that finds Pro", async (t) => {
  mockClock(t);
  freshTab("free");
  const open = tutor({ used: 10, quota: 10 });
  await advance(t, 0);
  assert.deepEqual(open.flush(), { used: 10, quota: 10 });

  // The buy button under the wall opened checkout in another tab and marked
  // this one. The webhook lands while the student is over there.
  markUpgradeStarted();
  db.plan = "pro";
  tabReturn();
  await advance(t, 0);
  assert.equal(open.flush(), null, "the wall is still up after the first poll back from checkout");
  assert.equal(upgradeStartedAt(), null, "the mark outlived the purchase");
  open.unmount();
});

test("the webhook is late: the tutor's wall holds on Free and goes on the poll that finds Pro", async (t) => {
  mockClock(t);
  freshTab("free");
  const open = tutor({ used: 10, quota: 10 });
  await advance(t, 0);
  markUpgradeStarted();
  tabReturn();
  await advance(t, 0);
  assert.deepEqual(open.flush(), { used: 10, quota: 10 }, "a read of Free took the count away");
  db.plan = "pro";
  await advance(t, 2_000);
  assert.equal(open.flush(), null);
  const reads = db.reads;
  await advance(t, 30_000);
  assert.equal(db.reads, reads, "the tutor kept polling after the purchase landed");
  open.unmount();
});

test("a tutor with no count (paid, or a count that did not come back) is left alone by a read of Free", async (t) => {
  mockClock(t);
  freshTab("free");
  const open = tutor(null);
  await advance(t, 11_000);
  tabReturn();
  await advance(t, 0);
  assert.equal(open.flush(), null);
  open.unmount();
});
