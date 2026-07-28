/**
 * The buttons that take money.
 *
 * A Lemon Squeezy checkout URL is matched back to an account by exactly one
 * thing: `checkout[custom][user_id]`. When it's missing the payment still goes
 * through, the webhook logs `unmatched` and answers 200
 * (app/api/webhooks/lemonsqueezy/route.ts), and the student who just paid is
 * still on the free plan. Nothing on either side reports a problem.
 *
 * Every upgrade button used to be written `userId ? withUser(...) : BARE`, at
 * eight places across five files. The fallback was one falsy id away, and on
 * /upload it wasn't a fallback at all — the branch that renders those buttons
 * ("you've used all your free packs") returned before the id was ever stored,
 * so the highest-intent click in the app was the one that couldn't be credited.
 *
 * Most of what follows is source guards. There is no DOM here, so the way to
 * pin "no screen can build that URL" is to check that no screen has the pieces.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { MANAGE_SUBSCRIPTION, checkoutUrl, type PaidPlan } from "../lib/checkout";
import { isBillingHref } from "../lib/plan-refresh";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const PLANS: PaidPlan[] = ["pro", "max"];

// ── The URL always carries the buyer ───────────────────────────────────────

test("every checkout URL names the buyer", () => {
  for (const plan of PLANS) {
    const url = new URL(checkoutUrl(plan, "user-123"));
    assert.equal(url.searchParams.get("checkout[custom][user_id]"), "user-123", plan);
  }
});

test("the two plans are different products", () => {
  // One typo'd base and every Max sale is a Pro subscription at a Max price.
  const [pro, max] = PLANS.map((p) => new URL(checkoutUrl(p, "u")).pathname);
  assert.notEqual(pro, max);
});

test("the email is optional, because a purchase can be matched without it", () => {
  const withEmail = new URL(checkoutUrl("pro", "u", "a@b.co"));
  assert.equal(withEmail.searchParams.get("checkout[email]"), "a@b.co");
  for (const empty of [null, undefined, ""]) {
    const url = new URL(checkoutUrl("pro", "u", empty));
    assert.equal(url.searchParams.has("checkout[email]"), false, String(empty));
    assert.equal(url.searchParams.get("checkout[custom][user_id]"), "u");
  }
});

test("an id with URL syntax in it survives the round trip", () => {
  // Supabase ids are UUIDs, but this is the last place a mangled one would be
  // noticed — it would arrive at the webhook as a user that doesn't exist.
  const id = "a b&c=d#e/f?g";
  assert.equal(new URL(checkoutUrl("pro", id)).searchParams.get("checkout[custom][user_id]"), id);
});

test("a checkout URL is recognised as billing, so the plan refreshes after it", () => {
  // lib/use-plan-refresh.ts starts its post-purchase poll off this predicate.
  for (const plan of PLANS) assert.ok(isBillingHref(checkoutUrl(plan, "u")), plan);
  assert.ok(isBillingHref(MANAGE_SUBSCRIPTION));
});

// ── No screen can build one without the buyer ──────────────────────────────

const APP_FILES = (() => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith(".tsx") || e.name.endsWith(".ts")) out.push(rel);
    }
  };
  walk("app");
  walk("components");
  return out;
})();

test("the checkout bases are reachable from exactly one file", () => {
  // The store URL is the thing that makes an unattributed link possible. If it
  // only exists in lib/checkout.ts, and the only export needs an id, then the
  // broken link can't be typed anywhere else.
  const offenders = APP_FILES.filter((f) => src(f).includes("lemonsqueezy.com/checkout"));
  assert.deepEqual(offenders, [], `these build a checkout URL by hand: ${offenders.join(", ")}`);
});

test("lib/checkout.ts exports no way to get a URL without a buyer", () => {
  const code = src("lib/checkout.ts");
  assert.ok(!/export\s+(const|let)\s+CHECKOUT_/.test(code), "a bare checkout URL is exported again");
  assert.match(code, /export function checkoutUrl\(\s*plan: PaidPlan,\s*userId: string/);
});

test("no screen renders a checkout anchor itself", () => {
  // The point of CheckoutLink is that the "we don't know who this is yet" case
  // is decided once. A screen calling checkoutUrl() directly has to decide it
  // again, and the last five that did all decided it the same wrong way.
  const offenders = APP_FILES.filter(
    (f) => f !== "components/CheckoutLink.tsx" && src(f).includes("checkoutUrl("),
  );
  assert.deepEqual(offenders, [], `these call checkoutUrl directly: ${offenders.join(", ")}`);
});

test("every upgrade button in the app is a CheckoutLink", () => {
  // Not a count — the count changes. What has to hold is that the files which
  // sell something import the component that knows how to.
  const selling = [
    "app/signed-in-home.tsx",
    "app/settings/page.tsx",
    "app/profile/page.tsx",
    "components/UpgradeWall.tsx",
    "components/UpgradePrompt.tsx",
    "components/UpgradeNudge.tsx",
  ];
  for (const f of selling) {
    const code = src(f);
    assert.match(code, /from "@\/components\/CheckoutLink"/, `${f} doesn't use CheckoutLink`);
    assert.match(code, /<CheckoutLink/, `${f} imports CheckoutLink but renders none`);
  }
});

// ── The unknown-buyer path ─────────────────────────────────────────────────

test("CheckoutLink resolves the session from local storage, not the network", () => {
  const code = src("components/CheckoutLink.tsx");
  assert.match(code, /auth\.getSession\(\)/);
  // getUser() is a round-trip that can transiently answer null. Here that would
  // send a signed-in student to the sign-in page in the middle of paying.
  assert.ok(!/auth\.getUser\(/.test(code), "CheckoutLink asks the network who the buyer is");
});

test("a buyer with no session is sent to sign in, not to checkout", () => {
  // There is nothing to attach the payment to yet. Taking the money first is
  // the exact failure this component exists to prevent.
  const code = src("components/CheckoutLink.tsx");
  assert.match(code, /\/auth\?redirect=\$\{encodeURIComponent\(/);
});

test("the click path doesn't try to open a tab after an await", () => {
  // A window opened after an await isn't a user gesture any more, so browsers
  // block it — the button would look broken. Same-tab navigation always works.
  const code = src("components/CheckoutLink.tsx");
  const onClickPath = code.slice(code.indexOf("const go ="), code.indexOf("if (userId)"));
  assert.ok(!/window\.open/.test(onClickPath), "the click path opens a popup");
  assert.match(onClickPath, /window\.location\.href =/);
});

test("the click path tells the plan poller a purchase started", () => {
  // use-plan-refresh spots a purchase by the href of the anchor clicked, and
  // this path has no anchor. Without the mark, someone coming back to a
  // bfcache-restored page still sees the Free badge they just paid to lose.
  const code = src("components/CheckoutLink.tsx");
  assert.match(code, /markUpgradeStarted\(\)/);
});

// ── The screen that hits the cap knows who hit it ──────────────────────────

test("/upload learns the buyer before the branch that sells to them", () => {
  const code = src("app/upload/page.tsx");
  const setId = code.indexOf("setUserId(uid)");
  const quotaBranch = code.indexOf('setQuota("free")');
  assert.ok(setId > 0 && quotaBranch > 0, "the upload quota branch moved");
  assert.ok(
    setId < quotaBranch,
    "the id is stored after the quota branch returns, so the upgrade buttons have no buyer",
  );
});

test("/solve reads the buyer from the session, not the network", () => {
  const code = src("app/solve/page.tsx");
  assert.ok(!/auth\.getUser\(/.test(code), "a transient null here is an unattributed checkout");
});
