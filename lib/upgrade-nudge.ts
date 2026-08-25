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

/** What this app has asked at since the nudge existed, and asks at still. */
export const NUDGE_AT_DEFAULT = 3;

/**
 * The threshold an override says to use, or the default when it says nothing
 * usable.
 *
 * Kept separate from the read below so a test can put every value a deploy
 * could hold through it — including the ones a hand-typed environment variable
 * actually produces: "", " ", "two", "2.5", "0", "-1". Every one of them means
 * "nothing was configured", because the alternative is a NaN threshold, and
 * `packsCount >= NaN` is false for every reader — an upgrade ask that silently
 * stops existing on the strength of a typo.
 */
export function nudgeThresholdFrom(raw: string | undefined | null): number {
  if (!raw) return NUDGE_AT_DEFAULT;
  const n = Number(raw.trim());
  if (!Number.isInteger(n) || n < 1) return NUDGE_AT_DEFAULT;
  return n;
}

/**
 * The threshold this deployment was built with.
 *
 * Read as a whole `process.env.NEXT_PUBLIC_…` expression, for the reason
 * lib/pixel-boot.ts gives: that literal form is what Next substitutes at build
 * time, and a destructured or computed read is left as a runtime lookup that
 * finds nothing in a browser. Which also means changing it is a redeploy, not
 * a settings change — META-ADS-RUNBOOK.md says so where the owner will set it.
 */
export function nudgeThreshold(): number {
  return nudgeThresholdFrom(process.env.NEXT_PUBLIC_UPGRADE_NUDGE_AT);
}

/**
 * Whether this deployment has said anything about upgrade timing at all.
 *
 * The distinction `nudgeThreshold` throws away: a deploy that set the variable
 * to 3 and a deploy that set nothing both ask at three, but only the first one
 * has an owner who decided. The pre-wall line below hangs off this rather than
 * off the number, so that an unset environment is today's product exactly —
 * see MONETIZATION-DECISION.md, where option B is the decision this reports.
 */
export function nudgeTimingConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_UPGRADE_NUDGE_AT);
}

/**
 * Whether to say, under the meter, that this is the last pack the free plan
 * gives this month.
 *
 * `quota - used === 1` and not `<= 1`: at zero remaining the student meets the
 * wall itself, which is components/UpgradePrompt with the same price on it, and
 * two asks stacked on one screen is the nagging this is trying not to be.
 *
 * `plan === "free"` for the reason `nudgeApplies` gives — an unrecognised plan
 * name is a paying account, not a free one. The allowance alone would have been
 * tempting here (only the free plan has a finite packs ceiling today, see
 * `readAllowance`), and it would be a sentence selling the free plan's upgrade
 * to whoever the first finite paid tier is sold to.
 */
export function lastFreePackShows(
  plan: string | null,
  used: number,
  quota: number,
  configured: boolean,
): boolean {
  if (!configured || plan !== "free") return false;
  if (!Number.isFinite(quota) || !Number.isFinite(used)) return false;
  const remaining = quota - used;
  return remaining === 1;
}
