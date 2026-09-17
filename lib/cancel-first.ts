/**
 * What deleting an account does not do, and cannot be made to do.
 *
 * `/api/delete-account` clears every table in lib/account-delete.ts and then
 * calls `auth.admin.deleteUser`. Not one line of it touches Lemon Squeezy, and
 * none of it could: the only Lemon Squeezy credential this app has is
 * `LEMONSQUEEZY_WEBHOOK_SECRET`, which verifies deliveries coming in. There is
 * no API key, so there is no call that ends a subscription. The subscription is
 * a standing agreement held on somebody else's server and it keeps charging the
 * card every month whatever this app deletes.
 *
 * That would be a merely incomplete deletion if the two acts were independent.
 * They are not, and the order is the wrong way round: the app's whole route to
 * cancelling is `profiles.customer_portal_url` — Lemon Squeezy's signed
 * per-subscription link, stored by the webhook and rendered as "Manage billing"
 * on /settings — and the deletion destroys the `profiles` row it lives on and
 * the auth user needed to sign in and read it. So pressing "Yes, delete
 * everything" is the last moment a subscriber can reach the button that stops
 * the money, and the screen answers that press by saying the account is gone.
 *
 * Section 5 of the Terms sells "You may cancel your subscription at any time"
 * and section 16 sells closing the account, as two separate things, which they
 * are. The Danger Zone had them as one: "Permanently delete your account and
 * all your data. This cannot be undone." A recurring charge is not data and it
 * is not deleted, and "cannot be undone" is exactly true of the part that makes
 * that irrecoverable.
 *
 * A leaf on purpose, like lib/plan.ts: it is read by a client screen and must
 * not drag a server import into that bundle.
 */
import { planRank } from "@/lib/plan";

/**
 * Could a live subscription outlive this deletion?
 *
 * Asked of whatever the screen knows about the plan, which is three different
 * things and only one of them is "no".
 *
 * `"free"` is the one answer that closes the question. It is what `readPlan`
 * reports for an account with no profile row as well as for one on the free
 * tier, and neither of those has ever been charged, so a line about cancelling
 * a subscription would be noise on the screen where noise costs most attention.
 *
 * Everything else is a yes, in two flavours, and they are folded together
 * because the sentence they raise is the same one:
 *
 *   - A plan that outranks free. Money is moving. This includes a tier name
 *     this build has never heard of, because `planRank` ranks an unrecognised
 *     name above max — the reading lib/plan.ts argues for everywhere else, and
 *     the only one that doesn't quietly send a subscriber on a plan sold after
 *     this file was written away without a word.
 *   - Nothing readable at all: `null`, `undefined`, `""`, whitespace. That is a
 *     plan read that failed, and /settings starts its `plan` state on the
 *     string `"free"` — so a screen that let an unread plan collapse into the
 *     free branch would go silent for exactly the students whose read broke.
 *
 * The direction is chosen rather than inherited. Being wrong towards the
 * warning shows a free student a sentence that begins "if you have one" and
 * costs them a line of text; being wrong away from it charges somebody $24.99 a
 * month for an account that no longer exists, with the cancel button deleted.
 * The sentence is written to be true under both, which is what lets one line
 * cover a certainty and an uncertainty at once — it states what the deletion
 * does, never what the reader has bought.
 */
export function billingOutlivesDeletion(plan: string | null | undefined): boolean {
  if (typeof plan !== "string" || !plan.trim()) return true;
  return planRank(plan) > planRank("free");
}

/**
 * Whether a deletion request says the student has already dealt with billing.
 *
 * /api/delete-account refuses a paid plan with `cancel_billing_first` and the
 * portal link, and this is the one way past that refusal. It has to exist
 * because the server cannot tell a subscription that is still renewing from
 * one already cancelled and running out its paid period: both keep `plan` on
 * the profile until the period ends (see lib/subscription.ts), and no column
 * says which. A refusal with no way through would hold a student who did the
 * right thing — cancelled first — out of deleting their own data for up to a
 * month.
 *
 * So the settings screen sends it only on a press made after that refusal has
 * been shown, link and all, on the same screen. Exactly `true`: a string, a
 * number or a stray field is a request that has not seen the refusal.
 */
export function billingSettledIn(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    (body as Record<string, unknown>).billingCancelled === true
  );
}

/**
 * The manage-billing link out of a `cancel_billing_first` refusal, or null.
 *
 * https only: the screen puts this in an anchor, and a body that parsed is not
 * yet a body that is ours.
 */
export function manageUrlIn(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const url = (body as Record<string, unknown>).manageUrl;
  return typeof url === "string" && url.startsWith("https://") ? url : null;
}
