/**
 * The billing period a visitor was quoted, or chose, is the one they meet
 * after signing up.
 *
 * A signed-out reader cannot open a checkout: every paid button they can press
 * is a link to /auth that carries `/upgrade?plan=…` through signup and
 * onboarding and lands them back on the pricing page. That link named the plan
 * and nothing else, and /upgrade opens on the year wherever a yearly checkout
 * exists. So somebody who read "$19.99 / month" on /si, or pressed Monthly on
 * /upgrade itself, made an account and was shown a card billed once at $149.99
 * — about seven and a half times the payment they had agreed to, on the first
 * screen after they agreed to it.
 *
 * Three things have to hold for the period to make the trip, and each is
 * pinned here: the link says it, every hop between the link and the page keeps
 * it, and the page reads it. The yearly-first default for a reader who said
 * nothing is the owner's call and is pinned too, so this cannot quietly turn
 * into "monthly first".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import * as checkout from "../lib/checkout";
import { signupPath } from "../lib/auth-intent";
import { safeInternalPath, signupDestination } from "../lib/safe-path";
import { withReadersLanguage } from "../lib/i18n/account-language";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => withoutComments(readFileSync(join(ROOT, rel), "utf8"));

type Billing = "monthly" | "yearly";
// Looked up by name rather than imported by name: on a tree without them a
// named import is one module-load error that hides which promise broke.
const billingNamed = (checkout as Record<string, unknown>).billingNamed as
  ((value: string | null | undefined) => Billing | null) | undefined;
const openingBilling = (checkout as Record<string, unknown>).openingBilling as
  ((asked: Billing | null, yearlyAvailable?: boolean) => Billing) | undefined;

test("billingNamed reads the two periods there are and nothing else", () => {
  assert.equal(typeof billingNamed, "function", "lib/checkout.ts has no billingNamed");
  const table: [string | null | undefined, Billing | null][] = [
    ["monthly", "monthly"],
    ["yearly", "yearly"],
    [null, null],
    [undefined, null],
    ["", null],
    ["junk", null],
    ["Monthly", null],
    ["yearly ", null],
    ["annual", null],
    // A stranger's typing: names every object has must not read as a period.
    ["constructor", null],
    ["toString", null],
    ["__proto__", null],
  ];
  for (const [value, expected] of table) {
    assert.equal(billingNamed!(value), expected, `billingNamed(${JSON.stringify(value)})`);
  }
});

test("the page opens on what was asked for, on the year when nothing was, and never on a year that cannot be bought", () => {
  assert.equal(typeof openingBilling, "function", "lib/checkout.ts has no openingBilling");
  // A yearly checkout exists.
  assert.equal(openingBilling!("monthly", true), "monthly");
  assert.equal(openingBilling!("yearly", true), "yearly");
  assert.equal(openingBilling!(null, true), "yearly", "the yearly-first default is the owner's call");
  // No yearly checkout: the toggle is not drawn, so the only honest period is the month.
  assert.equal(openingBilling!("yearly", false), "monthly");
  assert.equal(openingBilling!("monthly", false), "monthly");
  assert.equal(openingBilling!(null, false), "monthly");
  // The default argument is this build's own answer.
  assert.equal(openingBilling!(null), checkout.YEARLY_AVAILABLE ? "yearly" : "monthly");
});

/** What /auth, then /onboarding, make of a paid link — the hops in order. */
function arrivesAt(link: string): URLSearchParams {
  const auth = new URL(link, "https://stydra.test");
  assert.equal(auth.pathname, "/auth");
  // app/auth/page.tsx: safeInternalPath(searchParams.get("redirect")).
  const redirect = safeInternalPath(auth.searchParams.get("redirect"));
  assert.ok(redirect, "the redirect did not survive safeInternalPath");
  // A new account has no username, so signup goes by way of onboarding…
  const onboarding = new URL(signupDestination(redirect), "https://stydra.test");
  assert.equal(onboarding.pathname, "/onboarding");
  // …and the confirmation email's copy of that link has the language put on it.
  const mailed = new URL(withReadersLanguage(onboarding.href, "si"));
  for (const hop of [onboarding, mailed]) {
    // app/onboarding/page.tsx: safeInternalPath(searchParams.get("next")).
    const next = safeInternalPath(hop.searchParams.get("next"));
    assert.ok(next, "next did not survive safeInternalPath");
    assert.equal(new URL(next, "https://stydra.test").pathname, "/upgrade");
  }
  return new URL(safeInternalPath(onboarding.searchParams.get("next"))!, "https://stydra.test").searchParams;
}

test("plan and billing both come out of signup and onboarding as they went in", () => {
  for (const plan of ["pro", "max"] as const) {
    for (const billing of ["monthly", "yearly"] as const) {
      const got = arrivesAt(signupPath(`/upgrade?plan=${plan}&billing=${billing}`));
      assert.equal(checkout.paidPlanNamed(got.get("plan")), plan);
      assert.equal(got.get("billing"), billing);
      assert.equal(typeof billingNamed, "function", "lib/checkout.ts has no billingNamed");
      assert.equal(billingNamed!(got.get("billing")), billing);
      assert.equal(openingBilling!(billingNamed!(got.get("billing")), true), billing);
    }
  }
});

test("the signed-out buy link on /upgrade says which period was on screen", () => {
  const page = src("app/upgrade/page.tsx");
  const links = [...page.matchAll(/signupPath\(`\/upgrade\?plan=\$\{paid\}([^`]*)`\)/g)];
  assert.equal(links.length, 1, "the signed-out buy link moved or multiplied");
  assert.equal(links[0][1], "&billing=${billing}", "the link does not carry the period");
  // Built the way the page builds it, the period is inside the encoded redirect.
  for (const billing of ["monthly", "yearly"] as const) {
    const href = signupPath(`/upgrade?plan=pro&billing=${billing}`);
    assert.ok(href.includes(encodeURIComponent(`&billing=${billing}`)), href);
    assert.equal(arrivesAt(href).get("billing"), billing);
  }
});

test("/upgrade reads ?billing= and opens on it", () => {
  const page = src("app/upgrade/page.tsx");
  assert.match(page, /new URLSearchParams\(window\.location\.search\)\.get\("billing"\)/,
    "nothing reads ?billing=");
  // Through the same store as ?plan=, so the prerender and hydration agree.
  assert.match(page, /const asked = billingNamed\(useSyncExternalStore\(neverChanges, billingAsked, nothingAskedYet\)\)/,
    "?billing= is not read through useSyncExternalStore");
  // The old opening: a constant, deaf to the link.
  assert.doesNotMatch(page, /useState<Billing>\(YEARLY_AVAILABLE \? "yearly" : "monthly"\)/);
  // A press on the toggle still wins over the link.
  assert.match(page, /const billing: Billing = chosen \?\? openingBilling\(asked\);/,
    "the page does not open on the period asked for, or a press on the toggle no longer outranks the link");
});

test("the locale landings quote the month and send the buyer to the month", () => {
  const landing = src("components/LocalizedLanding.tsx");
  // What the cards quote: the monthly price, per month. If the card ever leads
  // with the year, the link below is the thing to change with it.
  assert.match(landing, /price=\{L\.pricing\.pricePro\}\s*per=\{L\.pricing\.perMonth\}/);
  assert.match(landing, /price=\{L\.pricing\.priceMax\}\s*per=\{L\.pricing\.perMonth\}/);
  const links = [...landing.matchAll(/signupPath\("(\/upgrade\?[^"]*)"\)/g)].map((m) => m[1]);
  assert.deepEqual(links, [
    "/upgrade?plan=pro&billing=monthly",
    "/upgrade?plan=max&billing=monthly",
  ]);
  for (const link of links) assert.equal(arrivesAt(signupPath(link)).get("billing"), "monthly");
});
