/**
 * Noticing that a student's plan changed while they were on another tab.
 *
 * Every upgrade button in the app is `target="_blank"` — checkout opens beside
 * Stydra rather than replacing it. That is the right thing for the purchase
 * (losing an in-progress screen to a payment form is worse) and it is why the
 * app never found out the purchase happened: eight screens read `plan` once on
 * mount and nothing in the app re-read it. A student paid, closed the Lemon
 * Squeezy tab, came back to a page still saying Free with the upgrade wall
 * still in front of the feature they had just bought.
 *
 * There is no reliable event for "the purchase completed". The webhook lands on
 * our server, not in the browser, and it lands whenever Lemon Squeezy sends it —
 * usually a second or two after the receipt, occasionally longer. So the tab
 * coming back into view is the signal, and after a checkout click the answer is
 * worth asking for more than once.
 *
 * Everything here is pure or storage-only so it can be tested without a DOM;
 * lib/use-plan-refresh.ts is the twelve lines of React around it.
 */

/**
 * Every host lib/checkout.ts sends people to: the two checkout links, the
 * customer portal, and the signed portal URL we store per profile. All three
 * are places where a plan changes and the webhook, not the browser, finds out.
 */
export const BILLING_DOMAIN = "lemonsqueezy.com";

/** Tab-scoped, so two tabs don't poll on each other's behalf. */
export const UPGRADE_KEY = "stydra-upgrade-started";

/**
 * Delays before each read after the student comes back from checkout, in ms.
 *
 * Cumulative: ~29s across five reads, front-loaded because the webhook usually
 * lands before they finish reading the receipt. Past that a slow webhook is
 * indistinguishable from an abandoned checkout, and the next tab switch will
 * pick it up anyway.
 */
export const RETRY_DELAYS = [0, 2_000, 4_000, 8_000, 15_000] as const;

/** How stale a plan has to be before an ordinary tab switch is worth a read. */
export const STALE_MS = 10_000;

/**
 * A checkout mark older than this is ignored.
 *
 * sessionStorage survives reloads, so an abandoned checkout in a tab left open
 * overnight would otherwise greet the student with a poll storm in the morning.
 */
export const MARK_TTL_MS = 60 * 60 * 1000;

/** Does this href lead somewhere a plan can change? */
export function isBillingHref(href: string | null | undefined): boolean {
  if (!href) return false;
  let host: string;
  try {
    // Relative hrefs resolve against the app, never against the billing domain,
    // so a page at /checkout/buy/… can't be mistaken for one.
    host = new URL(href, "https://stydra.app").host.toLowerCase();
  } catch {
    return false;
  }
  // Subdomains only, plus the apex. `evil-lemonsqueezy.com` and
  // `lemonsqueezy.com.example.net` both fail this, which is the point.
  return host === BILLING_DOMAIN || host.endsWith(`.${BILLING_DOMAIN}`);
}

/** Remember that this tab sent someone to checkout. Never throws. */
export function markUpgradeStarted(now: number = Date.now()): void {
  try {
    sessionStorage.setItem(UPGRADE_KEY, String(now));
  } catch {
    /* Private mode. The stale-read path still covers this, just more slowly. */
  }
}

/**
 * Was a checkout started in this tab? Consumes the mark, so the retry schedule
 * runs once per purchase attempt rather than on every tab switch afterwards.
 */
export function takeUpgradeStarted(now: number = Date.now()): boolean {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(UPGRADE_KEY);
    if (raw !== null) sessionStorage.removeItem(UPGRADE_KEY);
  } catch {
    return false;
  }
  if (raw === null) return false;
  // `Number("")` is 0, not NaN — an empty value would otherwise read as a mark
  // set at the epoch, which is a timestamp rather than the absence of one.
  const at = raw.trim() === "" ? NaN : Number(raw);
  // A mark from the future is a clock that moved, not a purchase.
  return Number.isFinite(at) && now - at >= 0 && now - at < MARK_TTL_MS;
}

/** Is a plan read from `lastReadAt` old enough to be worth repeating? */
export function isStale(lastReadAt: number, now: number = Date.now()): boolean {
  return now - lastReadAt >= STALE_MS;
}
