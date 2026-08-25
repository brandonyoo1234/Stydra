import { createHash } from "crypto";
import { fetchWithDeadline } from "./fetch-deadline";

/**
 * The Conversions API relay: the server's copy of the events the browser's
 * pixel reports, sent to Meta from here instead of from the page.
 *
 * Why both. A pixel report is a request the browser makes to facebook.com, and
 * a large share of them never arrive: Safari's tracking prevention, iOS App
 * Tracking Transparency, ad blockers, and — the one that matters most for this
 * app's audience — an in-app webview with a partitioned cookie jar. The server
 * report arrives from a datacentre and cannot be blocked. Sending both and
 * pairing them by `event_id` is Meta's own documented shape: the pair
 * deduplicates into one event, and whichever of the two got through is the one
 * that counts.
 *
 * **Inert without keys.** With `META_CAPI_ACCESS_TOKEN` or
 * `NEXT_PUBLIC_META_PIXEL_ID` unset, `relayToMeta` returns without building a
 * request, without reading a cookie, and without touching the network. That is
 * the same pattern `RESEND_API_KEY` uses for the reminder emails and
 * `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED` uses for the Google button, and it is what
 * makes this file safe to deploy before the owner has a pixel at all.
 *
 * **Nothing here may throw at a caller.** Both callers are routes whose real
 * job is something else — logging an event, or answering Lemon Squeezy's
 * webhook with a 200 so it stops retrying a payment that was already applied.
 * A relay that turned a network blip into a 500 would make Meta's uptime a
 * dependency of ours. Every path resolves.
 */

/** Meta's version pin. Their graph API deprecates a version roughly yearly. */
const GRAPH_VERSION = "v21.0";

/**
 * How long to wait on graph.facebook.com.
 *
 * Well under the app's default, and deliberately: both callers are holding a
 * response open while this runs, and neither of them is doing it for the
 * student's benefit. A slow request here is a slow beacon or a slow webhook
 * acknowledgement, and thirty seconds of either buys an event that Meta would
 * have accepted just as happily on the retry that never comes. Five seconds is
 * far more than a healthy call needs and far less than a hang costs.
 */
const CAPI_DEADLINE_MS = 5_000;

/**
 * The events that go to Meta, and only these.
 *
 * An allowlist rather than a filter on the taxonomy, because the two lists are
 * decided by different things. Ours holds everything worth counting;
 * Meta's holds only what an ad account can act on:
 *
 *   - **Lead** is the ad set's optimisation event. At this spend it is the only
 *     one that can plausibly reach the ~50-per-week Meta needs to leave the
 *     learning phase, which is why the demo — not the purchase — is what the
 *     campaign optimises for.
 *   - **CompleteRegistration** and **InitiateCheckout** are the downstream
 *     signals worth having for audiences and for reading the funnel inside
 *     Events Manager.
 *   - **ViewContent** is deliberately absent even though the pixel fires it.
 *     It is the highest-volume event by an order of magnitude and it is the
 *     one the pixel reports most reliably, so paying to send it twice buys
 *     nothing.
 *   - **Purchase** is absent here because it does not come from a browser at
 *     all. It is sent from the Lemon Squeezy webhook, which is the only place
 *     in this system that knows a payment actually settled, and it will show
 *     in Events Manager as a server-only event with no deduplication badge.
 *     That is correct, not a gap.
 *
 * The first-party-only five (page_view, upgrade_shown, demo_refused,
 * claim_lost, first_pack) have no Meta name at all and never will — they are
 * denominators, and a denominator is not a conversion.
 */
export const CAPI_EVENTS: Record<string, string> = {
  lead: "Lead",
  complete_registration: "CompleteRegistration",
  initiate_checkout: "InitiateCheckout",
};

export function metaEventName(event: string): string | null {
  return CAPI_EVENTS[event] ?? null;
}

export type CapiIdentity = {
  ip?: string | null;
  userAgent?: string | null;
  /** Meta's own browser cookies, read where they were set. */
  fbp?: string | null;
  fbc?: string | null;
  /** Raw address. Hashed here; it never leaves this file in the clear. */
  email?: string | null;
  /** Supabase user id, sent as external_id. */
  userId?: string | null;
  /** From the URL, used to synthesize fbc when the cookie is missing. */
  fbclid?: string | null;
};

export type CapiEvent = {
  event: string;
  eventId?: string | null;
  eventTime?: number;
  sourceUrl?: string | null;
  value?: number | null;
  currency?: string | null;
  identity?: CapiIdentity;
  /** Overrides the taxonomy mapping — the webhook sends "Purchase" directly. */
  metaEventName?: string;
};

/**
 * sha256 of a normalised address, which is the only form Meta accepts and the
 * only form this app ever sends.
 *
 * Lowercased and trimmed because Meta hashes their side the same way, and an
 * unnormalised hash matches nobody — it is not a wrong answer, it is silently
 * no answer, and it shows up only as a match quality score that will not move.
 */
export function hashEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  if (!normalized || !normalized.includes("@")) return null;
  return createHash("sha256").update(normalized).digest("hex");
}

/** sha256 of any already-normalised identifier. */
export function hashId(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return createHash("sha256").update(trimmed).digest("hex");
}

/**
 * Meta's click id, in the shape their docs specify: `fb.1.<ms>.<fbclid>`.
 *
 * Normally the pixel writes this into an `_fbc` cookie the moment an ad click
 * lands, and the cookie is what gets sent. The cookie is missing in exactly
 * the case this app cares most about — the visitor arrived in Instagram's
 * webview, tapped through to their real browser, and the cookie stayed behind
 * — so when we still know the fbclid (from the URL, or from the signup
 * metadata that survived the email-confirmation hop) we rebuild it.
 *
 * The `1` is the subdomain index for a cookie set on the eTLD+1, which is what
 * stydra.xyz is. The timestamp is when the click was *observed*; a few minutes
 * of drift costs nothing, an absent fbc costs the attribution outright.
 */
export function synthesizeFbc(fbclid: string | null | undefined, nowMs: number): string | null {
  if (!fbclid) return null;
  const clean = fbclid.trim();
  if (!clean) return null;
  return `fb.1.${nowMs}.${clean}`;
}

/**
 * The `user_data` block — the thing Meta actually learns from.
 *
 * Event Match Quality is a score out of ten computed from how many of these
 * fields arrive and how well they resolve, and it is the difference between an
 * ad set that finds buyers and one that finds the cheapest clicks. The
 * combination below is what is available without asking a visitor for anything
 * they weren't already giving us: the IP and user agent of the beacon request,
 * Meta's own two cookies, a rebuilt click id when the cookie is gone, and — on
 * the events that happen after someone signs in — a hashed address and the
 * account id.
 *
 * Only hashed values leave. The raw address is an argument to this function
 * and never a property of its result.
 */
export function userData(identity: CapiIdentity, nowMs: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (identity.ip) out.client_ip_address = identity.ip;
  if (identity.userAgent) out.client_user_agent = identity.userAgent;
  if (identity.fbp) out.fbp = identity.fbp;
  const fbc = identity.fbc || synthesizeFbc(identity.fbclid, nowMs);
  if (fbc) out.fbc = fbc;
  const em = hashEmail(identity.email);
  // Meta reads em and external_id as arrays of hashes.
  if (em) out.em = [em];
  const external = hashId(identity.userId);
  if (external) out.external_id = [external];
  return out;
}

/**
 * The exact JSON posted to the graph endpoint.
 *
 * Built by a pure function so the payload can be asserted in a test without a
 * network stub, which matters more here than in most places: a field spelled
 * wrong is not an error Meta returns, it is a field Meta ignores, and the only
 * symptom is a number in Events Manager that stays where it was.
 */
export function capiPayload(
  event: CapiEvent,
  nowMs: number,
  testEventCode?: string,
): Record<string, unknown> {
  const custom: Record<string, unknown> = {};
  if (typeof event.value === "number" && Number.isFinite(event.value)) {
    custom.value = event.value;
    custom.currency = event.currency ?? "USD";
  }
  const data: Record<string, unknown> = {
    event_name: event.metaEventName ?? metaEventName(event.event),
    // Seconds, not milliseconds. Meta silently drops an event stamped in
    // milliseconds as being some fifty thousand years in the future.
    event_time: Math.floor((event.eventTime ?? nowMs) / 1000),
    action_source: "website",
    user_data: userData(event.identity ?? {}, nowMs),
  };
  if (event.eventId) data.event_id = event.eventId;
  if (event.sourceUrl) data.event_source_url = event.sourceUrl;
  if (Object.keys(custom).length > 0) data.custom_data = custom;

  const body: Record<string, unknown> = { data: [data] };
  if (testEventCode) body.test_event_code = testEventCode;
  return body;
}

/** Whether the environment has what a relay needs. Exported for the route. */
export function capiConfigured(): boolean {
  return Boolean(process.env.META_CAPI_ACCESS_TOKEN && process.env.NEXT_PUBLIC_META_PIXEL_ID);
}

/** The seam tests reach through, so nothing in this file talks to the network in `npm test`. */
export type Fetcher = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

/**
 * Send one event to Meta. Resolves to what happened; never rejects.
 *
 * `skipped` is the ordinary answer in this repo's default state and in every
 * test run — no token, no pixel id, nothing sent, nothing logged. It is
 * distinguished from `failed` so the two are legible in a log: one is a
 * deployment that has not been configured yet, the other is a deployment that
 * has been and isn't working.
 */
export async function relayToMeta(
  event: CapiEvent,
  opts: { fetcher?: Fetcher; now?: number } = {},
): Promise<{ sent: boolean; skipped: boolean; status?: number }> {
  const token = process.env.META_CAPI_ACCESS_TOKEN;
  const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
  if (!token || !pixelId) return { sent: false, skipped: true };
  if (!(event.metaEventName ?? metaEventName(event.event))) return { sent: false, skipped: true };

  const now = opts.now ?? Date.now();
  const body = capiPayload(event, now, process.env.META_TEST_EVENT_CODE);
  const send = opts.fetcher ?? ((url, init) => fetchWithDeadline(url, init, { ms: CAPI_DEADLINE_MS }));

  try {
    const res = await send(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) {
      // Loud, because a token that expired or a pixel id that was mistyped
      // looks exactly like an ad account that isn't converting.
      console.error("[capi] Meta refused", data0(body), res.status);
      return { sent: false, skipped: false, status: res.status };
    }
    return { sent: true, skipped: false, status: res.status };
  } catch (error) {
    console.error("[capi] couldn't reach Meta for", data0(body), error);
    return { sent: false, skipped: false };
  }
}

/** The event name out of a built payload, for a log line that says which one. */
function data0(body: Record<string, unknown>): string {
  const first = Array.isArray(body.data) ? body.data[0] : undefined;
  const name = first && typeof first === "object" ? (first as Record<string, unknown>).event_name : undefined;
  return typeof name === "string" ? name : "an event";
}
