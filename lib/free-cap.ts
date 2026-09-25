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
