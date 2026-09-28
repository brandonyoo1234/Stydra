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
 * against a PostgREST stub on `fetch` whose answer the test flips the way the
 * webhook would. Only the browser's globals and the database are ours.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hookHost } from "./hook-host";
import { withoutComments } from "./strip-comments";

const USER = "33333333-3333-4333-8333-333333333333";
const ROOT = new URL("../", import.meta.url);
const read = (p: string) => withoutComments(readFileSync(new URL(p, ROOT), "utf8"));

/** What the database says the plan is; the webhook is `db.plan = "pro"`. */
const db = { plan: "free", reads: 0 };
const realFetch = globalThis.fetch;
const saved: Record<string, unknown> = {};

before(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.stub.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-publishable";
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== "supabase.stub.test") throw new Error(`unexpected request to ${url.origin}`);
    if (url.pathname === "/rest/v1/profiles") {
      db.reads++;
      return new Response(JSON.stringify([{ plan: db.plan }]), {
        status: 200,
        headers: { "content-type": "application/json", "content-range": "0-0/1" },
      });
    }
    return new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  // The client is built and its auth settled while there is no `window`, so it
  // takes itself for a server and starts no refresh timer that would outlive
  // the test. The hook reaches the same module instance through loadSupabase.
  const { supabase } = await import("../lib/supabase");
  await supabase.auth.getSession();

  for (const k of ["window", "document", "sessionStorage"]) saved[k] = (globalThis as Record<string, unknown>)[k];
  const store = new Map<string, string>();
  const listeners = { addEventListener() {}, removeEventListener() {} };
  Object.assign(globalThis, {
    window: listeners,
    document: { ...listeners, visibilityState: "visible" },
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
    },
  });
});

after(() => {
  globalThis.fetch = realFetch;
  for (const [k, v] of Object.entries(saved)) (globalThis as Record<string, unknown>)[k] = v;
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(ok: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await wait(10);
  return ok();
}

test("a Pro that lands after the page's first read still reaches the screen", async () => {
  const { useCheckoutPlanRefresh } = await import("../app/upgrade/use-checkout-plan");
  const { markUpgradeStarted, upgradeStartedAt } = await import("../lib/plan-refresh");

  // The student pressed a buy button, paid in the checkout, and is back on a
  // fresh page. The webhook has not landed yet.
  db.plan = "free";
  db.reads = 0;
  markUpgradeStarted();
  const told: string[] = [];
  const onPlan = (p: string) => void told.push(p);
  type Props = { userId: string | null; plan: string | null };
  const host = hookHost((p: Props) => useCheckoutPlanRefresh(p.userId, p.plan, onPlan));

  // The session read answered, the profile read has not: userId, no plan.
  host.render({ userId: USER, plan: null });
  assert.ok(await until(() => db.reads >= 1, 1_000), "the hook never read the plan after a checkout");
  await wait(50);
  assert.deepEqual(told, [], "the first read's Free was taken for the purchase landing");
  assert.notEqual(upgradeStartedAt(), null, "the checkout mark was cleared before anything was bought");

  // The page's own read lands: Free. Then the webhook does.
  host.render({ userId: USER, plan: "free" });
  db.plan = "pro";
  assert.ok(await until(() => told.length > 0, 3_000), "the Pro that landed after the first read was never read");
  assert.deepEqual(told, ["pro"]);
  assert.equal(upgradeStartedAt(), null, "the mark outlived the purchase it was waiting for");
  host.unmount();
});

test("a screen whose own plan read failed is told a paid plan and nothing else", async () => {
  const { useCheckoutPlanRefresh } = await import("../app/upgrade/use-checkout-plan");
  const { markUpgradeStarted } = await import("../lib/plan-refresh");

  db.plan = "free";
  db.reads = 0;
  markUpgradeStarted();
  const told: string[] = [];
  type Props = { userId: string | null; plan: string | null };
  const host = hookHost((p: Props) => useCheckoutPlanRefresh(p.userId, p.plan, (x) => void told.push(x)));
  // `null` for good: the dashboard's nudge stays hidden on it, and /upgrade
  // shows its retry. A Free from the hook would not be wrong, but it is not
  // what the screen is waiting for.
  host.render({ userId: USER, plan: null });
  assert.ok(await until(() => db.reads >= 1, 1_000));
  await wait(50);
  assert.deepEqual(told, []);
  db.plan = "max";
  assert.ok(await until(() => told.length > 0, 3_000), "a paid plan was not reported to a screen with no plan");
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
