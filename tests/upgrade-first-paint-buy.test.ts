/**
 * /upgrade's server HTML: a stranger's buy links are in it, pressable from the
 * first paint.
 *
 * Measured on main against the local production build (360x740, touch, CPU 4x,
 * a fixed 560 ms per request, cold, signed out): the prerendered page drew Get
 * Pro and Get Max as non-interactive silhouettes, and the real links arrived
 * only after hydration and the session read, seconds after the first paint.
 * The HTML held no signup link at all, in the cards or in the nav.
 *
 * What has to stay true:
 *
 *  - on the unread pass (the server's HTML, and the client until the session
 *    read settles) each paid card carries both the silhouette and a real
 *    signup link, and so does the nav;
 *  - the links are shown only on the layout's plain "out" guess. Never on
 *    "in" (a subscriber is never shown a buy link), never where storage could
 *    not be read (no attribute), never while the address is finishing a
 *    sign-in (`data-auth-pending`); the silhouette is shown in exactly the
 *    other cases, so one of the two always stands and never both;
 *  - the pending mark is the same rule as `addressCarriesSignIn`, and its
 *    script is in the HTML whether or not there is a year;
 *  - nothing is drawn on the guess once a read has failed.
 *
 * (The nav's height is tests/upgrade-nav-height.test.ts.)
 *
 * This file runs with no yearly variant configured, the suite's default;
 * tests/upgrade-first-paint-buy-yearly.test.ts runs the year's twin links.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

import { addressCarriesSignIn } from "../lib/auth-hint";
import { anchors, assertExactlyOneStands, silhouettes, arrivesWith } from "./upgrade-first-paint";

// Before anything reads lib/checkout, which settles YEARLY_AVAILABLE on import:
// every module that reaches it is imported below, not at the top.
delete process.env.NEXT_PUBLIC_CHECKOUT_PRO_YEARLY;
const page = async () => renderToString(createElement((await import("../app/upgrade/page")).default));
const prepaint = () => import("../app/upgrade/billing-prepaint");

test("the server's HTML carries a signup link in each paid card and the nav's pair, all on the guess", async () => {
  const { YEARLY_AVAILABLE } = await import("../lib/checkout");
  assert.equal(YEARLY_AVAILABLE, false, "this file is the no-year case");
  const html = await page();
  const links = anchors(html).filter((a) => a.href.includes("mode=signup") || a.href.startsWith("/auth?"));
  const cards = links.filter((a) => /plan%3D(pro|max)/.test(a.href));
  assert.deepEqual(cards.map((a) => arrivesWith(a.href)), [
    { plan: "pro", billing: "monthly" },
    { plan: "max", billing: "monthly" },
  ], "the cards' signup links are not in the server's HTML");
  const nav = /<nav[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
  const navLinks = anchors(nav).filter((a) => a.href.startsWith("/auth?"));
  assert.equal(navLinks.length, 2, "the nav's Sign in / Sign up pair is not in the server's HTML");
  const skeletons = silhouettes(html);
  assert.equal(skeletons.length, 2, "one silhouette per paid card");
  assertExactlyOneStands([...cards, ...navLinks], skeletons);
});

const ADDRESSES: { search: string; hash: string }[] = [
  { search: "", hash: "" },
  { search: "?code=abc", hash: "" },
  { search: "?code=", hash: "" },
  { search: "?plan=pro&code=x&billing=monthly", hash: "" },
  { search: "?codes=1", hash: "" },
  { search: "?plan=pro", hash: "#code=x" },
  { search: "", hash: "#access_token=x" },
  { search: "", hash: "#access_token=" },
  { search: "", hash: "#access_token=x&type=signup" },
  { search: "", hash: "#error_description=expired" },
  { search: "", hash: "#error_description" },
  { search: "", hash: "#error=x" },
  { search: "", hash: "access_token=x" },
  { search: "", hash: "#top" },
];

function fakeRoot() {
  const attrs = new Map<string, string>();
  return { attrs, setAttribute: (k: string, v: string) => { attrs.set(k, v); }, removeAttribute: (k: string) => { attrs.delete(k); } };
}

test("the inline script marks a sign-in in the address by the rule every other page uses", async () => {
  const { PENDING_ATTR, signInPendingScript } = await prepaint();
  const script = signInPendingScript();
  for (const where of ADDRESSES) {
    const root = fakeRoot();
    new Function("location", "document", script)(where, { documentElement: root });
    assert.equal(root.attrs.has(PENDING_ATTR), addressCarriesSignIn(where), `the script, on ${JSON.stringify(where)}`);
  }
  // At least one of each, or the parity above proves nothing.
  assert.ok(ADDRESSES.some((w) => addressCarriesSignIn(w)) && ADDRESSES.some((w) => !addressCarriesSignIn(w)));
  const root = fakeRoot();
  const unreadable = { get search(): string { throw new Error("no address"); }, hash: "" };
  assert.doesNotThrow(() => new Function("location", "document", script)(unreadable, { documentElement: root }));
  assert.doesNotMatch(script, /=>|\bconst\b|\blet\b|`/, "the inline script is not ES5");
});

test("the pending script is in the HTML without a year, above the first guessed link", async () => {
  const { signInPendingScript } = await prepaint();
  const html = await page();
  const at = html.indexOf(signInPendingScript().replace(/"/g, "&quot;"));
  const raw = html.indexOf(signInPendingScript());
  const script = Math.max(at, raw);
  assert.ok(script > 0, "the pending script is not rendered when there is no year");
  assert.ok(script < html.indexOf("mode=signup"), "the script runs after the links it hides are parsed");
});

test("the layout effect puts the mark up for an unread page on a sign-in address, and takes it off otherwise", async () => {
  const { PENDING_ATTR, showSignInPending } = await prepaint();
  for (const where of ADDRESSES) {
    for (const unread of [true, false]) {
      const root = fakeRoot();
      root.attrs.set(PENDING_ATTR, "");
      showSignInPending(unread, { location: where, document: { documentElement: root } });
      assert.equal(root.attrs.has(PENDING_ATTR), unread && addressCarriesSignIn(where),
        `unread=${unread} on ${JSON.stringify(where)}`);
    }
  }
});

test("nothing is drawn on the guess once a read has failed, or once it has answered", async () => {
  // The failed read is client state the server never renders, so the rule is
  // held where it is written: the guess is the unread pass and nothing wider.
  const { src } = await import("./source-scan");
  const { withoutComments } = await import("./strip-comments");
  const code = withoutComments(src("app/upgrade/page.tsx"));
  assert.match(code, /const unread = !signedOut && plan === null && !planFailed;/);
  assert.match(code, /const guessBuy = \([^)]*\) => unread && \(/);
  assert.match(code, /opacity-60 select-none\$\{unread \? ` \$\{GUESS_IN\}` : ""\}/);
});
