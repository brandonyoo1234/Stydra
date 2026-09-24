/**
 * What the mobile bottom nav's fifth tab is — the tutor, the upgrade crown, or
 * nothing at all — for a plan and whether the account owns a pack yet.
 *
 * A paid plan gets the tutor. A free one gets the crown only once it owns a
 * pack: brand-new accounts were on /upgrade within a minute of signing up, off
 * this tab, before they had made a single card. `null` — not read yet, or the
 * read failed — gets the same answer as "owns none", because an empty slot is
 * the smaller wrong than a price in front of an account with nothing in it.
 *
 * Its own module rather than a neighbour of `showsBottomNav` in
 * lib/bottom-nav.ts: tests/pricing-truth.test.ts attributes a lib module that
 * compares the plan to every file that imports it, and the consent strip and
 * the install banner import that one to ask where the bar is. Neither reads a
 * plan. app/loading-wrapper.tsx is the one reader, and it is declared there.
 */
export type FifthTab = "tutor" | "upgrade" | null;

export function fifthTab(plan: string, ownsPack: boolean | null): FifthTab {
  if (plan !== "free") return "tutor";
  return ownsPack === true ? "upgrade" : null;
}
