/**
 * A receipt's arrival, remembered for longer than the one mount that saw it.
 *
 * Lemon Squeezy's confirmation button brings a buyer to `/?upgraded=1`, and
 * app/signed-in-home.tsx takes the parameter out of the address as soon as it
 * has read it. Until this file, that read was the only thing that knew: a
 * reload, or a trip to another screen and back, mounted a home that had never
 * heard of the receipt. With the webhook still on its way that home drew the
 * Upgrade button, the plan banner and the priced rows for an account that had
 * paid minutes earlier, and counted an offer. The line shown when the long wait
 * runs out even says "Reload this page", which was the instruction that ended
 * the protection.
 *
 * So the arrival leaves a record, and a later mount asks for it:
 *
 * - sessionStorage, like the checkout mark it sits beside (lib/plan-refresh.ts)
 *   and for the same reason: it describes this tab's return from a checkout. A
 *   reload keeps it and a closed tab ends it.
 * - Under the account (lib/user-scope.ts). The next person to sign in on this
 *   tab has no receipt, and is not told a payment arrived.
 * - For `MARK_TTL_MS`, the hour the mark itself lives, counted from the arrival
 *   and never renewed by a reload. The other candidate was the length of
 *   CHECKOUT_RETURN_DELAYS, nine minutes; but a remount starts that wait again,
 *   so a record that short would run out in the middle of the second one, and
 *   the buyer who did as the late line says would be sold the plan again at
 *   minute ten. Past the hour the mark has gone too, nothing is still asking,
 *   and the home is an ordinary one.
 * - Gone the moment a read says paid. A reload after that is a plain paid home.
 *
 * It also keeps one more fact: that the long wait already ran its length. A
 * reload then shows the line with the address to write to at once, not "this
 * can take a minute" for a second nine minutes.
 *
 * Nothing here touches a global but the default store, and every function takes
 * its store and its clock, so the tests run without a browser. A store that
 * throws on access (private mode, a webview refusing storage) reads as no
 * record and writes nothing; the home then starts its wait without the mark,
 * see `startWithoutMark` in lib/use-plan-refresh.ts.
 */
import { writtenWithin } from "./dates";
import { MARK_TTL_MS } from "./plan-refresh";
import { scopedKey } from "./user-scope";

export const PAID_ARRIVAL_KEY = "stydra-paid-arrival";

/** How long an arrival is remembered: as long as the checkout mark is. */
export const PAID_ARRIVAL_TTL_MS = MARK_TTL_MS;

/** Written after the moment once the long wait has run out. */
const LATE = "late";

/** The three calls this needs from a `Storage`. */
export type ArrivalStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/** This tab's store, or null where even naming it throws. */
function tabStore(): ArrivalStore | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export type PaidArrival = {
  /** When the receipt brought them here, in ms. */
  at: number;
  /** The long wait has already run out once for this arrival. */
  late: boolean;
};

/**
 * `userId`'s standing arrival, or null: none written, written for somebody
 * else, older than the hour, from a clock that has since moved back, or
 * unreadable. Reads; never writes, so React may call it twice.
 */
export function readPaidArrival(
  userId: string | null | undefined,
  now: number = Date.now(),
  store: ArrivalStore | null = tabStore(),
): PaidArrival | null {
  const key = scopedKey(PAID_ARRIVAL_KEY, userId);
  if (!key || !store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(key);
  } catch {
    return null;
  }
  const [stamp, flag, ...rest] = (raw ?? "").trim().split(" ");
  if (!/^\d+$/.test(stamp) || rest.length > 0 || (flag !== undefined && flag !== LATE)) return null;
  if (!writtenWithin(stamp, PAID_ARRIVAL_TTL_MS, now)) return null;
  return { at: Number(stamp), late: flag === LATE };
}

/** Did a receipt bring `userId` to this tab within the hour, with no paid read since? */
export function paidArrivalStands(
  userId: string | null | undefined,
  now: number = Date.now(),
  store: ArrivalStore | null = tabStore(),
): boolean {
  return readPaidArrival(userId, now, store) !== null;
}

/** Has the long wait already run out for `userId`'s standing arrival? */
export function paidArrivalWaitedOut(
  userId: string | null | undefined,
  now: number = Date.now(),
  store: ArrivalStore | null = tabStore(),
): boolean {
  return readPaidArrival(userId, now, store)?.late === true;
}

/**
 * Remember that a receipt brought `userId` here now. Never throws.
 *
 * A second receipt inside the hour is a second arrival: its hour starts now and
 * its wait has not run out, whatever the first one's had.
 */
export function recordPaidArrival(
  userId: string | null | undefined,
  now: number = Date.now(),
  store: ArrivalStore | null = tabStore(),
): void {
  const key = scopedKey(PAID_ARRIVAL_KEY, userId);
  if (!key || !store || !Number.isFinite(now)) return;
  try {
    store.setItem(key, String(Math.floor(now)));
  } catch {
    /* No storage: this mount still knows, and the next one is an ordinary visit. */
  }
}

/**
 * Remember that the long wait ran out. Never throws.
 *
 * Only onto an arrival that still stands, and without moving its moment: the
 * hour is counted from the receipt, not from the last time the wait ended.
 */
export function recordWaitedOut(
  userId: string | null | undefined,
  now: number = Date.now(),
  store: ArrivalStore | null = tabStore(),
): void {
  const key = scopedKey(PAID_ARRIVAL_KEY, userId);
  const standing = readPaidArrival(userId, now, store);
  if (!key || !store || !standing) return;
  try {
    store.setItem(key, `${standing.at} ${LATE}`);
  } catch {
    /* The line is on the screen already; only the reload forgets it. */
  }
}

/** Drop `userId`'s arrival: a read said paid, or they signed out. Never throws. */
export function forgetPaidArrival(
  userId: string | null | undefined,
  store: ArrivalStore | null = tabStore(),
): void {
  const key = scopedKey(PAID_ARRIVAL_KEY, userId);
  if (!key || !store) return;
  try {
    store.removeItem(key);
  } catch {
    /* Nothing was there to forget. */
  }
}
