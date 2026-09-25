/**
 * Whether a free account has already used this month's packs, asked before any
 * work rather than after it.
 *
 * /upload used to find out on the Generate press: a student at 3 of 3 pasted a
 * lecture, or spent a minute of a phone's upstream having a photo or a deck
 * read (which is a model call of ours, too), and only then met the wall. The
 * server was always going to refuse the pack, so the extraction bought
 * nothing.
 *
 * Answers the allowance to quote when the cap is reached, and null otherwise —
 * including every case where the screen can't honestly say so: no plan read
 * yet, a plan that isn't "free", or a count that didn't come back. The server
 * (enforcePlanQuota in lib/rate-limit.ts) still has the last word on Generate;
 * this only decides what the screen says first and what it doesn't start.
 */
import type { Allowance } from "./usage-month";

export function freeCapReached(plan: string | null, allowance: Allowance | null): number | null {
  // `=== "free"`, as the Generate press asks it: an unknown plan is the
  // server's to decide, and telling a subscriber they have run out of free
  // packs hands them an upgrade to their own plan.
  if (plan !== "free" || !allowance) return null;
  if (!Number.isFinite(allowance.used) || !Number.isFinite(allowance.quota)) return null;
  return allowance.used >= allowance.quota ? allowance.quota : null;
}

/**
 * The wall the mount raises before any press: `freeCapReached`, except on the
 * page a student comes back to from a checkout they opened on this screen.
 *
 * That student has just been asked for money and may well have paid it, and
 * the mount's plan read cannot tell. The webhook that writes the plan can land
 * after it. A wall raised from that read put a live buy button and "Free packs
 * 3/3" in front of someone who had paid, and invited a second payment. The
 * plan refresh reads again on that tab for the next half-minute. Until it says
 * paid, the only wall is the one a Generate press raises, and a press re-reads
 * the plan for itself.
 */
export function arrivalWall(
  plan: string | null,
  allowance: Allowance | null,
  backFromCheckout: boolean,
): number | null {
  if (backFromCheckout) return null;
  return freeCapReached(plan, allowance);
}
