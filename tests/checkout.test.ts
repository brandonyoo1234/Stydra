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

import { MANAGE_SUBSCRIPTION, checkoutUrl, managePlanUrl, type PaidPlan } from "../lib/checkout";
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

const PORTAL = "https://stydra.lemonsqueezy.com/billing?expires=1&signature=abc";

test("a subscriber is sent to their own subscription, not to a lookup form", () => {
  assert.equal(managePlanUrl(PORTAL), PORTAL);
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
  const linking = APP_FILES.filter((f) => f.endsWith(".tsx") && src(f).includes("portalUrl"));
  assert.ok(linking.length >= 5, `only ${linking.length} screens link to the portal`);
  for (const f of linking) {
    assert.match(src(f), /managePlanUrl\(portalUrl\)|portalUrl=\{portalUrl\}/, f);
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
  const screens: [string, RegExp][] = [
    ["app/signed-in-home.tsx", /<UpgradeNudge[^>]*email=\{userEmail\}/],
    ["app/solve/page.tsx", /<UpgradePrompt[^>]*email=\{userEmail\}/],
    ["app/upload/page.tsx", /<UpgradePrompt[^>]*email=\{userEmail\}/],
    ["app/notes/page.tsx", /<UpgradePrompt[^>]*email=\{userEmailRef\.current\}/],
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
