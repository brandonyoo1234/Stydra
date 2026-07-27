import crypto from "crypto";
import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase-admin";
import { saveProfile } from "@/lib/profile";
import { planForSubscriptionEvent, type Plan } from "@/lib/subscription";

/**
 * Lemon Squeezy webhook — keeps profiles.plan in sync with subscriptions.
 *
 * Setup (Lemon Squeezy dashboard → Settings → Webhooks):
 *   URL:    https://stydra.xyz/api/webhooks/lemonsqueezy
 *   Secret: same value as LEMONSQUEEZY_WEBHOOK_SECRET in the app env
 *   Events: subscription_created, subscription_updated, subscription_plan_changed,
 *           subscription_resumed, subscription_unpaused, subscription_expired
 *
 * Env required (server-only, never NEXT_PUBLIC):
 *   LEMONSQUEEZY_WEBHOOK_SECRET — signing secret for HMAC verification
 *   SUPABASE_SERVICE_ROLE_KEY  — to update any user's profile row
 *
 * The buyer is identified by checkout custom data (checkout[custom][user_id]),
 * which every in-app upgrade link attaches via checkoutWithUser().
 *
 * The plan is matched from the variant NAME (lib/subscription.ts), so a Lemon
 * Squeezy variant must keep "Pro" or "Max" in its name. If one is renamed past
 * that, deliveries start failing loudly in the webhook log rather than quietly
 * leaving paying customers on the free tier.
 */

export async function POST(req: Request) {
  const secret = process.env.LEMONSQUEEZY_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Webhook not configured" }, { status: 500 });
  }

  // Verify signature against the raw body
  const rawBody = await req.text();
  const signature = req.headers.get("x-signature") ?? "";
  const digest = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const sigBuf = Buffer.from(signature, "utf8");
  const digBuf = Buffer.from(digest, "utf8");
  if (sigBuf.length !== digBuf.length || !crypto.timingSafeEqual(sigBuf, digBuf)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: {
    meta?: { event_name?: string; custom_data?: { user_id?: string } };
    data?: { attributes?: { variant_name?: string; status?: string; user_email?: string; urls?: { customer_portal?: string } } };
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const event = payload.meta?.event_name ?? "";
  const userId = payload.meta?.custom_data?.user_id;
  const variantName = payload.data?.attributes?.variant_name ?? "";
  const status = payload.data?.attributes?.status ?? "";
  // Each subscription carries its own pre-authenticated management portal URL.
  const portalUrl = payload.data?.attributes?.urls?.customer_portal ?? null;

  const decision = planForSubscriptionEvent(event, status, variantName);

  // Only subscription events matter here
  if (decision.kind === "ignore") {
    return NextResponse.json({ ok: true, skipped: event });
  }

  if (!userId) {
    // Purchase made outside the app's links (no custom user_id). Nothing to
    // update automatically — surfaces in Lemon Squeezy for manual handling.
    console.warn(`[ls-webhook] ${event}: no custom user_id (email: ${payload.data?.attributes?.user_email ?? "unknown"})`);
    return NextResponse.json({ ok: true, unmatched: true });
  }

  // A live subscription that maps to no plan is someone paying for nothing.
  // The variant name is the store's display text, editable in a dashboard this
  // code never sees, so renaming a variant to anything without "pro" or "max"
  // in it — say "Stydra Premium" — used to make every purchase silently do
  // nothing. Answering 200 meant Lemon Squeezy neither retried nor flagged it,
  // so the customer got free-tier limits and nobody found out. The 500 puts it
  // in the dashboard's failed-deliveries list, and the retries are harmless:
  // they succeed the moment the variant name is fixed.
  if (decision.kind === "unmapped") {
    console.error(
      `[ls-webhook] ${event}: PAID BUT NOT UPGRADED — user ${userId}, status ${status}, ` +
        `variant "${decision.variantName}" doesn't contain "pro" or "max"`
    );
    return NextResponse.json({ error: "Unrecognized plan variant" }, { status: 500 });
  }

  if (decision.kind === "keep") {
    console.log(`[ls-webhook] ${event}: no plan change — ${decision.reason}`);
    return NextResponse.json({ ok: true, noChange: true, event, status });
  }

  const newPlan = decision.plan;

  // Was a bare `process.env.SUPABASE_SERVICE_ROLE_KEY!`. With the key absent
  // createClient throws "supabaseKey is required" — an unhandled 500 with a
  // stack trace, which Lemon Squeezy retries a few times and then gives up on,
  // leaving someone who paid us on the free plan. Same outcome, but now the log
  // says which variable to set.
  const admin = adminClient("ls-webhook");
  if (!admin) {
    return NextResponse.json({ error: "not_configured" }, { status: 500 });
  }

  // Store the per-user portal URL alongside the plan (skip clearing it on
  // downgrade so a churned user can still reach billing history).
  const fields: { plan: Plan; customer_portal_url?: string } = { plan: newPlan };
  if (portalUrl) fields.customer_portal_url = portalUrl;

  // Update the existing profile, or create one if it's missing — so a purchase
  // is never dropped just because the profile row doesn't exist yet.
  //
  // This used to look the row up with .maybeSingle() first, which PostgREST
  // fails with PGRST116 when more than one row matches. A user who had somehow
  // ended up with two profile rows therefore got a 500 here, Lemon Squeezy
  // retried, the retry failed identically, and the purchase was never applied
  // to the account that had just paid for it.
  const { error, created } = await saveProfile(admin, userId, fields);

  if (error) {
    console.error(`[ls-webhook] failed to set plan=${newPlan} for ${userId}: ${error.message}`);
    // 500 so Lemon Squeezy retries the delivery
    return NextResponse.json({ error: "Profile update failed" }, { status: 500 });
  }

  console.log(`[ls-webhook] ${event}: user ${userId} → ${newPlan} (${created ? "created" : "updated"})`);
  return NextResponse.json({ ok: true, plan: newPlan });
}
