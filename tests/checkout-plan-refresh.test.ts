/**
 * A student back from the checkout on /upgrade or the dashboard sees the Pro
 * they paid for, even when the page's first plan read beat the webhook.
 *
 * Both screens hold `plan` at null until their own profile read answers, and
 * set `userId` before that read — so the post-checkout schedule in
 * `usePlanRefresh` starts first, and its first read (delay 0) races the page's.
 * Handed null, the hook took that read's "free" for the purchase landing:
 * cleared the mark, stopped polling, and the Pro that landed seconds later was
 * never read. Home had the fix; these two did not.
 *
 * Run for real: the actual hook, the actual Supabase client and `readPlan`,
 * against the PostgREST stand-in in ./plan-refresh-stub.ts, whose answer the
 * test flips the way the webhook would. Only the browser's globals, the
 * database and the clock are ours: node:test's mock timers run the schedule's
 * seconds in milliseconds, where this file used to wait them out for real.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hookHost } from "./hook-host";
import { withoutComments } from "./strip-comments";
import { USER, advance, db, freshTab, installPlanStub, mockClock, removePlanStub } from "./plan-refresh-stub";
import { useCheckoutPlanRefresh } from "../app/upgrade/use-checkout-plan";
import { markUpgradeStarted, upgradeStartedAt } from "../lib/plan-refresh";

const ROOT = new URL("../", import.meta.url);
const read = (p: string) => withoutComments(readFileSync(new URL(p, ROOT), "utf8"));

before(installPlanStub);
after(removePlanStub);

type Props = { userId: string | null; plan: string | null };

test("a Pro that lands after the page's first read still reaches the screen", async (t) => {
  mockClock(t);
  // The student pressed a buy button, paid in the checkout, and is back on a
  // fresh page. The webhook has not landed yet.
  freshTab("free");
  markUpgradeStarted();
  const told: string[] = [];
  const onPlan = (p: string) => void told.push(p);
  const host = hookHost((p: Props) => useCheckoutPlanRefresh(p.userId, p.plan, onPlan));

  // The session read answered, the profile read has not: userId, no plan.
  host.render({ userId: USER, plan: null });
  await advance(t, 0);
  assert.ok(db.reads >= 1, "the hook never read the plan after a checkout");
  await advance(t, 50);
  assert.deepEqual(told, [], "the first read's Free was taken for the purchase landing");
  assert.notEqual(upgradeStartedAt(), null, "the checkout mark was cleared before anything was bought");

  // The page's own read lands: Free. Then the webhook does.
  host.render({ userId: USER, plan: "free" });
  db.plan = "pro";
  // The schedule's next read is 2 s after the first; the old real-time bound was 3 s.
  await advance(t, 3_000);
  assert.ok(told.length > 0, "the Pro that landed after the first read was never read");
  assert.deepEqual(told, ["pro"]);
  assert.equal(upgradeStartedAt(), null, "the mark outlived the purchase it was waiting for");
  host.unmount();
});

test("a screen whose own plan read failed is told a paid plan and nothing else", async (t) => {
  mockClock(t);
  freshTab("free");
  markUpgradeStarted();
  const told: string[] = [];
  const host = hookHost((p: Props) => useCheckoutPlanRefresh(p.userId, p.plan, (x) => void told.push(x)));
  // `null` for good: the dashboard's nudge stays hidden on it, and /upgrade
  // shows its retry. A Free from the hook would not be wrong, but it is not
  // what the screen is waiting for.
  host.render({ userId: USER, plan: null });
  await advance(t, 0);
  assert.ok(db.reads >= 1);
  await advance(t, 50);
  assert.deepEqual(told, []);
  db.plan = "max";
  await advance(t, 3_000);
  assert.ok(told.length > 0, "a paid plan was not reported to a screen with no plan");
  assert.deepEqual(told, ["max"]);
  host.unmount();
});

test("/upgrade and the dashboard watch the plan through it", () => {
  for (const page of ["app/upgrade/page.tsx", "app/dashboard/page.tsx"]) {
    const src = read(page);
    assert.match(src, /useCheckoutPlanRefresh\(userId, plan, setPlan\)/, `${page} doesn't use useCheckoutPlanRefresh`);
    assert.doesNotMatch(src, /\busePlanRefresh\(/, `${page} still hands usePlanRefresh a null plan`);
  }
});
