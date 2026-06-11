import crypto from "crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

/**
 * Lemon Squeezy webhook — keeps profiles.plan in sync with subscriptions.
 *
 * Setup (Lemon Squeezy dashboard → Settings → Webhooks):
 *   URL:    https://stydra.vercel.app/api/webhooks/lemonsqueezy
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
 */

function getPlanFromVariant(variantName: string): "pro" | "max" | null {
  const v = variantName.toLowerCase();
  if (v.includes("max")) return "max";
  if (v.includes("pro")) return "pro";
  return null;
}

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

  // Only subscription events matter here
  if (!event.startsWith("subscription_")) {
    return NextResponse.json({ ok: true, skipped: event });
  }

  if (!userId) {
    // Purchase made outside the app's links (no custom user_id). Nothing to
    // update automatically — surfaces in Lemon Squeezy for manual handling.
    console.warn(`[ls-webhook] ${event}: no custom user_id (email: ${payload.data?.attributes?.user_email ?? "unknown"})`);
    return NextResponse.json({ ok: true, unmatched: true });
  }

  // Decide the new plan
  let newPlan: "free" | "pro" | "max" | null = null;
  if (event === "subscription_expired") {
    // Subscription fully ended (after cancellation grace period) — downgrade.
    newPlan = "free";
  } else if (event === "subscription_cancelled") {
    // Cancelled but paid through the period — keep access until it expires.
    newPlan = null;
  } else if (["active", "on_trial", "past_due"].includes(status)) {
    // created / updated / plan_changed / resumed / unpaused with a live status
    newPlan = getPlanFromVariant(variantName);
  } else if (["expired", "unpaid"].includes(status)) {
    newPlan = "free";
  }

  if (!newPlan) {
    return NextResponse.json({ ok: true, noChange: true, event, status });
  }

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  // Store the per-user portal URL alongside the plan (skip clearing it on
  // downgrade so a churned user can still reach billing history).
  const fields: { plan: "free" | "pro" | "max"; customer_portal_url?: string } = { plan: newPlan };
  if (portalUrl) fields.customer_portal_url = portalUrl;

  // Update the existing profile, or create one if it's missing — so a purchase
  // is never dropped just because the profile row doesn't exist yet.
  const { data: existing, error: lookupError } = await admin
    .from("profiles")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  if (lookupError) {
    console.error(`[ls-webhook] profile lookup failed for ${userId}: ${lookupError.message}`);
    return NextResponse.json({ error: "Profile lookup failed" }, { status: 500 });
  }

  const { error } = existing
    ? await admin.from("profiles").update(fields).eq("user_id", userId)
    : await admin.from("profiles").insert({ user_id: userId, ...fields });

  if (error) {
    console.error(`[ls-webhook] failed to set plan=${newPlan} for ${userId}: ${error.message}`);
    // 500 so Lemon Squeezy retries the delivery
    return NextResponse.json({ error: "Profile update failed" }, { status: 500 });
  }

  console.log(`[ls-webhook] ${event}: user ${userId} → ${newPlan} (${existing ? "updated" : "created"})`);
  return NextResponse.json({ ok: true, plan: newPlan });
}
