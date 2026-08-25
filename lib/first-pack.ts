import { scopedKey } from "@/lib/user-scope";
import { track } from "@/lib/pixel-boot";

/**
 * "This account now has a pack in it" — the one first-party event that says
 * whether a paid click ever reached the thing it was sold.
 *
 * It is a denominator, not a conversion: it has no Meta name in
 * `CAPI_EVENTS` and never will, because an ad account cannot optimise on it
 * and would only learn to buy the cheapest clicks that press a free button.
 * What it is for is the readout — of the accounts an advert created, how many
 * ever held material of their own — and that number is the difference between
 * a funnel that is losing people at the sign-up and one that is losing them
 * after it.
 *
 * Three places write a first pack and all three fire this: the ready-made pack
 * on the last screen of signup, the /try pack a new account claims, and the
 * first generation from /upload. All three fire it on the insert coming back,
 * never on an auth event — an account that was created is not an account that
 * has anything in it, and conflating the two is what makes a signup number
 * look healthy while nobody is studying.
 */

/**
 * Where the mark lives. Scoped to the account, like every other per-student
 * key: two people share a school computer, and the second one's first pack is
 * still their first.
 */
export const FIRST_PACK_KEY = "stydra-first-pack";

/**
 * Fire `first_pack` for this account, at most once per browser.
 *
 * The guard is local and therefore imperfect — the same account signing in on
 * a second device fires a second one. That is on purpose rather than
 * overlooked: the honest alternative is a `count(*)` against `packs` before
 * every insert, on the three screens least able to afford a round trip, to fix
 * a duplicate the readout removes for free. The row carries `user_id`, so the
 * query is the earliest row per account:
 *
 *     select distinct on (user_id) user_id, created_at
 *       from funnel_events where event = 'first_pack'
 *       order by user_id, created_at;
 *
 * Fails soft in both directions, like everything else that talks to this log:
 * a browser that refuses storage sends the event and does not remember doing
 * it, which costs a duplicate row and never costs the event.
 */
export function trackFirstPack(userId: string | null | undefined): void {
  if (!userId) return;
  const key = scopedKey(FIRST_PACK_KEY, userId);
  if (!key) return;
  try {
    if (localStorage.getItem(key)) return;
  } catch {
    // Private mode. Send it; a duplicate is cheaper than a missing row.
  }
  track("first_pack", { userId });
  try {
    localStorage.setItem(key, "1");
  } catch {
    /* private mode — the mark is an optimisation, not the contract */
  }
}
