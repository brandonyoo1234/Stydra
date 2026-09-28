import {
  CONSENT_COOKIE,
  ID_BEARING,
  newEventId,
  readConsent,
  redactPath,
  REGION_CONSENT_REQUIRED,
  REGION_COOKIE,
  trackFunnel,
  type FunnelEvent,
  type FunnelPayload,
} from "./funnel";
import { isCrawler, PIXEL_CRAWLER_TOKENS } from "./crawler";

export { readConsent, setConsent, type ConsentState } from "./funnel";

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
 * never see one, because every event `fbq` sends posts the browser's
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
 * larger set of calls is being made by somebody else's code. For the same
 * reason the stub carries `disablePushState` and the pixel `trackSingleOnly`:
 * the library also sends PageViews of its own when the address changes and
 * when a page comes back from the back/forward cache, and those two switches
 * leave it sending only the calls that name this pixel, which are ours.
 *
 * And one guard that is not about pages but about who is looking at them.
 * Meta's link fetcher executes JavaScript — that is the measurement in the
 * header of lib/crawler.ts — and `/api/events` refusing it does nothing for
 * the half of an event that leaves through fbevents.js from the page. So the
 * script below reads `navigator.userAgent` against `PIXEL_CRAWLER_TOKENS`
 * before it inserts the library, and `track` asks `isCrawler` before it calls
 * the pixel: a robot gets no library, no PageView, and nothing to replay.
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
 * Where the head script parks its loader so `bootPixel` can call it later.
 * Named like `INSTALL_STASH` in lib/install-boot.ts, for the same reason: it
 * is a global this app owns and wants to be able to find in a page's source.
 */
export const PIXEL_BOOT_GLOBAL = "__stydraPixelBoot";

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
 * The PageView pages whose library waits for the page to finish loading.
 *
 * The pages a stranger lands on from an advert or a search result, which are
 * what the wait is for — not every page that reports a view. The two left out
 * are /onboarding and /claim, and they are left out because of what waiting
 * does to the rule at the top of this file. The stub queues the PageView the
 * moment the head script runs, but Meta's library sends it when it replays
 * the queue, and it sends the address the browser is on *then*, not the one
 * the view was queued on. Both pages are reached signed in, and both
 * `router.replace` themselves, with nobody touching anything, onto the pack a
 * signup has just saved: /claim to `/pack/<id>` (or through
 * `/onboarding?next=/pack/<id>`), /onboarding to its `?next=`, which is /claim
 * on the way from an advert. Waiting for `load` and idle there moved the
 * replay past that navigation. On Slow 4G, the view queued on /claim left from
 * `/pack/4242`, measured against a local build with a stand-in library. The
 * CompleteRegistration /claim fires as it leaves would go the same way, since
 * it too waits in the queue for whatever library is still in flight. Requested
 * at once, as before, the library has replayed by then from the page the view
 * was queued on.
 *
 * And there is nothing for the wait to buy on them. Nobody arrives on either
 * one from an advert, so the seconds it saves are seconds on a page no ad set
 * is measured on.
 *
 * A second list rather than an exception to the first, so the default is the
 * safe one. A page added to `PIXEL_PAGE_VIEW_PATHS` requests the library at
 * once, the way every one of them did before the wait existed, until somebody
 * has checked that it never moves itself onto an address with an id in it and
 * added it here. tests/pixel-boot.test.ts holds the list inside the PageView
 * list and holds /claim and /onboarding out of it.
 */
export const PIXEL_WAIT_PATHS: readonly string[] = [
  "/",
  "/try",
  "/auth",
  "/free-flashcard-maker",
  "/pdf-to-flashcards",
  "/youtube-to-notes",
  "/vs/turbolearn",
];

/**
 * The pages the head script loads the library on, rather than parking it.
 *
 * The PageView pages, plus /upgrade. /upgrade reports no view, but it is the
 * page whose one job is the checkout button, and `initiate_checkout` fires
 * there in the instant before the tab navigates to Lemon Squeezy — a library
 * requested at that moment is a library that has not arrived when the page
 * is torn down. So /upgrade requests it the moment the head script runs; the
 * browser's copy has a chance, and the server's copy in lib/capi.ts carries
 * the same event id either way.
 *
 * The PageView pages install the stub and queue the view at once too. The
 * ones in `PIXEL_WAIT_PATHS` request the file itself only once the page has
 * finished loading — see the header of `preHydrationPixelScript` for when, and
 * for what requesting it during the load cost the page an advert lands on —
 * and the rest request it at once, like /upgrade.
 *
 * Everywhere else gets the loader parked and not called, and `track` calls it
 * the first time that page has something to report.
 */
export const PIXEL_EAGER_PATHS: readonly string[] = [...PIXEL_PAGE_VIEW_PATHS, "/upgrade"];

/**
 * Whether the head script loads the library on this path. The same one-slash
 * trim the script does, and for the same reason: `/upgrade/` is the same route
 * to Next and a different string to an array search.
 */
export function pixelLoadsOn(path: string): boolean {
  const route = path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
  return PIXEL_EAGER_PATHS.includes(route);
}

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
 * `s` with every `%XX` decoded, over and over until nothing changes, or null
 * when eight rounds have not settled it.
 *
 * Decoded as single bytes, not as UTF-8, and on purpose: the question asked of
 * the result is only whether an ASCII route prefix or parameter name is in it,
 * a byte of a multi-byte character is never ASCII, and `decodeURIComponent`
 * throws on the half-encoded input this has to answer for rather than refuse.
 * Repeated because a redirect nested in a redirect is encoded once per level —
 * `%252Fpack%252F` is `/pack/` two levels down — and the check below runs on
 * the fixed point, where a literal prefix can no longer be broken up by any
 * further decoding. Null is the refusal for anything nested past any depth this
 * app produces.
 *
 * `preHydrationPixelScript` carries the same loop in ES5; the two are held to
 * one answer by tests/pixel-boot.test.ts.
 */
function decodedFully(s: string): string | null {
  let at = s;
  for (let round = 0; round < 8; round++) {
    const next = at.replace(/%([0-9a-fA-F]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
    if (next === at) return at;
    at = next;
  }
  return null;
}

/**
 * Whether the pixel may fire with this after the path — the query and the
 * fragment, `location.search + location.hash` — on the page.
 *
 * `pixelMaySee` asks this of the path alone, and the path is not all the pixel
 * sends: `dl` is the whole of `location.href`. /auth, which is on the PageView
 * list, is reached as `/auth?redirect=%2Fpack%2F<id>` by anyone signed out who
 * opens a pack link, and the view the head script queued there sent that id to
 * facebook.com (measured with Meta's own fbevents.js against a local build).
 * /onboarding, also on the list, is reached as `?next=/pack/<id>` after a
 * claim. And /voice-tutor is opened as `?pack=<id>` from a pack's Lecture
 * button, where the upgrade offer's checkout button fires `initiate_checkout`.
 *
 * So the rest of the URL is held to the same definition as the path, from the
 * same list, `ID_BEARING` in lib/funnel.ts, rather than a second one:
 *
 *   - Decoded, it must not contain any of those route prefixes anywhere — the
 *     spelling of a pack address in a `redirect` or a `next` at any depth.
 *   - It must not carry a parameter named for one of them: `pack=`, `quiz=`,
 *     `share=`, `invite=`, where the value is the id with no prefix to find.
 *     A value that merely says "pack", `?utm_medium=pack`, is not a key.
 *   - The fragment — everything after the first `#`, decoded — must not hold
 *     an `=` at all. An anchor in a page, `#how-it-works`, never does; a
 *     fragment that does is a list of parameters, and the one this app is
 *     sent is Supabase's sign-in, which lands on /onboarding or /claim (both
 *     PageView pages, by `signupDestination` in lib/safe-path.ts) as
 *     `#access_token=…&refresh_token=…&provider_token=…`. Measured on main
 *     against a local build with Meta's own fbevents.js 2.9.408, that view
 *     went to facebook.com with all three tokens in its `dl`. That is not an
 *     id, so no list of route prefixes could have caught it; it is refused by
 *     shape, and a fragment of any other `key=value` shape goes with it. Only
 *     the part after the first raw `#` is read, because a `%23` in the query
 *     is a character of a value there, not the start of a fragment.
 *
 * Read in lower case, as `redactPath` reads a path. The routes themselves are
 * case-sensitive — `/PACK/<id>` and `/Share/<token>` are 404s on `next start`,
 * so no page of ours is ever at an uppercase address, and a pack link the app
 * builds is always lowercase — but the question here is not which page a
 * redirect would reach. It is whether the address holds an id, and
 * `?redirect=%2FPACK%2F<id>` holds one as surely as the lowercase spelling
 * does: the pixel would post it to facebook.com either way. The escapes
 * themselves are case-free already — `%2f` and `%2F` decode to one `/`.
 *
 * It is also asked of `document.referrer`, a whole URL, which the pixel sends
 * as `rl`. Nothing changes for that: the route prefixes are looked for
 * anywhere in the decoded string, so the referrer's path is searched along with
 * its query, and a browser never puts a fragment in a referrer. An origin alone
 * — what another site's link hands over — passes.
 *
 * This refuses; it never rewrites. There is no spelling of the URL the pixel
 * can be told to send instead — it reads `location.href` itself — so a page
 * whose address fails this sends Meta nothing from the browser, and a
 * conversion on it reaches Meta only through the server's copy in lib/capi.ts,
 * which is built from the redacted path and carries the same event id.
 */
export function pixelMaySeeQuery(rest: string): boolean {
  const hash = rest.indexOf("#");
  if (hash !== -1) {
    const fragment = decodedFully(rest.slice(hash + 1));
    if (fragment === null || fragment.indexOf("=") !== -1) return false;
  }
  const decoded = decodedFully(rest)?.toLowerCase();
  if (decoded === undefined) return false;
  const keys = "&" + decoded.replace(/[?#;]/g, "&");
  for (const prefix of ID_BEARING) {
    if (decoded.indexOf(prefix) !== -1) return false;
    if (keys.indexOf("&" + prefix.slice(1, -1) + "=") !== -1) return false;
  }
  return true;
}

/**
 * Our event names to Meta's, for the browser half.
 *
 * Deliberately not the same table as `CAPI_EVENTS` in lib/capi.ts, and
 * deliberately not imported from it — that module hashes with `node:crypto`
 * and cannot be loaded in a browser at all. The two lists also differ on their
 * merits:
 *
 *   - **view_content** is now in both, under the same name. It used to be here
 *     and absent there, on the argument that the pixel reports it reliably —
 *     an argument the header of lib/capi.ts denies for the in-app webview this
 *     campaign's traffic arrives in. It fires on the advert's landing page, so
 *     it is the event most exposed to a browser report that never arrives.
 *   - **purchase** is there and absent here, which is the important one. A
 *     payment is known to have settled by the Lemon Squeezy webhook and by
 *     nothing in a browser. A pixel Purchase fired from a thank-you page would
 *     carry a different event id from the webhook's — two ids are two events —
 *     and would count revenue that a failed or refunded charge never produced.
 *   - **page_view** is in neither, and unlike view_content it has to stay that
 *     way. The script below fires Meta's own PageView as a bare
 *     `fbq('trackSingle',P,'PageView')` — no `eventID`, because a pre-hydration
 *     snippet has none to give — so a server copy would deduplicate against
 *     nothing and count every landing twice. Our `page_view` row is a
 *     first-party denominator with no Meta name.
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
 * The order of the four fbq calls is the whole point of the function:
 *
 *   1. `set autoConfig false` — before anything else, because it is a
 *      declaration about how the library behaves once it is initialised, and
 *      after `init` it is a correction, with whatever fired in between already
 *      gone. See the header of this file for what fires in between.
 *   2. `init` — which sends nothing on its own.
 *   3. `set trackSingleOnly true` — after `init`, because the library keeps
 *      it on the pixel `init` creates and refuses it for one that does not
 *      exist yet, and before anything is tracked. From here the pixel hears
 *      only calls that name it.
 *   4. `trackSingle PageView`, naming it, and only on the routes in
 *      PIXEL_PAGE_VIEW_PATHS.
 *
 * Only a page in `PIXEL_EAGER_PATHS` — that list, and /upgrade — gets the
 * pixel installed by this script. Anywhere else the loader is parked and not
 * called, and `track` calls it the first time that page has an event Meta is
 * allowed to hear. Every page used to get it, initialised and quiet, on the
 * argument that a quiet pixel costs nothing and an absent one would make
 * `track` a no-op for the rest of the visit. The second half was true. The
 * first was not: fbevents.js is ~110 KB gzip, and evaluating it is one
 * ~400–650 ms long task on a mid-range phone (CPU ×4, measured) — the largest
 * single block of main-thread work on the comparison and use-case pages, where
 * a tap in that window waits for it, spent on a library that sent nothing from
 * them. A parked loader keeps the half that was true: Meta's stub queues
 * synchronously, so the call that asked for the library is replayed the
 * moment it arrives.
 *
 * **Installed is not requested.** On the PageView pages the stub, the `set`,
 * the `init` and the PageView are all queued here, before the first paint,
 * exactly as before — but on the landing pages in `PIXEL_WAIT_PATHS` the
 * `<script src=fbevents.js>` is inserted only after the window's `load` event and then the first idle moment
 * (`requestIdleCallback`, with a 2 s deadline so a page that never idles still
 * reports), or 2 s after `load` where there is no `requestIdleCallback`, which
 * is WebKit and so every iPhone in Instagram's browser. A tap, a key or a
 * scroll after `load` brings it forward to that instant; one before `load`
 * brings it forward to `load` itself and no further. Requested during the load
 * it was ~110 KB competing with the page's own chunks for a slow connection,
 * then a ~600 ms task landing on hydration: on Slow 4G at CPU ×4 the landing
 * page's button went from working at ~9.7 s to ~12.6 s, and /auth's email
 * field from ~9.8 s to ~12.3 s (w24, measured with Meta's own file). Those are
 * the pages a paid click arrives on, and a visitor who scrolls before `load`
 * is the one who would have waited on it most. /upgrade still requests it at
 * once, for the reason `PIXEL_EAGER_PATHS` gives, and so do /claim and
 * /onboarding, for the reason `PIXEL_WAIT_PATHS` gives: a page that moves
 * itself onto a pack must not have a view still queued when it gets there.
 *
 * What the wait costs, said plainly: a visitor who leaves before the library
 * arrives sends no browser PageView, and there is no server one to stand in —
 * `page_view` is never relayed (see `PIXEL_EVENTS`). Before this, that visitor
 * sent none either unless they stayed until the library had arrived and run,
 * which on the same profile was ~12.5 s. What it never costs is a conversion:
 * `track` inserts the library the moment it has an event for Meta, and the
 * stub replays everything queued before it in order — the PageView first.
 * Inserting is guarded so it happens once whichever of these gets there
 * first.
 *
 * A robot gets none of it. The user agent is read against
 * `PIXEL_CRAWLER_TOKENS` before the snippet runs, and a match skips the whole
 * block — no fbevents.js request, no stub, nothing queued — which is the
 * browser half of the filter lib/crawler.ts describes. It is read off
 * `window` rather than as a bare global because tests/pixel-boot.test.ts runs
 * this in a context with no navigator at all, and an absent one has to mean
 * a person, the same direction `isCrawler` fails in.
 *
 * And neither does anyone who has not agreed to it. The four fbq calls are
 * wrapped in a function parked on `window` under `PIXEL_BOOT_GLOBAL` and the
 * snippet calls it immediately only on one of those pages and only when the
 * consent rule in lib/funnel.ts says "granted" — read here from
 * `document.cookie` and `navigator.globalPrivacyControl`, in ES5, because this
 * runs before any bundle and cannot import the rule it is transcribing.
 * Everything else is still defined: a visitor who presses Accept later, and
 * `track` on a page that was parked, get the same loader rather than a second
 * copy of Meta's snippet written out somewhere in the bundle. The function is
 * the only place the library is installed, so the paths cannot drift.
 *
 * Denied and pending both mean no library and no `fbq` at all, which also
 * means no `_fbp` — Meta's cookie is written by fbevents.js, and the way not
 * to set it is not to load the file.
 */
export function preHydrationPixelScript(): string {
  if (!pixelConfigured()) return "";
  const boot = JSON.stringify(PIXEL_BOOT_GLOBAL);
  return [
    // Everything inside one function, so every `var` below is its own and
    // not the page's. A classic script's top-level `var` is a property of
    // `window`: before this, the snippet left nineteen globals behind (`T`,
    // `u`, `C`, `j`, `P`, `A`, `K`, `rd`, `S`, `R`, `G`, `OK`, `q`, `W`, `Z`,
    // `k`, `D`, `V`, `m`), any one of which could overwrite or be overwritten
    // by another script's. What it leaves on purpose is three:
    // `fbq` and `_fbq`, which Meta's library looks for on `window` by name,
    // and `PIXEL_BOOT_GLOBAL`, which `bootPixel` and `track` look for. The
    // function sits inside the `try` rather than around it, so the page is as
    // safe from a throw here as it was.
    "try{(function(){",
    // The same robots the server refuses, decided before fbevents.js is even
    // requested. Lowercased once, then a substring search per token: the
    // tokens are already lowercase, and `indexOf` is the ES5 spelling.
    `var T=${JSON.stringify(PIXEL_CRAWLER_TOKENS)},u=(window.navigator&&window.navigator.userAgent||'').toLowerCase(),C=false;`,
    "for(var j=0;j<T.length;j++){if(u.indexOf(T[j])!==-1){C=true;break;}}",
    "if(!C){",
    `var P=${JSON.stringify(pixelId())},A=${JSON.stringify(PIXEL_PAGE_VIEW_PATHS)};`,
    // The loader, built in a closure of its own so the once-only flag below
    // belongs to it and not to the rest of this script.
    `window[${boot}]=(function(){`,
    // `pixelMaySeeQuery` and the `decodedFully` it runs on, transcribed, with
    // `ID_BEARING` written in from lib/funnel.ts rather than copied: the rest
    // of the address, decoded to a fixed point and lowercased, holds no
    // id-bearing route prefix and no parameter named for one, and its fragment
    // no `=` — a sign-in's `#access_token=…` is not an id, and is refused by
    // its shape.
    // tests/pixel-boot.test.ts runs this and the TypeScript over the same URLs
    // and wants one answer.
    `var Y=${JSON.stringify(ID_BEARING)},`,
    "U=function(s){for(var r=0;r<8;r++){var x=s.replace(/%([0-9a-fA-F]{2})/g,function(m,h){return String.fromCharCode(parseInt(h,16));});if(x===s)return s;s=x;}return null;},",
    "Q=function(v){var h=v.indexOf('#');if(h!==-1){var f=U(v.slice(h+1));if(f===null||f.indexOf('=')!==-1)return false;}",
    "var s=U(v);if(s===null)return false;s=s.toLowerCase();var k='&'+s.replace(/[?#;]/g,'&');",
    "for(var i=0;i<Y.length;i++){if(s.indexOf(Y[i])!==-1||k.indexOf('&'+Y[i].slice(1,-1)+'=')!==-1)return false;}return true;};",
    // Whether the page as it stands right now is one the pixel may speak
    // from: `track`'s three gates — `pixelMaySee` on the path, read as
    // `redactPath` reads it, and `Q` on the query and fragment and on the
    // referrer — asked of `location` and `document` at the moment of asking.
    // Anything unreadable is a no. For the queue below.
    //
    // The path half is `idPrefix` from lib/route-form.ts, transcribed, because
    // that is what `pixelMaySee` asks: a prefix found as written and
    // lowercased, or along the route the path passes through when it is split
    // on its literal separators (a run of `/` or `\`) with each segment's ASCII
    // escapes decoded once, or when it is decoded once first and then split —
    // dot segments resolved as they come, the head of the route checked after
    // every segment. `M` is the one-pass ASCII decode, `O` the walk. The plain
    // match alone let `/%2Fpack%2F123`, `//pack/123` and `/x/../pack/123` send
    // a queued view with the id in its `dl`. tests/pixel-boot.test.ts replays
    // a queued view from every spelling in the redaction's corpus and wants
    // `pixelMaySee`'s answer.
    "var M=function(s){return s.replace(/%([0-7][0-9a-f])/gi,function(m,h){return String.fromCharCode(parseInt(h,16));});},",
    "O=function(g){var d=0,r=[],i,j;for(i=0;i<Y.length;i++){j=Y[i].split('/').length-1;if(j>d)d=j;}",
    "for(i=0;i<g.length;i++){var s=g[i].toLowerCase(),e=s===''||s==='.'||s==='..';",
    "if(s==='..')r.pop();else if(!e)r.push(s);if(i>0&&i===g.length-1&&e)r.push('');",
    "var h='/'+r.slice(0,d).join('/');for(j=0;j<Y.length;j++){if(h.indexOf(Y[j])===0)return true;}}return false;},",
    "J=function(){try{var p=location.pathname||'',l=p.toLowerCase(),S=/[\\\\/]+/;",
    "for(var i=0;i<Y.length;i++){if(l.indexOf(Y[i])===0)return false;}",
    "if(O(p.split(S).map(M))||O(M(p).split(S)))return false;",
    "return Q((location.search||'')+(location.hash||''))&&Q(document.referrer||'');}catch(e){return false;}};",
    // The one place the library is requested, and only once — whichever of
    // `load`, idle, a tap, a conversion or Accept gets here first. `async`
    // is what keeps the fetch off the critical path of a page with one job.
    "var L=false,I=function(){if(L)return;L=true;",
    `var t=document.createElement('script');t.async=!0;t.src=${JSON.stringify(FBEVENTS_SRC)};`,
    "var s=document.getElementsByTagName('script')[0];s.parentNode.insertBefore(t,s);};",
    // The wait, on a landing page: after `load`, then idle (a 2 s deadline,
    // and a plain 2 s timer where there is no requestIdleCallback), or the
    // first tap, key or scroll after `load`. One before `load` means "as soon
    // as the page is done" — not now, while it is still downloading itself.
    "var H=function(){",
    "var N=false,X=false,E=['pointerdown','keydown','scroll'],o={capture:true,passive:true};",
    "var R=function(){for(var i=0;i<E.length;i++)window.removeEventListener(E[i],go,o);};",
    "var F=function(){R();I();};",
    "var go=function(){if(N)F();else{X=true;R();}};",
    "for(var i=0;i<E.length;i++)window.addEventListener(E[i],go,o);",
    "var w=function(){N=true;if(X)F();else if(window.requestIdleCallback)window.requestIdleCallback(F,{timeout:2000});else setTimeout(F,2000);};",
    "if(document.readyState==='complete')w();else window.addEventListener('load',w);",
    "};",
    // `d` is "defer": only this script passes it, and only on a page in
    // PIXEL_WAIT_PATHS. `bootPixel` and `track` call with nothing and get the
    // file now.
    "return function(d){",
    // Idempotent, because three things call it: this script when consent is
    // already granted, `bootPixel()` when it is granted later, and `track`.
    "if(!window.fbq){",
    // Meta's queueing stub, as their base snippet builds it: fbq collects
    // calls until fbevents.js loads and replays them. The same object, with
    // the script insert moved out into `I` above so it can wait.
    //
    // Plus one property, `disablePushState`, set on the stub the moment it
    // exists and so before `init` is queued and before the file is even
    // requested, whether that is now or after `load`. Without it fbevents.js
    // wraps `history.pushState`/`replaceState` and listens for `popstate`, and
    // sends a PageView of its own, carrying the new URL as `dl`, every time the
    // address changes. In this app that is every client-side navigation: /try
    // saving a demo to `/pack/<id>`, /claim replacing itself with the pack it
    // just saved, /onboarding clearing a sign-in fragment. None of those calls
    // passes through `track`, so no rule in this file could refuse them.
    // Measured against a local build with Meta's own fbevents.js 2.9.408, the
    // /try visit sent `dl=/pack/<id>` this way. The flag is Meta's, documented
    // in "Tagging Single Page Applications with the Facebook Pixel"
    // (developers.facebook.com/ads/blog/post/2017/05/29/tagging-a-single-page-application-facebook-pixel/):
    // `fbq.disablePushState = true` before `init`. The price is the automatic
    // PageView on a client-side navigation: a visitor who goes from / to /try
    // by a link reports one view, not two. The ViewContent /try fires through
    // `track` still goes, and a page an advert lands on is a hard load that
    // queues its own view below.
    //
    // And one thing on the queue: its own `shift`. Every check on this page
    // runs when a call is queued, and none of them is what Meta sends. The
    // library reads the address when it sends — `dl` and `rl` are
    // `location.href` and `document.referrer` at that moment — and it sends a
    // queued call when it replays the queue, which it does by shifting this
    // array: once it has loaded, and again whenever it unlocks after holding
    // calls back. On a landing page that is after `load` and idle, seconds in
    // on a slow phone, and the address is not the one the view was queued on
    // if the visitor has moved: /try saving a demo pushes `/pack/<id>` on the
    // client. Measured against fbevents.js 2.9.408 with its request held until
    // after that push, a PageView and a ViewContent queued on a clean /try
    // went out with `dl=/pack/<uuid>`; a / → pack walk did the same, and an
    // OAuth return sent `dl=/try#access_token=…`. So the queue asks `J` again
    // as each call leaves it, and a `track…` call that would leave from a
    // page `J` refuses is swapped for a repeat of the `trackSingleOnly` set
    // above — a call that sends nothing and that the library accepts, where
    // an empty slot would be logged as a bad call. `init` and `set` send
    // nothing, and pass as they are. What that costs is the view or the
    // conversion itself, from the browser: a conversion still reaches Meta
    // from the server with its event id (lib/capi.ts), and a view never did.
    "(function(f){var n=f.fbq=function(){",
    "n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};",
    "if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];n.disablePushState=!0;",
    "var B=n.queue;B.shift=function(){var a=Array.prototype.shift.call(B);",
    "return a&&/^track/.test(a[0])&&!J()?['set','trackSingleOnly',true,P]:a;};",
    "})(window);",
    // Off first. Everything this app knows about which pages Meta may see is
    // enforced at our call sites, and automatic events are calls we do not
    // make from pages we did not choose.
    "fbq('set','autoConfig',false,P);",
    "fbq('init',P);",
    // And then only what names this pixel. Every event the library makes up
    // for itself leaves through one broadcast to every initialised pixel, and
    // fbevents.js 2.9.408 skips a pixel whose `trackSingleOnly` is set — which
    // this `set` does, and which needs the `init` above to have made the
    // pixel first. `disablePushState` shuts one of those events off; this
    // shuts the one with no switch of its own: a page restored from the
    // back/forward cache (`pageshow` with `persisted`) sends a PageView of
    // the address it was restored at. Measured against a local build with
    // `disablePushState` already set: /try pushed to `/pack/<id>`, a hard
    // navigation away and Back sent `dl=/pack/<id>` this way. Our own calls
    // are `trackSingle` with this id, below and in `track`, and so are not
    // broadcasts. The setting is not in Meta's published pixel reference
    // (read here from the library's source); `trackSingle` is. Were a later
    // library to drop it, the `set` is a console warning and the
    // `trackSingle` calls still send.
    "fbq('set','trackSingleOnly',true,P);",
    "var p=location.pathname;",
    // One trailing slash is the same route to Next and a different string to
    // an array search, and "/" itself must not be trimmed to "".
    "if(p.length>1&&p.charAt(p.length-1)==='/')p=p.slice(0,p.length-1);",
    // The path is on the list, so it is clean; the view carries the whole
    // address as `dl`, so the query and the fragment have to be too. /auth is
    // on the list and is reached as `/auth?redirect=%2Fpack%2F<id>`, and
    // /onboarding as `#access_token=…` straight from a sign-in. Read
    // with a default because a document may lack either, and absent is empty.
    //
    // And the page before it, which the view carries as `rl`: the library
    // sends `document.referrer` whole. Measured against a local build with
    // Meta's own fbevents.js, before next.config.ts set `strict-origin` on the
    // four id-bearing prefixes: /pack/<id>, then a hard navigation to /try,
    // sent the /try PageView with `rl=/pack/<id>`. That header now leaves such
    // a page only the origin, and this is read anyway: every other page keeps
    // strict-origin-when-cross-origin, which hands a page of this site the
    // whole address before it — `/auth?redirect=%2Fpack%2F<id>` among them —
    // and a header is the browser's promise, not this script's. Held to the
    // same rule as the rest of the address. Unreadable is not empty: a
    // document that will not say where the visitor came from sends no view.
    "var r=null;try{r=document.referrer||'';}catch(e){}",
    "if(r!==null&&Q(r)&&Q((location.search||'')+(location.hash||''))){",
    "for(var i=0;i<A.length;i++){if(A[i]===p){fbq('trackSingle',P,'PageView');break;}}",
    "}",
    "}",
    "if(d)H();else I();",
    "};",
    "})();",
    // `consentFrom` in lib/funnel.ts, transcribed. A document that refuses to
    // hand over its cookies reads as no stored answer, which outside the EEA
    // is "granted" and inside it is "pending" — the same as a fresh visitor.
    "var K='';try{K=document.cookie||'';}catch(e){}",
    "var rd=function(n){var m=('; '+K).split('; '+n+'=');return m.length>1?(m.pop()||'').split(';')[0]:'';};",
    `var S=rd(${JSON.stringify(CONSENT_COOKIE)}),R=rd(${JSON.stringify(REGION_COOKIE)});`,
    // Only a literal true. The property is absent in most browsers and the
    // spec has no other truthy spelling of it.
    "var G=!!(window.navigator&&window.navigator.globalPrivacyControl===true);",
    `var OK=S==='granted'||(S!=='denied'&&!G&&R!==${JSON.stringify(REGION_CONSENT_REQUIRED)});`,
    // `pixelLoadsOn`, transcribed, with the same one-slash trim as the
    // PageView search inside the loader. Off the list, the loader stays
    // parked for `track` to call when this page has something to send.
    "var q=location.pathname;if(q.length>1&&q.charAt(q.length-1)==='/')q=q.slice(0,q.length-1);",
    `var W=false,Z=${JSON.stringify(PIXEL_EAGER_PATHS)};for(var k=0;k<Z.length;k++){if(Z[k]===q){W=true;break;}}`,
    // A landing page waits for `load`. /upgrade does not, and neither do
    // /claim and /onboarding, which report a view but move themselves onto a
    // pack before a late library would have replayed it.
    `var D=${JSON.stringify(PIXEL_WAIT_PATHS)},V=false;for(var m=0;m<D.length;m++){if(D[m]===q){V=true;break;}}`,
    `if(OK&&W)window[${boot}](V);`,
    "}",
    "})();}catch(e){}",
  ].join("");
}

/**
 * Do now what the head script would have done had consent been granted when
 * it ran: on a page in `PIXEL_EAGER_PATHS`, load and initialise the pixel and
 * fire the PageView it skipped; anywhere else, nothing, and the loader stays
 * parked for `track`. Safe to call twice; safe to call when there is nothing
 * to do.
 *
 * This is the whole of what pressing Accept has to do to the pixel. Accepting
 * on a comparison page is not a reason to spend the ~400 ms the head script
 * declined to spend there — it is a reason for the next event from that page
 * to reach Meta, which `track` sees to.
 *
 * On a landing page it requests the file now rather than after `load`, the way
 * the head script would have: pressing Accept is a tap, and the page it was
 * pressed on has hydrated to draw the button.
 */
export function bootPixel(): void {
  const path = pixelLocation()?.pathname;
  if (path === undefined || !pixelLoadsOn(path)) return;
  loadPixel();
}

/**
 * Call the loader the head script parked, whatever page this is.
 *
 * It calls the function the head script parked on `window` rather than
 * reimplementing Meta's snippet, so there is one loader in this app and it is
 * the one that has been read. Nothing happens when the head script never ran —
 * no pixel configured, or a crawler — because then the global is not there.
 * Two callers: `bootPixel` above, and `track`, which is the one caller that
 * may load it off the list. Called with no argument, so the file is requested
 * now: the head script's wait for `load` is for a PageView, and neither of
 * these is one.
 */
function loadPixel(): void {
  if (typeof window === "undefined") return;
  if (!pixelConfigured()) return;
  // The state is re-read rather than trusted from the caller: this is the last
  // gate before facebook.com hears anything at all.
  if (readConsent() !== "granted") return;
  if (isCrawler(typeof navigator === "undefined" ? null : navigator.userAgent)) return;
  const boot = (window as unknown as Record<string, unknown>)[PIXEL_BOOT_GLOBAL];
  if (typeof boot !== "function") return;
  try {
    (boot as () => void)();
  } catch {
    // A loader that throws is a pixel we do not have. The first-party log,
    // which is now allowed to run again, is the copy that matters.
  }
}

/**
 * This page's address as the pixel would state it: the location itself, with
 * nothing replaced.
 *
 * `track` used to ask this question of `currentPath()`, which is
 * `redactPath(location.pathname)` — and `redactPath` is idempotent, so
 * `/pack/<id>` reached the gate already spelled `/pack/*` and
 * `pixelMaySee("/pack/*")` is true for the same reason `pixelMaySee("/try")`
 * is. The guard could not refuse anything: every path it was ever handed had
 * already been made acceptable on the way in.
 *
 * What that defeated is the rule at the top of this file, which is the one
 * rule here that is absolute. `fbq` posts the browser's real URL to
 * facebook.com as `dl` whatever arguments it is given, so the id can only be
 * kept out by not firing from a page that has one — and
 * components/CheckoutLink.tsx fires `initiate_checkout` from the upgrade offer
 * on app/pack/[id]/page.tsx. A free owner pressing Upgrade on their own pack
 * sent Meta that pack's id, in a field the pixel fills in for itself. It is
 * invisible from everywhere else in this app: the first-party row carries the
 * redacted path exactly as intended, and tests/pixel-disclosure.test.ts checks
 * `pixelMaySee` directly, where it has always answered correctly. Only the
 * wiring was wrong, and the privacy notice makes the promise it broke —
 * "never sent from a page whose address identifies one of your packs".
 *
 * And the path was still only part of what the pixel states. `dl` is the
 * whole of `location.href`, so `track` reads the query and the fragment here
 * too, and holds them to `pixelMaySeeQuery`: /voice-tutor is opened as
 * `?pack=<id>` from the same pack page, with the same checkout button on it.
 * And the pixel states one address besides its own: `rl`, which is
 * `document.referrer`, whole. The site's Referrer-Policy trims that only for
 * another origin, so a page of ours opened by a full load from
 * `/auth?redirect=%2Fpack%2F<id>` carries that address for as long as the page
 * lives — client-side navigation does not change it — and so did one opened
 * from `/pack/<id>` itself until next.config.ts gave the four id-bearing
 * prefixes `strict-origin`. It is read here and held to the same rule either
 * way: a header is the browser's promise, not ours.
 *
 * Undefined rather than empty strings when there is no location to read,
 * because undefined is what the caller treats as "do not fire" and a document
 * that will not hand over its own address is not one to guess about. A query or
 * fragment that is absent is empty — a location always has a path, and not
 * always the other two.
 */
function pixelLocation(): { pathname: string; rest: string; referrer: string } | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const { pathname, search, hash } = window.location;
    return { pathname, rest: (search || "") + (hash || ""), referrer: document.referrer || "" };
  } catch {
    return undefined;
  }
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
 *
 * Consent is re-read here rather than inferred from `fbq` existing, because
 * the two can disagree for the length of one page: somebody who accepted and
 * then withdrew still has Meta's library installed until they navigate, and
 * a hashed address is the last thing that should reach it in that window.
 */
export async function setPixelIdentity(identity: {
  email?: string | null;
  userId?: string | null;
}): Promise<void> {
  const send = fbq();
  if (!send || !pixelConfigured()) return;
  if (readConsent() !== "granted") return;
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
 * about it. **This is the only place in this app that reports an event to
 * `fbq`** — `setPixelIdentity` above is the only other caller of it at all,
 * and it attaches match keys rather than sending anything.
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

  // Consent, before anything about Meta is decided. Not redundant: someone who
  // accepted and then opted out in the same visit still has Meta's library
  // loaded, and this is what stops it being used — and, below, what stops a
  // parked loader being called for them.
  if (readConsent() !== "granted") return eventId;

  const name = pixelEventName(event);
  if (!name || !pixelConfigured()) return eventId;
  // The robot check `/api/events` makes at the top, made here for the half the
  // server never sees. A fetcher that ran the head script was already refused
  // a library; this is for one that arrived by client-side navigation, or that
  // has an `fbq` some other way. `navigator` is absent in a server render and
  // in the test harness, and absent reads as a person.
  if (isCrawler(typeof navigator === "undefined" ? null : navigator.userAgent)) return eventId;
  // The page as Meta's own request would spell it — see `pixelLocation`, and
  // note that this deliberately is not `currentPath()`. No location means no
  // window, which means no pixel; an id anywhere in it — the path, a
  // `?redirect=` or `?next=` holding a pack address, a `?pack=` — means the
  // request Meta would build carries somebody's pack in its `dl`, and a
  // fragment of parameters, a sign-in's `#access_token=…`, their tokens. The
  // same goes for the page this document was opened from, which the request
  // carries as `rl`. Refused here, the event still reaches Meta: `trackFunnel`
  // above has already posted it with this `eventId`, and /api/events relays
  // every Meta-named one to the Conversions API (when the server has its key)
  // with that id and an `event_source_url` built from the redacted path
  // (lib/capi.ts).
  const here = pixelLocation();
  if (
    here === undefined ||
    !pixelMaySee(here.pathname) ||
    !pixelMaySeeQuery(here.rest) ||
    !pixelMaySeeQuery(here.referrer)
  ) {
    return eventId;
  }

  // Only now, with every gate above passed, is there a reason for the library
  // to be on this page — and a reason for it now. The head script left it
  // parked here if this is not one of `PIXEL_EAGER_PATHS`, and on a landing
  // page it may still be waiting for `load`; a conversion waits for neither.
  // Called whether or not there is a stub already, because a stub is no longer
  // proof the file was requested; the loader inserts it at most once. Any
  // earlier and `page_view`, `return_visit` and `upgrade_shown` — events Meta
  // never hears — would load it on every signed-in screen and on /pack/<id>,
  // which is the cost the parking saves. The stub queues synchronously, so the
  // call below is not lost to the fetch.
  loadPixel();
  const send = fbq();
  if (!send) return eventId;

  if (extra.email || extra.userId) {
    void setPixelIdentity({ email: extra.email, userId: extra.userId });
  }

  const params: Record<string, unknown> = {};
  if (typeof extra.value === "number") {
    params.value = extra.value;
    params.currency = extra.currency ?? "USD";
  }
  // `trackSingle`, naming the pixel, because the head script set
  // `trackSingleOnly` on it: a plain `track` is a broadcast, which that pixel
  // now ignores.
  try {
    send("trackSingle", pixelId(), name, params, { eventID: eventId });
  } catch {
    // The log already has this event. Meta's copy is the optional one.
  }
  return eventId;
}
