import {
  currentPath,
  newEventId,
  redactPath,
  trackFunnel,
  type FunnelEvent,
  type FunnelPayload,
} from "./funnel";

/**
 * The Meta pixel: whether it loads at all, what it is allowed to see, and the
 * one function anything else in this app may use to fire an event through it.
 *
 * Two rules shape everything below.
 *
 * **It ships nothing until there is a pixel to ship.** With
 * `NEXT_PUBLIC_META_PIXEL_ID` unset — which is this repo's state, and every
 * preview deployment's — `preHydrationPixelScript()` returns the empty string,
 * app/layout.tsx renders no element for it, and the built head is byte-for-byte
 * what it is today. `track` still logs first-party, because the log next door
 * in lib/funnel.ts was built to work with the pixel turned off. That is the
 * same shape `RESEND_API_KEY` uses for the reminder emails and
 * `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED` uses for the Google button.
 *
 * **The pixel must never see a pack id.** Not "must not be sent one" — must
 * never see one, because every `fbq('track', …)` call posts the browser's
 * current URL to facebook.com as `dl` whatever arguments it was given. There
 * is no parameter that suppresses that. So the id cannot be kept out of the
 * request by choosing what to pass; it can only be kept out by not making the
 * request from a page whose URL holds one, which is what `pixelMaySee` decides
 * and what `track` refuses on. `next.config.ts` sets a Referrer-Policy for
 * exactly this class of leak; this is the same rule applied to the one caller
 * that would otherwise carry the id in a body rather than a header.
 *
 * That is also why `autoConfig` is turned off before `init` in the script
 * below. Left on, Meta's own automatic events — button clicks, form
 * submissions, microdata scraped off the page — fire on their schedule rather
 * than ours, from whatever page the student is on, carrying that page's URL.
 * A rule about which of *our* calls fire is worth nothing while a second,
 * larger set of calls is being made by somebody else's code.
 */

/**
 * The pixel id, or "" when this deployment has none.
 *
 * Read as a whole `process.env.NEXT_PUBLIC_…` expression on purpose: that
 * literal form is what Next's compiler substitutes at build time, and a
 * destructured or computed read is left as a runtime lookup that finds nothing
 * in a browser. Read inside a function rather than into a module constant for
 * the same reason the substitution is safe either way — it costs nothing, and
 * it means a test can run both halves of the gate in one process.
 */
export function pixelId(): string {
  return process.env.NEXT_PUBLIC_META_PIXEL_ID ?? "";
}

/** Whether this deployment has a pixel at all. */
export function pixelConfigured(): boolean {
  return pixelId().length > 0;
}

/** Meta's loader. Fetched async by the snippet below; never render-blocking. */
export const FBEVENTS_SRC = "https://connect.facebook.net/en_US/fbevents.js";

/**
 * The pages the pixel reports a PageView from.
 *
 * An allowlist rather than a denylist, and short. These are the five routes an
 * ad click can land on and the ones whose view counts mean something to a
 * campaign; everywhere else in this app is somewhere a student already signed
 * in has navigated to, and a PageView from there is a row in Events Manager
 * that no ad set can act on. Keeping the list to what is useful is also what
 * keeps `/pack/*` and the share routes out of it by construction rather than
 * by remembering to exclude them.
 *
 * The marketing routes are here for the same reason `/` is: they are indexed,
 * they are what a paid or organic click arrives on, and they are the top of a
 * funnel whose other end this file is trying to measure.
 */
export const PIXEL_PAGE_VIEW_PATHS: readonly string[] = [
  "/",
  "/try",
  "/auth",
  "/onboarding",
  "/claim",
  "/free-flashcard-maker",
  "/pdf-to-flashcards",
  "/youtube-to-notes",
  "/vs/turbolearn",
];

/**
 * Whether the pixel may fire from this path at all.
 *
 * Defined against `redactPath` rather than against a second list of prefixes,
 * so the two cannot drift: a path this app would have to redact before writing
 * it into its own table is a path the pixel must not be on when it builds a
 * request, because the request carries the unredacted URL regardless.
 *
 * Note what this is not. It is not the PageView allowlist above — an
 * InitiateCheckout fired from an upgrade wall on /notes or /dashboard is
 * exactly the event an ad account needs, and those pages carry nobody's id.
 * This is only the floor: no pixel call from a URL with an id in it.
 */
export function pixelMaySee(path: string): boolean {
  return redactPath(path) === path;
}

/**
 * Our event names to Meta's, for the browser half.
 *
 * Deliberately not the same table as `CAPI_EVENTS` in lib/capi.ts, and
 * deliberately not imported from it — that module hashes with `node:crypto`
 * and cannot be loaded in a browser at all. The two lists also differ on their
 * merits:
 *
 *   - **view_content** is here and absent there. The pixel reports it
 *     reliably and it is the highest-volume event we have, so a server copy
 *     buys nothing; see the note in lib/capi.ts.
 *   - **purchase** is there and absent here, which is the important one. A
 *     payment is known to have settled by the Lemon Squeezy webhook and by
 *     nothing in a browser. A pixel Purchase fired from a thank-you page would
 *     carry a different event id from the webhook's — two ids are two events —
 *     and would count revenue that a failed or refunded charge never produced.
 *   - **page_view** is in neither. The script below fires Meta's own PageView;
 *     our `page_view` row is a first-party denominator with no Meta name.
 *
 * tests/pixel-boot.test.ts holds the two tables to the one property that
 * actually matters: every event both of them send, they send under the same
 * Meta name — a pair that disagrees on the name is a pair that never
 * deduplicates, and double-counts every conversion an ad set optimises on.
 */
export const PIXEL_EVENTS: Record<string, string> = {
  view_content: "ViewContent",
  lead: "Lead",
  complete_registration: "CompleteRegistration",
  initiate_checkout: "InitiateCheckout",
};

export function pixelEventName(event: string): string | null {
  return Object.prototype.hasOwnProperty.call(PIXEL_EVENTS, event)
    ? PIXEL_EVENTS[event]
    : null;
}

/**
 * The script that loads and configures the pixel, before React exists.
 *
 * Returns "" when there is no pixel id, and app/layout.tsx renders nothing at
 * all in that case — not an empty `<script>`, nothing. The unconfigured head
 * has to be byte-identical to the one this app ships today, because that is
 * the head every deployment has until the owner sets one variable.
 *
 * Written in ES5 by hand, like lib/theme-boot.ts and lib/install-boot.ts next
 * to it: this ships as source in every HTML response and nothing transpiles or
 * minifies it.
 *
 * The order of the three fbq calls is the whole point of the function:
 *
 *   1. `set autoConfig false` — before anything else, because it is a
 *      declaration about how the library behaves once it is initialised, and
 *      after `init` it is a correction, with whatever fired in between already
 *      gone. See the header of this file for what fires in between.
 *   2. `init` — which sends nothing on its own.
 *   3. `track PageView`, and only on the routes in PIXEL_PAGE_VIEW_PATHS.
 *
 * A path outside that list still gets the library, initialised and quiet, so
 * that a client-side navigation onto a funnel page has an `fbq` to call. A
 * quiet pixel makes no request; an absent one would make `track` a no-op for
 * the rest of the visit.
 */
export function preHydrationPixelScript(): string {
  if (!pixelConfigured()) return "";
  return [
    "try{",
    // Meta's own base snippet, kept in the shape their docs publish it: a
    // queueing stub named fbq that collects calls until fbevents.js loads and
    // replays them. `async` is what keeps the network fetch off the critical
    // path of a landing page that has one job.
    "(function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){",
    "n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};",
    "if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];",
    "t=b.createElement(e);t.async=!0;t.src=v;",
    "s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s);",
    `})(window,document,'script',${JSON.stringify(FBEVENTS_SRC)});`,
    `var P=${JSON.stringify(pixelId())};`,
    // Off first. Everything this app knows about which pages Meta may see is
    // enforced at our call sites, and automatic events are calls we do not
    // make from pages we did not choose.
    "fbq('set','autoConfig',false,P);",
    "fbq('init',P);",
    `var A=${JSON.stringify(PIXEL_PAGE_VIEW_PATHS)},p=location.pathname;`,
    // One trailing slash is the same route to Next and a different string to
    // an array search, and "/" itself must not be trimmed to "".
    "if(p.length>1&&p.charAt(p.length-1)==='/')p=p.slice(0,p.length-1);",
    "for(var i=0;i<A.length;i++){if(A[i]===p){fbq('track','PageView');break;}}",
    "}catch(e){}",
  ].join("");
}

/** The queueing stub the script above installs, as much of it as we call. */
type Fbq = (...args: unknown[]) => void;

function fbq(): Fbq | null {
  if (typeof window === "undefined") return null;
  const f = (window as unknown as { fbq?: Fbq }).fbq;
  return typeof f === "function" ? f : null;
}

/**
 * sha256 as lowercase hex, or null where the browser will not do it.
 *
 * `crypto.subtle` is absent on insecure origins, and Meta's own in-app browsers
 * are among the places that turns up. Null is the honest answer there: an
 * unhashed address must never be handed to `fbq`, and a missing match key costs
 * match quality, which is a worse number rather than a worse outcome. The
 * server's copy of the same event hashes with `node:crypto` in lib/capi.ts and
 * is unaffected, which is most of why both halves exist.
 */
export async function sha256Hex(value: string): Promise<string | null> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  try {
    const bytes = new TextEncoder().encode(value);
    const digest = await subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

/**
 * Tell the pixel who this is, hashed, for Advanced Matching.
 *
 * Re-calling `init` with a matching object is Meta's documented way to attach
 * identity after the fact, and it applies to events fired after it resolves —
 * hashing is asynchronous and nothing waits for it. The event that triggered
 * this one therefore usually goes without, which costs nothing: the server's
 * copy of that same event carries `em` and `external_id` already, computed in
 * lib/capi.ts from the same values, and the pair deduplicates on the shared
 * event id into one event holding the union of both sides' match keys.
 *
 * Normalisation is Meta's — trimmed and lowercased — and it has to match what
 * lib/capi.ts does byte for byte, because a hash of a differently-normalised
 * address is not a wrong match, it is silently no match at all.
 */
export async function setPixelIdentity(identity: {
  email?: string | null;
  userId?: string | null;
}): Promise<void> {
  const send = fbq();
  if (!send || !pixelConfigured()) return;
  const matching: Record<string, string> = {};
  const email = identity.email?.trim().toLowerCase();
  if (email && email.includes("@")) {
    const em = await sha256Hex(email);
    if (em) matching.em = em;
  }
  const userId = identity.userId?.trim();
  if (userId) {
    const external = await sha256Hex(userId);
    if (external) matching.external_id = external;
  }
  if (Object.keys(matching).length === 0) return;
  try {
    send("init", pixelId(), matching);
  } catch {
    // A pixel that refuses an init is a pixel we stop talking to, quietly.
  }
}

/**
 * Record one funnel event: first-party always, Meta when it is allowed to hear
 * about it. **This is the only function in this app that calls `fbq`.**
 *
 * The first-party log is unconditional and goes first, because it is the copy
 * we own and the only one that survives an ad blocker, a webview with a
 * partitioned cookie jar, or a deployment with no pixel configured. The pixel
 * call is a best-effort second report of the same thing, carrying the same
 * event id — that shared id is what makes the browser's report and the
 * server's report one event in Events Manager rather than two.
 *
 * Returns that id, so a caller with its own reason to correlate has it.
 */
export function track(
  event: FunnelEvent,
  extra: Omit<FunnelPayload, "event"> = {},
): string {
  const eventId = extra.eventId ?? newEventId();
  // Never in a try: `trackFunnel` swallows its own failures by design, and a
  // guard here would only hide a bug in it.
  trackFunnel(event, { ...extra, eventId });

  const send = fbq();
  const name = pixelEventName(event);
  if (!send || !name || !pixelConfigured()) return eventId;
  const path = currentPath();
  // No path means no window, which means no pixel; an id-bearing one means the
  // request Meta would build carries somebody's pack in its `dl`.
  if (path === undefined || !pixelMaySee(path)) return eventId;

  if (extra.email || extra.userId) {
    void setPixelIdentity({ email: extra.email, userId: extra.userId });
  }

  const params: Record<string, unknown> = {};
  if (typeof extra.value === "number") {
    params.value = extra.value;
    params.currency = extra.currency ?? "USD";
  }
  try {
    send("track", name, params, { eventID: eventId });
  } catch {
    // The log already has this event. Meta's copy is the optional one.
  }
  return eventId;
}
