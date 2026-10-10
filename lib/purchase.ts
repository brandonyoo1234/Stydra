import { createHash } from "crypto";
import { readProfile } from "./profile";
import { splitName } from "./capi";
import type { SupabaseClient } from "@supabase/supabase-js";
import { relayToMeta, type Fetcher } from "./capi";
import { listPriceUsd } from "./plan";
import { canonicalUrl } from "./public-pages";
import { firstPaymentUsd, type Billing, type PaidPlan } from "./checkout";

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

/**
 * The buyer's answer to the consent question, as it stood at the click.
 *
 * `checkoutUrl` in lib/checkout.ts writes it into `checkout[custom][consent]`
 * and only when the answer was not yes, so absent means yes — which is also
 * what a checkout opened by a build from before this shipped means, and what a
 * payment link sent by hand means. Default-open, deliberately: a missing field
 * must not silently stop the reporting this campaign is measured by.
 *
 * `null` is that "nothing was said". Any other string is the buyer's answer,
 * and `reportsToMeta` treats every one of them that is not "granted" as no.
 */
export function checkoutConsent(custom: unknown): string | null {
  if (!custom || typeof custom !== "object") return null;
  const value = (custom as Record<string, unknown>).consent;
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed ? trimmed.slice(0, 20) : null;
}

/**
 * Whether a purchase carrying this answer may be reported to Meta at all.
 *
 * The privacy notice's promise is unconditional — "we do not load the Meta
 * pixel or send events to Meta" — and it is about Meta, not about our own
 * first-party log. So this gates the relay and nothing else: the
 * `funnel_events` row is still written, because it is our record of a sale we
 * are party to and the revenue query is not advertising.
 */
export function reportsToMeta(consent: string | null | undefined): boolean {
  return !consent || consent === "granted";
}

export function metaCookies(custom: unknown): { fbp: string | null; fbc: string | null } {
  const c = (custom ?? {}) as Record<string, unknown>;
  // A checkout that said no carries no cookies to begin with — `checkoutUrl`
  // withholds them. This is the second lock on the same door, for the URL
  // built by an older deploy and still open in a tab, and because the cost of
  // being wrong here is a report to Meta that cannot be withdrawn.
  if (!reportsToMeta(checkoutConsent(custom))) return { fbp: null, fbc: null };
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
  if (!reportsToMeta(checkoutConsent(custom))) return null;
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

/**
 * The page a purchase is recorded against, in this app rather than at the
 * processor. A webhook has no page of its own and the buyer was on
 * lemonsqueezy.com when the money settled; this is the one address that is
 * literally true for every purchase — the page here that sent them to the
 * checkout — and it names nobody's pack.
 */
const PURCHASE_PATH = "/upgrade";

/**
 * The advert this account came from, shaped as `funnel_events` columns.
 *
 * The purchase row carried an event, an id and a user id, and nothing else —
 * which quietly broke the one query in META-ADS-RUNBOOK.md that decides
 * whether a campaign lives. That query groups `funnel_events` by
 * `utm_campaign`: the `initiate_checkout` rows have one, because a browser
 * wrote them, and the purchase rows had null, because a webhook wrote them. So
 * every checkout landed under the campaign and every purchase landed under
 * `(organic)`, and the campaign's conversion rate read as a flat zero however
 * many people paid.
 *
 * Two reads, because the answer lives in two places. The campaign is on the
 * profile, written once at sign-up and never overwritten
 * (db/profile-attribution.sql) — the account is the only thing present both at
 * the click and at the payment weeks later. The browser id is not on the
 * profile at all, so it comes off this buyer's own most recent funnel row,
 * which is what makes the purchase joinable to the visit that produced it in a
 * per-browser drill-down.
 *
 * Fails soft to `{}` in every direction — no client, columns not yet created,
 * `funnel_events` not yet created, a database that is down. A purchase row
 * with no campaign on it is worth incomparably more than no purchase row.
 */
export async function purchaseAttribution(
  admin: SupabaseClient | null,
  userId: string,
): Promise<Record<string, string>> {
  const out: Record<string, string> = { path: PURCHASE_PATH };
  if (!admin) return out;

  const put = (column: string, value: unknown) => {
    if (typeof value === "string" && value.trim()) out[column] = value.trim();
  };

  try {
    const { row } = await readProfile<Record<string, unknown>>(
      admin,
      userId,
      "signup_utm_source, signup_utm_medium, signup_utm_campaign, signup_utm_content, signup_utm_term",
    );
    put("utm_source", row?.signup_utm_source);
    put("utm_medium", row?.signup_utm_medium);
    put("utm_campaign", row?.signup_utm_campaign);
    put("utm_content", row?.signup_utm_content);
    put("utm_term", row?.signup_utm_term);
  } catch (error) {
    console.error("[purchase] signup campaign unreadable", error);
  }

  try {
    // One row: the newest this account has that names a browser. `.limit(1)`
    // rather than `.single()` because none is the ordinary answer for an
    // account whose funnel rows predate the log, and that is not an error.
    const { data, error } = await admin
      .from("funnel_events")
      .select("anon_id")
      .eq("user_id", userId)
      .not("anon_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) console.error("[purchase] browser id unreadable:", error.code, error.message);
    else put("anon_id", (data?.[0] as { anon_id?: unknown } | undefined)?.anon_id);
  } catch (error) {
    console.error("[purchase] browser id unreadable", error);
  }

  return out;
}

/**
 * Whether this purchase is already in `funnel_events`.
 *
 * The id is derived from the subscription (`purchaseEventId`), so every
 * delivery of one sale asks about the same row. That is what lets the report
 * be made from more than one place: the webhook used to lean on the profile's
 * watermark to stop a second report, which also stopped the *first* one
 * whenever `subscription_created` arrived behind its own
 * `subscription_updated` — same timestamp, already "applied", nothing
 * reported, and the sale missing from Meta and from the runbook's queries.
 *
 * `event_id` has no unique index (db/funnel-events.sql), so this read is what
 * keeps a redelivery from becoming a second row. Two deliveries that arrive in
 * the same instant can both read "no" and both insert; Meta drops the second
 * on the event id, and the two rows carry the same id, so they are visibly one
 * sale to anyone counting distinct ids.
 *
 * "unknown" is every way of not finding out — no client, the table not created
 * yet, a database that is down. The caller decides what that is worth.
 */
export async function purchaseRecorded(
  admin: SupabaseClient | null,
  eventId: string,
): Promise<"yes" | "no" | "unknown"> {
  if (!admin) return "unknown";
  try {
    const { data, error } = await admin
      .from("funnel_events")
      .select("event_id")
      .eq("event_id", eventId)
      .limit(1);
    if (error) {
      console.error("[purchase] earlier report unreadable:", error.code, error.message);
      return "unknown";
    }
    if (!Array.isArray(data)) return "unknown";
    return data.length > 0 ? "yes" : "no";
  } catch (error) {
    console.error("[purchase] earlier report unreadable", error);
    return "unknown";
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
  /**
   * What the buyer was actually charged, in dollars, when the caller knows.
   *
   * Nothing sets it today: a `subscription_created` payload describes the
   * subscription, not the invoice, so it carries no settled total at all. It
   * is here because a figure Lemon Squeezy states beats any figure we
   * reconstruct — an invoice event's `total_usd`, a currency that isn't USD, a
   * one-off code somebody was sent — and `settledUsd` below prefers it the
   * moment a caller has one.
   */
  amountUsd?: number | null;
  /**
   * Which period the subscription bills on, when the caller worked it out.
   *
   * `plan` alone cannot say: a tier's monthly and yearly variants both map to
   * the same plan, deliberately. Absent is monthly, which is every variant
   * live today and the reading that understates rather than overstates.
   */
  billing?: Billing;
  /**
   * The buyer's consent answer, out of the checkout's custom data.
   *
   * Absent means yes, for the reason `checkoutConsent` gives. Anything else
   * stops the relay dead — no cookies is not enough, because the address and
   * the account id are the two strongest match keys Meta has and neither of
   * them is a cookie.
   */
  consent?: string | null;
};

/**
 * What to tell Meta this purchase was worth.
 *
 * The reported figure used to be `PRICE_USD[plan]`, the list price — and the
 * list price is what nobody pays, because every checkout this app opens
 * carries LAUNCH30 and settles 30% lower. Reporting 7.99 for 5.59 does not
 * make the ad account fail; it makes the return-on-ad-spend column read 43%
 * high, on the first month, which is the only month a new campaign has to
 * decide on.
 *
 * A figure from the caller wins. Otherwise it is the discounted first payment,
 * computed from lib/checkout.ts rather than typed here, so the day the code is
 * switched off the reported value follows it in the same deploy.
 *
 * The known inaccuracy, stated: a buyer who deletes the code at the form pays
 * full price and is reported 30% low. That is a rarity being understated
 * instead of everybody being overstated, and understating ad performance is
 * the error that costs nothing but a little spend.
 *
 * The period is part of the list price and was not. `PRICE_USD[plan]` is the
 * monthly figure, so a yearly Pro sale — $149.99, $104.99 after the code — was
 * reported to Meta as $13.99, while components/CheckoutLink.tsx had already
 * reported the InitiateCheckout for the same click at $104.99. The two events
 * of one purchase are required to agree; see the note over `billingFor`.
 */
export function settledUsd(report: Pick<PurchaseReport, "plan" | "amountUsd" | "billing">): number {
  const stated = report.amountUsd;
  if (typeof stated === "number" && Number.isFinite(stated) && stated > 0) return stated;
  return firstPaymentUsd(listPriceUsd(report.plan, report.billing ?? "monthly"));
}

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
  opts: {
    fetcher?: Fetcher;
    now?: number;
    /**
     * What to do when the read for an earlier report of this sale fails.
     *
     * "report" is the default and the applied path's answer: the plan was just
     * written by this delivery, so it is almost certainly the first, and a
     * failed read must not cost the sale its only report. "skip" is for a
     * delivery the profile guard refused — it may be the first report or the
     * fifth, nothing but the read can say which, and a missed sale is cheaper
     * than one counted twice.
     */
    whenUnreadable?: "report" | "skip";
  } = {},
): Promise<void> {
  const eventId = purchaseEventId(report.subscriptionId, report.eventName);

  // Once per subscription, decided here rather than by whoever called. A row
  // with this id means the sale has been reported: no second row, and no
  // second relay either.
  const recorded = await purchaseRecorded(admin, eventId);
  if (recorded === "yes") return;
  if (recorded === "unknown" && opts.whenUnreadable === "skip") return;

  // Read once and used twice: the row below is written with it, and the relay
  // sends the browser id in it as a second external_id.
  const attribution = await purchaseAttribution(admin, report.userId);

  // Our own row first, and independently: it is the copy nobody else owns, and
  // it is the one that still exists when the pixel is unconfigured — which is
  // this repo's default state and the state every test runs in.
  if (admin) {
    try {
      const { error } = await admin.from("funnel_events").insert({
        event: "purchase",
        event_id: eventId,
        user_id: report.userId,
        // The campaign, the browser and the page. Without them this row is
        // invisible to every query in the runbook that groups by campaign.
        ...attribution,
      });
      if (error) console.error("[purchase] row dropped:", error.code, error.message);
    } catch (error) {
      console.error("[purchase] row dropped:", error);
    }
  }

  // The opt-out, honoured on the one path that used to ignore it, and before
  // the reads below rather than after them — there is nothing to assemble an
  // identity out of for somebody who is not going to be reported. The row
  // above is already written: that one is ours, and the promise is about Meta.
  if (!reportsToMeta(report.consent)) return;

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
        value: settledUsd(report),
        currency: "USD",
        // `event_source_url` has to be an absolute address for a website
        // event. See `PURCHASE_PATH` for why this is the address.
        sourceUrl: canonicalUrl(PURCHASE_PATH),
        identity: {
          email: report.email,
          userId: report.userId,
          // The same browser id the Lead went out with, when the log knows it.
          // The Lead is anonymous by construction, so this hash is the only
          // thing the two events have in common — without it on both ends the
          // campaign's optimisation event and the revenue it produced are two
          // unrelated strangers as far as Meta is concerned.
          anonId: attribution.anon_id ?? null,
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
