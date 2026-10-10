import crypto from "crypto";
import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase-admin";
import { saveProfile, saveProfileIfNewer } from "@/lib/profile";
import {
  findUserIdByEmail,
  billingFromVariantId,
  planForSubscriptionEvent,
  subscriptionRefFor,
  subscriptionUpdatedAt,
  type Plan,
} from "@/lib/subscription";
import { isUuid, forLog } from "@/lib/uuid";
import { checkoutConsent, checkoutUserAgent, metaCookies, reportPurchase, reportsPurchase } from "@/lib/purchase";

/**
 * Lemon Squeezy webhook — keeps profiles.plan in sync with subscriptions.
 *
 * Setup (Lemon Squeezy dashboard → Settings → Webhooks):
 *   URL:    https://stydra.xyz/api/webhooks/lemonsqueezy
 *   Secret: same value as LEMONSQUEEZY_WEBHOOK_SECRET in the app env
 *   Events: subscription_created, subscription_updated, subscription_plan_changed,
 *           subscription_resumed, subscription_unpaused, subscription_paused,
 *           subscription_expired, subscription_payment_refunded
 *
 * Env required (server-only, never NEXT_PUBLIC):
 *   LEMONSQUEEZY_WEBHOOK_SECRET — signing secret for HMAC verification
 *   SUPABASE_SERVICE_ROLE_KEY  — to update any user's profile row
 * Env optional:
 *   LS_VARIANT_PRO, LS_VARIANT_MAX — comma-separated variant ids per plan
 *   LS_ALLOW_TEST_MODE=1           — apply test-mode deliveries (never in production)
 *
 * The buyer is identified by checkout custom data (checkout[custom][user_id]),
 * which every in-app upgrade link attaches via checkoutWithUser(). A checkout
 * without a usable one is matched by the buyer's email instead.
 *
 * The plan is matched from the variant id when LS_VARIANT_PRO / LS_VARIANT_MAX
 * list it, and otherwise from the variant NAME (lib/subscription.ts), so a
 * variant missing from those lists must keep "Pro" or "Max" in its name. If one
 * is renamed past that, deliveries start failing loudly in the webhook log
 * rather than quietly leaving paying customers on the free tier.
 *
 * Deliveries are applied in the order the subscriptions changed, not the order
 * they arrive. A failed delivery is retried by re-sending the original payload,
 * so an expiry can land after the resubscription that replaced it and take away
 * a plan somebody is paying for. See db/plan-updated-at.sql.
 *
 * That order is right within one subscription and wrong across two, and a
 * student who bought Max while still on Pro has two. So a downgrade also has to
 * come from the subscription that granted the plan it is lowering. See
 * db/plan-subscription.sql.
 */

/**
 * Keep a freshly signed portal URL from a delivery that changes no plan.
 *
 * The URL Lemon Squeezy signs is good for about a day and the stored copy is
 * only ever replaced by an applied plan change, so between subscription events
 * the saved link is expired and every "Manage subscription" on the site falls
 * back to the my-orders lookup form. Every delivery carries a new one; this
 * takes the ones the plan path would have dropped.
 *
 * Deliberately `saveProfile` and not `saveProfileIfNewer`: the latter stamps
 * `plan_updated_at`, and a portal refresh is not a plan change — stamping it
 * would make a later real plan event fail its own out-of-order guard.
 *
 * Answers whether it wrote. Never throws and never reports failure upward: the
 * caller's delivery succeeded, and a Lemon Squeezy retry storm over a link
 * refresh would be worse than the stale link.
 */
async function keepPortalUrl(
  event: string,
  claimedId: string | undefined,
  buyerEmail: string | undefined,
  portalUrl: string | null,
): Promise<boolean> {
  if (!portalUrl) return false;
  const admin = adminClient("ls-webhook");
  if (!admin) return false;

  let userId = isUuid(claimedId) ? claimedId : null;
  if (!userId) {
    const found = await findUserIdByEmail(admin, buyerEmail);
    // A half-read user list can't rule an account out, and there is nothing
    // here worth a retry either way.
    if (!found.complete || !found.userId) return false;
    userId = found.userId;
  }

  const { error } = await saveProfile(admin, userId, { customer_portal_url: portalUrl });
  if (error) {
    console.warn(`[ls-webhook] ${event}: kept the plan but couldn't refresh the portal URL — ${error.message}`);
    return false;
  }
  return true;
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
    meta?: {
      event_name?: string;
      test_mode?: boolean;
      custom_data?: { user_id?: string; fbp?: string; fbc?: string; ua?: string };
    };
    data?: {
      id?: string;
      attributes?: {
        variant_id?: number | string;
        variant_name?: string;
        status?: string;
        subscription_id?: number | string;
        user_email?: string;
        user_name?: string;
        updated_at?: string;
        urls?: { customer_portal?: string };
      };
    };
  };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const event = payload.meta?.event_name ?? "";

  // A test-mode checkout is paid with a test card. If the store's test webhook
  // ever points here with the live secret, it would grant a real plan for no
  // money, so it is ignored unless this deployment exists to receive them.
  if (payload.meta?.test_mode && process.env.LS_ALLOW_TEST_MODE !== "1") {
    console.log(`[ls-webhook] ${event}: test-mode delivery ignored (LS_ALLOW_TEST_MODE is not "1")`);
    return NextResponse.json({ ok: true, ignored: "test_mode" });
  }

  const claimedId = payload.meta?.custom_data?.user_id;
  const variantName = payload.data?.attributes?.variant_name ?? "";
  const variantId = payload.data?.attributes?.variant_id;
  const status = payload.data?.attributes?.status ?? "";
  // Each subscription carries its own pre-authenticated management portal URL.
  const portalUrl = payload.data?.attributes?.urls?.customer_portal ?? null;
  // When the subscription changed, which is not when we heard about it.
  const changedAt = subscriptionUpdatedAt(payload.data?.attributes?.updated_at);
  // And which subscription changed. A student can have two. A payment event is
  // an invoice, and names its subscription in an attribute rather than data.id.
  const subscription = subscriptionRefFor(event, payload.data);

  const decision = planForSubscriptionEvent(event, status, variantName, variantId);

  // Only subscription events matter here
  if (decision.kind === "ignore") {
    return NextResponse.json({ ok: true, skipped: event });
  }

  const buyerEmail = forLog(payload.data?.attributes?.user_email ?? "unknown");

  // A live subscription that maps to no plan is someone paying for nothing.
  // The variant name is the store's display text, editable in a dashboard this
  // code never sees, so renaming a variant to anything without "pro" or "max"
  // in it — say "Stydra Premium" — used to make every purchase silently do
  // nothing. Answering 200 meant Lemon Squeezy neither retried nor flagged it,
  // so the customer got free-tier limits and nobody found out. The 500 puts it
  // in the dashboard's failed-deliveries list, and the retries are harmless:
  // they succeed the moment the variant id is listed or the name is fixed.
  if (decision.kind === "unmapped") {
    console.error(
      `[ls-webhook] ${event}: PAID BUT NOT UPGRADED — user ${forLog(claimedId)} (email: ${buyerEmail}), ` +
        `status ${status}, variant ${forLog(variantId)} "${forLog(decision.variantName)}" is in neither ` +
        `LS_VARIANT_PRO nor LS_VARIANT_MAX, and its name doesn't contain "pro" or "max"`
    );
    return NextResponse.json({ error: "Unrecognized plan variant" }, { status: 500 });
  }

  if (decision.kind === "keep") {
    console.log(`[ls-webhook] ${event}: no plan change — ${decision.reason}`);
    // The plan is staying put, but the delivery still carried a freshly signed
    // portal URL, and the stored one is signed for about a day. Returning here
    // without keeping it was throwing away the only link that works.
    //
    // It mattered most at the worst moment: a cancellation arrives as a `keep`
    // (the plan runs to the end of the period), so the one event that makes
    // someone want the billing page is the one event that used to leave them
    // with the my-orders lookup form. Same for every payment_success in a
    // month where the plan doesn't move.
    //
    // Nothing below depends on this and a failed write is cosmetic, so it
    // never turns a 200 into a retry.
    const kept = await keepPortalUrl(event, claimedId, payload.data?.attributes?.user_email, portalUrl);
    return NextResponse.json({ ok: true, noChange: true, event, status, ...(kept ? { portalRefreshed: true } : {}) });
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

  // Who paid. The checkout's custom user_id when it is one, otherwise the
  // account with the checkout's email. A missing id is a purchase made outside
  // the app's links (the storefront, a pasted bare buy URL). A malformed one
  // would reach PostgREST as a filter on a uuid column and come back as 22P02,
  // which reads like an outage, so it is never used as an id.
  //
  // Both used to answer 200 with a log line, so Lemon Squeezy never retried and
  // the buyer stayed on free.
  let userId = isUuid(claimedId) ? claimedId : null;
  if (!userId) {
    const found = await findUserIdByEmail(admin, payload.data?.attributes?.user_email);
    if (!found.complete) {
      // "Nobody has this email" can't be concluded from half a user list.
      return NextResponse.json({ error: "Could not read the user list" }, { status: 500 });
    }
    userId = found.userId;
    const claimed = claimedId === undefined ? "missing" : `"${forLog(claimedId)}" is not a user id`;
    if (userId) {
      console.warn(`[ls-webhook] ${event}: custom user_id ${claimed}; matched user ${userId} by email ${buyerEmail}`);
    } else if (newPlan === "free") {
      // Nothing to take away from an account that was never matched.
      console.warn(`[ls-webhook] ${event}: custom user_id ${claimed}, no account has email ${buyerEmail}; nothing to downgrade`);
      return NextResponse.json({ ok: true, unmatched: true });
    } else {
      // Somebody paid and no account is theirs. 500, so the delivery sits in
      // Lemon Squeezy's failed list and is retried: a buyer who signs up with
      // that address before the retries run out is matched with nobody stepping
      // in. Past that, the email in this line is how it gets applied by hand.
      console.error(
        `[ls-webhook] ${event}: PAID BUT NOT MATCHED — custom user_id ${claimed}, and no account has ` +
          `email ${buyerEmail}. Nothing was written; apply this one by hand if the retries don't.`
      );
      return NextResponse.json({ error: "No account matches this purchase" }, { status: 500 });
    }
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
  //
  // And only when this event is the newest one applied to that row. Without
  // `changedAt` there is nothing to order by, so the write goes through as it
  // always did — refusing it would leave somebody who just paid on free, which
  // is the worse of the two ways to be wrong.
  const { error, created, skipped, ungated, unlinked } = changedAt
    ? await saveProfileIfNewer(admin, userId, fields, changedAt, subscription)
    : { ...(await saveProfile(admin, userId, fields)), skipped: false, ungated: false, unlinked: false };

  if (error) {
    console.error(`[ls-webhook] failed to set plan=${newPlan} for ${userId}: ${error.message}`);
    // 500 so Lemon Squeezy retries the delivery
    return NextResponse.json({ error: "Profile update failed" }, { status: 500 });
  }

  // The purchase, reported once, from the only place that knows there was one.
  //
  // Everything above had to succeed first: this is only ever called after the
  // profile write answered without an error. `subscription_created` only — see
  // the note in lib/purchase.ts about what reporting renewals would do to the
  // numbers.
  //
  // It is called on both sides of the guard below, which it used not to be. A
  // `subscription_created` that arrives after its own `subscription_updated`
  // carries the same `updated_at`, so the guard refuses it as already applied —
  // correctly, the plan is set — and the one event allowed to report the sale
  // then reported nothing. The same when its first delivery failed and the
  // retry landed behind the update. What makes a second call safe is in
  // `reportPurchase`: it reads `funnel_events` for this subscription's event id
  // and does nothing when the row is there.
  //
  // The address is the raw one out of the payload, not `buyerEmail`. That
  // variable has been through forLog(), which collapses whitespace and cuts
  // the tail at sixty characters — fine for a log line, and a silent
  // corruption here, because Meta matches on the sha256 of the address and the
  // hash of a truncated address matches nobody. It does not fail; it scores
  // zero forever.
  //
  // Awaited, and unable to reject. See lib/purchase.ts.
  const reportSale = async (whenUnreadable: "report" | "skip") => {
    if (!reportsPurchase(event) || newPlan === "free") return;
    const cookies = metaCookies(payload.meta?.custom_data);
    await reportPurchase(
      {
        userId,
        email: payload.data?.attributes?.user_email ?? null,
        plan: newPlan,
        // The tier does not carry the price. A yearly Pro variant maps to the
        // same plan as a monthly one, and $149.99 was being reported as the
        // monthly list price — an order of magnitude under what the checkout
        // had already told Meta the same click was worth. The name is passed
        // because production lists the yearly id under LS_VARIANT_PRO only.
        billing: billingFromVariantId(variantId, process.env, variantName),
        subscriptionId: subscription ?? userId,
        eventName: event,
        fbp: cookies.fbp,
        fbc: cookies.fbc,
        userAgent: checkoutUserAgent(payload.meta?.custom_data),
        // The answer the buyer gave before the click, carried the same way the
        // cookies and the user agent are. Without it `report.consent` is
        // `undefined` here and `reportsToMeta` waves every purchase through —
        // and the two match keys this relay sends are the email address and the
        // account id, neither of which is a cookie, so stripping the cookies at
        // this route was never the whole of the opt-out.
        consent: checkoutConsent(payload.meta?.custom_data),
        // The name typed at the checkout, raw for the same reason the address
        // is: it is hashed before it goes anywhere, and a hash of anything but
        // the exact value matches nobody.
        name: payload.data?.attributes?.user_name ?? null,
      },
      admin,
      { whenUnreadable },
    );
  };

  if (skipped) {
    // Either guard can be the one that refused: a retry of a delivery already
    // overtaken, or an event from a subscription that no longer holds this
    // plan — the Pro one expiring after they moved to Max. 200, not 500: the
    // delivery is handled, and retrying it would only produce this again.
    console.log(
      `[ls-webhook] ${event}: user ${userId} — not applied (${changedAt}, subscription ` +
        `${subscription ?? "unknown"}); something newer or stronger is already recorded`
    );
    // Refused as a plan write, and possibly still the first word of a sale.
    // "skip": if the log cannot be read, this delivery cannot be told from a
    // redelivery, and a miss is cheaper than a double.
    await reportSale("skip");
    return NextResponse.json({ ok: true, stale: true, event });
  }

  if (!changedAt) {
    console.warn(`[ls-webhook] ${event}: no updated_at in the payload — applied without an ordering check`);
  }
  if (ungated) {
    console.warn("[ls-webhook] profiles.plan_updated_at is missing — run db/plan-updated-at.sql; " +
      "until then a retried delivery can overwrite a newer one");
  }
  if (unlinked) {
    console.warn("[ls-webhook] profiles.plan_subscription_id is missing — run db/plan-subscription.sql; " +
      "until then one subscription expiring can cancel a plan another one is paying for");
  }
  if (!subscription) {
    console.warn(`[ls-webhook] ${event}: no subscription id in the payload — applied without an ownership check`);
  }

  // Applied by this delivery, so almost certainly the first: a log that cannot
  // be read does not cost the sale its report.
  await reportSale("report");

  console.log(`[ls-webhook] ${event}: user ${userId} → ${newPlan} (${created ? "created" : "updated"})`);
  return NextResponse.json({ ok: true, plan: newPlan });
}
