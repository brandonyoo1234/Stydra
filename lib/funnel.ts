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
import { isLocale, type Locale } from "@/lib/i18n/config";
import { fetchWithDeadline } from "./fetch-deadline";
import { attributionPayload, firstTouch } from "./attribution";
import { isInAppBrowser } from "./webview";
import { idPrefix } from "./route-form";

/**
 * The taxonomy, closed, and identical to the check constraint in
 * `db/funnel-events.sql`. A name that isn't here is a row the database refuses,
 * and TypeScript is what makes that a compile error instead.
 *
 * Five are Meta's own names lowercased; eleven exist only in our table. The
 * distinction is not visible from here on purpose — the caller's job is to say
 * what happened, and the server's is to decide who gets told.
 *
 * `demo_sample` is the canned pack /try reveals to a visitor with no notes on
 * them. It is a denominator for the sample button and never a lead — nobody
 * tried the product on their own material — and lib/capi.ts keeps it out of
 * Meta's list for that reason.
 *
 * `signup_submitted` is the press of the signup button on /auth that succeeded
 * — the account exists, whether or not the email is ever confirmed. It splits
 * "never pressed the button" from "pressed it and never came back", and it is
 * first-party only: Meta's CompleteRegistration waits for the claim. A name added here has to be added to the
 * constraint too, or the route drops the row with a 204 and nothing says so.
 *
 * `share_created` and `share_saved` are the two ends of the share loop: a
 * student minting a link on /pack/[id], and a reader saving a copy from
 * /share/[share_id]. Both are first-party only — a share is not a conversion
 * anyone's ad bought — and together they are the one referral rate the log can
 * answer: how many links it takes to put a pack in a second library.
 *
 * `first_study` and `return_visit` are the two the retention work is measured
 * against, and they are the two this log did not have. `first_pack` says an
 * account holds material; it says nothing about whether anyone ever sat down
 * with it, and 25 of the 37 accounts that built a pack never came back — a
 * sentence assembled by hand out of `packs` and `study_sessions` because no
 * event said it. `first_study` is the first recall session an account ever
 * opens, once per account, and `return_visit` is a signed-in visit that starts
 * on a later day than the one before it, once per day. Together they are the
 * denominator and the numerator of the only question Wave 2 is trying to move.
 *
 * `return_visit` is also the one event in this list whose campaign fields are
 * *not* the first touch. Every other row answers "which advert bought this
 * account"; this one answers "what brought them back today", which is a push
 * notification or a reminder or nothing at all, and reporting it under the
 * advert that created the account six weeks ago would make every return look
 * like Meta's. lib/return-visit.ts spells all seven fields explicitly for
 * that reason — see the note there.
 *
 * `checkout_intent` is the newest and is DARK until db/funnel-events.sql is
 * re-run: the CHECK constraint in production does not know the name yet, so
 * every row is refused and /api/events drops it with a 204. That is the whole
 * cost, and it is deliberate. The alternative was to overload a name the
 * constraint already accepts, and both candidates were worse than silence:
 * `initiate_checkout` and `view_content` are relayed to Meta as conversions
 * that did not happen, and `upgrade_shown` is the denominator the pricing
 * page's own shown→checkout rate is measured against — firing a second one on
 * a click would change the meaning of every query already written against it.
 * An uncounted event is a gap; a miscounted one is a wrong answer. It is kept
 * out of CAPI_EVENTS and PIXEL_EVENTS on purpose: pressing a buy button while
 * signed out is intent, not a checkout, and an ad account told otherwise
 * optimises towards a payment nobody made.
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
  | "demo_sample"
  | "signup_submitted"
  | "claim_lost"
  | "first_pack"
  | "share_created"
  | "share_saved"
  | "first_study"
  | "return_visit"
  | "checkout_intent";

export const FUNNEL_EVENTS: readonly FunnelEvent[] = [
  "page_view",
  "view_content",
  "lead",
  "complete_registration",
  "initiate_checkout",
  "purchase",
  "upgrade_shown",
  "demo_refused",
  "demo_sample",
  "signup_submitted",
  "claim_lost",
  "first_pack",
  "share_created",
  "share_saved",
  "first_study",
  "return_visit",
  "checkout_intent",
];

/**
 * The two conversions only an account can make, which /api/events keeps only
 * with that account's session token and files under the token's user — never
 * a `user_id` the body names. `logEvent` sends them with the token for that
 * reason, and not by beacon, which cannot carry a header.
 */
export const SIGNED_IN_EVENTS: readonly FunnelEvent[] = ["complete_registration", "initiate_checkout"];

/**
 * Names in the taxonomy that no browser may send. `purchase` is written by the
 * Lemon Squeezy webhook alone (lib/purchase.ts), the one thing that knows a
 * payment settled; the route drops it from a beacon.
 */
export const SERVER_ONLY_EVENTS: readonly FunnelEvent[] = ["purchase"];

export const ANON_ID_KEY = "stydra-anon-id";
/** Same value in a cookie, so a server route can read the identity too. */
export const ANON_ID_COOKIE = "stydra_anon";
const ANON_ID_MAX_AGE_S = 400 * 24 * 60 * 60;

/**
 * Consent: the one state that decides whether anything in this file, or the
 * pixel next door, is allowed to happen at all.
 *
 * It lives here rather than in lib/pixel-boot.ts because the rule is wider
 * than the pixel. An EEA visitor who has not answered gets no Meta report and
 * no first-party row either — the log is analytics, the lawful basis the
 * notice claims for analytics is consent, and a rule with an exception carved
 * out for "our own table" is the rule a regulator reads as no rule. It is also
 * the simplest one to hold true, because there is exactly one gate to check
 * rather than two that can drift.
 *
 * Three states, and only three:
 *
 *   - **granted** — the default everywhere outside the EEA/UK, and what a
 *     stored yes means anywhere.
 *   - **denied** — a stored no, or Global Privacy Control with no stored yes.
 *     GPC loses to an explicit grant on purpose: a person who pressed Accept
 *     on this site said something more specific than a browser default.
 *   - **pending** — an EEA/UK visitor who has not answered. Treated exactly
 *     like denied by every caller; it exists so the strip knows to ask.
 *
 * Region comes from the proxy at the repo root, which writes `stydra_region`
 * from the edge's country header. It is a cookie rather than a header read at
 * render time because the head script has to reach the answer before any
 * bundle runs, and because a page whose HTML varies by country is a page that
 * cannot be static — see the note in proxy.ts.
 */
export type ConsentState = "granted" | "denied" | "pending";

/**
 * The stored choice. Not HttpOnly: the pre-hydration script reads it with
 * `document.cookie` before React exists, which is the whole reason it is a
 * cookie and not only a storage key.
 */
export const CONSENT_COOKIE = "stydra_consent";
/** The same answer mirrored where a webview that refuses cookies keeps it. */
export const CONSENT_KEY = "stydra-consent";
const CONSENT_MAX_AGE_S = 365 * 24 * 60 * 60;

/** Written by proxy.ts, read here and by the head script. */
export const REGION_COOKIE = "stydra_region";
/** The one value that means "ask first". Anything else reads as it doesn't. */
export const REGION_CONSENT_REQUIRED = "eu";

/**
 * Where consent has to be asked before anything is measured: the 27 EU member
 * states, the three EEA countries that are not in the EU (IS, LI, NO), and the
 * UK, whose PECR survived Brexit unchanged in this respect.
 *
 * A list rather than a dependency, because it is 31 entries that change on a
 * treaty and the two places that read it — proxy.ts, on every page request,
 * and app/api/events/route.ts, on every beacon — are both hot. ISO 3166-1
 * alpha-2, which is what `x-vercel-ip-country` carries.
 *
 * It lives in this file rather than in proxy.ts so there is one list: the
 * proxy writes the cookie from it and the route re-derives the same answer
 * from the header on the request in front of it, without trusting the cookie.
 */
export const CONSENT_REQUIRED_COUNTRIES: readonly string[] = [
  // EU
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI",
  "FR", "GR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT",
  "NL", "PL", "PT", "RO", "SE", "SI", "SK",
  // EEA, not EU
  "IS", "LI", "NO",
  // UK
  "GB",
];

const CONSENT_REQUIRED = new Set(CONSENT_REQUIRED_COUNTRIES);

/** Whether a country code, as the edge spells it, needs asking first. */
export function consentRequiredIn(country: string | null | undefined): boolean {
  return typeof country === "string" && CONSENT_REQUIRED.has(country.trim().toUpperCase());
}

/**
 * The rule itself, as a pure function, so the browser, the head script's ES5
 * transcription of it and app/api/events/route.ts can all be checked against
 * one implementation instead of three readings of a paragraph.
 */
export function consentFrom(input: {
  stored?: string | null;
  region?: string | null;
  gpc?: boolean;
}): ConsentState {
  if (input.stored === "granted") return "granted";
  if (input.stored === "denied") return "denied";
  if (input.gpc) return "denied";
  return input.region === REGION_CONSENT_REQUIRED ? "pending" : "granted";
}

/** The stored choice, cookie first and storage second. Null when unanswered. */
function storedConsent(): string | null {
  const cookie = readCookie(CONSENT_COOKIE);
  if (cookie === "granted" || cookie === "denied") return cookie;
  try {
    const kept = window.localStorage.getItem(CONSENT_KEY);
    return kept === "granted" || kept === "denied" ? kept : null;
  } catch {
    // Storage refused, which is the normal state in a partitioned webview.
    return null;
  }
}

/**
 * This browser's consent state. "granted" on the server, because nothing on
 * the server fires a pixel or posts a beacon and a render must not vary by it.
 */
export function readConsent(): ConsentState {
  if (typeof window === "undefined") return "granted";
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  return consentFrom({
    stored: storedConsent(),
    region: readCookie(REGION_COOKIE),
    // The property is not in the DOM lib and is absent in most browsers.
    // Only a literal `true` counts; "1" and "yes" are not the spec's answer.
    gpc: (nav as unknown as { globalPrivacyControl?: unknown })?.globalPrivacyControl === true,
  });
}

/**
 * Record the answer, in both places, and answer with the new state.
 *
 * Both copies are written because they fail in different directions: the
 * cookie is what survives a reload early enough for the head script to read,
 * and the storage copy is what survives a browser that drops the cookie —
 * Safari caps script-written cookies at seven days, which is the same cap the
 * events route re-issues Meta's two around.
 */
export function setConsent(choice: "granted" | "denied"): ConsentState {
  if (typeof window === "undefined") return "granted";
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${CONSENT_COOKIE}=${choice}; Path=/; Max-Age=${CONSENT_MAX_AGE_S}; SameSite=Lax${secure}`;
  } catch {
    // The storage copy below is the fallback, not a nicety.
  }
  try {
    window.localStorage.setItem(CONSENT_KEY, choice);
  } catch {
    // And the cookie above is this one's.
  }
  announceConsent();
  return choice;
}

/**
 * The name of the answer, said out loud.
 *
 * Nothing in this app polls a cookie, so before this event the only component
 * that knew an EEA visitor had just said yes was the strip they said it in.
 * Everything else had already decided: `useFunnelOnce` latches a ref the first
 * time a screen means an event, and until the answer arrives the send behind
 * that latch does nothing — so an accept that came one frame after the demo
 * finished lost `view_content`, and an accept that came after the last card
 * lost `lead`, which is the event the campaign optimises on. Those are the
 * visitors who said yes.
 *
 * A plain `Event` rather than a `CustomEvent` carrying the choice: the choice
 * is already in the cookie, `readConsent()` is the one function allowed to
 * interpret it, and a listener that reads the detail instead is a second
 * interpretation waiting to disagree with the first.
 */
export const CONSENT_EVENT = "stydra:consent";

/** Tell this document that `readConsent()` will now answer something new. */
function announceConsent(): void {
  try {
    window.dispatchEvent(new Event(CONSENT_EVENT));
  } catch {
    // A browser without the Event constructor is a browser that cannot run
    // the rest of this file either; nothing here is worth throwing over.
  }
}

/**
 * Run `listener` whenever the answer changes, and answer with the unsubscribe.
 *
 * Same-document only, by design. `setConsent` is the only writer and it runs
 * in the tab the question was asked in, so there is no cross-tab case to
 * cover — and a `storage` listener would fire on the localStorage copy in
 * every *other* tab, which is the one place the answer changing does not
 * un-block an event that was already skipped.
 */
export function onConsentChange(listener: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CONSENT_EVENT, listener);
  return () => window.removeEventListener(CONSENT_EVENT, listener);
}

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
  /** The click's own time, ms. Meta reads `_fbc`'s middle field as when the ad
   *  was clicked; a server only knows when the beacon reached it. */
  fbclidSeenAt?: number;
  webview?: boolean;
  /**
   * What this row is *about*, beyond its event name.
   *
   * Named for refusals, and it still carries those — `demo_ip_used`,
   * `demo_day_global`, `demo_unavailable` on `demo_refused`. It is now also
   * how a price impression says which surface showed the price: ten screens
   * fire `upgrade_shown` under one name and `path` separates only some of
   * them, so "which surface produces checkouts" was unanswerable from the
   * table. `initiate_checkout` carries the same label from
   * components/CheckoutLink, which makes shown→checkout readable per surface
   * with a two-column group-by.
   *
   * And on a `page_view` from /invite/*, what the reader arrived at:
   * `invite_live`, `invite_dead` (expired, or never resolved) or
   * `invite_unreached` (the load failed on our side).
   *
   * And on a `page_view` from /share/*, the share loop's two counts, once per
   * pack per tab: who arrived — `share_anon`, `share_reader` (signed in, not
   * the owner) or `share_gone` (the route said the pack is no longer shared)
   * — and whether they kept it — `share_saved`, or `share_saved_after_signup`
   * when the page finished the save for a reader who went through /auth to
   * get it. The saved rows carry `user_id`; the arrivals never do. The
   * `share_saved` *event* says the same as the second pair and is refused by
   * the live table's check constraint, which is why these exist. See
   * app/share/[share_id]/share-arrival.ts.
   *
   * And on a `page_view` from a signed-in screen, which screen it was —
   * `app_onboarding_step2`, `app_upload` or `app_dashboard` — on a row that
   * also carries `user_id`, so a count of strangers landing has to leave
   * these out, by `path` or with `user_id is null`.
   *
   * And on a `page_view` whose label starts `ev_`, **a different event
   * altogether**. The live table's check constraint was created before seven
   * names in FUNNEL_EVENTS — demo_sample, signup_submitted, share_created,
   * share_saved, first_study, return_visit, checkout_intent — and refuses
   * them until db/funnel-events.sql is re-run. Rather than lose the row,
   * /api/events keeps it as a `page_view` labelled `ev_<name>`, or
   * `ev_<name>:<label>` when the event had a label of its own
   * (`ev_checkout_intent:pricing_page`). So while the check is narrow:
   *
   *  - a page-view count adds
   *    `and (refusal_code is null or refusal_code not like 'ev\_%')`;
   *  - each of the seven is
   *    `event = '<name>' or refusal_code like 'ev\_<name>%'`, which reads the
   *    rows from before and after the table is widened as one series.
   *
   * The honest alternative was a `surface` column, which is a migration and
   * therefore an owner action; this column is unconstrained `text` on every
   * row and already accepted by the ingest route on any event, so the label
   * ships today. The cost is that "non-null refusal_code implies
   * demo_refused" is no longer true — group by `event` as well as this
   * column. db/funnel-events.sql says the same thing beside the column.
   */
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
 * Whether a user agent is an app's in-app browser.
 *
 * The rule itself is `isInAppBrowser` in lib/webview.ts, and this is a name
 * for it in the funnel's own vocabulary — "Meta" from when Instagram and
 * Facebook were the only apps sending this traffic; the rule has since learned
 * Threads and TikTok, and the `webview` column counts those the same way,
 * because what it measures is the browser, not the advert. There was a second
 * token list here
 * once. Two lists that can disagree about the same question is the whole of
 * the bug: /auth hides the Google button on one of them, the banner on /try
 * shows on one of them, and the `webview` column that says how many people
 * this funnel loses in there is written from the other.
 */
export function isMetaWebview(userAgent: string | undefined | null): boolean {
  return isInAppBrowser(userAgent);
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
  put("fbclid_seen_at", payload.fbclidSeenAt);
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
  // Before the body is built, and before any transport is touched. An
  // unanswered EEA visitor, a stored opt-out and a GPC browser all land here
  // and all get the same nothing — see the consent note above. `false` is the
  // honest return: no transport took it, which is what every caller already
  // handles, because an ad blocker produces the same answer.
  if (readConsent() !== "granted") return false;
  try {
    const body = JSON.stringify(eventBody(payload));
    if (SIGNED_IN_EVENTS.includes(payload.event)) {
      void sendSignedIn(body);
      return true;
    }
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
 * A signed-in event, sent with the session's token or not at all.
 *
 * `fetch` with `keepalive` rather than the beacon, because the route keeps
 * these only from a verified account and a beacon cannot carry the header.
 * The session is read here, at the transport, so no call site can forget it —
 * and imported lazily because this file is also loaded by the events route,
 * which has no browser client to build. The read is local storage and resolves
 * well before a checkout page that is navigating this one away has loaded.
 * No session means no row: the route would drop it anyway.
 */
async function sendSignedIn(body: string): Promise<void> {
  try {
    const { getAuthHeaders } = await import("@/lib/supabase");
    const auth = await getAuthHeaders();
    if (!auth.Authorization) return;
    await fetchWithDeadline(
      "/api/events",
      { method: "POST", headers: { "Content-Type": "application/json", ...auth }, body, keepalive: true },
      { ms: BEACON_DEADLINE_MS },
    );
  } catch {
    // A row we don't get, as in `logEvent`.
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
  // Consent is checked here and not only in `logEvent`, because the payload
  // below is not free to build: `anonId()` mints and stores a browser
  // identifier, and `firstTouch()` stores the advert's parameters. Both are
  // exactly the writes an unconsented visitor must not get, and a gate one
  // frame later would refuse to *send* what it had already written down. The
  // id is still returned, because the caller's contract is a string and every
  // caller uses it to correlate rather than to decide anything.
  if (readConsent() !== "granted") return eventId;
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
    // The reader's language, on every event rather than on the ones whose call
    // site remembered. A call site's own answer wins: /try's sample passes the
    // language it actually built the deck in.
    locale: extra.locale ?? pageLocale(),
    webview: extra.webview ?? inMetaWebview(),
    fbp: extra.fbp ?? readCookie("_fbp") ?? undefined,
    fbc: extra.fbc ?? readCookie("_fbc") ?? undefined,
  });
  return eventId;
}

/**
 * The reader's language as the document states it, or undefined.
 *
 * `locale` used to reach a row only where a call site passed it, and the
 * events that matter most to a price never did: every `upgrade_shown`,
 * `initiate_checkout`, `checkout_intent`, `first_pack`, `first_study`,
 * `return_visit`, `claim_lost` and `share_created` row had a null language.
 * An account's row can be joined to `profiles.language`; a stranger's cannot,
 * so the paywall rate per language had no denominator for exactly the visitors
 * an advert buys.
 *
 * Read from `<html>` rather than from the provider because this is not a
 * hook and half its callers are not components. The document has had the
 * answer since before first paint — lib/i18n/pre-hydration.ts writes both
 * attributes in the head — and app/language-provider.tsx rewrites them
 * whenever the language is switched in the client or a navigation lands
 * (tests/funnel-locale-default.test.ts holds that).
 *
 * `data-lang` first, then `lang`, because they are two different facts:
 * `data-lang` is the reader's language and `lang` is the language of the words
 * on this page, and on the fixed-language routes they differ — `/privacy` is
 * `lang="en"` for a Korean reader, `/es` is `lang="es"` for everyone. The
 * column is the reader's: that is what every call site passing `locale` hands
 * over, and what `profiles.language` holds. `lang` is the fallback for a
 * document whose `data-lang` is missing or says nothing we ship.
 *
 * Only one of LOCALES is ever returned. Anything else — an empty attribute, a
 * browser extension's `en-US`, a document with no root element — is no answer,
 * and the column stays null rather than holding a value no query groups by.
 */
export function pageLocale(): Locale | undefined {
  if (typeof document === "undefined") return undefined;
  try {
    const root = document.documentElement;
    const reader = root.getAttribute("data-lang");
    if (isLocale(reader)) return reader;
    const words = root.getAttribute("lang");
    return isLocale(words) ? words : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The path, without the query.
 *
 * The query is dropped rather than trimmed, and this is the one place in this
 * file that is a privacy rule rather than a preference: /pack/<id> and the
 * share routes carry ids that `next.config.ts` keeps out of every Referer —
 * `strict-origin` on those four prefixes — and a logger that recorded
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

/**
 * The four route prefixes whose next segment is somebody's id.
 *
 * Exported for one reader: `pixelMaySeeQuery` in lib/pixel-boot.ts, which
 * holds the rest of a URL — query and fragment — to this same list, so the
 * pixel's rule and this redaction cannot drift apart.
 */
export const ID_BEARING: readonly string[] = ["/pack/", "/quiz/", "/share/", "/invite/"];

/**
 * A pathname with any id segment replaced by `*`.
 *
 * `/pack/9d1e…` becomes `/pack/*`. The distinction worth logging is which
 * kind of page was viewed, and that survives; the id does not. Three readers:
 * `currentPath` above, so a funnel row and the Conversions API copy of it
 * (lib/capi.ts builds `event_source_url` from the stored path) never hold one;
 * /api/events, which runs it again on whatever path a client sent; and
 * `pixelMaySee` in lib/pixel-boot.ts, which is "this path would need
 * redacting" and refuses the browser pixel on it.
 *
 * What this does not cover is the rest of the address. It is handed a path, and
 * the pixel does not send a path: `fbq` posts the whole of `location.href` as
 * `dl` and `document.referrer` as `rl`, so an id in a `?redirect=`, a `?pack=`
 * or the page before is kept from facebook.com by other rules, all in
 * lib/pixel-boot.ts — `pixelMaySeeQuery` in `track`, the same rule transcribed
 * into the head script's PageView, and the head script's queue, which asks
 * both again at the moment Meta's library replays what was queued before it
 * loaded, because by then the address may have moved.
 *
 * Matched in lower case, and the prefix written back lowercase. The routes are
 * case-sensitive, so `/PACK/<id>` is a 404 rather than a pack, and no screen
 * that logs an event is ever at such an address — but the id in it is the id
 * whatever the prefix's case, and /api/events takes whatever path it is sent.
 *
 * Matched on every route the path passes through, not only its spelling:
 * `idPrefix` reads it as written, as the router splits it and decoded, with
 * dot segments resolved as they come, so `/%2Fpack%2F123`, `/pack%2F123`,
 * `//pack/123`, `/x/../pack/123` and `/pack/123%2F..%2F..%2Ftry` — which the
 * router serves as the pack — lose their id like `/pack/123` does. Anything
 * that matches nothing comes back exactly as it was sent. See
 * lib/route-form.ts.
 *
 * Pure and exported so the property — no id-bearing prefix survives with its
 * id — can be asserted directly rather than inferred from a stubbed page.
 */
export function redactPath(path: string): string {
  const prefix = idPrefix(path, ID_BEARING);
  return prefix === null ? path : `${prefix}*`;
}
