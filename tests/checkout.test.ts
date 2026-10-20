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

import { DISCOUNT_CODE, DISCOUNT_PERCENT, MANAGE_SUBSCRIPTION, YEARLY_AVAILABLE, billingFor, checkoutUrl, managePlanUrl, type PaidPlan } from "../lib/checkout";
import { isBillingHref } from "../lib/plan-refresh";
import { withoutComments } from "./strip-comments";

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

test("the browser's user agent rides through the checkout, capped, and only when given", () => {
  const ua = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148";
  const url = new URL(checkoutUrl("pro", "u", null, { ua }));
  assert.equal(url.searchParams.get("checkout[custom][ua]"), ua);
  for (const empty of [null, undefined, "", "  "]) {
    assert.equal(new URL(checkoutUrl("pro", "u", null, { ua: empty })).searchParams.has("checkout[custom][ua]"), false, String(empty));
  }
  const long = new URL(checkoutUrl("pro", "u", null, { ua: "x".repeat(5_000) }));
  assert.equal(long.searchParams.get("checkout[custom][ua]")!.length, 400);
  // The bare URL, with no meta at all, is the string it has always been.
  assert.equal(checkoutUrl("pro", "u"), checkoutUrl("pro", "u", null, {}));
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

// ── Yearly, the variant that may not exist yet ─────────────────────────────

/**
 * The year is sold by a Lemon Squeezy variant somebody has to create in a
 * dashboard, so the code ships before the store does and has to be harmless in
 * between. These pin the gate rather than the URL: there is nothing to assert
 * about a link that is not configured on the machine running this.
 */
test("the yearly base is read from the environment, never exported, and only counts as https", () => {
  const code = src("lib/checkout.ts");
  // The whole `process.env.NEXT_PUBLIC_…` expression: that literal form is
  // what Next substitutes into the bundle, and anything assembled reads as
  // undefined in a browser — which here would silently retire the yearly plan.
  assert.match(code, /process\.env\.NEXT_PUBLIC_CHECKOUT_PRO_YEARLY/,
    "the yearly checkout stopped being read from the environment");
  assert.ok(!/export\s+(const|let)\s+PRO_YEARLY_BASE/.test(code),
    "the yearly base is exported, so a page can build a checkout with no buyer on it");
  assert.equal(typeof YEARLY_AVAILABLE, "boolean");
  assert.equal(
    YEARLY_AVAILABLE,
    (process.env.NEXT_PUBLIC_CHECKOUT_PRO_YEARLY ?? "").trim().startsWith("https://"),
    "a half-configured yearly variable reads as a plan for sale",
  );
});

test("a yearly ask is only honoured where a yearly variant exists", () => {
  assert.equal(billingFor("pro"), "monthly", "the default stopped being the month");
  assert.equal(billingFor("pro", "monthly"), "monthly");
  assert.equal(billingFor("pro", "yearly"), YEARLY_AVAILABLE ? "yearly" : "monthly");
  assert.equal(billingFor("max", "yearly"), "monthly", "Max has no yearly variant to send anyone to");

  // Whatever the answer, the URL agrees with it — and carries the same buyer,
  // email and discount either way. A yearly checkout missing the id is the
  // same unmatched payment this whole file is about.
  const monthly = new URL(checkoutUrl("pro", "u", "a@b.co"));
  const yearly = new URL(checkoutUrl("pro", "u", "a@b.co", undefined, "yearly"));
  assert.deepEqual([...yearly.searchParams], [...monthly.searchParams], "the yearly checkout lost a parameter");
  assert.equal(
    yearly.origin === monthly.origin && yearly.pathname === monthly.pathname,
    !YEARLY_AVAILABLE,
    YEARLY_AVAILABLE ? "the yearly ask opened the monthly variant" : "an unconfigured yearly ask left the monthly variant",
  );
  assert.equal(checkoutUrl("max", "u", null, undefined, "yearly"), checkoutUrl("max", "u"),
    "Max was sent to a variant that does not exist");
});

// ── The discount, the only parameter here that isn't about the buyer ────────

/**
 * `checkout[discount_code]` is the one revenue-bearing thing on this URL and it
 * shipped with nothing checking it. Nowhere in the app is a student asked to
 * type a code — the advert promises the launch discount and the URL is the
 * whole mechanism — so a parameter that stops being set means the buyer meets
 * the full price at the form having been told otherwise. There is no error in
 * that failure: a checkout with no discount is a perfectly working checkout.
 */
test("the checkout URL carries whatever discount is running", () => {
  for (const plan of PLANS) {
    const params = new URL(checkoutUrl(plan, "u")).searchParams;
    if (DISCOUNT_CODE) {
      assert.equal(params.get("checkout[discount_code]"), DISCOUNT_CODE, plan);
    } else {
      // Off is an empty env value, and off means the parameter is absent — not
      // present and empty, which Lemon Squeezy reads as a code that isn't real.
      assert.equal(params.has("checkout[discount_code]"), false, plan);
    }
  }
});

test("the discount belongs to the checkout, not to whoever opens it", () => {
  // Every other parameter on this URL identifies a buyer. This one is the same
  // for all of them, and it has to be: the price in the advert is the price a
  // stranger gets, and none of the tracking fields is allowed to change it.
  const codeOn = (url: string) => new URL(url).searchParams.get("checkout[discount_code]");
  const expected = DISCOUNT_CODE || null;
  assert.equal(codeOn(checkoutUrl("pro", "u")), expected);
  assert.equal(codeOn(checkoutUrl("max", "u")), expected);
  assert.equal(
    codeOn(checkoutUrl("pro", "someone-else", "a@b.co", { fbp: "fb.1.700.abc", fbc: "fb.1.700.xyz", ua: "iPhone" })),
    expected,
  );
});

test("the percent a page may quote switches off with the code it describes", () => {
  // Both are module constants read from the environment at import, so there is
  // no flipping them in-process; the pin is the expression. The hazard is a
  // deploy that empties NEXT_PUBLIC_LS_DISCOUNT_CODE and leaves the percent at
  // 30 — every sentence quoting the number would go on promising a discount no
  // checkout applies, which is the one thing MONETIZATION-DECISION.md's rule
  // about keeping the code out of app copy cannot protect against on its own.
  assert.equal(typeof DISCOUNT_CODE, "string");
  assert.equal(typeof DISCOUNT_PERCENT, "number");
  const code = src("lib/checkout.ts");
  // `??` and not `||`, which is what makes an empty string the off switch
  // rather than another way of asking for the default.
  assert.match(code, /export const DISCOUNT_CODE = process\.env\.NEXT_PUBLIC_LS_DISCOUNT_CODE \?\? /);
  assert.match(code, /export const DISCOUNT_PERCENT = DISCOUNT_CODE\s*\?[\s\S]{0,200}?:\s*0;/);
  if (DISCOUNT_CODE) {
    assert.ok(
      Number.isInteger(DISCOUNT_PERCENT) && DISCOUNT_PERCENT > 0 && DISCOUNT_PERCENT < 100,
      `a code is running and DISCOUNT_PERCENT is ${DISCOUNT_PERCENT}, which is not a discount`,
    );
  } else {
    assert.equal(DISCOUNT_PERCENT, 0);
  }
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
    "components/OnboardingPlans.tsx",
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
  // Through the shared builder, and with `hereNow()` rather than a bare /auth:
  // the pricing card they clicked is on a page, and signing in has to come back
  // to it or the purchase they started is one they have to find again.
  assert.match(code, /window\.location\.href = signInHref\(hereNow\(\)\)/);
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
  // PREMISE UPDATED: the branch used to be marked by a bare `setQuota("free")`
  // written beside the sentence. The two are one call now — the sentence and
  // the offer it carries are written together, because they are drawn as
  // different boxes and an offer that outlives its sentence lands on the wrong
  // one. Same branch, same order, one statement.
  const quotaBranch = code.search(/setError\([^;]*,\s*"free"\)/);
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

// ── The other money button: switching a plan somebody already pays for ─────
//
// A subscriber changing tiers doesn't go through checkout — a second checkout
// would charge them twice for overlapping months. They go to Lemon Squeezy's
// customer portal, which prorates. There are two URLs that could mean "the
// portal", and only one of them is a link:
//
//   customer_portal_url  — signed, per-subscription, stored on the profile by
//                          the webhook. Opens on their subscription with the
//                          plan switch right there.
//   MANAGE_SUBSCRIPTION  — /my-orders. Asks for an email address and mails back
//                          a signed link, so the upgrade finishes in an inbox
//                          rather than in the tab they're standing in.
//
// The wall on /podcast and the paid-cap prompt on /solve used the second one
// unconditionally — the two highest-intent upgrade moments in the app, both
// handed a form by a product that already had the link.

// A moment to stand at, so the assertions about expiry are about the link and
// not about the day the suite is run.
const NOW = 1_700_000_000_000;

/** A signed portal link that stops working at `atMs`, in Lemon Squeezy's shape. */
function portalExpiringAt(atMs: number): string {
  return `https://stydra.lemonsqueezy.com/billing?expires=${Math.floor(atMs / 1_000)}&signature=abc`;
}

/**
 * The stored portal link, live.
 *
 * This fixture used to be written `expires=1` — a link signed for one second
 * past the epoch — and the test below asserted it was handed straight to a
 * subscriber. That was the defect in miniature: `urls.customer_portal` is
 * pre-signed for twenty-four hours, the webhook rewrites the column only at
 * renewal, and nothing read the window. The premise of the test has not
 * changed and neither has its assertion; the fixture is now a link that is
 * actually signed, because a link that is not is the case two tests down.
 *
 * Dated from the real clock rather than from NOW, so the calls that let
 * `managePlanUrl` read its own default still mean what they say.
 */
const PORTAL = portalExpiringAt(Date.now() + 12 * 60 * 60 * 1_000);

test("a subscriber is sent to their own subscription, not to a lookup form", () => {
  assert.equal(managePlanUrl(PORTAL), PORTAL);
});

test("a portal link past its signed window is not offered", () => {
  // Lemon Squeezy signs urls.customer_portal for twenty-four hours from the
  // request that produced it, and the only thing that ever replaces the stored
  // copy is the next applied subscription webhook — once a month, at renewal.
  // So for most of a month this was a URL Lemon Squeezy refuses, sitting under
  // "Cancel any time from your account" and standing as the only Pro-to-Max
  // path in the app.
  const dead = portalExpiringAt(NOW - 60 * 1_000);
  assert.equal(managePlanUrl(dead, NOW), MANAGE_SUBSCRIPTION);
  // And what it falls back to is still a billing href, so the plan poll in
  // lib/use-plan-refresh.ts still starts on the click.
  assert.ok(isBillingHref(managePlanUrl(dead, NOW)));
});

test("a link that expires between the tap and the page is not offered either", () => {
  // The signature is checked when the link opens, not when it renders. Half a
  // minute of window left, minus a page load and whatever the phone's clock is
  // wrong by, is a link that fails on arrival — and failing on arrival is
  // worse than the form, because the form works.
  assert.equal(managePlanUrl(portalExpiringAt(NOW + 30 * 1_000), NOW), MANAGE_SUBSCRIPTION);
  const live = portalExpiringAt(NOW + 10 * 60 * 1_000);
  assert.equal(managePlanUrl(live, NOW), live, "a link with real time left was thrown away");
});

test("an expiry nobody can read is not a working link", () => {
  // Same rule this suite applies to an unreadable invite expiry: a window that
  // cannot be parsed is not a window that can be trusted.
  for (const junk of ["", "abc", "NaN", "Infinity", "-1", "0", "1e999", "12px"]) {
    const url = `https://stydra.lemonsqueezy.com/billing?expires=${junk}&signature=abc`;
    assert.equal(managePlanUrl(url, NOW), MANAGE_SUBSCRIPTION, junk);
  }
});

test("a portal URL that carries no expiry at all is served as before", () => {
  // The one thing this must not become is a quiet retirement of the one-click
  // portal. A link with nothing to date is served, exactly as it was before
  // any of this existed — the fallback is for links we know are dead, not for
  // links we cannot date.
  for (const undated of [
    "https://app.lemonsqueezy.com/p/abc",
    "https://stydra.lemonsqueezy.com/billing?signature=abc",
  ]) {
    assert.equal(managePlanUrl(undated, NOW), undated, undated);
  }
});

test("with no portal stored, the lookup form is the fallback", () => {
  // Rows written before the webhook stored the URL, and plans set by hand.
  for (const missing of [null, undefined]) {
    assert.equal(managePlanUrl(missing), MANAGE_SUBSCRIPTION, String(missing));
  }
});

test("an empty portal URL is not a destination", () => {
  // `??` would keep it, and an empty href navigates to the current page — the
  // paywall the student is trying to leave.
  assert.equal(managePlanUrl(""), MANAGE_SUBSCRIPTION);
});

test("both portal answers are recognised as billing, so the plan refreshes after one", () => {
  // The click listener in lib/use-plan-refresh.ts starts the post-purchase poll
  // off this predicate and nothing else. A portal href it doesn't recognise
  // leaves the student looking at the tier they just changed.
  assert.ok(isBillingHref(managePlanUrl(PORTAL)), "the stored portal URL");
  assert.ok(isBillingHref(managePlanUrl(null)), "the fallback");
});

test("the lookup form is named in exactly one file", () => {
  // Same shape as the checkout-base guard above: if no screen can name the
  // second-best URL, no screen can quietly prefer it.
  const offenders = APP_FILES.filter((f) => src(f).includes("MANAGE_SUBSCRIPTION"));
  assert.deepEqual(offenders, [], `these name the fallback directly: ${offenders.join(", ")}`);
});

test("no screen writes the fallback into an href by hand", () => {
  // What six of them used to say, before managePlanUrl existed to say it once.
  const offenders = APP_FILES.filter((f) => /portalUrl\s*(\?\?|\|\|)/.test(src(f)));
  assert.deepEqual(offenders, [], `these decide the fallback themselves: ${offenders.join(", ")}`);
});

test("every screen with a portal link routes it through managePlanUrl", () => {
  // .tsx only: the webhook route has a `portalUrl` of its own, which is the URL
  // arriving from Lemon Squeezy rather than a link being rendered.
  //
  // `managePlanIsFallback(portalUrl)` counts as routing it: that is reading the
  // URL to decide whether to say something about where the press will land, not
  // building an href out of it. components/BillingHint.tsx does only that, and
  // the two guards above — no file but lib/checkout.ts may name the lookup
  // form, and nobody may write `portalUrl ??` — are what actually stop a screen
  // from inventing its own destination.
  const linking = APP_FILES.filter((f) => f.endsWith(".tsx") && src(f).includes("portalUrl"));
  assert.ok(linking.length >= 5, `only ${linking.length} screens link to the portal`);
  for (const f of linking) {
    assert.match(src(f), /managePlanUrl\(portalUrl\)|managePlanIsFallback\(portalUrl\)|portalUrl=\{portalUrl\}/, f);
  }
});

test("a wall handed the buyer's id is handed their address too", () => {
  // /deepdive and /podcast passed userId and nothing else. The id alone is
  // enough to fire upgrade_shown against a person, so nothing looked broken —
  // but the two checkout buttons under it then opened a Lemon Squeezy form
  // with no address prefilled, and the CompleteRegistration-to-Purchase join
  // lost the one key Meta actually matches an account by. Whichever screen
  // knows who it is showing a wall to knows their address as well: it comes
  // off the same `supabase.auth.getUser()` read.
  const walls = readdirSync(join(ROOT, "app"), { recursive: true, encoding: "utf8" })
    .filter((rel) => rel.endsWith("page.tsx"))
    .filter((rel) => src(join("app", rel)).includes("<UpgradeWall"));
  // Two since 2026-09-07, when /voice-tutor's wall came down: the tutor is
  // metered rather than withheld, and a spent allowance draws UpgradePrompt —
  // which is held to the same id-and-address rule by "the two paywalls take
  // the portal from the screen that read it" below.
  assert.ok(walls.length >= 2, "the wall screens moved; this test is looking in the wrong place");
  for (const rel of walls) {
    const code = src(join("app", rel));
    if (!/userId=\{/.test(code)) continue;
    assert.match(code, /email=\{/, `app/${rel} tells the wall who it is and not how to reach them`);
  }
});

test("the two paywalls take the portal from the screen that read it", () => {
  // Not from a session read of their own: these render at the moment the
  // request was refused, and a component that fetches on mount shows the wrong
  // href until it answers.
  for (const f of ["components/UpgradeWall.tsx", "components/UpgradePrompt.tsx"]) {
    const code = src(f);
    assert.match(code, /portalUrl\?: string \| null/, `${f} has no portal prop`);
    assert.match(code, /href=\{managePlanUrl\(portalUrl\)\}/, `${f} doesn't use it`);
  }
});

test("the two screens behind those paywalls read the column", () => {
  // /podcast's wall is the one a Pro subscriber reaching for Max lands on, and
  // /solve's prompt is the one a Pro subscriber hits at 40 solves. Neither read
  // customer_portal_url at all, which is why both sent everyone to the form.
  for (const [file, prop] of [
    ["app/podcast/page.tsx", "portalUrl={portalUrl}"],
    ["app/solve/page.tsx", "portalUrl={portalUrl}"],
  ]) {
    const code = src(file);
    assert.ok(code.includes("customer_portal_url"), `${file} never reads the column`);
    assert.ok(code.includes(prop), `${file} reads it but doesn't pass it down`);
  }
});

test("a column list asking for the portal URL asks for the plan too", () => {
  // readProfile resolves duplicate profile rows by plan rank, and says so: with
  // `plan` absent from the list any row will do and the order is arbitrary. A
  // free duplicate sitting next to the paid row has no portal URL on it, so
  // asking for the column alone is how a subscriber gets the form anyway.
  for (const f of APP_FILES) {
    // Column lists only. A bare `[^"]*` between quotes matches spans that were
    // never a literal at all — the quote that ends one string and the quote that
    // starts the next, with a type annotation in between.
    for (const literal of src(f).match(/"[a-z_]+(?:,\s*[a-z_]+)*"/g) ?? []) {
      if (!literal.includes("customer_portal_url")) continue;
      assert.match(literal, /\bplan\b/, `${f}: ${literal} can pick the wrong duplicate row`);
    }
  }
});

// ── Meta's cookies, riding through the checkout ────────────────────────────

test("a buyer who opted out reaches the same checkout with no match keys on it", () => {
  // The leak this closes: everything else in the app re-reads consent at the
  // moment of sending, and the purchase could not — the report is written by a
  // webhook, days later, on a server that has never met this browser. The
  // click is the last moment anything on the buyer's side is running, so the
  // answer travels in the custom data and lib/purchase.ts refuses on it.
  //
  // A fake `window` with a stored "denied" is the whole setup: on a server
  // readConsent() is "granted" by construction, which is exactly why every
  // other assertion in this file is unaffected by any of it.
  const g = globalThis as unknown as { window?: unknown };
  const meta = { fbp: "fb.1.700.abc", fbc: "fb.1.700.xyz", ua: "Mozilla/5.0 (iPhone)" };
  let denied: string;
  try {
    g.window = { localStorage: { getItem: () => "denied" } };
    denied = decodeURIComponent(checkoutUrl("pro", "u", "a@b.co", meta));
  } finally {
    delete g.window;
  }

  for (const key of ["fbp", "fbc", "ua"]) {
    assert.equal(denied.includes(`checkout[custom][${key}]`), false, `${key} rode through an opt-out`);
  }
  assert.ok(denied.includes("checkout[custom][consent]=denied"), "the webhook is never told to refuse");

  // And the sale still happens. Everything the checkout needs to work is
  // untouched: who is buying, where to send the receipt, and the discount.
  assert.ok(denied.includes("checkout[custom][user_id]=u"), "an opt-out lost the buyer");
  assert.ok(denied.includes("checkout[email]=a@b.co"));
  assert.ok(denied.includes(`checkout[discount_code]=${DISCOUNT_CODE}`));

  // Consenting is the URL it always was, cookies and all.
  const granted = decodeURIComponent(checkoutUrl("pro", "u", "a@b.co", meta));
  assert.ok(granted.includes("checkout[custom][fbp]=fb.1.700.abc"));
  assert.equal(granted.includes("checkout[custom][consent]"), false, "a yes is written down for no reason");
});

test("a checkout with no cookies is the URL this app has always built", () => {
  // The property that makes the whole pixel arc safe to deploy before the
  // owner has a pixel: with none configured neither cookie exists, both reads
  // answer null, and the string below is byte-identical to the one from before
  // any of this was written.
  const plain = checkoutUrl("pro", "u", "a@b.co");
  for (const meta of [undefined, {}, { fbp: null, fbc: null }, { fbp: "", fbc: "" }]) {
    assert.equal(checkoutUrl("pro", "u", "a@b.co", meta), plain, JSON.stringify(meta));
  }
});

test("the cookies travel as custom data, which is what comes back", () => {
  // Lemon Squeezy returns `checkout[custom][…]` in the webhook's
  // meta.custom_data and returns nothing else. A parameter put anywhere else
  // in this URL is one the webhook never sees.
  const url = new URL(checkoutUrl("max", "u", null, { fbp: "fb.1.700.abc", fbc: "fb.1.700.xyz" }));
  assert.equal(url.searchParams.get("checkout[custom][fbp]"), "fb.1.700.abc");
  assert.equal(url.searchParams.get("checkout[custom][fbc]"), "fb.1.700.xyz");
  // And the one thing that was always load-bearing is still there.
  assert.equal(url.searchParams.get("checkout[custom][user_id]"), "u");
});

test("one cookie present is not both cookies present", () => {
  const url = new URL(checkoutUrl("pro", "u", null, { fbp: "fb.1.700.abc" }));
  assert.equal(url.searchParams.get("checkout[custom][fbp]"), "fb.1.700.abc");
  assert.equal(url.searchParams.has("checkout[custom][fbc]"), false);
});

test("the cookies are read after the render, not during it", () => {
  // The anchor carries its href in server-rendered markup. A cookie read while
  // rendering answers null there and a value in the browser, and React
  // resolves that mismatch by throwing the server's markup away — for the one
  // attribute in this app that is a URL somebody is about to be charged
  // through.
  const code = src("components/CheckoutLink.tsx");
  assert.match(code, /useSyncExternalStore\(/, "the cookies are read outside React with no snapshot");
  const render = code.slice(code.indexOf("if (userId) {"));
  assert.doesNotMatch(render, /readCookie\(/, "a cookie is read during the render that ships to the server");
});

// ── The address, on every surface that has one ─────────────────────────────

/**
 * Lemon Squeezy prefills its form from `checkout[email]`, and the address is
 * the longest thing anybody types into it.
 *
 * Two of the ten entries did not pass one. Both are the same moment — a quota
 * refusal, with work on screen that cannot be finished — which is the press
 * most likely to be somebody's first, and it was arriving at an empty form. The
 * screens all knew the address; it was read out of the session for the id and
 * then dropped.
 *
 * The prop is optional and null is not a broken state, so this cannot be
 * pinned by a type. It is pinned by reading the screens.
 */
test("every screen that knows the buyer passes their address to the checkout", () => {
  // Found rather than listed. This test used to name four screens as
  // literals, and a hand-written enumeration falling quietly behind the code
  // is the same failure mode it exists to catch: /pack grew a checkout — the
  // terminal screen of the paid funnel, the one a student reaches with the
  // cards in front of them — and the list did not grow with it. Every
  // `<CheckoutLink` in the app is now read off disk, so a new one is covered
  // on the day it is written. `<CopyCheckoutLink>` is swept by the same
  // pattern deliberately: it builds its href from the identical
  // `checkoutUrl(plan, userId, email, meta)` call, so a copy button that
  // dropped the address would hand somebody else's phone the same empty form
  // — and that one is worse, because the buyer at the other end cannot be
  // asked to type an address they were never shown.
  //
  // Through the shared stripper, because these files explain themselves at
  // length and several explanations quote the very JSX this searches for:
  // components/UpgradeNudge.tsx says in a comment that its host "holds no
  // `<CheckoutLink` of its own", which a tag-shaped regex reads as a checkout
  // entry with no address on it.
  const sites = APP_FILES
    .filter((rel) => rel.endsWith(".tsx"))
    .flatMap((rel) =>
      [...withoutComments(src(rel)).replace(/\s+/g, " ").matchAll(/<(?:Copy)?CheckoutLink\b[^>]*>/g)]
        .map((m) => [rel, m[0]] as const));
  // The floor is a tripwire on the search itself: a rename that made the
  // regex match nothing would otherwise turn this into a test of an empty
  // list, which passes.
  assert.ok(sites.length >= 10, `only ${sites.length} checkout entries found; this test is measuring nothing`);
  for (const [rel, tag] of sites) {
    assert.match(tag, /\bemail=\{/, `${rel} sends a buyer to an empty form: ${tag.slice(0, 80)}`);
  }

  // The wrappers, which the sweep above cannot reach: a screen hands its
  // address to <UpgradePrompt> or <ProOffer>, and the CheckoutLink inside
  // those reads `email={email}` whether or not anybody passed one. Hand-kept,
  // and it has to be: each screen names the variable differently — state on
  // one, a ref on another, a locally-defined wrapper on a third — and naming
  // the variable is what makes the guard worth having.
  const screens: [string, RegExp][] = [
    ["app/signed-in-home.tsx", /<UpgradeNudge[^>]*email=\{userEmail\}/],
    ["app/solve/page.tsx", /<UpgradePrompt[^>]*email=\{userEmail\}/],
    ["app/upload/page.tsx", /<UpgradePrompt[^>]*email=\{userEmail\}/],
    ["app/notes/page.tsx", /<UpgradePrompt[^>]*email=\{userEmailRef\.current\}/],
    // The pack a student just finished, offering Pro under it.
    ["app/pack/[id]/page.tsx", /<ProOffer[^>]*email=\{userEmail\}/],
  ];
  for (const [file, shape] of screens) {
    assert.match(src(file).replace(/\s+/g, " "), shape, `${file} sends a buyer to an empty form`);
  }
});

test("the address comes from the read the screen already does", () => {
  // Out of the session object the id came from, in the same handler. The
  // alternative — a lookup on the click — is a round-trip standing in front of
  // a purchase, which is the round-trip `getSession` was chosen over in the
  // first place.
  const shapes: [string, RegExp][] = [
    ["app/solve/page.tsx", /setUserId\(uid\);\s*setUserEmail\(data\.session\?\.user\?\.email \?\? null\);/],
    ["app/upload/page.tsx", /setUserId\(uid\);\s*setUserEmail\(data\.user\?\.email \?\? null\);/],
    ["app/notes/page.tsx", /userIdRef\.current = id;\s*userEmailRef\.current = data\.session\?\.user\?\.email \?\? null;/],
  ];
  for (const [file, shape] of shapes) {
    assert.match(src(file), shape, `${file} does not resolve the address beside the id`);
  }
});

test("the two prompts hand the address on rather than holding it", () => {
  for (const file of ["components/UpgradePrompt.tsx", "components/UpgradeNudge.tsx"]) {
    const code = src(file).replace(/\s+/g, " ");
    assert.match(code, /email\?: string \| null;/, `${file} has no address to pass`);
    assert.match(code, /<CheckoutLink[^>]*email=\{email\}/, `${file} takes an address and drops it`);
  }
});

// ── The webview branch ─────────────────────────────────────────────────────

/**
 * Inside Instagram's browser the checkout replaces the page instead of opening
 * beside it.
 *
 * `target="_blank"` in a webview is not the thing it is in a browser: depending
 * on the app it opens a second webview with no address bar and no way back, it
 * is ignored, or it hands the visitor to the system browser — where there is no
 * session, which is a payment that cannot be matched to an account. Same-tab is
 * the boring path and the one that survives, and lib/plan-refresh.ts already
 * has the return covered.
 */
test("a webview gets a same-tab checkout, and no disclosure of a tab that isn't opening", () => {
  const code = src("components/CheckoutLink.tsx").replace(/\s+/g, " ");
  assert.match(code, /if \(inApp\) \{ return \( <a href=\{href\} onClick=\{press\}/);
  assert.match(code, /const inApp = useInAppBrowser\(\);/);
  // And the ordinary path is untouched: everywhere that is not a webview still
  // opens beside the app, which is what keeps an abandoned purchase from
  // costing the page it was abandoned from.
  assert.match(code, /return \( <NewTabLink href=\{href\} onClick=\{press\}/);
});

test("the plan poll is told a purchase started on every branch that starts one", () => {
  // Three presses reach Lemon Squeezy: the new tab, the webview's same tab, and
  // the click-resolve button. All three mark, and the mark is what turns the
  // next return to this tab into a plan re-read instead of a stale Free badge.
  const code = src("components/CheckoutLink.tsx");
  assert.equal(code.match(/markUpgradeStarted\(\)/g)?.length, 2,
    "one mark for the shared anchor press, one for the click-resolve path");
  assert.equal(code.match(/onClick=\{press\}/g)?.length, 2);
  // The document-level listener in lib/use-plan-refresh.ts is the safety net
  // behind all of this, and it recognises the anchor by its href.
  assert.equal(isBillingHref(checkoutUrl("pro", "user-1", "a@b.co", { fbp: null, fbc: null })), true);
});

test("the overlay is not introduced", () => {
  // lemon.js opens the checkout in an iframe over the page. It is the worse
  // shape here for the same reason the redirect is the better one: an iframe
  // inside a webview inherits that webview's storage partitioning, and it adds
  // a second way to reach checkout beside the one choke point every one of
  // these tests is written against.
  for (const f of APP_FILES) {
    assert.ok(!src(f).includes("lemon.js"), `${f} loads the Lemon Squeezy overlay`);
    assert.ok(!src(f).includes("LemonSqueezy.Url.Open"), `${f} opens an overlay checkout`);
  }
});
