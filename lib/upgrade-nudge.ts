/**
 * Whether the upgrade nudge belongs on the screen, asked of what is true now.
 *
 * A leaf, for the same reason lib/review-session.ts is one: components/UpgradeNudge
 * reaches the Lemon Squeezy checkout link and through it the supabase client, so
 * the decision cannot be checked where it is drawn. What matters is that it is a
 * question and not an answer — the component used to hold the answer in state,
 * turned on once by an effect and never turned back off, on the one screen whose
 * whole job is to notice that the plan changed underneath it.
 */

/**
 * Who this offer is for: an account on the free plan now, that has built enough
 * to have a habit worth paying to keep.
 *
 * `=== "free"` rather than `!== "free"` for the reason lib/plan.ts gives about
 * labels. `plan` is whatever Lemon Squeezy wrote on the profile row, so a tier
 * sold before it is named in this build arrives as a string nothing here
 * recognises — and the account behind it is paying. The positive test is the
 * only reading of an unrecognised name that doesn't try to sell to one.
 */
export function nudgeApplies(plan: string, packsCount: number, threshold: number): boolean {
  return plan === "free" && packsCount >= threshold;
}

/**
 * The same question with the dismissal folded in.
 *
 * `dismissed` is `null` until localStorage has been read, and the check is
 * `=== false` rather than `!dismissed` so that "we have not looked yet" reads as
 * "not now" instead of as "not dismissed" — otherwise the panel flashes at the
 * student who put it away yesterday, for the frame before the read lands.
 */
export function nudgeShows(
  plan: string,
  packsCount: number,
  threshold: number,
  dismissed: boolean | null,
): boolean {
  return nudgeApplies(plan, packsCount, threshold) && dismissed === false;
}
