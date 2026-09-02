import { createHash } from "crypto";
import { readProfile } from "./profile";
import { splitName } from "./capi";
import type { SupabaseClient } from "@supabase/supabase-js";
import { relayToMeta, type Fetcher } from "./capi";
import { PRICE_USD } from "./plan";
import { canonicalUrl } from "./public-pages";
import type { PaidPlan } from "./checkout";

/**
 * The purchase, reported from the only place that knows one happened.
 *
 * Every other event in this funnel is reported by a browser, because every
 * other event happens in one. This one does not: a checkout opens in Lemon
 * Squeezy's tab, the card is entered there, and whether it settled is
 * something our JavaScript never learns. The page the buyer comes back to
 * knows they *left*, which is what `initiate_checkout` already says. Only the
 * webhook knows they paid.
 *
 * So there is no browser copy of this event and no deduplication badge on it
 * in Events Manager. That is the correct shape, not a gap — a pixel Purchase
 * would count declined cards, abandoned forms and refunds as revenue.
 *
 * **Nothing here may throw at the webhook.** The webhook's real job is to
 * answer Lemon Squeezy 200 so a payment that has already been applied to a
 * profile stops being redelivered. A 500 out of this file would mean the plan
 * is set, the retry arrives, the plan is set again, and Meta hears about it
 * every time — with a failure in our reporting as the cause of a duplicate in
 * theirs. Every path resolves.
 */

/**
 * The events that may report a purchase, which is one of them.
 *
 * `subscription_created` fires once per subscription. `subscription_updated`
 * fires on every monthly renewal, and reporting that as a Purchase would tell
 * Meta each subscriber bought twelve times a year — inflating return-on-spend
 * by an order of magnitude on exactly the metric the spend is judged by, and
 * doing it to the accounts that stayed, so the error grows with retention.
 *
 * The accepted gap: a Pro→Max upgrade arrives as `subscription_plan_changed`
 * and reports nothing. It is a real purchase and Meta will not hear about it.
 * The alternative — firing on any plan raise with the price difference —
 * cannot be told apart from a renewal that also re-states the variant, and the
 * cost of getting that wrong is the 12× above. An under-count of upgrades is
 * the cheaper error, and the true figure is in Lemon Squeezy either way.
 */
export const PURCHASE_EVENT = "subscription_created";

export function reportsPurchase(event: string): boolean {
  return event === PURCHASE_EVENT;
}

/**
 * A uuid derived from the subscription and the event name, so the same
 * delivery always produces the same id.
 *
 * Lemon Squeezy retries a delivery by re-sending the payload it already sent.
 * Our own `skipped` guard stops the second one before it reaches this file
 * most of the time — but "most of the time" is a watermark column that may not
 * exist yet, and a random id would turn every gap in that into a second sale
 * in the ad account. A derived one arrives at Meta as the event they already
 * have, and lands in `funnel_events` as a row that is visibly the same event.
 *
 * Shaped as a uuid rather than left as a hash because `funnel_events.event_id`
 * is a uuid column: a hex digest would fail the insert outright. The version
 * and variant nibbles are set so the value is a well-formed v5-style name
 * uuid; nothing reads them, but a uuid that says what it is costs nothing.
 */
export function purchaseEventId(subscriptionId: string, eventName: string): string {
  const hex = createHash("sha256").update(`${subscriptionId}:${eventName}`).digest("hex");
  const v = (5).toString(16);
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    v + hex.slice(13, 16),
    variant + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join("-");
}

/**
 * Meta's two cookies, back out of the checkout's custom data.
 *
 * They were read in the buyer's browser at click time and carried through
 * Lemon Squeezy (lib/checkout.ts, components/CheckoutLink.tsx), because by the
 * time this event exists there is no browser to read them from — the request
 * comes from Lemon Squeezy's servers. They are the difference between a
 * Purchase Meta can attribute to the ad that produced it and one it can only
 * attribute to an IP address belonging to a payments company.
 *
 * Anything that is not a short string is dropped. This is attacker-reachable
 * only by someone who can forge an HMAC, but it goes into a request body, and
 * a shape check is cheaper than reasoning about that.
 */
const MAX_COOKIE_CHARS = 200;

export function metaCookies(custom: unknown): { fbp: string | null; fbc: string | null } {
  const c = (custom ?? {}) as Record<string, unknown>;
  const one = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > MAX_COOKIE_CHARS) return null;
    return trimmed;
  };
  return { fbp: one(c.fbp), fbc: one(c.fbc) };
}

/**
 * The buyer's browser, out of the same custom data. `CheckoutLink` sets
 * `checkout[custom][ua]` at click time (lib/checkout.ts); the webhook's own
 * request carries Lemon Squeezy's user agent, which describes nobody Meta
 * could match. Null when the checkout URL was built without one.
 */
export function checkoutUserAgent(custom: unknown): string | null {
  if (!custom || typeof custom !== "object") return null;
  const ua = (custom as Record<string, unknown>).ua;
  if (typeof ua !== "string") return null;
  const trimmed = ua.trim();
  if (!trimmed || trimmed.length > 1_000) return null;
  return trimmed;
}

/**
 * The click id the account was created from, for a purchase whose checkout
 * carried no `_fbc`.
 *
 * The cookie is the ordinary path, and it is missing in the ordinary case: a
 * student clicks the advert, signs up, and pays a week later from a browser
 * whose cookie jar has been swept in between (Safari's seven-day cap on
 * script-set cookies, or a webview that never shared it). Onboarding wrote the
 * first-touch fbclid onto the profile at sign-up (db/profile-attribution.sql),
 * and that row is the one thing present at both ends of the gap.
 *
 * Resolves to nothing on every failure — no admin client, columns not yet
 * created, a database that is down. The relay must still go out with what the
 * webhook did have.
 */
export async function signupClick(
  admin: SupabaseClient | null,
  userId: string,
): Promise<{ fbclid: string | null; seenAt: number | null }> {
  const none = { fbclid: null, seenAt: null };
  if (!admin) return none;
  try {
    const { row } = await readProfile<{ signup_fbclid?: unknown; signup_first_seen?: unknown }>(
      admin,
      userId,
      "signup_fbclid, signup_first_seen",
    );
    const fbclid = typeof row?.signup_fbclid === "string" ? row.signup_fbclid.trim() : "";
    if (!fbclid) return none;
    const seen = typeof row?.signup_first_seen === "string" ? Date.parse(row.signup_first_seen) : NaN;
    return { fbclid, seenAt: Number.isFinite(seen) && seen > 0 ? seen : null };
  } catch (error) {
    console.error("[purchase] signup click unreadable", error);
    return none;
  }
}

export type PurchaseReport = {
  /** The account the plan was just written to. Sent as external_id. */
  userId: string;
  /** Raw address from the payload. Hashed in lib/capi.ts; never stored. */
  email: string | null;
  plan: PaidPlan;
  /** Lemon Squeezy's subscription id, which is what makes the id derivable. */
  subscriptionId: string;
  eventName: string;
  fbp: string | null;
  fbc: string | null;
  /** The buyer's browser at click time, via the checkout's custom data. */
  userAgent?: string | null;
  /** The name typed at the checkout. Split and hashed in lib/capi.ts; never stored. */
  name?: string | null;
};

/**
 * Write the row and tell Meta. Resolves, always, whatever either of them does.
 *
 * Awaited by the webhook rather than left to run after the response. The
 * instinct is fire-and-forget — the response should not wait on Meta — but the
 * runtime this deploys to may freeze the instance the moment the response is
 * returned, and a frozen relay is a Purchase that silently never arrives.
 * Waiting costs the webhook a few hundred milliseconds it is not holding a
 * student for, and the reason fire-and-forget was reached for in the first
 * place — that a throwing relay must not become a 500 — is handled here
 * instead, by there being no path out of this function that rejects.
 */
export async function reportPurchase(
  report: PurchaseReport,
  admin: SupabaseClient | null,
  opts: { fetcher?: Fetcher; now?: number } = {},
): Promise<void> {
  const eventId = purchaseEventId(report.subscriptionId, report.eventName);

  // Our own row first, and independently: it is the copy nobody else owns, and
  // it is the one that still exists when the pixel is unconfigured — which is
  // this repo's default state and the state every test runs in.
  if (admin) {
    try {
      const { error } = await admin.from("funnel_events").insert({
        event: "purchase",
        event_id: eventId,
        user_id: report.userId,
      });
      if (error) console.error("[purchase] row dropped:", error.code, error.message);
    } catch (error) {
      console.error("[purchase] row dropped:", error);
    }
  }

  // Only when the checkout carried no `_fbc`: a cookie that did arrive is the
  // click Meta already knows about, and a rebuild would only restate it with a
  // worse timestamp.
  const click = report.fbc ? { fbclid: null, seenAt: null } : await signupClick(admin, report.userId);
  const { firstName, lastName } = splitName(report.name);

  try {
    await relayToMeta(
      {
        event: "purchase",
        // Not in CAPI_EVENTS: that table is what a browser event may become,
        // and no browser event may become this one. Named here instead.
        metaEventName: "Purchase",
        eventId,
        value: PRICE_USD[report.plan],
        currency: "USD",
        // A webhook has no page of its own, and the buyer was on
        // lemonsqueezy.com when the money settled. `event_source_url` has to
        // be an absolute address for a website event, so this is the one that
        // is literally true for every purchase — the page in this app that
        // sent them to the checkout — and it carries nobody's pack id.
        sourceUrl: canonicalUrl("/upgrade"),
        identity: {
          email: report.email,
          userId: report.userId,
          fbp: report.fbp,
          fbc: report.fbc,
          fbclid: click.fbclid,
          fbclidSeenAt: click.seenAt,
          userAgent: report.userAgent ?? null,
          firstName,
          lastName,
        },
      },
      opts,
    );
  } catch (error) {
    // relayToMeta resolves rather than rejecting; this is the belt for the
    // braces. See the note at the top of this file about what a throw costs.
    console.error("[purchase] relay threw", error);
  }
}
