/**
 * A student who has just paid is not shown a working Buy button, on any screen.
 *
 * Lemon Squeezy's receipt brings a buyer to `/?upgraded=1`, the home writes the
 * arrival into this tab (lib/paid-arrival.ts) and says "Payment received" where
 * its offers were. Until w60 the home was the only screen that read the record:
 * /upgrade, /settings, /profile, the pack page and the walls each drew a
 * checkout link carrying the same account id, under a plan that still read Free
 * because the webhook had not landed. Pressing one is a second live
 * subscription on one account.
 *
 * Every one of those buttons is components/CheckoutLink.tsx, so that is where
 * the record is asked for now, and this file holds it there three ways:
 *
 * - the decision, called with a fake store and a fixed clock;
 * - the two components, run for real through tests/hook-host.ts with a record
 *   in the tab's storage, and read for what they return;
 * - the source, for the one path that cannot be run here (the press that
 *   resolves a session and then navigates), and for the rule that the server
 *   and the first client render draw the button.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Suspense, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";

import { LOCALES } from "../lib/i18n/config";
import { checkoutUrl } from "../lib/checkout";
import { PAID_ARRIVAL_KEY, PAID_ARRIVAL_TTL_MS, forgetPaidArrival, recordPaidArrival, recordWaitedOut, type ArrivalStore } from "../lib/paid-arrival";
import { NOT_PENDING, buyBlocked, paidPending } from "../lib/paid-pending";
import { PaidPendingLine } from "../components/PaidPendingLine";
import { scopedKey } from "../lib/user-scope";
import { hookHost } from "./hook-host";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// components/CheckoutLink reaches the browser Supabase client, which refuses to
// construct without a URL. Nothing here makes a request; the port is closed.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";

// Loaded after the environment above is settled, not hoisted above it.
const load = () => import("../components/CheckoutLink");

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const T0 = Date.UTC(2026, 9, 14, 12, 0, 0);
const MINUTE = 60_000;

function tab(): ArrivalStore & { held: Map<string, string> } {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (k) => held.get(k) ?? null,
    setItem: (k, v) => void held.set(k, String(v)),
    removeItem: (k) => void held.delete(k),
  };
}

/** Private mode, or a webview that refuses storage: every touch throws. */
const refusing: ArrivalStore = {
  getItem() { throw new Error("SecurityError"); },
  setItem() { throw new Error("SecurityError"); },
  removeItem() { throw new Error("SecurityError"); },
};

// ── the decision ─────────────────────────────────────────────────────────

test("an account whose receipt came to this tab is not sold to, for the hour the record stands", () => {
  const s = tab();
  assert.equal(buyBlocked(ALICE, T0, s), false, "blocked before any receipt");
  recordPaidArrival(ALICE, T0, s);
  assert.equal(buyBlocked(ALICE, T0 + 5_000, s), true, "a tap on another tab, five seconds after the receipt, found a Buy button");
  assert.equal(buyBlocked(ALICE, T0 + 59 * MINUTE, s), true, "the record stood and the button came back inside the hour");
  assert.equal(paidPending(ALICE, T0 + 5_000, s), "pending");
});

test("past the hour, for another account, with no record or no storage, the button sells as it always has", () => {
  const s = tab();
  recordPaidArrival(ALICE, T0, s);
  assert.equal(buyBlocked(BOB, T0 + 5_000, s), false, "the next person on this tab was refused a checkout over somebody else's receipt");
  assert.equal(buyBlocked(ALICE, T0 + PAID_ARRIVAL_TTL_MS + 1, s), false, "an hour-old record still refuses a sale");
  assert.equal(buyBlocked(ALICE, T0 - MINUTE, s), false, "a record from the future refuses a sale");
  assert.equal(buyBlocked(ALICE, T0, tab()), false, "no record, and no button");
  assert.equal(buyBlocked(null, T0, s), false);
  assert.equal(buyBlocked(undefined, T0, s), false);
  assert.equal(buyBlocked(ALICE, T0, refusing), false, "a tab that refuses storage lost its Buy button");
  assert.equal(buyBlocked(ALICE, T0, null), false);
  assert.equal(paidPending(BOB, T0 + 5_000, s), NOT_PENDING);
  assert.equal(NOT_PENDING, "", "the server's answer is not the falsy one the component tests for");
});

test("once the home has read the plan as paid and forgotten the record, nothing of this remains", () => {
  const s = tab();
  recordPaidArrival(ALICE, T0, s);
  assert.equal(buyBlocked(ALICE, T0 + MINUTE, s), true);
  forgetPaidArrival(ALICE, s);
  assert.equal(buyBlocked(ALICE, T0 + MINUTE, s), false);
  assert.equal(paidPending(ALICE, T0 + MINUTE, s), NOT_PENDING);
});

test("after the long wait has run out it is the late sentence that is owed, and still no button", () => {
  const s = tab();
  recordPaidArrival(ALICE, T0, s);
  recordWaitedOut(ALICE, T0 + 9 * MINUTE, s);
  assert.equal(paidPending(ALICE, T0 + 10 * MINUTE, s), "late");
  assert.equal(buyBlocked(ALICE, T0 + 10 * MINUTE, s), true);
  assert.equal(paidPending(ALICE, T0 + PAID_ARRIVAL_TTL_MS + 1, s), NOT_PENDING);
});

// ── the components, run with a record in the tab ─────────────────────────

/** This process's `sessionStorage`, which is what the components read. */
const session = tab();
let had: PropertyDescriptor | undefined;

before(() => {
  had = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { value: session, configurable: true, writable: true });
});
after(() => {
  if (had) Object.defineProperty(globalThis, "sessionStorage", had);
  else delete (globalThis as Record<string, unknown>).sessionStorage;
});
beforeEach(() => session.held.clear());

/** Every element in what a component returned, itself included. */
function elements(node: ReactNode, out: ReactElement<Record<string, unknown>>[] = []): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) for (const n of node) elements(n, out);
  else if (isValidElement<Record<string, unknown>>(node)) {
    out.push(node);
    elements(node.props.children as ReactNode, out);
  }
  return out;
}

/** Every `href` and `value` anywhere in it: the two places a checkout URL has ever been put. */
const urls = (node: ReactNode) =>
  elements(node).flatMap((e) => [e.props.href, e.props.value]).filter((v): v is string => typeof v === "string");

const typeName = (node: ReactNode) =>
  isValidElement(node) ? (typeof node.type === "string" ? node.type : (node.type as { name?: string }).name ?? "?") : String(node);

/**
 * The sentence a button became, or null when it is anything else: a Suspense
 * boundary that draws nothing while it waits, holding the one lazy component.
 * The answer is that component's props.
 */
function sentence(node: ReactNode): { late: boolean } | null {
  if (!isValidElement<{ fallback: ReactNode; children: ReactNode }>(node) || node.type !== Suspense) return null;
  const inside = node.props.children;
  if (node.props.fallback !== null || !isValidElement<{ late: boolean }>(inside)) return null;
  if ((inside.type as { $$typeof?: symbol }).$$typeof !== Symbol.for("react.lazy")) return null;
  return inside.props;
}

/** What the anchor carries with no cookies: `checkoutUrl` and its meta are not this fix's to change. */
const plainHref = (plan: "pro" | "max", id: string, email: string | null) =>
  checkoutUrl(plan, id, email, { fbp: null, fbc: null, ua: (typeof navigator === "undefined" ? null : navigator.userAgent) || null }, "monthly");

test("with a receipt standing, the button is the sentence and no checkout address is built", async () => {
  const { CheckoutLink } = await load();
  recordPaidArrival(ALICE);
  for (const plan of ["pro", "max"] as const) {
    const drawn = hookHost(CheckoutLink).render({ plan, userId: ALICE, email: "a@example.test", surface: "upgrade", className: "btn-glow", children: "Get Pro" });
    assert.ok(sentence(drawn), `${plan}: a paid account was drawn ${typeName(drawn)}`);
    assert.deepEqual(urls(drawn), [], `${plan}: a checkout address is in the tree`);
    assert.equal(sentence(drawn)?.late, false);
    assert.ok(!JSON.stringify(elements(drawn).map((e) => e.props)).includes("lemonsqueezy"));
  }
});

test("the sentence is the home's own, said as a status, with the address once the wait has run out", async () => {
  const { CheckoutLink } = await load();
  recordPaidArrival(ALICE);
  const line = sentence(hookHost(CheckoutLink).render({ plan: "pro", userId: ALICE, children: "Get Pro" }));
  assert.deepEqual(line, { late: false });
  // The default i18n context answers a key with the key, which is what is read here.
  const Line = PaidPendingLine as (p: { late: boolean }) => ReactElement<Record<string, unknown>>;
  const said = hookHost(Line).render({ late: false });
  assert.equal(said.type, "span", "a paragraph may not stand inside the sentences some of these links sit in");
  assert.equal(said.props.role, "status");
  assert.equal(said.props["data-paid-pending"], "pending");
  assert.ok(elements(said).every((e) => e.type !== "a" && e.type !== "button"), "the sentence takes a press");
  assert.ok((said.props.children as ReactNode[]).includes("home.upgradePending"));
  assert.ok(!(said.props.children as ReactNode[]).includes("home.upgradeLate"));

  recordWaitedOut(ALICE);
  assert.deepEqual(sentence(hookHost(CheckoutLink).render({ plan: "pro", userId: ALICE, children: "Get Pro" })), { late: true });
  const lateSaid = hookHost(Line).render({ late: true });
  assert.equal(lateSaid.props["data-paid-pending"], "late");
  assert.ok((lateSaid.props.children as ReactNode[]).includes("home.upgradeLate"));
  assert.ok(elements(lateSaid).some((e) => typeName(e) === "CopyEmail"), "the late sentence ends in a colon and no address follows it");
  assert.deepEqual(urls(lateSaid), []);
});

test("both sentences exist in all ten languages", async () => {
  for (const locale of LOCALES) {
    const home = ((await import(`../lib/i18n/dictionaries/${locale}`)).default as Record<string, Record<string, string>>).home;
    for (const key of ["upgradePending", "upgradeLate"]) assert.ok(home[key]?.trim(), `${locale}: home.${key} is missing`);
  }
});

test("a free account with no receipt gets the link it always got, byte for byte", async () => {
  const { CheckoutLink } = await load();
  for (const plan of ["pro", "max"] as const) {
    const drawn = hookHost(CheckoutLink).render({ plan, userId: ALICE, email: "a@example.test", children: "Get Pro" });
    assert.equal(typeName(drawn), "NewTabLink");
    assert.deepEqual(urls(drawn), [plainHref(plan, ALICE, "a@example.test")]);
  }
});

test("somebody else's receipt on this tab, or one an hour old, costs this account nothing", async () => {
  const { CheckoutLink } = await load();
  recordPaidArrival(BOB);
  recordPaidArrival(ALICE, Date.now() - PAID_ARRIVAL_TTL_MS - MINUTE);
  const drawn = hookHost(CheckoutLink).render({ plan: "pro", userId: ALICE, email: null, children: "Get Pro" });
  assert.deepEqual(urls(drawn), [plainHref("pro", ALICE, null)]);
  // And Bob, whose receipt it is, is the one refused.
  assert.ok(sentence(hookHost(CheckoutLink).render({ plan: "pro", userId: BOB, children: "Get Pro" })));
});

test("a screen that does not know its viewer still draws its button: there is nobody to ask the record about", async () => {
  const { CheckoutLink } = await load();
  recordPaidArrival(ALICE);
  const drawn = hookHost(CheckoutLink).render({ plan: "pro", userId: null, children: "Get Pro" });
  assert.equal(typeName(drawn), "button");
});

test("the yearly line under a button says nothing of its own, so the sentence is printed once", async () => {
  const { CheckoutLink } = await load();
  recordPaidArrival(ALICE);
  assert.equal(hookHost(CheckoutLink).render({ plan: "pro", billing: "yearly", userId: ALICE, alt: true, children: "or a year" }), null);
  // With no receipt it is the link it was.
  session.held.clear();
  assert.equal(typeName(hookHost(CheckoutLink).render({ plan: "pro", billing: "yearly", userId: ALICE, alt: true, children: "or a year" })), "NewTabLink");

  const alt = withoutComments(src("components/YearlyAlt.tsx"));
  assert.match(alt, /<CheckoutLink plan="pro" billing="yearly"[^>]*\salt\s/, "YearlyAlt does not say it is the second button");
});

test("the server, and so the first client render, draws the button whatever the tab holds", async () => {
  const { CheckoutLink } = await load();
  recordPaidArrival(ALICE);
  const props: Parameters<typeof CheckoutLink>[0] = { plan: "pro", userId: ALICE, email: null, children: "Get Pro" };
  const html = renderToString(createElement(CheckoutLink, props));
  assert.match(html, /^<a [^>]*href="https:\/\/[^"]*lemonsqueezy[^"]*"/, "the server snapshot read this tab's storage: that is a hydration mismatch on the Buy button");
  assert.ok(!html.includes("data-paid-pending"));

  const code = withoutComments(src("components/CheckoutLink.tsx"));
  assert.match(code, /function serverPaidPending\(\): PaidPending \{\s*return NOT_PENDING;\s*\}/);
  assert.match(code, /return useSyncExternalStore\(noSubscription, \(\) => paidPending\(userId\), serverPaidPending\);/);
});

test("the link for whoever holds the card is not drawn, and not handed over, for an account that has paid", async (t) => {
  const { CopyCheckoutLink } = await load();
  const props = { plan: "pro" as const, userId: ALICE, email: null, label: "Copy link", copied: "Copied", failed: "Copy failed", note: "note" };
  // The copy's "Copied"/"Copy failed" word is taken back on a `window` timer;
  // that is all of `window` this process is given, and only for this test.
  const g = globalThis as Record<string, unknown>;
  const hadWindow = "window" in g;
  if (!hadWindow) g.window = { setTimeout, clearTimeout };
  t.after(() => { if (!hadWindow) delete g.window; });

  // No receipt: the button, as on main.
  const host = hookHost(CopyCheckoutLink);
  const idle = host.render(props);
  assert.equal(typeName(idle), "div");
  const button = elements(idle).find((e) => e.type === "button");
  assert.ok(button, "the copy button is gone for an account with no receipt");

  // With one: nothing at all.
  recordPaidArrival(ALICE);
  assert.equal(hookHost(CopyCheckoutLink).render(props), null);

  // And a page drawn before the receipt (restored from the back/forward
  // cache) whose button is pressed after it. There is no clipboard in this
  // process, so a copy that went ahead ends in the fallback field holding the
  // checkout address; a refused one changes nothing.
  (button.props.onClick as () => void)();
  await new Promise((r) => setTimeout(r, 20));
  session.held.clear(); // so the flush below draws the button's own tree again
  assert.deepEqual(urls(host.flush()), [], "a checkout address was produced for an account that has paid");

  // The control for that: with no receipt the same press does produce it.
  const free = hookHost(CopyCheckoutLink);
  const freeButton = elements(free.render(props)).find((e) => e.type === "button");
  (freeButton?.props.onClick as () => void)();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(urls(free.flush()).filter((u) => u.includes("lemonsqueezy")).length, 1, "the control did not reach the fallback field, so the assertion above proves nothing");
});

// ── the source ───────────────────────────────────────────────────────────

test("the record is read through lib/paid-arrival.ts and nothing here writes it", () => {
  const lib = withoutComments(src("lib/paid-pending.ts"));
  assert.match(lib, /import \{ paidArrivalStands, paidArrivalWaitedOut, type ArrivalStore \} from "\.\/paid-arrival";/);
  assert.match(lib, /if \(!paidArrivalStands\(userId, now, store\)\) return NOT_PENDING;/);
  for (const code of [lib, withoutComments(src("components/CheckoutLink.tsx"))]) {
    assert.ok(!/recordPaidArrival|forgetPaidArrival|recordWaitedOut|sessionStorage/.test(code), "the record is the home's to write and forget");
  }
  // The key the home writes under is the key this reads: one scope, one name.
  const s = tab();
  recordPaidArrival(ALICE, T0, s);
  assert.deepEqual([...s.held.keys()], [scopedKey(PAID_ARRIVAL_KEY, ALICE)]);
});

test("all three ways to a checkout sit behind the record: the anchor, the copied link and the late redirect", () => {
  const code = withoutComments(src("components/CheckoutLink.tsx"));
  assert.match(code, /import \{ buyBlocked, NOT_PENDING, paidPending, type PaidPending \} from "@\/lib\/paid-pending";/);

  const link = code.slice(code.indexOf("export function CheckoutLink("), code.indexOf("export function CopyCheckoutLink("));
  const copy = code.slice(code.indexOf("export function CopyCheckoutLink("));
  assert.equal([...code.matchAll(/checkoutUrl\(/g)].length, 3, "a fourth way to a checkout was written; put it behind the record and count it here");

  // The anchor: the refusal returns before the branch that builds the href.
  const refusal = link.indexOf("if (paid !== NOT_PENDING) return alt ? null : <Suspense fallback={null}><PaidPendingLine");
  const anchor = link.indexOf("const href = checkoutUrl(plan, userId, email, meta, period);");
  assert.ok(refusal > 0 && anchor > refusal, "the anchor's href is built before the record is asked");
  assert.match(link, /const paid = usePaidPending\(userId \?\? paidBuyer\);/);

  // The late redirect: asked with the id the press resolved, before any mark,
  // any report and the navigation, and it returns.
  const go = link.slice(link.indexOf("const go = useSingleFlight("), refusal);
  const asked = go.indexOf("if (buyBlocked(user.id)) {");
  assert.ok(asked > 0, "the press that resolves a session does not ask the record");
  assert.match(go.slice(asked), /^if \(buyBlocked\(user\.id\)\) \{\s*setPaidBuyer\(user\.id\);\s*return;\s*\}/);
  for (const later of ["markUpgradeStarted();", "recordCheckout(", "rememberCheckoutOrigin(", "window.location.href = checkoutUrl("]) {
    assert.ok(go.indexOf(later) > asked, `${later} runs before the record is asked`);
  }

  // The copied link: not drawn, and refused again on the press.
  assert.match(copy, /const paid = usePaidPending\(userId\);/);
  const press = copy.indexOf("if (buyBlocked(userId)) return;");
  assert.ok(press > 0 && press < copy.indexOf("checkoutUrl("), "the copy builds the address before asking");
  assert.ok(copy.indexOf("if (paid !== NOT_PENDING) return null;") < copy.indexOf("<button"), "the copy button is drawn before the record is asked");
});

test("the sentence is fetched when it is owed, and is not in the first scripts of every screen that sells", () => {
  const code = withoutComments(src("components/CheckoutLink.tsx"));
  assert.match(code, /const PaidPendingLine = lazy\(\(\) => import\("@\/components\/PaidPendingLine"\)\.then\(\(m\) => \(\{ default: m\.PaidPendingLine \}\)\)\);/);
  const statics = [...code.matchAll(/^import [^;]*? from "([^"]+)";/gm)].map((m) => m[1]);
  for (const heavy of ["@/components/PaidPendingLine", "@/app/language-provider", "@/components/CopyEmail"]) {
    assert.ok(!statics.includes(heavy), `components/CheckoutLink.tsx imports ${heavy} at the top: /upgrade's first-load budget pays for a sentence it almost never draws`);
  }
  assert.ok(statics.includes("@/lib/paid-pending"), "the decision itself is not lazy: a button that waits for a chunk before refusing is a live button meanwhile");
});

test("two sentences side by side are drawn as one", () => {
  const line = withoutComments(src("components/PaidPendingLine.tsx"));
  // Settings and the profile put Pro and Max in one row. The second of two
  // adjacent sentences is `display: none`, which is also out of the
  // accessibility tree, so it is neither drawn nor read out twice.
  assert.match(line, /<span role="status" data-paid-pending=\{late \? "late" : "pending"\}\s+className="[^"]*\[\[data-paid-pending\]\+&\]:hidden[^"]*"/);
});
