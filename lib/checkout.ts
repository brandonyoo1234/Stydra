// Single source of truth for Lemon Squeezy checkout links.
// Change them here and every upgrade button in the app follows.
// Pro and Max are two VARIANTS of one product, so existing subscribers can
// switch plans (with prorated credit) from the customer portal.
export const CHECKOUT_PRO =
  "https://stydra.lemonsqueezy.com/checkout/buy/863b1269-a3fc-429b-8c0d-90c2b0049fc5";
export const CHECKOUT_MAX =
  "https://stydra.lemonsqueezy.com/checkout/buy/45142fc4-e687-4842-aafb-43ed379d5d96";
export const MANAGE_SUBSCRIPTION = "https://app.lemonsqueezy.com/my-orders";

/**
 * Attach the buyer's identity to a checkout link.
 * The user_id rides along as Lemon Squeezy custom data and comes back in the
 * webhook, letting the server update the right profile automatically.
 */
export function checkoutWithUser(base: string, userId: string, email?: string | null): string {
  const params = new URLSearchParams();
  params.set("checkout[custom][user_id]", userId);
  if (email) params.set("checkout[email]", email);
  return `${base}?${params.toString()}`;
}
