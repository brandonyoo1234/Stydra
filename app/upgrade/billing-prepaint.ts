/**
 * The period a link asked for, on screen before React knows the link said it.
 *
 * /upgrade is a static page, and it opens on the year. `?billing=monthly` is
 * read through `useSyncExternalStore`, whose answer lands on the pass after
 * the first one — and that first one is painted. Measured on a production
 * build at 390 px, a reader arriving on `?billing=monthly` was shown the
 * year's card ($12.50 a month, billed once at $149.99, Yearly pressed) and
 * then watched it turn into the month's, with everything under the price
 * moving up 22 px:
 *
 * - on a hard load, for as long as the HTML stands before the bundles run —
 *   0.6 s on a fast connection, 3.5 s on Slow 4G with a 4x slower processor;
 * - on the way in from /onboarding, which is a client-side navigation, for a
 *   frame on a fast machine and about a second on a 6x slower one. There the
 *   first render reads `window.location` before the router has moved it, and
 *   the store's own correction is a passive effect, which runs after paint.
 *
 * That reader is the one the link exists for: somebody quoted $19.99 a month,
 * met first by the price they were being protected from.
 *
 * So while nothing has been heard from the link, the page draws Pro's quote
 * twice — the year, and the month beside it, hidden — and what decides which
 * of the two is displayed is an attribute on <html> that needs no React:
 *
 * - `billingPrepaintScript` is inline in the page above the cards and runs
 *   while the HTML is parsed, so a hard load never paints the year first;
 * - `showAskedBilling` is the same test in a layout effect, for the page React
 *   drew itself (an inline script React inserts never runs). A layout effect
 *   runs after the router has moved the address and before the browser paints.
 *
 * Once the store has answered, React is drawing the right period on its own,
 * the hidden copy is gone and the attribute is taken off.
 *
 * Only "monthly" is ever marked. The year is what the page draws unasked, so
 * `?billing=yearly` is already right, and anything else is "they didn't say".
 */
import { billingNamed, type Billing } from "@/lib/checkout";
import { addressCarriesSignIn } from "@/lib/auth-hint";

/** On <html>: the link asked for the month and React has not caught up yet. */
export const ASKED_ATTR = "data-billing-asked";

/** On each of the two copies of Pro's quote: the period that copy is for. */
export const VIEW_ATTR = "data-billing-view";

/**
 * Which of the two copies is displayed.
 *
 * Unlayered, so it outranks the utility classes on the copies themselves
 * (Tailwind's are in a layer). The month's copy is hidden unless the mark is
 * up; the year's is hidden only while it is. A copy carries `VIEW_ATTR` only
 * while both are drawn, so neither rule can hide a quote that stands alone.
 */
export const BILLING_PREPAINT_CSS = [
  `html:not([${ASKED_ATTR}="monthly"]) [${VIEW_ATTR}="monthly"]{display:none}`,
  `html[${ASKED_ATTR}="monthly"] [${VIEW_ATTR}="yearly"]{display:none}`,
].join("");

/** Whether this query string asks for the period the page does not open on. */
export function asksForMonthly(search: string): boolean {
  return billingNamed(new URLSearchParams(search).get("billing")) === "monthly";
}

/**
 * The inline script. Plain ES5 and self-contained: it runs while the HTML is
 * parsed, before any of the page's JavaScript. The same test as
 * `asksForMonthly`, which tests/billing-prepaint.test.ts holds it to.
 */
export function billingPrepaintScript(): string {
  const J = JSON.stringify;
  return (
    `(function(){try{if(new URLSearchParams(location.search).get("billing")==="monthly")` +
    `document.documentElement.setAttribute(${J(ASKED_ATTR)},"monthly");}catch(e){}})();`
  );
}

type Host = {
  location: { search: string };
  document: { documentElement: { setAttribute(name: string, value: string): void; removeAttribute(name: string): void } };
};

/**
 * Put the mark up, or take it down, for the period React is drawing.
 *
 * `settled` is what the store has said: null until it has read the address
 * this page was opened at. While it is null and the address asks for the
 * month, the mark goes up so the month's copy is the one displayed; as soon as
 * the store has spoken — or when the address never asked — it comes off, and
 * the toggle is the only thing that decides the period from then on.
 */
export function showAskedBilling(settled: Billing | null, host: Host = window): void {
  const root = host.document.documentElement;
  if (settled === null && asksForMonthly(host.location.search)) root.setAttribute(ASKED_ATTR, "monthly");
  else root.removeAttribute(ASKED_ATTR);
}

/**
 * On <html>: this address is finishing a sign-in, so the layout's "out" is a
 * guess about to be wrong.
 *
 * app/upgrade/page.tsx draws a stranger's buy links in the server's HTML,
 * shown on `data-auth="out"`, which app/layout.tsx stamps from storage before
 * the first paint. The one reader that stamp is wrong for is the one arriving
 * on `?code=` or `#access_token=`: no token is stored yet because the client
 * has not read the address. This mark hides the links from them, as the page's
 * own session read (./known-stranger) already refuses to call them a stranger.
 */
export const PENDING_ATTR = "data-auth-pending";

/**
 * The inline script that puts the mark up, run while the HTML is parsed. Plain
 * ES5, and the same test as `addressCarriesSignIn` in lib/auth-hint.ts:
 * tests/upgrade-first-paint-buy.test.ts runs both over the same addresses.
 * Rendered whether or not there is a year; the links are drawn either way.
 */
export function signInPendingScript(): string {
  return (
    `(function(){try{var l=location,h=l.hash,f=new URLSearchParams(h.charAt(0)==="#"?h.slice(1):h);` +
    `if(new URLSearchParams(l.search).has("code")||f.get("access_token")||f.has("error_description"))` +
    `document.documentElement.setAttribute(${JSON.stringify(PENDING_ATTR)},"");}catch(e){}})();`
  );
}

/**
 * The same mark from a layout effect, for the page React drew itself, where no
 * inline script runs; and off again once the session read has settled and no
 * guessed link is left on the page.
 */
export function showSignInPending(
  unread: boolean,
  host: { location: { search: string; hash: string }; document: Host["document"] } = window,
): void {
  const root = host.document.documentElement;
  if (unread && addressCarriesSignIn(host.location)) root.setAttribute(PENDING_ATTR, "");
  else root.removeAttribute(PENDING_ATTR);
}
