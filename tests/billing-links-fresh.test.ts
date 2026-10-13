/**
 * Manage billing and Switch to Max open the payer's own portal from the moment
 * the purchase is noticed, and /settings keeps a billing link for a payer whose
 * plan has ended.
 *
 * The webhook stores `customer_portal_url` in the statement that sets the plan.
 * `usePlanRefresh` re-read the plan alone, and the home, /settings and /profile
 * each kept the link from their own first read, made before the webhook landed.
 * Measured in headless Chrome against a stand-in database, on the home at
 * `/?upgraded=1` and on /settings and /profile back from a checkout: the row
 * turned Pro with a signed link, the screen turned paid 4 to 6 seconds later,
 * and both billing links on it still went to the order-lookup form, with the
 * "enter the email you paid with" sentence under them, until a reload. That
 * form mails a sign-in link to whatever address is typed into it, which is no
 * use to somebody who paid with another one, and it is where "Switch to Max,
 * prorated" led in the session a student had just paid in.
 *
 * The first half runs the real hook, through the real Supabase client, against
 * the PostgREST stand-in in ./plan-refresh-stub.ts, whose row the test flips
 * the way the webhook would. The second half holds the wiring a hook test
 * cannot see: that the three screens hand the hook their setter, and what
 * /settings draws for a free row that still holds a link.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { hookHost } from "./hook-host";
import { closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import {
  USER, advance, db, freshTab, installPlanStub, listening, mockClock, removePlanStub, tabReturn,
} from "./plan-refresh-stub";
import { STALE_MS, markUpgradeStarted } from "../lib/plan-refresh";
import { usePlanRefresh, type PlanRefreshOptions } from "../lib/use-plan-refresh";
import { readPlan, readPlanAndPortal } from "../lib/profile";
import { loadSupabase } from "../lib/supabase-lazy";

before(installPlanStub);
after(removePlanStub);

/** A link Lemon Squeezy signed, as the webhook stores one. */
const PORTAL = "https://stydra.lemonsqueezy.com/billing?expires=4102444800&signature=abc";
const RESIGNED = "https://stydra.lemonsqueezy.com/billing?expires=4102531200&signature=def";

type Props = { userId: string; plan: string; options?: PlanRefreshOptions };

/** A screen on `plan` with the hook mounted, and everything the hook told it, in order. */
function screen(plan: string, wire: "wired" | "unwired" = "wired") {
  const told: string[] = [];
  const options: PlanRefreshOptions | undefined =
    wire === "wired" ? { onPortalUrl: (url) => void told.push(`url ${url}`) } : undefined;
  const host = hookHost((p: Props) => usePlanRefresh(p.userId, p.plan, (next) => void told.push(`plan ${next}`), p.options));
  host.render({ userId: USER, plan, options });
  return { told, host, options };
}

test("the read that notices the purchase asks for the billing link and hands it over first", async (t) => {
  mockClock(t);
  // Back from the checkout on a fresh page; the webhook has not landed.
  freshTab("free");
  markUpgradeStarted();
  const s = screen("free");
  await advance(t, 50);
  assert.ok(db.reads >= 1, "the hook never read the row after a checkout");
  assert.deepEqual(s.told, [], "a free row with no link is nothing to tell the screen");
  for (const columns of db.selects) {
    assert.deepEqual(
      columns.split(","), ["plan", "customer_portal_url"],
      "The hook's read is the only one made after the webhook lands. Without customer_portal_url " +
        "in it the screen turns paid holding the link it read before the purchase, which is none.",
    );
  }

  // The webhook: one statement, both columns.
  db.plan = "pro";
  db.portal = PORTAL;
  await advance(t, 3_000);
  assert.deepEqual(
    s.told, [`url ${PORTAL}`, "plan pro"],
    "The link goes to the screen before the plan, in the same turn: the render that first draws " +
      "Manage billing and Switch to Max is the one that needs it.",
  );
  s.host.unmount();
});

test("a row with no link, or an empty one, tells the screen nothing about links", async (t) => {
  mockClock(t);
  for (const stored of [null, ""]) {
    freshTab("free");
    markUpgradeStarted();
    const s = screen("free");
    await advance(t, 50);
    // A plan set by hand, or a row from before the webhook stored the link.
    db.plan = "pro";
    db.portal = stored;
    await advance(t, 3_000);
    assert.deepEqual(
      s.told, ["plan pro"],
      `A stored ${JSON.stringify(stored)} was handed to the screen. It would replace a link the ` +
        "screen's own read found with one that navigates nowhere.",
    );
    s.host.unmount();
  }
});

test("a failed read and a later row without the link leave the screen's link alone", async (t) => {
  mockClock(t);
  freshTab("pro");
  db.portal = PORTAL;
  const s = screen("pro");
  await advance(t, 50);
  assert.equal(db.reads, 0, "with no checkout behind it the hook has nothing to read on mount");

  // Back to the tab after a while, on a connection that drops the read.
  db.failNext = 1;
  await advance(t, STALE_MS + 1_000);
  tabReturn();
  await advance(t, 50);
  assert.equal(db.reads, 1);
  assert.deepEqual(s.told, [], "a read that failed said something about the link or the plan");

  // And again, to a row whose link is gone.
  db.portal = null;
  await advance(t, STALE_MS + 1_000);
  tabReturn();
  await advance(t, 50);
  assert.equal(db.reads, 2);
  assert.deepEqual(s.told, [], "a row without a link cleared the one the screen holds");
  s.host.unmount();
});

test("a link signed again reaches a screen whose plan has not moved", async (t) => {
  mockClock(t);
  // Lemon Squeezy signs the link for about a day and every subscription event
  // stores a new one: a tab left open over a renewal holds an expired link.
  freshTab("pro");
  db.portal = RESIGNED;
  const s = screen("pro");
  await advance(t, STALE_MS + 1_000);
  tabReturn();
  await advance(t, 50);
  assert.deepEqual(s.told, [`url ${RESIGNED}`], "only a read that moved the plan carried the link");
  s.host.unmount();
});

test("a new callback on a later render is the one called, and nothing is torn down for it", async (t) => {
  mockClock(t);
  freshTab("free");
  markUpgradeStarted();
  const s = screen("free");
  await advance(t, 50);
  const readsSoFar = db.reads;
  assert.equal(listening("click"), 1);

  // The home builds its options object on every render.
  const later: string[] = [];
  s.host.render({ userId: USER, plan: "free", options: { onPortalUrl: (url) => void later.push(url) } });
  await advance(t, 50);
  assert.equal(listening("click"), 1, "a new callback re-ran the effect");
  assert.equal(db.reads, readsSoFar, "a new callback restarted the post-checkout schedule, which reads at once");

  db.plan = "max";
  db.portal = PORTAL;
  await advance(t, 3_000);
  assert.deepEqual(later, [PORTAL], "the hook called the callback from its first render");
  assert.deepEqual(s.told, ["plan max"]);
  s.host.unmount();
});

test("a screen that draws no billing link passes nothing and is told its plan as before", async (t) => {
  mockClock(t);
  freshTab("free");
  markUpgradeStarted();
  const s = screen("free", "unwired");
  await advance(t, 50);
  db.plan = "pro";
  db.portal = PORTAL;
  await advance(t, 3_000);
  assert.deepEqual(s.told, ["plan pro"]);
  s.host.unmount();
});

test("the plan and the link come from one read, and a failed one is null, not a free row", async () => {
  freshTab("max");
  db.portal = PORTAL;
  const client = await loadSupabase();
  assert.deepEqual(await readPlanAndPortal(client, USER), { plan: "max", portalUrl: PORTAL });
  assert.equal(db.reads, 1, "two reads can straddle the webhook: a paid plan beside the link from before it");
  db.portal = "";
  assert.deepEqual(await readPlanAndPortal(client, USER), { plan: "max", portalUrl: null });
  db.failNext = 1;
  assert.equal(await readPlanAndPortal(client, USER), null);

  // `readPlan` is every other caller's, and still asks for the plan alone.
  db.selects = [];
  assert.equal(await readPlan(client, USER), "max");
  assert.deepEqual(db.selects, ["plan"]);
});

// ── the three screens ────────────────────────────────────────────────────

const HOME = withoutComments(src("app/signed-in-home.tsx"));
const SETTINGS = withoutComments(src("app/settings/page.tsx"));
const PROFILE = withoutComments(src("app/profile/page.tsx"));

/** The page's one `usePlanRefresh(…)` call, from the name to its closing paren. */
function hookCall(page: string): string {
  const hook = page.indexOf("usePlanRefresh(");
  return page.slice(hook, closeParen(page, hook + "usePlanRefresh".length));
}

test("the home, /settings and /profile hand the hook the setter of the link they draw", () => {
  for (const [name, page] of [["app/signed-in-home.tsx", HOME], ["app/settings/page.tsx", SETTINGS], ["app/profile/page.tsx", PROFILE]] as const) {
    const state = page.indexOf("const [portalUrl, setPortalUrl] = useState<string | null>(null);");
    assert.notEqual(state, -1, `${name} no longer keeps the billing link in state`);
    const hook = page.indexOf("usePlanRefresh(");
    assert.notEqual(hook, -1, `${name} no longer re-reads its plan`);
    assert.equal(page.indexOf("usePlanRefresh(", hook + 1), -1, `${name} mounts the hook once`);
    assert.ok(state < hook, `${name} declares setPortalUrl after the hook that is handed it`);
    const call = hookCall(page);
    assert.ok(
      call.includes("onPortalUrl: setPortalUrl"),
      `${name} draws managePlanUrl(portalUrl) and sets portalUrl once, from its own first read. ` +
        `Back from a checkout that read came before the webhook, so the links stay on the lookup form: ${call.replace(/\s+/g, " ").slice(0, 200)}`,
    );
    assert.ok(page.includes("managePlanUrl(portalUrl)"), `${name} draws a billing link`);
  }
});

test("the home passes the setter on a checkout arrival and on every other visit", () => {
  assert.match(
    hookCall(HOME),
    /fromCheckout \? \{\s*onPortalUrl: setPortalUrl,[\s\S]*startWithoutMark: true,\s*\} : \{ onPortalUrl: setPortalUrl \}\)$/,
    "The arrival is the visit that is waiting for a purchase, and a visit with no receipt is where a " +
      "student who paid in another tab comes back to: both need the link.",
  );
});

test("/settings gives a free account that still holds a billing link a way to it", () => {
  const blurb = SETTINGS.indexOf('{t("settings.upgradeBlurb")}');
  const paid = SETTINGS.indexOf("{isPlan(plan) && (", blurb);
  assert.ok(blurb > 0 && paid > blurb, "the billing card no longer has a free branch above its paid one");
  const free = SETTINGS.slice(blurb, paid);
  assert.ok(free.includes('<CheckoutLink plan="pro"'), "this is the branch a free account sees");

  const m = /\{portalUrl && \(\s*<>\s*(<NewTabLink\b[^>]*>)\s*\{t\("settings\.manageBilling"\)\}\s*<\/NewTabLink>\s*<BillingHint portalUrl=\{portalUrl\}/.exec(free);
  assert.ok(
    m,
    "A plan that ended (expired, unpaid, paused, refunded) reads as free while the row keeps its " +
      "billing link. The paid branch was this card's only route to the card-update page, so that " +
      "account had none. The link is drawn only for a row that holds one: an account that never " +
      "paid has nothing to manage.",
  );
  const link = m[1];
  assert.ok(link.includes("href={managePlanUrl(portalUrl)}"), "the link goes through managePlanUrl, which knows an expired signature");
  const cls = (/className="([^"]*)"/.exec(link)?.[1] ?? "").split(/\s+/);
  for (const c of ["relative", "tap", "tap-tall", "block", "w-fit"]) {
    assert.ok(cls.includes(c), `a 20px line of text under a thumb needs \`${c}\` for its 44px region: ${cls.join(" ")}`);
  }
  // Still exactly one in the paid branch and one beside Delete account.
  assert.equal(SETTINGS.split("managePlanUrl(portalUrl)").length - 1, 4);
});
