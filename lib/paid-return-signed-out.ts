import { UPGRADED_PARAM } from "@/lib/plan-refresh";

/**
 * `/?upgraded=1` opened where nobody is signed in.
 *
 * Lemon Squeezy's confirmation button points at that address, and the browser
 * that follows it is often not the one the account lives in: the copied
 * checkout link exists so whoever holds the card pays on their own device, and
 * an installed app opens checkout in a browser sheet with its own storage. The
 * plan went onto the account it was bought for; this browser just isn't
 * signed in to it. Shown the plain marketing page, the person who paid a
 * minute ago is looking at "Start free" and wondering whether it worked.
 *
 * So app/landing-page.tsx says the payment arrived and where the plan is — but
 * only once the session check has ANSWERED that nobody is signed in:
 *
 * - `null` is the check still running. A signed-in buyer passes through it on
 *   every load, and their home (app/signed-in-home.tsx) has its own handling
 *   of this arrival; telling them to sign in would be wrong for a moment and
 *   would take the parameter their home is about to read.
 * - an outage is the absence of an answer, and the page says so instead.
 *
 * It claims nothing about the plan being active. A finished checkout is all
 * the address says; the webhook may still be on its way.
 */
export function paidReturnSignedOut(fromCheckout: boolean, loggedIn: boolean | null, outage: boolean): boolean {
  return fromCheckout && loggedIn === false && !outage;
}

/**
 * Where the strip's sign-in link comes back to: this same arrival.
 *
 * Signed in, `/?upgraded=1` is the home's to read (app/signed-in-home.tsx): it
 * waits for the plan the way it does after any checkout and says so when the
 * read answers. A bare /auth would land the buyer on the dashboard, which
 * knows nothing about a payment — the same "did it work?" one page later.
 */
export const PAID_RETURN_HOME = `/?${UPGRADED_PARAM}=1`;
