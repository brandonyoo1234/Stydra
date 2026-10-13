/**
 * The end of the receipt's record, on any screen.
 *
 * The record (lib/paid-arrival.ts) says "this account paid and its plan has
 * not arrived yet", and while it stands every buy button is a sentence
 * (lib/paid-pending.ts). The receipt home used to be the only screen that
 * dropped it. A buyer who left the home for Upload or a pack before the
 * webhook landed was read as Pro there, and the record stood for the rest of
 * its hour on an account whose plan had arrived.
 *
 * So the plan read every screen already runs (lib/use-plan-refresh.ts) ends
 * it. The rule is the home's and no cleverer: a plan this build knows, above
 * free. A Pro account on its way to Max goes through the billing portal and
 * writes no record.
 *
 * In a file of its own because that hook fetches it when a paid plan is known
 * and not before, and lib/paid-arrival.ts is in the first scripts of every
 * screen that sells.
 */
import { PAID_ARRIVAL_FORGOTTEN, forgetPaidArrival, type ArrivalStore } from "./paid-arrival";
import { isPlan, planRank } from "./plan";

/** Tell this tab's links; `storage` tells the others. Never throws. */
function announce(): void {
  try {
    window.dispatchEvent(new Event(PAID_ARRIVAL_FORGOTTEN));
  } catch {
    /* No window, or one that takes no events: there is no link to tell. */
  }
}

/**
 * Forget `userId`'s record if `plan` is a paid one, and say so. Answers
 * whether it did. Never throws.
 *
 * `store` and `notify` are named by the tests; the hook names neither.
 */
export function forgetOnPaidPlan(
  userId: string | null | undefined,
  plan: unknown,
  store?: ArrivalStore | null,
  notify: () => void = announce,
): boolean {
  if (!userId || !isPlan(plan) || planRank(plan) <= planRank("free")) return false;
  forgetPaidArrival(userId, store);
  notify();
  return true;
}
