/**
 * The first-party funnel log, browser side.
 *
 * One pipe, deliberately: every event this app wants to know about goes
 * through `logEvent` to `/api/events`, and the server decides on its own
 * whether any of it is also worth telling Meta. Nothing here talks to
 * facebook.com and nothing here needs the pixel to exist — the log is the copy
 * we own, and it has to keep working when the pixel is turned off, blocked by
 * an extension, or not configured at all. That is most of the point of it.
 *
 * **This module fails soft, and that is the opposite of `lib/anon-quota.ts`.**
 * The demo cap next door fails CLOSED, because a public endpoint that spends
 * money without metering is a billing incident. Nothing here spends anything.
 * A logging call that throws, blocks, or takes a second is not worth one
 * degraded interaction for a student, so every path in this file swallows its
 * own failure and returns. The failure mode that matters is a missing row in a
 * readout; the failure mode being avoided is a demo that didn't run because an
 * analytics beacon fell over. Whenever the two are in tension, the row loses.
 *
 * All of it is a no-op on the server: `sendBeacon` and `localStorage` are the
 * transport and the identity, and neither exists there.
 */
import type { Locale } from "@/lib/i18n/config";
import { fetchWithDeadline } from "./fetch-deadline";
import { attributionPayload, firstTouch } from "./attribution";

/**
 * The taxonomy, closed, and identical to the check constraint in
 * `db/funnel-events.sql`. A name that isn't here is a row the database refuses,
 * and TypeScript is what makes that a compile error instead.
 *
 * Five are Meta's own names lowercased; five exist only in our table. The
 * distinction is not visible from here on purpose — the caller's job is to say
 * what happened, and the server's is to decide who gets told.
 */
export type FunnelEvent =
  | "page_view"
  | "view_content"
  | "lead"
  | "complete_registration"
  | "initiate_checkout"
  | "purchase"
  | "upgrade_shown"
  | "demo_refused"
  | "claim_lost"
  | "first_pack";

export const FUNNEL_EVENTS: readonly FunnelEvent[] = [
  "page_view",
  "view_content",
  "lead",
  "complete_registration",
  "initiate_checkout",
  "purchase",
  "upgrade_shown",
  "demo_refused",
  "claim_lost",
  "first_pack",
];

export const ANON_ID_KEY = "stydra-anon-id";
/** Same value in a cookie, so a server route can read the identity too. */
export const ANON_ID_COOKIE = "stydra_anon";
const ANON_ID_MAX_AGE_S = 400 * 24 * 60 * 60;

export type FunnelPayload = {
  event: FunnelEvent;
  /** Shared with the pixel's `eventID` so Meta folds the two into one. */
  eventId?: string;
  anonId?: string;
  userId?: string;
  path?: string;
  locale?: Locale | string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  webview?: boolean;
  refusalCode?: string;
  /** Read at send time and forwarded for CAPI match quality; never stored. */
  fbp?: string;
  fbc?: string;
  /** Hashed server-side before it goes anywhere; never stored in our table. */
  email?: string;
  value?: number;
  currency?: string;
};

/**
 * A v4 uuid, from the platform where there is one.
 *
 * `crypto.randomUUID` needs a secure context, and the browsers this app's
 * students actually use include in-app webviews on origins that are sometimes
 * not one. The fallback is not trying to be cryptography — the id's whole job
 * is to be the same string in two reports of one event, so "unlikely to
 * collide" is the entire requirement, and a `Math.random` uuid meets it at
 * this volume. Returning nothing instead would cost the deduplication that is
 * the reason the id exists.
 */
export function newEventId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") {
    try {
      return c.randomUUID();
    } catch {
      // Fall through: some webviews expose the method and refuse the call.
    }
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * The tokens that mean "this page is inside Facebook's or Instagram's own
 * browser", and nothing else.
 *
 * Conservative by construction: these four strings appear in the user agent
 * Meta's webviews send and in essentially nothing else. `FBAN`/`FBAV` are the
 * Facebook app's own build tokens, `FB_IAB` is the in-app-browser marker, and
 * `Instagram` is sent verbatim. Notably absent is anything matching on
 * "WebView" or "wv" in general — Samsung Internet, Chrome Custom Tabs and
 * every Android app that embeds a browser would match those, and a false
 * positive here is worse than a false negative in both places this is used: it
 * would hide a working Google button and show a banner telling somebody
 * already in their browser to open their browser.
 */
const WEBVIEW_TOKENS = ["FBAN", "FBAV", "FB_IAB", "Instagram"];

export function isMetaWebview(userAgent: string | undefined | null): boolean {
  if (!userAgent) return false;
  return WEBVIEW_TOKENS.some((token) => userAgent.includes(token));
}

/** Whether this browser is one of Meta's in-app ones. False on the server. */
export function inMetaWebview(): boolean {
  if (typeof navigator === "undefined") return false;
  return isMetaWebview(navigator.userAgent);
}

/**
 * The id for this browser, minted once and kept.
 *
 * Written to localStorage *and* a cookie, because the two answer different
 * questions: the storage copy is what this module reads on every event, and
 * the cookie is what a server route can see without the client telling it.
 * They hold the same value, and the storage copy wins when they disagree —
 * a cookie is the one a proxy or a privacy setting is more likely to rewrite.
 *
 * This is NOT the demo-cap identity. That one is an HttpOnly cookie the page's
 * JavaScript cannot read, minted by /api/try, and the split is deliberate: an
 * identity that decides who gets a paid model call must not be one the browser
 * can hand itself a fresh copy of. The two are joined in the log instead — the
 * refusal rows carry a hash of the cap cookie, these rows carry this id, and a
 * query that needs both goes through the shared event row.
 *
 * Returns null rather than throwing when storage is refused outright, which is
 * the normal state inside a partitioned webview. An event with no anon_id is
 * still a countable event; a crash here would cost the interaction.
 */
export function anonId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const existing = window.localStorage.getItem(ANON_ID_KEY);
    if (existing) {
      writeAnonCookie(existing);
      return existing;
    }
    const minted = newEventId();
    window.localStorage.setItem(ANON_ID_KEY, minted);
    writeAnonCookie(minted);
    return minted;
  } catch {
    // Storage refused. Fall back to whatever the cookie says, so a webview
    // that blocks localStorage but keeps cookies still has one identity for
    // the visit rather than a fresh one per event.
    return readCookie(ANON_ID_COOKIE);
  }
}

function writeAnonCookie(value: string): void {
  try {
    if (readCookie(ANON_ID_COOKIE) === value) return;
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ANON_ID_COOKIE}=${encodeURIComponent(value)}; Path=/; Max-Age=${ANON_ID_MAX_AGE_S}; SameSite=Lax${secure}`;
  } catch {
    // A document that refuses cookies still has the storage copy.
  }
}

/** Read one cookie by name. Exported for the `_fbp`/`_fbc` reads at click time. */
export function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  try {
    for (const part of document.cookie.split(";")) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      if (part.slice(0, eq).trim() !== name) continue;
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  } catch {
    // Nothing to read is the same answer as no cookie.
  }
  return null;
}

/**
 * The body actually sent, with everything empty removed.
 *
 * Split out from `logEvent` so the shape can be asserted directly — the whole
 * contract between this file and the route is which keys land in the JSON, and
 * the transport underneath (`sendBeacon`, then `fetch`) is not a seam a test
 * can reach through in node.
 *
 * Undefined and empty-string fields are dropped rather than sent as null so
 * that a column stays null in the table instead of holding "". The two read
 * the same in a `group by` and differently in a `where … is null`, and the
 * queries in the runbook are written against null.
 */
export function eventBody(payload: FunnelPayload): Record<string, unknown> {
  const out: Record<string, unknown> = { event: payload.event };
  const put = (key: string, value: unknown) => {
    if (value === undefined || value === null || value === "") return;
    out[key] = value;
  };
  put("event_id", payload.eventId);
  put("anon_id", payload.anonId);
  put("user_id", payload.userId);
  put("path", payload.path);
  put("locale", payload.locale);
  put("utm_source", payload.utmSource);
  put("utm_medium", payload.utmMedium);
  put("utm_campaign", payload.utmCampaign);
  put("utm_content", payload.utmContent);
  put("utm_term", payload.utmTerm);
  put("fbclid", payload.fbclid);
  put("refusal_code", payload.refusalCode);
  put("fbp", payload.fbp);
  put("fbc", payload.fbc);
  put("email", payload.email);
  put("value", payload.value);
  put("currency", payload.currency);
  // Sent even when false: "we looked and it was a normal browser" and "nobody
  // looked" are different answers, and only one of them belongs in a rate
  // split by webview.
  if (typeof payload.webview === "boolean") out.webview = payload.webview;
  return out;
}

/**
 * Send one event. Never throws, never awaits anything the caller can see.
 *
 * `sendBeacon` first because it is the only transport that survives the page
 * going away, which is exactly when the interesting events fire — a click that
 * navigates to a checkout, a form that submits. `fetch` with `keepalive` is
 * the fallback for browsers that refuse the beacon (Safari has refused it for
 * blob types, and some webviews stub it to return false).
 *
 * Returns whether the event was handed to a transport, which is a claim about
 * this browser and not about the row: the route may still drop it, and that
 * is by design.
 */
/** The deadline on the fallback transport. See the note at its call site. */
const BEACON_DEADLINE_MS = 10_000;

export function logEvent(payload: FunnelPayload): boolean {
  if (typeof window === "undefined") return false;
  try {
    const body = JSON.stringify(eventBody(payload));
    const beacon = navigator.sendBeacon?.bind(navigator);
    if (beacon) {
      // The type matters: with no type the browser sends text/plain, which
      // some CDNs and the route's own JSON parse both tolerate, but being
      // explicit is what keeps it out of the "simple request" grey area.
      const blob = new Blob([body], { type: "application/json" });
      if (beacon("/api/events", blob)) return true;
    }
    void fetchWithDeadline(
      "/api/events",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      },
      // Short, because this is the fallback for a page that is going away: the
      // browser will kill an in-flight keepalive request on its own schedule
      // anyway, and a deadline longer than that only means an AbortController
      // still holding the closure. The app's thirty-second default is sized
      // for requests somebody is watching, and nobody is watching this one.
      { ms: BEACON_DEADLINE_MS },
    ).catch(() => {});
    return true;
  } catch {
    // Every failure here is a row we don't get. None of them is a reason for
    // the student to see anything.
    return false;
  }
}

/**
 * The call every instrumentation site actually makes: fill in the parts of the
 * payload the browser already knows, mint an id, and send.
 *
 * Returns the event id so the caller can hand the same string to the pixel.
 * That shared id is the entire deduplication contract with Meta — a pixel
 * report and a server report carrying one id are one event, and carrying two
 * ids are two, which double-counts every conversion an ad set is optimising on.
 */
export function trackFunnel(
  event: FunnelEvent,
  extra: Omit<FunnelPayload, "event"> = {},
): string {
  const eventId = extra.eventId ?? newEventId();
  // `extra` is spread first and the defaults filled in after, rather than the
  // other way round: a caller that passes `webview: undefined` explicitly must
  // get the sniffed answer, not undefined, and a spread placed last would hand
  // back the undefined it was given.
  // The first touch, captured here because this is the first line every entry
  // page reaches: the page view fires on load, while the advert's parameters
  // are still in the URL. Every event after it carries the same campaign, so a
  // conversion in the log can be counted against the advert that bought it
  // without a join to anything.
  const attribution = attributionPayload(firstTouch());

  logEvent({
    ...attribution,
    ...extra,
    event,
    eventId,
    anonId: extra.anonId ?? anonId() ?? undefined,
    path: extra.path ?? currentPath(),
    webview: extra.webview ?? inMetaWebview(),
    fbp: extra.fbp ?? readCookie("_fbp") ?? undefined,
    fbc: extra.fbc ?? readCookie("_fbc") ?? undefined,
  });
  return eventId;
}

/**
 * The path, without the query.
 *
 * The query is dropped rather than trimmed, and this is the one place in this
 * file that is a privacy rule rather than a preference: /pack/<id> and the
 * share routes carry ids that `next.config.ts` sets a Referrer-Policy
 * specifically to keep away from third parties, and a logger that recorded
 * full URLs would be the leak that policy exists to prevent — first into our
 * own table, and then, for the events that relay, into Meta's.
 *
 * The pathname itself is kept because it is the only way to tell a landing
 * view from a demo view, and because it is the site's own route names rather
 * than anybody's content — which is true only after `redactPath` has run.
 */
export function currentPath(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return redactPath(window.location.pathname);
  } catch {
    return undefined;
  }
}

/** The four route prefixes whose next segment is somebody's id. */
const ID_BEARING = ["/pack/", "/quiz/", "/share/", "/invite/"];

/**
 * A pathname with any id segment replaced by `*`.
 *
 * `/pack/9d1e…` becomes `/pack/*`. The distinction worth logging is which
 * kind of page was viewed, and that survives; the id is the part
 * `next.config.ts` sets a Referrer-Policy to keep out of third-party hands,
 * and the pixel and the Conversions API are exactly those hands. Redacting
 * here rather than at each sender means a caller cannot forget: there is no
 * path in this app by which an id reaches a request to facebook.com.
 *
 * Pure and exported so the property — no id-bearing prefix survives with its
 * id — can be asserted directly rather than inferred from a stubbed page.
 */
export function redactPath(path: string): string {
  for (const prefix of ID_BEARING) {
    if (path.startsWith(prefix)) return `${prefix}*`;
  }
  return path;
}
