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
 * Two places write a first pack of the student's own and both fire this: the
 * /try pack a new account claims, and the first generation from /upload. The
 * ready-made sample pack does not — one tap on a canned pack is not material of
 * their own. Both fire it on the insert coming back,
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

/**
 * The other mark that has to be once per account, and the one that costs money
 * when it isn't: whether Meta has already been told this account exists.
 *
 * `complete_registration` used to fire in exactly one place — the success path
 * of the username save at the end of /onboarding — on the reasoning that it is
 * the one line every new account passes through. It isn't. It is the one line
 * every new account that *finishes* passes through, and the campaign optimises
 * on the events it hears: a stranger who signed up, claimed their pack and
 * closed the tab before naming themselves is a registration the ad account
 * never learns it bought. So /claim reports the registration too, at the point
 * the account demonstrably has something in it.
 *
 * Two reporters means a latch, because the same account walks through both,
 * back to back, seconds apart — and a CompleteRegistration counted twice is an
 * ad set taught that the cheap half of the audience converts at double the
 * rate it does.
 *
 * The latch is two guards, not one. localStorage is the lifetime half, and it
 * is the half that isn't there in the browser this funnel actually runs in: an
 * in-app webview with storage partitioned or refused answers every read with
 * null. So a module-level set holds the answer for as long as the document
 * does, which is precisely the hop this exists to cover — /claim replaces to
 * /onboarding client-side, without a reload.
 *
 * Like `trackFirstPack`, it fails towards sending. An account with no id is an
 * account nothing can be remembered about, and a registration Meta never hears
 * is worse than one it hears twice.
 */
export const REGISTERED_KEY = "stydra-registered";

const registeredHere = new Set<string>();

/**
 * Mark this account as registered, and say whether this call is the one that
 * did it — so the caller fires the event only when the answer is yes.
 */
export function markRegistered(userId: string | null | undefined): boolean {
  if (!userId) return true;
  if (registeredHere.has(userId)) return false;
  registeredHere.add(userId);
  const key = scopedKey(REGISTERED_KEY, userId);
  if (!key) return true;
  try {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, "1");
  } catch {
    // Private mode, or a webview with no store. The set above still holds for
    // this document, which is the hop between the two reporters.
  }
  return true;
}
