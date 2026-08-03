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
 * Everything here is pure, storage-only, or takes its clock as an argument, so
 * it can be tested without a DOM; lib/use-plan-refresh.ts is the React around
 * it — the listeners, and nothing else worth getting wrong.
 */
import { writtenWithin } from "./dates";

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
  // Empty is not a mark set at the epoch, unreadable is not a mark at all, and
  // a mark from the future is a clock that moved rather than a purchase. All
  // three used to be spelled out here; they are the whole of `writtenWithin`,
  // and the upgrade nudge had reinvented two of them wrong.
  return writtenWithin(raw, MARK_TTL_MS, now);
}

/** Is a plan read from `lastReadAt` old enough to be worth repeating? */
export function isStale(lastReadAt: number, now: number = Date.now()): boolean {
  return now - lastReadAt >= STALE_MS;
}

/**
 * Whatever `setTimeout` hands back. Opaque on purpose: this module never looks
 * inside one, and pinning it to `NodeJS.Timeout` would mean a test that wants
 * to drive the clock has to fabricate one.
 */
type TimerHandle = unknown;

export type ScheduleOptions = {
  /** Called for a read that threw. The schedule carries on regardless. */
  onError?: (e: unknown) => void;
  delays?: readonly number[];
  setTimer?: (fn: () => void, ms: number) => TimerHandle;
  clearTimer?: (handle: TimerHandle) => void;
};

/**
 * Read again, and again, until the plan moves or the delays run out.
 *
 * `read` resolves true when the plan changed — the purchase landed, and there
 * is nothing left to wait for. False means "still the old plan", including the
 * read that failed and returned nothing, and that is a reason to keep waiting
 * rather than to stop.
 *
 * So is a read that *throws*. This is the schedule a student who has just paid
 * is sitting in front of, and the two hops it makes — the auth chunk, then the
 * row — are both over a network that has just been interrupted by a tab switch
 * and a payment form. One blip used to end the schedule outright: the catch
 * logged, nothing rescheduled, and the paywall stayed up until they thought to
 * switch tabs again. An error is the case for reading again, not against it.
 *
 * Returns a cancel. A read still in flight when it is called resolves into a
 * schedule that has already stopped, and stops with it.
 */
export function scheduleReads(read: () => Promise<boolean>, opts: ScheduleOptions = {}): () => void {
  const {
    onError = () => {},
    delays = RETRY_DELAYS,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  } = opts;

  let cancelled = false;
  let handle: TimerHandle;

  function step(i: number): void {
    if (cancelled || i >= delays.length) return;
    handle = setTimer(() => {
      read().then(
        (moved) => {
          if (!moved) step(i + 1);
        },
        (e) => {
          onError(e);
          step(i + 1);
        },
      );
    }, delays[i]);
  }

  step(0);

  return () => {
    cancelled = true;
    if (handle !== undefined) clearTimer(handle);
  };
}
