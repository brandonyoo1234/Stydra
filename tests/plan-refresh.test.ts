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
  MARK_TTL_MS,
  RETRY_DELAYS,
  STALE_MS,
  UPGRADE_KEY,
  isBillingHref,
  isStale,
  markUpgradeStarted,
  takeUpgradeStarted,
} from "../lib/plan-refresh";
import { CHECKOUT_PRO, CHECKOUT_MAX, MANAGE_SUBSCRIPTION, checkoutWithUser } from "../lib/checkout";

const ROOT = join(import.meta.dirname, "..");

// ── Which links mean "a plan is about to change" ───────────────────────────

test("every link lib/checkout.ts hands out is recognised", () => {
  for (const href of [CHECKOUT_PRO, CHECKOUT_MAX, MANAGE_SUBSCRIPTION]) {
    assert.ok(isBillingHref(href), href);
  }
  // The links the app actually renders carry the buyer's id as query string.
  assert.ok(isBillingHref(checkoutWithUser(CHECKOUT_PRO, "u1", "a@b.co")));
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
    if (!src.includes("usePlanRefresh(")) missing.push(relative(ROOT, file));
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
  // readPlan answers null for "the query failed" and "free" for a real free
  // account. Collapsing those with `?? "free"` here would put the upgrade wall
  // in front of a paying subscriber whose connection blipped.
  assert.ok(!/readPlan\([^)]*\)[^;]*\?\?\s*"free"/.test(src), 'a failed read defaulted to "free"');
  assert.match(src, /next === null/, "the failed read is not distinguished at all");
});
