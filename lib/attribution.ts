import { SITE_ORIGIN } from "./public-pages";
import { routeForm } from "./route-form";

/**
 * First-touch attribution: which advert brought this account, kept for as long
 * as it takes them to become one.
 *
 * The funnel log answers "where do people stop". This file answers the other
 * question, the one that decides whether a campaign lives or dies: which
 * campaign produced revenue. `funnel_events` cannot answer it on its own,
 * because the row that matters — the purchase — arrives from a webhook weeks
 * later with no browser attached. So the campaign is written onto the profile
 * at sign-up and stays there, and `select plan, signup_utm_campaign from
 * profiles` is the whole report.
 *
 * **First touch, never overwritten.** The advert is the visit that introduced
 * this person to the product; the direct visit three days later is not a second
 * introduction, and letting it replace the first is how paid traffic reports
 * itself as organic. So a stored capture is never rewritten — not by a later
 * campaign, not by a direct visit, not by anything.
 *
 * **Nothing is captured from an untagged visit.** A visit carrying no campaign
 * parameters stores nothing at all, and the reason is the rule above: a first
 * touch recorded for an organic reader would be the record that refuses the
 * advert click a week later. An untagged landing page is not attribution worth
 * keeping at the price of the attribution it would block.
 *
 * **Two stores, because email confirmation switches browsers.** localStorage
 * holds it for the same-browser paths (Google OAuth, an instant-confirm
 * signup). Supabase user metadata carries it across the one hop this funnel
 * has that localStorage cannot survive: a confirmation email opened on a
 * different device. `mergeAttribution` prefers the local copy and falls back to
 * the metadata one, so both paths land the same row.
 *
 * Nothing here can throw at a caller. Storage is refused outright inside a
 * partitioned webview — which is where a large share of this app's paid traffic
 * arrives — and an attribution that cannot be read is a missing column in a
 * report, not a reason for a sign-up to fail.
 */

/**
 * Where the first touch is kept in the browser.
 *
 * The browser's, not a student's: it exists before there is an account and its
 * whole job is to survive until there is one. It is classified as such in
 * tests/user-scope.test.ts, alongside the funnel's visitor id.
 */
export const ATTRIBUTION_KEY = "stydra-attribution";

/**
 * Per-value ceiling.
 *
 * A campaign name is short. An fbclid is around a hundred characters and can
 * grow, so this leaves room for it; anything past this is not an identifier
 * anybody set on purpose, and the columns it lands in are `text` on a table
 * every signed-in read of this app touches.
 */
export const MAX_VALUE_CHARS = 300;

/** The URL parameters worth keeping, and the column each becomes. */
export const CAMPAIGN_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "fbclid",
] as const;

export type CampaignParam = (typeof CAMPAIGN_PARAMS)[number];

/**
 * The `utm_source` this app puts on its own launch URLs — not an acquisition
 * source, and the one value first touch refuses to keep.
 *
 * `public/manifest.json` tags `start_url` and both shortcuts with it so that an
 * installed launch is distinguishable from a browser visit in the funnel. That
 * is worth having, but it collides with first touch on exactly one platform: an
 * iOS home-screen install gets its own storage container, so the first page
 * view inside it finds nothing stored and would write "pwa" as that container's
 * permanent first touch — burying the advert that brought the app's most
 * engaged users under the app itself. Not knowing beats knowing wrong.
 */
export const APP_LAUNCH_SOURCE = "pwa";

export type Attribution = Partial<Record<CampaignParam, string>> & {
  /** The page the campaign landed on, with any id segment already redacted. */
  landing_path?: string;
  /** When the touch happened, ISO. Answers "how long is this funnel". */
  first_seen?: string;
};

/** The prefix every attribution field wears once it leaves this browser. */
const FIELD_PREFIX = "signup_";

/** One trimmed, bounded value, or undefined if there is nothing there. */
function value(raw: string | null | undefined): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, MAX_VALUE_CHARS);
}

/**
 * The attribution a URL carries, or null when it carries none.
 *
 * Pure, and given its inputs rather than reading them, because the interesting
 * cases are all inputs: a `?lang=si` advert whose fbclid has to survive the
 * locale stripper, a path holding a pack id, a parameter repeated twice.
 */
export function parseAttribution(
  search: string,
  landingPath: string,
  nowIso: string,
): Attribution | null {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return null;
  }

  const found: Attribution = {};
  for (const key of CAMPAIGN_PARAMS) {
    // `get` takes the first of a repeated parameter, which is the one a link
    // was built with; a second copy appended by a redirect is noise.
    const v = value(params.get(key));
    if (v !== undefined) found[key] = v;
  }
  // Nothing tagged, nothing recorded. See the docblock: a capture here is one
  // that would refuse the advert click that comes later.
  if (Object.keys(found).length === 0) return null;

  const path = value(landingPath);
  if (path !== undefined) found.landing_path = path;
  const at = value(nowIso);
  if (at !== undefined) found.first_seen = at;
  return found;
}

/**
 * The campaign parameters this URL is carrying, ready to hang off another one.
 *
 * WHY A LINK HAS TO CARRY THEM AT ALL
 *
 * The advert lands on /try. The account is made on /auth, one navigation
 * later. Between the two, `signupPath()` builds `/auth?mode=signup&redirect=…`
 * and nothing else — so the only thing carrying the campaign across that hop
 * was `localStorage`, and this file's own docblock says where a large share of
 * this app's paid traffic arrives: a webview that can refuse it outright.
 *
 * When it is refused the failure is silent and total. `firstTouch()` on /auth
 * finds nothing stored, parses /auth's own untagged URL, and `parseAttribution`
 * correctly returns null — so the sign-up writes `{ language }` and nothing
 * else, `signup_utm_campaign` lands null, and the campaign that bought the
 * customer cannot be told apart from organic traffic in the one report that
 * decides whether it keeps running.
 *
 * /try already knows when the jar is dead — `savePendingPack` writes and reads
 * back, which is what `carryBlocked` is — and the branch that fires on that
 * proof still handed attribution off through the storage it had just proved
 * refused. The URL is the only channel left, so the URL is what it uses.
 *
 * WHAT IT COSTS, STATED PLAINLY
 *
 * `firstTouch()` on /auth will now capture, and it will record `landing_path`
 * as `/auth` rather than `/try`, because /auth is genuinely the page it is
 * reading. That is a worse answer to "which landing page converts", and it is
 * the right trade: it only ever happens in the case that previously recorded
 * *nothing at all*. Where storage works — every ordinary browser — the stored
 * first touch still wins and `landing_path` is still `/try`, because
 * `firstTouch` returns the stored value before it looks at the URL.
 *
 * Pure, and given its search string rather than reading `window`, so the
 * interesting cases are inputs: a URL with no campaign on it, one carrying
 * only an fbclid, one whose value is longer than a column should hold.
 */
export function campaignQuery(search: string): string {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return "";
  }
  const out = new URLSearchParams();
  for (const key of CAMPAIGN_PARAMS) {
    const v = value(params.get(key));
    if (v !== undefined) out.set(key, v);
  }
  return out.toString();
}

/**
 * `href` with this URL's campaign parameters on it, or `href` untouched.
 *
 * Order matters: the destination's own parameters are written after the
 * carried ones, so a link that already says `mode=signup` keeps saying it
 * whatever arrives from outside. Nothing here can throw — a href this cannot
 * parse is returned as it came, because a lost campaign is a gap in a report
 * and a broken signup link is a lost customer.
 *
 * `SITE_ORIGIN` is a base for the parser and nothing more: every caller passes
 * a relative path, only the path, query and hash are read back, and the return
 * is relative too. It is imported rather than spelled because the address has
 * one home — tests/site-origin.test.ts is what says so.
 */
export function withCampaign(href: string, search: string): string {
  const carried = campaignQuery(search);
  if (!carried) return href;
  try {
    const url = new URL(href, SITE_ORIGIN);
    const merged = new URLSearchParams(carried);
    for (const [k, v] of url.searchParams) merged.set(k, v);
    return `${url.pathname}?${merged.toString()}${url.hash}`;
  } catch {
    return href;
  }
}

/** What is stored now, or null. Never throws; unreadable storage is "none". */
export function readAttribution(): Attribution | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ATTRIBUTION_KEY);
    if (!raw) return null;
    return sanitize(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Anything shaped like an attribution, reduced to one that is.
 *
 * Both stores are outside this file's control — localStorage is whatever an
 * older version of this code wrote, user metadata is whatever the client was
 * handed at sign-up — so nothing from either is trusted into a database row
 * without passing through here.
 */
export function sanitize(input: unknown): Attribution | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const out: Attribution = {};
  for (const key of CAMPAIGN_PARAMS) {
    const v = value(typeof raw[key] === "string" ? (raw[key] as string) : undefined);
    if (v !== undefined) out[key] = v;
  }
  const path = value(typeof raw.landing_path === "string" ? raw.landing_path : undefined);
  if (path !== undefined) out.landing_path = path;
  const at = value(typeof raw.first_seen === "string" ? raw.first_seen : undefined);
  if (at !== undefined) out.first_seen = at;
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Capture this visit if it is tagged and nothing is stored yet, then hand back
 * whatever the first touch is.
 *
 * Called from `trackFunnel`, which every entry page reaches on its first event,
 * so the capture happens on the same tick as the page view that occasioned it
 * — before the visitor has had time to navigate the parameters away.
 */
export function firstTouch(): Attribution | null {
  const stored = readAttribution();
  if (stored) return stored;
  if (typeof window === "undefined") return null;

  let fresh: Attribution | null = null;
  try {
    fresh = parseAttribution(
      window.location.search,
      redactedPath(window.location.pathname),
      new Date().toISOString(),
    );
  } catch {
    return null;
  }
  if (!fresh) return null;
  // Our own launch tag is not an introduction to the product — see
  // APP_LAUNCH_SOURCE. Dropped here rather than in `parseAttribution`, which
  // stays a parser: the funnel still wants to see `utm_source=pwa` on the page
  // view, it is only the durable first touch that must not be it.
  if (fresh.utm_source === APP_LAUNCH_SOURCE) return null;

  try {
    window.localStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(fresh));
  } catch {
    // A webview that refuses storage still gets the value for this page's
    // events and for a sign-up completed in this same session, which is most
    // of what it is for.
  }
  return fresh;
}

/** `redactedPath`'s prefixes. Exported for tests/attribution.test.ts, which holds them to funnel.ts's. */
export const STORED_ID_BEARING: readonly string[] = ["/pack/", "/quiz/", "/share/", "/invite/"];

/**
 * The landing path, with any id segment already replaced.
 *
 * The rule `redactPath` in lib/funnel.ts applies, applied before the value is
 * stored rather than before it is sent: this one is written to a profile row
 * and read back in a report, and `/pack/<id>` in a marketing readout is the
 * leak `next.config.ts` sets a Referrer-Policy against.
 *
 * All of that rule, including its case: the prefix is matched in lower case and
 * written back lowercase. The routes are case-sensitive, so `/PACK/<id>` is a
 * 404 rather than a pack, but the id in it is the id whatever the prefix's
 * case. This copy used to match only the exact case, so on `/Share/<id>` it
 * kept the id that the funnel's copy of the same rule took out.
 *
 * And matched on the route the path names rather than its spelling, through
 * the same `routeForm` (lib/route-form.ts): `/%2Fpack%2F123`, `/pack%2F123`
 * and `/x/../pack/123` are the id as surely as `/pack/123` is.
 *
 * The list is restated rather than imported, because funnel.ts imports this
 * file and the import back would be a cycle. tests/attribution.test.ts holds
 * the two to the same answer — every prefix on either list, in every case and
 * spelling — so a prefix added to one list alone fails there.
 */
export function redactedPath(path: string): string {
  const route = routeForm(path);
  for (const prefix of STORED_ID_BEARING) {
    if (route.startsWith(prefix)) return `${prefix}*`;
  }
  return path;
}

/**
 * The `signup_`-prefixed shape, which is both what goes into Supabase user
 * metadata at sign-up and what the `profiles` columns are called.
 *
 * One shape for both on purpose: the value that crosses the email-confirm hop
 * in metadata is written to the row by name, and two spellings of the same
 * fact is how one of them ends up never being written.
 */
export function attributionFields(attribution: Attribution | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!attribution) return out;
  for (const [key, v] of Object.entries(attribution)) {
    if (typeof v === "string" && v) out[`${FIELD_PREFIX}${key}`] = v;
  }
  return out;
}

/** The inverse: an attribution back out of user metadata. */
export function attributionFromMetadata(metadata: unknown): Attribution | null {
  if (!metadata || typeof metadata !== "object") return null;
  const raw = metadata as Record<string, unknown>;
  const stripped: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(raw)) {
    if (key.startsWith(FIELD_PREFIX)) stripped[key.slice(FIELD_PREFIX.length)] = v;
  }
  return sanitize(stripped);
}

/**
 * The two stores, resolved into one answer.
 *
 * The local copy wins where there is one: it is this browser's own record of
 * the click, and the metadata copy is a snapshot of it taken at sign-up. They
 * agree in every ordinary case, and where they don't, the disagreement is a
 * sign-up completed in a browser that had its own earlier first touch — whose
 * record is the older of the two, and first touch is what this is.
 */
export function mergeAttribution(
  local: Attribution | null,
  fromMetadata: Attribution | null,
): Attribution | null {
  return local ?? fromMetadata;
}

/**
 * When the advert was clicked, in milliseconds.
 *
 * Meta's `_fbc` is `fb.1.<ms>.<fbclid>` and it reads that second field as the
 * time of the click — not as the time we got round to rebuilding the value.
 * `lib/capi.ts` rebuilds it whenever the cookie is missing, which on this
 * funnel is most of the time (the advert opens in Instagram's webview and the
 * cookie never leaves it), and rebuilt at `Date.now()` the number is the
 * beacon's own clock: minutes out on the demo, days out by the time the
 * purchase webhook fires. A click time that disagrees with Meta's own costs
 * match quality on every conversion attributed through it.
 *
 * `first_seen` is that click. `parseAttribution` writes it once, on the landing
 * that carried the fbclid, and nothing overwrites it — which is the same
 * property that makes it the answer to "how long is this funnel".
 *
 * Null rather than a guess when there is no timestamp or it doesn't parse: a
 * record written before the field existed has none, and `synthesizeFbc`'s
 * callers already fall back to now, which is the answer they were giving
 * anyway. A wrong number here would be worse than the one it replaced.
 */
export function clickTimeMs(attribution: Attribution | null): number | null {
  const iso = attribution?.first_seen;
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/** The fields a funnel event carries, out of the first touch. */
export function attributionPayload(attribution: Attribution | null): {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  fbclidSeenAt?: number;
} {
  if (!attribution) return {};
  return {
    utmSource: attribution.utm_source,
    utmMedium: attribution.utm_medium,
    utmCampaign: attribution.utm_campaign,
    utmContent: attribution.utm_content,
    utmTerm: attribution.utm_term,
    fbclid: attribution.fbclid,
    // Travels beside the fbclid rather than being derived at the far end,
    // because the far end is a server that only knows when the beacon arrived.
    // `?? undefined` so it drops out of the body the way every other absent
    // field does, instead of being sent as a null the route has to read.
    fbclidSeenAt: clickTimeMs(attribution) ?? undefined,
  };
}
