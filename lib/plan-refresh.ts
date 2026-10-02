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
import { planRank } from "./plan";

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

/**
 * The wait for one arrival only: `/?upgraded=1`, Lemon Squeezy's confirmation
 * button, on app/signed-in-home.tsx.
 *
 * Everywhere else "a slow webhook is indistinguishable from an abandoned
 * checkout" is true and RETRY_DELAYS is right to stop at half a minute. Here it
 * is not: this address is only ever reached from a receipt, so the student has
 * paid, and a screen that stops asking after 29 s leaves them on Free until
 * they think to reload. The same five reads first, then four more at widening
 * gaps — 59 s, ~2 min, ~4 min and ~9 min after arriving — which is nine reads
 * in nine minutes, not a poll.
 */
export const CHECKOUT_RETURN_DELAYS = [...RETRY_DELAYS, 30_000, 60_000, 120_000, 300_000] as const;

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
 * When was a checkout started in this tab? Null when none was, or when the one
 * that was is older than the TTL. Reads; never writes.
 *
 * The moment rather than a yes/no, because it is also the mark's identity: a
 * consumer that has already answered one mark can tell a second purchase
 * attempt from the same one it has already seen by the timestamp alone, which
 * is what `shouldStartSchedule` below is.
 *
 * Empty is not a mark set at the epoch, unreadable is not a mark at all, and a
 * mark from the future is a clock that moved rather than a purchase. All three
 * used to be spelled out inline; they are the whole of `writtenWithin`, and the
 * upgrade nudge had reinvented two of them wrong.
 */
export function upgradeStartedAt(now: number = Date.now()): number | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(UPGRADE_KEY);
  } catch {
    /* Private mode, or no storage at all. The stale-read path still covers it. */
    return null;
  }
  if (!writtenWithin(raw, MARK_TTL_MS, now)) return null;
  return Number(String(raw).trim());
}

/** Forget the checkout. Never throws. */
export function clearUpgradeStarted(): void {
  try {
    sessionStorage.removeItem(UPGRADE_KEY);
  } catch {
    /* Private mode, or no storage at all. There was nothing to forget. */
  }
}

/**
 * Was a checkout started in this tab? Consumes the mark.
 *
 * Kept, and no longer used by lib/use-plan-refresh.ts, which is the whole
 * point of it being kept: it is the shape the bug had. The mark is tab-global
 * and this took it away from every other reader, and there are twelve readers
 * — app/loading-wrapper.tsx mounts one in the root layout on every page, and
 * the screen that took the money mounts a second beside it. The wrapper
 * resolves its user from `getSession()`, a local read; /upgrade, /podcast,
 * /dashboard and /upload resolve theirs from `getUser()`, a network
 * round-trip. So the wrapper always got there first and always ate the mark,
 * and the screen with the live buy button on it — the one a student who has
 * just paid is looking at — fell through to `isStale(lastReadAt)`, which is
 * false for the first ten seconds of its own life and then worth one read per
 * tab switch. In Instagram's webview there is no other tab to switch to.
 *
 * `upgradeStartedAt` + `clearUpgradeStarted` are the same two operations,
 * separated, so a reader can look without taking.
 */
export function takeUpgradeStarted(now: number = Date.now()): boolean {
  const at = upgradeStartedAt(now);
  clearUpgradeStarted();
  return at !== null;
}

/**
 * One consumer's memory of the mark it has already answered.
 *
 * Not a boolean: a student who abandons one checkout and starts another gets a
 * second mark with a later timestamp, and that is a second purchase attempt
 * which deserves its own schedule. A boolean would answer "already handled"
 * and leave them on a live buy button for the second time.
 */
export type MarkMemory = { handled: number | null };

/**
 * Should this consumer start a post-checkout schedule right now?
 *
 * True at most once per mark per memory, and true for every memory that asks —
 * which is the difference between this and `takeUpgradeStarted`. Twelve
 * consumers, each with its own `plan` in its own `useState`; nothing hands the
 * winner's answer to the others, so every one of them has to be allowed to
 * find out for itself.
 *
 * The mark is left where it is. It is cleared when a read reports the plan
 * actually moved, or it ages out on `MARK_TTL_MS` — so a webhook slower than
 * the ~29s of RETRY_DELAYS is picked up by the next mount or tab return
 * instead of being lost with the mark that was consumed to look at it.
 */
export function shouldStartSchedule(memory: MarkMemory, now: number = Date.now()): boolean {
  const at = upgradeStartedAt(now);
  if (at === null || at === memory.handled) return false;
  memory.handled = at;
  return true;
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
  /**
   * Called once, when the last delay's read has answered and the plan still
   * has not moved. Never for a schedule that was cancelled, and never for one
   * that ended because the plan did move.
   */
  onExhausted?: () => void;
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
    onExhausted = () => {},
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  } = opts;

  let cancelled = false;
  let handle: TimerHandle;

  function step(i: number): void {
    if (cancelled) return;
    if (i >= delays.length) {
      // Only reachable from a read that answered: an empty list has nothing
      // to run out of, and `step(0)` on one says nothing.
      if (i > 0) onExhausted();
      return;
    }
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

/**
 * The query Lemon Squeezy's confirmation button brings a buyer home on:
 * `https://stydra.xyz/?upgraded=1` (item 8c of .claude/million/OWNER-DO-THIS.md
 * is where that address is set).
 *
 * It is the one arrival that says a checkout finished, but not that the plan
 * changed: the page it opens is a new tab with no mark in it, and the webhook
 * may land after the page does. So app/signed-in-home.tsx writes the mark
 * itself and lets `usePlanRefresh` wait exactly as it does after any other
 * checkout, and says nothing about the plan until a read answers with one.
 */
export const UPGRADED_PARAM = "upgraded";

/** Did this load come from a finished checkout? Only `?upgraded=1` says so. */
export function arrivedFromCheckout(search: string): boolean {
  return new URLSearchParams(search).get(UPGRADED_PARAM) === "1";
}

/**
 * `href` without `?upgraded=`, as a path to hand `history.replaceState`, or
 * null when there is nothing to take out.
 *
 * Taken out once read, so a reload is an ordinary visit rather than a second
 * "you're on Pro". Everything else in the address stays where it was — a
 * `?lang=` beside it is the reader's language, and the hash is theirs too.
 */
export function urlWithoutUpgradedParam(href: string): string | null {
  try {
    const url = new URL(href);
    if (!url.searchParams.has(UPGRADED_PARAM)) return null;
    url.searchParams.delete(UPGRADED_PARAM);
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

/**
 * Has this arrival paid for a plan no read has shown yet?
 *
 * `fromCheckout` is `arrivedFromCheckout` for the load, and `plan` is whatever
 * the screen holds: "free", a paid plan, or null for a read that failed or has
 * not answered. Free and unread are both "not yet" — the receipt is the
 * evidence and the row is late — and while that stands the screen must not
 * sell the plan again, or count an offer it should not be making. By rank, so
 * a tier this build has not heard of (which ranks above Max) is not kept
 * waiting for a plan it already has.
 */
export function checkoutPending(fromCheckout: boolean, plan: string | null | undefined): boolean {
  return fromCheckout && planRank(plan) <= planRank("free");
}
