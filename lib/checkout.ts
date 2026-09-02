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

/**
 * The order-lookup page, and a distant second best. It knows nothing about who
 * is looking at it: it asks for an email address and mails back a signed link,
 * so the student ends up finishing in their inbox rather than in the tab they
 * were standing in. Use managePlanUrl, not this.
 */
export const MANAGE_SUBSCRIPTION = "https://app.lemonsqueezy.com/my-orders";

/**
 * Where to send somebody who already pays us and wants to change that.
 *
 * `customer_portal_url` is Lemon Squeezy's signed, per-subscription link. The
 * webhook stores it on the profile row the moment a subscription is created
 * (app/api/webhooks/lemonsqueezy/route.ts), and it opens directly on that
 * subscription with the plan switch right there — prorated against what they
 * have already paid, which is the whole reason a Pro subscriber is sent to a
 * portal instead of a second checkout.
 *
 * The fallback exists for rows written before the webhook stored the URL and
 * for plans set by hand. It is not a neutral default: two paywalls used to use
 * it unconditionally — the Max wall on /podcast and the paid-cap prompt on
 * /solve, which are the two highest-intent upgrade moments in the app — so a
 * subscriber who had a working one-click link was handed a form instead.
 *
 * `||` rather than `??`, because an empty string is a stored value that
 * navigates nowhere.
 */
export function managePlanUrl(portalUrl: string | null | undefined): string {
  return portalUrl || MANAGE_SUBSCRIPTION;
}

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
/**
 * Meta's two browser cookies, carried through the checkout.
 *
 * Optional, and absent by default: with no pixel configured neither cookie
 * exists, `metaCookies` below reads nothing, and the URL this builds is the
 * same string it has always built. That is the property the test pins.
 *
 * Why they travel at all: the Purchase is reported by the Lemon Squeezy
 * webhook (lib/purchase.ts), which is a request from a payments company's
 * servers. It has no cookies, no user agent worth sending and an IP address
 * that belongs to Lemon Squeezy — so without these, the one event that carries
 * actual revenue is the one event Meta cannot attribute to the ad that caused
 * it. Reading them at click time and letting them ride through the checkout is
 * the only moment they are available to us.
 */
export type CheckoutMeta = { fbp?: string | null; fbc?: string | null; ua?: string | null };

/**
 * The longest user agent worth carrying. Real ones run 100–250 characters;
 * the cap is there so a hostile or broken browser cannot turn the checkout
 * URL into something Lemon Squeezy refuses to open.
 */
const UA_MAX_CHARS = 400;

export function checkoutUrl(
  plan: PaidPlan,
  userId: string,
  email?: string | null,
  meta?: CheckoutMeta,
): string {
  const params = new URLSearchParams();
  params.set("checkout[custom][user_id]", userId);
  if (email) params.set("checkout[email]", email);
  if (meta?.fbp) params.set("checkout[custom][fbp]", meta.fbp);
  if (meta?.fbc) params.set("checkout[custom][fbc]", meta.fbc);
  // The browser's user agent, for the same reason as the two cookies: Meta
  // treats it as required on a website event, and the webhook that reports
  // the Purchase has only Lemon Squeezy's. It rides through with them.
  const ua = meta?.ua?.trim();
  if (ua) params.set("checkout[custom][ua]", ua.slice(0, UA_MAX_CHARS));
  return `${CHECKOUT_BASE[plan]}?${params.toString()}`;
}
