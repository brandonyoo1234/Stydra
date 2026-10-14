/**
 * Whether a buy button may be drawn for this account, in this tab, right now.
 *
 * A receipt's arrival is remembered for an hour (lib/paid-arrival.ts), and
 * until this file the home was the only screen that asked for it. So the home
 * said "Payment received" and withdrew its offers, and one tap away /upgrade,
 * /settings, /profile, the dashboard and the pack page each drew a working
 * checkout link carrying the same account id, under a badge that still said
 * Free because the webhook had not landed. A student who has just been charged
 * and is shown "Free" and a Buy button presses it: a second live subscription
 * on one account.
 *
 * Every one of those buttons is drawn by components/CheckoutLink.tsx, so the
 * question is asked there, once, through these functions. They are here and
 * not in that file so they can be called with a fake store and a fixed clock,
 * with no React and no browser.
 *
 * The record is the home's to write and to forget. Any screen whose plan read
 * says paid settles it (lib/paid-settle.ts), which is the end of the wait as
 * far as this file is concerned; nothing here does any of the three.
 */
import { paidArrivalAwaited, paidArrivalWaitedOut, type ArrivalStore } from "./paid-arrival";

/**
 * "" while the account may be sold to; otherwise which of the home's two
 * sentences is true of the wait: the first nine minutes, or after them.
 *
 * A string, and the empty one for "no", because this is what
 * `useSyncExternalStore` compares between renders.
 */
export type PaidPending = "" | "pending" | "late";

/** What a server render, and the first client render, must say: no record can be read there. */
export const NOT_PENDING: PaidPending = "";

/**
 * `userId`'s wait, read from the record the home left. The store and the clock
 * are left out by the component and passed by the tests; left out, they are
 * the browser's own record and now, as lib/paid-arrival.ts defaults them.
 */
export function paidPending(
  userId: string | null | undefined,
  now?: number,
  store?: ArrivalStore | null,
): PaidPending {
  if (!paidArrivalAwaited(userId, now, store)) return NOT_PENDING;
  return paidArrivalWaitedOut(userId, now, store) ? "late" : "pending";
}

/**
 * Must every way to a checkout be refused for `userId`? True for an hour after
 * a receipt brought them to this browser, unless a read has said paid since. False
 * for anybody else's record, for none, and where storage cannot be read: a
 * button that cannot tell sells, as it always has.
 */
export function buyBlocked(
  userId: string | null | undefined,
  now?: number,
  store?: ArrivalStore | null,
): boolean {
  return paidPending(userId, now, store) !== NOT_PENDING;
}
