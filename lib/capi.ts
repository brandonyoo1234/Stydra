import { createHash, randomInt } from "crypto";
import { fetchWithDeadline } from "./fetch-deadline";
import { canonicalUrl } from "./public-pages";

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
 *   - **ViewContent** is here, and it used to be deliberately absent. The
 *     argument for leaving it out was that the pixel reports it most reliably,
 *     so a second copy bought nothing — and that argument contradicts the
 *     header of this file. The browser report that goes missing is the one made
 *     from an in-app webview with a partitioned cookie jar, which is where
 *     ~100% of this campaign's traffic arrives, and `view_content` fires on the
 *     advert's own landing page. It is therefore the event *most* exposed to
 *     the failure this relay exists for, not the least. The cost is one graph
 *     call per demo view — roughly one per paid click, which is the same order
 *     as the Leads already relayed — and what it buys is that the ad account's
 *     funnel begins at the step before the Lead rather than at the Lead.
 *     Deduplication is not a hope: `track` in lib/pixel-boot.ts mints one id,
 *     hands it to `fbq` as `eventID` and to the beacon as `event_id`, and
 *     app/api/events/route.ts relays that same string. Both halves send it
 *     under the same Meta name (tests/pixel-boot.test.ts holds them to that),
 *     so the pair folds into one event — and a browser whose report never
 *     reached facebook.com leaves the server's copy standing alone, which is
 *     the entire point.
 *   - **Purchase** is absent here because it does not come from a browser at
 *     all. It is sent from the Lemon Squeezy webhook, which is the only place
 *     in this system that knows a payment actually settled, and it will show
 *     in Events Manager as a server-only event with no deduplication badge.
 *     That is correct, not a gap.
 *
 * The first-party-only nine (page_view, upgrade_shown, demo_refused,
 * demo_sample, signup_submitted, claim_lost, first_pack, share_created,
 * share_saved) have no Meta name at all and never will
 * — they are denominators, and a denominator is not a conversion.
 * `demo_sample` is the one it is tempting to relay: it looks like a finished
 * demo on the screen, but it is the canned pack, watched rather than tried,
 * and a Lead for it would teach the ad set to find people who press the
 * sample button.
 *
 * Two of the nine are worth naming, because both look like they belong above
 * and neither does.
 *
 * `page_view` is the one that reads exactly like `view_content` and is not.
 * Meta's own PageView is queued by the ES5 head script in lib/pixel-boot.ts as
 * `fbq('trackSingle',P,'PageView')`, after `set trackSingleOnly` — and only on
 * the landing pages in PIXEL_PAGE_VIEW_PATHS, only when the query, the
 * fragment and the referrer name no pack, quiz, share or invite, and dropped
 * again when the library replays its queue if the visitor has since moved to
 * an address that does. It carries no `eventID`, because nothing in a
 * pre-hydration script has one to give. A server copy of `page_view` would
 * therefore have nothing to deduplicate against and would report every landing
 * twice, teaching the ad account that this campaign buys twice the traffic it
 * buys. That is strictly worse than the gap it would close. Minting an id in
 * that script and parking it for the first beacon is the prerequisite, and
 * until it exists the honest answer is one report, from the browser — which
 * is also why a view the replay drops is simply not reported: there is no
 * server copy to fall back on.
 *
 * `upgrade_shown` is the one that reads like "the pricing page was seen" and
 * is not. Ten call sites fire it today — the dashboard, /settings, /profile, a
 * pack page, /upload, the four upgrade components, and /upgrade itself — so
 * what it actually means is "a free account was shown a price somewhere",
 * which is very nearly every account that finishes registering. An event whose
 * count tracks CompleteRegistration's teaches an ad account nothing, and it
 * cannot be narrowed to the pricing page without a new name in the taxonomy
 * and the db/funnel-events.sql migration that comes with it. The
 * shown→checkout rate this app genuinely needs is a `funnel_events` query
 * grouped by `path`, and META-ADS-RUNBOOK.md holds it.
 */
export const CAPI_EVENTS: Record<string, string> = {
  view_content: "ViewContent",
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
  /**
   * This browser's own id (`stydra_anon`), sent as a second external_id.
   *
   * The one event the campaign optimises on is the Lead, and a Lead is
   * anonymous by construction: /try reports it only for a visitor with no
   * account, so `userId` is null on every single one of them and the field
   * that stitches a conversion to the account it becomes was empty on the
   * only event that mattered. This id is not — it is minted on the first page
   * view and kept for four hundred days (lib/funnel.ts), so it is on the Lead,
   * on the CompleteRegistration after the signup, and on the Purchase.
   *
   * Hashed like every other identifier here; the raw value never leaves.
   */
  anonId?: string | null;
  /** From the URL, used to synthesize fbc when the cookie is missing. */
  fbclid?: string | null;
  /**
   * When that click was observed, in ms. Only the rebuilt fbc reads it: a
   * purchase reported weeks after the click should carry the click's time,
   * not the webhook's. Absent, the rebuild is stamped with now.
   */
  fbclidSeenAt?: number | null;
  /** Raw first and last name, as typed at a checkout. Hashed here; never stored. */
  firstName?: string | null;
  lastName?: string | null;
};

export type CapiEvent = {
  event: string;
  eventId?: string | null;
  eventTime?: number;
  /**
   * The absolute address of the page, never a bare path — see
   * `sourceUrlFromPath`. Anything that is not an http(s) URL is dropped by
   * `capiPayload` rather than sent.
   */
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
 * sha256 of a name, normalised the way Meta normalises theirs: lowercased,
 * trimmed, punctuation removed, inner whitespace collapsed to one space.
 * Letters in any script survive — the `\p{L}` class is what keeps "josé" a
 * name rather than "jos" — and a value that is nothing but punctuation is
 * nothing, not a hash of the empty string.
 */
export function hashName(name: string | null | undefined): string | null {
  if (!name) return null;
  const normalized = name
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return null;
  return createHash("sha256").update(normalized).digest("hex");
}

/**
 * A checkout's single "name" field, split the way Meta's match keys are:
 * first token as the first name, last token as the last name. A one-word
 * name is a first name only, and a blank one is neither — Meta scores a
 * missing key as missing, and a hash of "" as a wrong answer.
 */
export function splitName(full: string | null | undefined): { firstName: string | null; lastName: string | null } {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: null, lastName: null };
  if (parts.length === 1) return { firstName: parts[0], lastName: null };
  return { firstName: parts[0], lastName: parts[parts.length - 1] };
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
 * stydra.xyz is.
 *
 * `clickMs` is when the *click* happened, which is what Meta reads that field
 * as — it is matched against their own record of serving the click, and a
 * number that disagrees with it is a worse identifier than one that doesn't.
 * The caller has that time: `clickTimeMs` in lib/attribution.ts reads it out of
 * the first touch this browser stored on the landing, and `signupClick` in
 * lib/purchase.ts reads the same instant off the profile row for a purchase
 * that happens days later. `Date.now()` is the fallback for a record that has
 * no timestamp — an older store, a metadata copy from before the field — and
 * not the value to reach for first, which is what it used to be everywhere.
 */
export function synthesizeFbc(fbclid: string | null | undefined, clickMs: number): string | null {
  if (!fbclid) return null;
  const clean = fbclid.trim();
  if (!clean) return null;
  return `fb.1.${clickMs}.${clean}`;
}

/**
 * A `_fbp` for a browser that never got one.
 *
 * `_fbp` is the highest-weight match key that costs a visitor nothing — no
 * address, no account, just a random number this site and Meta both hold — and
 * it is normally minted by fbevents.js on the first page view. Which means it
 * is missing on exactly the browsers that matter most: a tracker blocker, a
 * strict content setting, or simply a script that had not finished loading
 * when the visitor tapped through. The events route re-issues the cookie it is
 * handed (Safari caps a script-written cookie at seven days and an HTTP one at
 * a year) but it had nothing to re-issue in that case, so those sessions went
 * to Meta with no fbp for the whole life of the visit and every event after
 * it — the Lead, the registration, the purchase — matched on less.
 *
 * The format is Meta's own: `fb.<subdomain index>.<creation ms>.<random>`. The
 * `1` is the index for a cookie set on the eTLD+1, which is what stydra.xyz
 * is, and the random part is ten digits like the pixel's. A value minted here
 * is indistinguishable from one the pixel wrote, which is the point: the
 * browser then sends it on subsequent pixel calls too, so the two halves of a
 * deduplicated event agree.
 *
 * `randomInt` and not `Math.random`: this is an identifier that must not
 * collide across visitors, and the CSPRNG is already imported for the hashes.
 *
 * lib/funnel.ts deliberately does not do this. The browser only ever *reads*
 * `_fbp` — minting one there would race fbevents.js for the same cookie name
 * on the same document, and whichever wrote second would leave the pixel and
 * the relay disagreeing about who this is. Here there is no race: the route
 * mints only when the request's own jar proves the cookie is absent, and it
 * answers with a Set-Cookie the pixel will read on the next page.
 */
export function mintFbp(nowMs: number): string {
  return `fb.1.${nowMs}.${randomInt(1_000_000_000, 10_000_000_000)}`;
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
  const fbc = identity.fbc || synthesizeFbc(identity.fbclid, identity.fbclidSeenAt ?? nowMs);
  if (fbc) out.fbc = fbc;
  const em = hashEmail(identity.email);
  // Meta reads em, external_id, fn and ln as arrays of hashes.
  if (em) out.em = [em];
  // Both ids, and in that order. Meta matches on *any* element of
  // external_id, so sending the account id and the browser id together is
  // what joins an anonymous Lead to the CompleteRegistration and the Purchase
  // that come out of the same browser later. Sending only the account id
  // meant the campaign's own optimisation event carried no external_id at
  // all — see the note on `anonId` above. Duplicates are dropped rather than
  // sent twice, so an identity that somehow holds the same string in both
  // fields is one hash, not two.
  const external = [hashId(identity.userId), hashId(identity.anonId)].filter(
    (hash, at, all): hash is string => hash !== null && all.indexOf(hash) === at,
  );
  if (external.length > 0) out.external_id = external;
  const fn = hashName(identity.firstName);
  if (fn) out.fn = [fn];
  const ln = hashName(identity.lastName);
  if (ln) out.ln = [ln];
  return out;
}

/**
 * The page an event happened on, in the one form Meta reads it in.
 *
 * `event_source_url` is, for `action_source: "website"`, the URL of the page
 * the event fired on, and Meta holds it to an absolute http(s) address. The
 * beacon does not carry one: `redactPath` in lib/funnel.ts strips the
 * browser's location down to a pathname before it leaves the page, because a
 * pack id in the URL is a pack id in a request to facebook.com. So the route
 * arrives here with `/try` or `/pack/*`, and until this existed it passed
 * that through as-is — a value that is not a URL, in a field whose only
 * failure mode is being ignored. Nothing errored; Events Manager simply had no
 * page for anything the server sent.
 *
 * The origin is this site's canonical one, added here on the server. The
 * pathname has already been redacted, so joining the two reveals nothing the
 * beacon did not already say, and a `/pack/*` stays exactly that. A path that
 * does not start with a single slash is not one of ours and gets no URL at
 * all — better a Lead with no page than one that claims to have happened at
 * an address this site never served.
 */
export function sourceUrlFromPath(path: unknown): string | null {
  if (typeof path !== "string") return null;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  return canonicalUrl(path);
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
  // Only an absolute address, because that is the only value the field means
  // anything as. A bare path here is not rejected by Meta, it is ignored —
  // which is the quiet failure `sourceUrlFromPath` exists to close.
  if (event.sourceUrl && /^https?:\/\//.test(event.sourceUrl)) {
    data.event_source_url = event.sourceUrl;
  }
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
