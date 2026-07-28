// Single source of truth for Lemon Squeezy checkout links.
// Change them here and every upgrade button in the app follows.
// Pro and Max are two VARIANTS of one product, so existing subscribers can
// switch plans (with prorated credit) from the customer portal.
//
// The bases are deliberately NOT exported. A checkout URL without
// `checkout[custom][user_id]` is money we cannot apply: the webhook matches a
// purchase to an account by that field alone, and when it's missing it logs
// `unmatched` and answers 200 (app/api/webhooks/lemonsqueezy/route.ts). The
// buyer is charged and stays on the free plan. Every call site used to be
// written `userId ? checkoutWithUser(...) : CHECKOUT_PRO`, so the failure was
// one falsy id away at eight different buttons — and on /upload the branch that
// shows those buttons was precisely the branch that never learned the id.
//
// Making the base unreachable is the fix. `checkoutUrl` needs an id, so the
// unattributed link can't be written by accident; components/CheckoutLink.tsx
// owns the case where the id isn't known yet.
const CHECKOUT_BASE: Record<PaidPlan, string> = {
  pro: "https://stydra.lemonsqueezy.com/checkout/buy/863b1269-a3fc-429b-8c0d-90c2b0049fc5",
  max: "https://stydra.lemonsqueezy.com/checkout/buy/45142fc4-e687-4842-aafb-43ed379d5d96",
};

export const MANAGE_SUBSCRIPTION = "https://app.lemonsqueezy.com/my-orders";

/** The two things anyone can buy. */
export type PaidPlan = "pro" | "max";

/**
 * The checkout URL for a plan, with the buyer attached.
 *
 * The user_id rides along as Lemon Squeezy custom data and comes back in the
 * webhook, letting the server upgrade the right profile automatically. The
 * email is a convenience — it prefills the form — and is the only optional
 * part, because a purchase can still be matched without it.
 */
export function checkoutUrl(plan: PaidPlan, userId: string, email?: string | null): string {
  const params = new URLSearchParams();
  params.set("checkout[custom][user_id]", userId);
  if (email) params.set("checkout[email]", email);
  return `${CHECKOUT_BASE[plan]}?${params.toString()}`;
}
