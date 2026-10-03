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
  // Plan's own "or $X/year" line comes first in the file (Plan is defined
  // above the page), then the two cards' buttons.
  assert.deepEqual(links, [
    "/upgrade?plan=pro&billing=yearly",
    "/upgrade?plan=pro&billing=monthly",
    "/upgrade?plan=max&billing=monthly",
  ]);
  const [yearly, ...buttons] = links;
  for (const link of buttons) assert.equal(arrivesAt(signupPath(link)).get("billing"), "monthly");
  // The year is its own door, the line under Pro's price, drawn only when
  // there is a year to sell — tests/landing-yearly.test.ts.
  assert.equal(arrivesAt(signupPath(yearly)).get("billing"), "yearly");
  assert.match(
    landing,
    /\{yearly && \(\s*<LangLink\s+href=\{signupPath\("\/upgrade\?plan=pro&billing=yearly"\)\}[^>]*>\s*\{translate\(locale, "common\.orYearly"/,
    "the yearly link is not the yearly line",
  );
});

test("the English landing quotes the month and sends the buyer to the month", () => {
  const landing = src("app/landing-page.tsx");
  // The two paid cards: the monthly price, per month.
  assert.match(landing, /price: t\("landing\.pricing\.pricePro"\),\s*period: t\("landing\.pricing\.perMonth"\)/);
  assert.match(landing, /price: t\("landing\.pricing\.priceMax"\),\s*period: t\("landing\.pricing\.perMonth"\)/);
  // Each card's button: the plan and the month it quotes. Without the period
  // /upgrade opens on the year — $149.99 once, for a reader who read $19.99.
  const buttons = [...landing.matchAll(/href: signupPath\("(\/upgrade\?[^"]*)"\)/g)].map((m) => m[1]);
  assert.deepEqual(buttons, [
    "/upgrade?plan=pro&billing=monthly",
    "/upgrade?plan=max&billing=monthly",
  ]);
  for (const link of buttons) assert.equal(arrivesAt(signupPath(link)).get("billing"), "monthly");
  // The year stays on offer, as its own door: the "or $X/year" line under Pro
  // is a link to the year, and nothing else on the page names a period.
  const yearly = [...landing.matchAll(/href=\{signupPath\("(\/upgrade\?[^"]*)"\)\}/g)].map((m) => m[1]);
  assert.deepEqual(yearly, ["/upgrade?plan=pro&billing=yearly"], "the yearly line is not a link to the year");
  assert.equal(arrivesAt(signupPath(yearly[0])).get("billing"), "yearly");
  // That link is the yearly line itself — drawn only when there is a year to sell.
  assert.match(
    landing,
    /\{p\.yearly && \(\s*<Link\s+href=\{signupPath\("\/upgrade\?plan=pro&billing=yearly"\)\}[^>]*>\s*\{t\("common\.orYearly"/,
    "the yearly link is not the p.yearly line",
  );
});

/*
 * And the reader who arrives on `?billing=monthly` is not shown the year first.
 *
 * Reading the link is not the same as opening on it. The page is static and
 * its first drawing is the year; the store that reads `?billing=` answers on
 * the pass after, and the pass before it is painted. Measured per frame on a
 * production build at 390 px: the year's card stood for 0.6 s on a fast hard
 * load and 3.5 s on Slow 4G, and for a frame to a second on the way in from
 * /onboarding, and then everything under the price moved up 22 px. What stops
 * that is app/upgrade/billing-prepaint.ts, and each piece of it is pinned
 * here: the script that marks <html> while the HTML is parsed, the layout
 * effect that does the same for a page React drew, the stylesheet that reads
 * the mark, and the month's copy of the quote it has to have something to show.
 */
type Prepaint = typeof import("../app/upgrade/billing-prepaint");
const prepaint = async (): Promise<Prepaint> => import("../app/upgrade/billing-prepaint");

/** A stand-in for <html>: the attributes set on it. */
function fakeRoot() {
  const attrs = new Map<string, string>();
  return {
    attrs,
    setAttribute: (name: string, value: string) => { attrs.set(name, value); },
    removeAttribute: (name: string) => { attrs.delete(name); },
  };
}

const SEARCHES: [string, boolean][] = [
  ["?plan=pro&billing=monthly", true],
  ["?billing=monthly", true],
  ["?plan=pro&billing=yearly", false],
  ["?plan=pro&billing=junk", false],
  ["?plan=pro&billing=Monthly", false],
  ["?plan=pro", false],
  ["?monthly=billing", false],
  ["", false],
];

test("the inline script marks <html> for the month, and for nothing else", async () => {
  const { billingPrepaintScript, asksForMonthly, ASKED_ATTR } = await prepaint();
  const script = billingPrepaintScript();
  for (const [search, marked] of SEARCHES) {
    const root = fakeRoot();
    new Function("location", "document", script)({ search }, { documentElement: root });
    assert.equal(root.attrs.get(ASKED_ATTR), marked ? "monthly" : undefined, `the script, on ${JSON.stringify(search)}`);
    // The script is a second copy of this test, written out for a browser with no modules.
    assert.equal(asksForMonthly(search), marked, `asksForMonthly(${JSON.stringify(search)})`);
  }
  // An address that cannot be read costs the page nothing: no mark, no throw.
  const root = fakeRoot();
  const unreadable = { get search(): string { throw new Error("no address"); } };
  assert.doesNotThrow(() => new Function("location", "document", script)(unreadable, { documentElement: root }));
  assert.equal(root.attrs.size, 0);
  // It runs while the HTML is parsed, in whatever browser the advert opened.
  assert.doesNotMatch(script, /=>|\bconst\b|\blet\b|`/, "the inline script is not ES5");
});

test("the mark goes up only until React has read the link, and then comes off", async () => {
  const { showAskedBilling, ASKED_ATTR } = await prepaint();
  const host = (search: string, root = fakeRoot()) => ({ root, host: { location: { search }, document: { documentElement: root } } });
  for (const [search, marked] of SEARCHES) {
    // Nothing heard from the store yet: the address decides.
    const before = host(search);
    showAskedBilling(null, before.host);
    assert.equal(before.root.attrs.get(ASKED_ATTR), marked ? "monthly" : undefined, `unsettled, on ${JSON.stringify(search)}`);
  }
  // The store has answered — React draws the period itself — so the mark the
  // script or an earlier pass left comes off, whatever the address says.
  for (const settled of ["monthly", "yearly"] as const) {
    const after = host("?plan=pro&billing=monthly");
    after.root.attrs.set(ASKED_ATTR, "monthly");
    showAskedBilling(settled, after.host);
    assert.equal(after.root.attrs.has(ASKED_ATTR), false, `settled on ${settled}, the mark is still up`);
  }
  // And a mark left by the last visit does not outlive an address that asks for nothing.
  const stale = host("?plan=pro");
  stale.root.attrs.set(ASKED_ATTR, "monthly");
  showAskedBilling(null, stale.host);
  assert.equal(stale.root.attrs.has(ASKED_ATTR), false);
});

test("the stylesheet shows exactly one copy of the quote, whichever way the mark stands", async () => {
  const { BILLING_PREPAINT_CSS, ASKED_ATTR, VIEW_ATTR } = await prepaint();
  const rules = BILLING_PREPAINT_CSS.split("}").filter(Boolean).map((rule) => `${rule}}`);
  assert.deepEqual(rules, [
    // No mark: the month's copy is not displayed.
    `html:not([${ASKED_ATTR}="monthly"]) [${VIEW_ATTR}="monthly"]{display:none}`,
    // Marked: the year's copy is not displayed.
    `html[${ASKED_ATTR}="monthly"] [${VIEW_ATTR}="yearly"]{display:none}`,
  ]);
});

test("/upgrade draws the month beside the year until the link has been read, and marks <html> before paint", async () => {
  const { VIEW_ATTR } = await prepaint();
  const page = src("app/upgrade/page.tsx");
  // Before paint, and after the router has moved the address: a layout effect.
  // A plain effect is the passive pass the store already corrects itself on.
  assert.match(page, /useLayoutEffect\(\(\) => \{ showAskedBilling\(asked\); \}, \[asked\]\);/,
    "the mark is not set in a layout effect on what the store has said");
  // The script and its stylesheet are in the HTML, above the first card, and
  // only where there is a year to be wrong about.
  const style = page.indexOf("{YEARLY_AVAILABLE && <style dangerouslySetInnerHTML={{ __html: BILLING_PREPAINT_CSS }} />}");
  const script = page.indexOf("{YEARLY_AVAILABLE && <script dangerouslySetInnerHTML={{ __html: billingPrepaintScript() }} />}");
  const firstView = page.indexOf(`${VIEW_ATTR}=`, page.indexOf("return (\n    <div className=\"min-h-screen"));
  assert.ok(style > 0, "the stylesheet is not rendered");
  assert.ok(script > style, "the inline script is not rendered");
  assert.ok(firstView > script, "the script is not above everything it decides");
  // The month's copy exists exactly while the page is on the year unasked.
  assert.match(page,
    /const twin = YEARLY_AVAILABLE && chosen === null && asked === null && plan === null && !signedOut\s*\? proAt\(false\) : null;/,
    "the month's copy is not drawn while the link is unread, or outlives the session read");
  // Each thing that quotes Pro's price is drawn for both periods: the card's
  // quote (toggle, price, first payment), the sleeping button, the anchor line.
  assert.match(page, /<div className="contents" data-billing-view=\{p\.twin \? "yearly" : undefined\}>\s*\{quote\(p\)\}/);
  assert.match(page, /\{p\.twin && \(\s*<div className="contents" data-billing-view="monthly">\s*\{quote\(\{ \.\.\.p, \.\.\.p\.twin, note: null \}\)\}/);
  assert.match(page, /twin: twin \? \{ usd: twin\.usd, price: twin\.price, switcher: billingChoice\("monthly"\), firstKey: twin\.firstKey \} : undefined/);
  assert.match(page, /skeleton\(t\("landing\.pricing\.proCta"\), proPrice, true, twin \? "yearly" : undefined\)\}\s*\{twin && skeleton\(t\("landing\.pricing\.proCta"\), twin\.price, true, "monthly"\)\}/);
  assert.match(page, /\{anchor\(proPrice, twin \? "yearly" : undefined\)\}\s*\{twin && anchor\(twin\.price, "monthly"\)\}/);
  // The page writes the attribute out; it is the one the stylesheet reads.
  assert.equal(VIEW_ATTR, "data-billing-view");
});
