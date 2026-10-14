/**
 * The end of the wait for a plan, on any screen.
 *
 * The record (lib/paid-arrival.ts) says "this account paid and its plan has
 * not arrived yet", and while it says so every buy button is a sentence
 * (lib/paid-pending.ts). The receipt home used to be the only screen that
 * ended it. A buyer who left the home for Upload or a pack before the
 * webhook landed was read as Pro there, and the buttons went on saying the
 * payment was on its way for the rest of the hour, on an account whose plan
 * had arrived.
 *
 * So the plan read every screen already runs (lib/use-plan-refresh.ts) ends
 * the wait. It does not drop the record: the home reads the same record to
 * know it owes this buyer "You're on Pro" and the link back to where they
 * pressed Buy, and a record dropped on Upload is a home that says neither
 * when the buyer comes back to it. The record is marked settled, the buttons
 * stop asking, and the home drops it when it has said its line, as it always
 * has.
 *
 * The rule is the home's and no cleverer: a plan this build knows, above
 * free. A Pro account on its way to Max goes through the billing portal and
 * writes no record.
 *
 * In a file of its own, the write included, because that hook fetches it when
 * a paid plan is known and not before, and lib/paid-arrival.ts is in the first
 * scripts of every screen that sells: what is there is what reads the word,
 * and what writes it is here.
 */
import { PAID_ARRIVAL_KEY, PAID_ARRIVAL_SETTLED, SETTLED, readPaidArrival, type ArrivalStore } from "./paid-arrival";
import { isPlan, planRank } from "./plan";
import { scopedKey } from "./user-scope";

/** The browser's two stores, as lib/paid-arrival.ts looks in them; neither where naming it throws. */
function browserStores(): ArrivalStore[] {
  const found: ArrivalStore[] = [];
  try {
    if (typeof localStorage !== "undefined") found.push(localStorage);
  } catch {
    /* Refused: the tab's own may not be. */
  }
  try {
    if (typeof sessionStorage !== "undefined") found.push(sessionStorage);
  } catch {
    /* Refused too: there is no record to settle. */
  }
  return found;
}

/**
 * Remember that a screen other than the home read `userId` as paid. Answers
 * whether anything was written. Never throws.
 *
 * Only onto an arrival that still stands and is not settled already, where it
 * lies, and without moving its moment or what it knows of the wait: the home
 * reads this same record to know it owes the confirmation, and drops it when
 * it has said so. A home never visited again leaves it to the hour.
 *
 * `store` left out is the browser's two; named, it is the only one touched.
 */
export function settlePaidArrival(
  userId: string | null | undefined,
  now: number = Date.now(),
  store?: ArrivalStore | null,
): boolean {
  const key = scopedKey(PAID_ARRIVAL_KEY, userId);
  if (!key) return false;
  let wrote = false;
  for (const place of store === undefined ? browserStores() : store ? [store] : []) {
    try {
      const standing = readPaidArrival(userId, now, place);
      if (!standing || standing.settled) continue;
      place.setItem(key, `${standing.at}${standing.late ? " late" : ""} ${SETTLED}`);
      wrote = true;
    } catch {
      /* Unreadable or unwritable here: the buttons keep the hour, as before. */
    }
  }
  return wrote;
}

/** Tell this tab's links; `storage` tells the others. Never throws. */
function announce(): void {
  try {
    window.dispatchEvent(new Event(PAID_ARRIVAL_SETTLED));
  } catch {
    /* No window, or one that takes no events: there is no link to tell. */
  }
}

/**
 * Settle `userId`'s record if `plan` is a paid one, and say so. Answers
 * whether the plan was one. Never throws.
 *
 * `store`, `notify` and `now` are named by the tests; the hook names none.
 */
export function settleOnPaidPlan(
  userId: string | null | undefined,
  plan: unknown,
  store?: ArrivalStore | null,
  notify: () => void = announce,
  now?: number,
): boolean {
  if (!userId || !isPlan(plan) || planRank(plan) <= planRank("free")) return false;
  settlePaidArrival(userId, now, store);
  notify();
  return true;
}
