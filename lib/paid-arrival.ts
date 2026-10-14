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
 * - In localStorage, so every tab of this browser reads it. Outside an in-app
 *   browser a Buy link opens a new tab (components/NewTabLink.tsx), so the
 *   receipt's button lands in a second one and the page the press was made on
 *   is still open in the first. Kept in the receipt's tab alone, as it first
 *   was, the record left that first tab selling the plan again for as long as
 *   the webhook took. The checkout mark beside it (lib/plan-refresh.ts) stays
 *   in sessionStorage: that one describes a tab, this one a purchase.
 * - In sessionStorage only where localStorage is missing, throws, or does not
 *   keep the write. That browser gets what every browser had before: the
 *   record in the receipt's own tab, through a reload, until the tab closes.
 *   Never in both at once, so a tab that says paid ends it for all of them
 *   and none keeps a copy of its own to go on reading.
 * - Under the account (lib/user-scope.ts). The next person to sign in on this
 *   browser has no receipt, and is not told a payment arrived.
 * - For `MARK_TTL_MS`, the hour the mark itself lives, counted from the arrival
 *   and never renewed by a reload. The other candidate was the length of
 *   CHECKOUT_RETURN_DELAYS, nine minutes; but a remount starts that wait again,
 *   so a record that short would run out in the middle of the second one, and
 *   the buyer who did as the late line says would be sold the plan again at
 *   minute ten. Past the hour the mark has gone too, nothing is still asking,
 *   and the home is an ordinary one.
 * - Gone the moment the home reads paid. A reload after that is a plain paid
 *   home.
 * - Settled, and not gone, when any other screen reads paid first
 *   (lib/paid-settle.ts). The record says two things: that nothing may be sold
 *   to this account, and that the home owes it "You're on Pro" and the way
 *   back to where the button was pressed. A paid read on Upload ends the
 *   first. Only the home can pay the second, so the record stays for the home
 *   to find, marked as no longer waiting, and the buy buttons stop asking.
 *
 * It also keeps one more fact: that the long wait already ran its length. A
 * reload then shows the line with the address to write to at once, not "this
 * can take a minute" for a second nine minutes.
 *
 * Nothing here touches a global but the two default stores, and every function
 * takes its store and its clock, so the tests run without a browser; a store
 * that is named is the only one used. A store that throws on access (private
 * mode, a webview refusing storage) reads as no record and writes nothing; with
 * both refusing, the home starts its wait without the mark, see
 * `startWithoutMark` in lib/use-plan-refresh.ts.
 */
import { writtenWithin } from "./dates";
import { MARK_TTL_MS } from "./plan-refresh";
import { scopedKey } from "./user-scope";

export const PAID_ARRIVAL_KEY = "stydra-paid-arrival";

/** How long an arrival is remembered: as long as the checkout mark is. */
export const PAID_ARRIVAL_TTL_MS = MARK_TTL_MS;

/** Written after the moment once the long wait has run out. */
const LATE = "late";

/**
 * Written last once a read off the home has said paid: nothing is waited for,
 * and the home has not said so yet. lib/paid-settle.ts writes it, onto the
 * record where it lies.
 */
export const SETTLED = "paid";

/** A record as stored: the moment, then either word or both, in that order. */
const STORED = new RegExp(`^(\\d+)( ${LATE})?( ${SETTLED})?$`);

/** The three calls this needs from a `Storage`. */
export type ArrivalStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

/**
 * What a caller that names no store gets: the browser's own two. Never read or
 * written itself; `places` swaps it for them at the time of the call, so a
 * render on the server and a tab opened later each look at what is there then.
 */
const BROWSER: ArrivalStore = { getItem: () => null, setItem() {}, removeItem() {} };

/** Every tab's store, or null where there is none or even naming it throws. */
function deviceStore(): ArrivalStore | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** This tab's store, or null where there is none or even naming it throws. */
function tabStore(): ArrivalStore | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** Where to look, in the order to write: the named store, or the device's and then the tab's. */
function places(store: ArrivalStore | null): ArrivalStore[] {
  if (store !== BROWSER) return store ? [store] : [];
  return [deviceStore(), tabStore()].filter((s): s is ArrivalStore => s !== null);
}

/** What one stored value says at `now`, or null: empty, not this file's, or not standing. */
function parse(raw: string | null, now: number): PaidArrival | null {
  const m = STORED.exec((raw ?? "").trim());
  if (!m || !writtenWithin(m[1], PAID_ARRIVAL_TTL_MS, now)) return null;
  return { at: Number(m[1]), late: m[2] !== undefined, settled: m[3] !== undefined };
}

/**
 * Put `value` in the first place that keeps it, and take the key out of the
 * others. Read back, because a store may accept a write and hold nothing.
 */
function keep(stores: ArrivalStore[], key: string, value: string): void {
  let kept = false;
  for (const store of stores) {
    try {
      if (kept) {
        store.removeItem(key);
      } else {
        store.setItem(key, value);
        kept = store.getItem(key) === value;
      }
    } catch {
      /* This one refuses: the next may not. With none, only this mount knows. */
    }
  }
}

export type PaidArrival = {
  /** When the receipt brought them here, in ms. */
  at: number;
  /** The long wait has already run out once for this arrival. */
  late: boolean;
  /** A screen other than the home has read the account as paid since. */
  settled: boolean;
};

/**
 * `userId`'s standing arrival, or null: none written, written for somebody
 * else, older than the hour, from a clock that has since moved back, or
 * unreadable. Reads; never writes, so React may call it twice.
 */
export function readPaidArrival(
  userId: string | null | undefined,
  now: number = Date.now(),
  store: ArrivalStore | null = BROWSER,
): PaidArrival | null {
  const key = scopedKey(PAID_ARRIVAL_KEY, userId);
  if (!key) return null;
  let found: PaidArrival | null = null;
  for (const place of places(store)) {
    let here: PaidArrival | null = null;
    try {
      here = parse(place.getItem(key), now);
    } catch {
      /* Unreadable here; the other place may hold it. */
    }
    // Two standing records are two receipts, or one before and after its wait
    // ran out: the later receipt is the one being waited on, and of one
    // receipt's two the one that knows more: that the plan came, and then that
    // the wait ended.
    if (here && (!found || here.at > found.at || (here.at === found.at && (here.settled || (here.late && !found.settled))))) found = here;
  }
  return found;
}

/**
 * Did a receipt bring `userId` to this browser within the hour, with no paid
 * read on the home since? The home's question: it owes this account its
 * confirmation, whether or not another screen already read the plan.
 */
export function paidArrivalStands(
  userId: string | null | undefined,
  now: number = Date.now(),
  store: ArrivalStore | null = BROWSER,
): boolean {
  return readPaidArrival(userId, now, store) !== null;
}

/**
 * Is `userId`'s plan still being waited for: a standing arrival that no screen
 * has read as paid? The buy buttons' question (lib/paid-pending.ts).
 */
export function paidArrivalAwaited(
  userId: string | null | undefined,
  now: number = Date.now(),
  store: ArrivalStore | null = BROWSER,
): boolean {
  return readPaidArrival(userId, now, store)?.settled === false;
}

/** Has the long wait already run out for `userId`'s standing arrival? */
export function paidArrivalWaitedOut(
  userId: string | null | undefined,
  now: number = Date.now(),
  store: ArrivalStore | null = BROWSER,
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
  store: ArrivalStore | null = BROWSER,
): void {
  const key = scopedKey(PAID_ARRIVAL_KEY, userId);
  if (!key || !Number.isFinite(now)) return;
  keep(places(store), key, String(Math.floor(now)));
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
  store: ArrivalStore | null = BROWSER,
): void {
  const key = scopedKey(PAID_ARRIVAL_KEY, userId);
  const standing = readPaidArrival(userId, now, store);
  if (!key || !standing) return;
  keep(places(store), key, `${standing.at} ${LATE}${standing.settled ? ` ${SETTLED}` : ""}`);
}

/**
 * Said on the window after a read that found the account paid settled its
 * record (lib/paid-settle.ts). Storage tells every tab but the one that wrote,
 * and the links drawn in that one (components/CheckoutLink.tsx) are the ones
 * still saying the payment is on its way.
 */
export const PAID_ARRIVAL_SETTLED = "stydra-paid-settled";

/**
 * Drop `userId`'s arrival: the home read paid and has said so. Never throws.
 *
 * Signing out does not call this and does not need to: the key carries the
 * account's id, so the next account on this browser never reads it.
 */
export function forgetPaidArrival(
  userId: string | null | undefined,
  store: ArrivalStore | null = BROWSER,
): void {
  const key = scopedKey(PAID_ARRIVAL_KEY, userId);
  if (!key) return;
  for (const place of places(store)) {
    try {
      place.removeItem(key);
    } catch {
      /* Nothing could be written here, so nothing is here to forget. */
    }
  }
}
