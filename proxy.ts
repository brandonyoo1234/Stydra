import { NextResponse, type NextRequest } from "next/server";
import {
  consentRequiredIn,
  REGION_CONSENT_REQUIRED,
  REGION_COOKIE,
} from "@/lib/funnel";

/**
 * One job: tell the browser which consent regime it is under, early enough
 * that the pre-hydration script in lib/pixel-boot.ts can read the answer
 * before it decides whether to load Meta's library.
 *
 * The regime is a property of where the request came from, and the only place
 * that is known is the edge — `x-vercel-ip-country` is set by the platform on
 * every request and is not something a page render can see without becoming
 * dynamic. So it is written to a cookie here and read from `document.cookie`
 * there. That indirection is the point, not an accident of layering:
 *
 * **Nothing in this file may make a static page dynamic.** The build gate is
 * 75/75 prerendered pages, and this app's marketing routes — the ones an ad
 * click actually lands on — are all in that count. A proxy that rewrote, or a
 * layout that read a header or a cookie during render, would move them to
 * per-request rendering and cost the funnel its first paint. This returns
 * `NextResponse.next()` and attaches a `Set-Cookie`; the HTML behind it is the
 * same cached bytes for everybody, and the country only ever reaches the
 * client as that cookie.
 *
 * The matcher excludes everything that is not a page for the same reason it
 * would anywhere else — `/_next/*`, `/api/*` and any path with a file
 * extension (which is also what keeps `favicon.ico`, `robots.txt`,
 * `sitemap.xml` and `llms.txt` out) — but here it matters twice over, because
 * a `Set-Cookie` on a static asset is a header that defeats shared caching of
 * that asset.
 *
 * The file is named `proxy.ts` and the function `proxy` because that is this
 * Next.js: the `middleware` convention was renamed in 16.0 and setting a
 * `runtime` here is an error. It runs on the Node.js runtime by default.
 */

/**
 * The country list is lib/funnel.ts's, re-exported here so a reader of this
 * file can see what it decides on. One list, two readers: the other is
 * app/api/events/route.ts, which re-derives the same answer from the header on
 * the beacon rather than believing the cookie this file writes.
 */
export { CONSENT_REQUIRED_COUNTRIES, consentRequiredIn } from "@/lib/funnel";

/**
 * A day, not a year. The region is a guess about where somebody is standing,
 * and the answer that ages badly is the one that says "you are in Germany" to
 * a phone that flew home a week ago. The stored *choice* is the long-lived
 * cookie; this is only what decides whether the question gets asked, and it is
 * cheap to re-derive on the next visit.
 */
const REGION_MAX_AGE_S = 24 * 60 * 60;

export function proxy(request: NextRequest): NextResponse {
  const response = NextResponse.next();

  // A dev override, because there is no country header on localhost and the
  // consent strip is otherwise untestable outside a VPN. `?region=eu` sets the
  // cookie; `?region=` with anything else clears it, which is how you get back
  // to the default path without opening a private window.
  const override = request.nextUrl.searchParams.get("region");
  if (override !== null) {
    if (override.trim().toLowerCase() === REGION_CONSENT_REQUIRED) {
      setRegion(response, request);
    } else {
      response.cookies.delete(REGION_COOKIE);
    }
    return response;
  }

  const country = request.headers.get("x-vercel-ip-country");
  // No header at all means local development or a platform that does not send
  // one. Nothing is written and nothing is cleared: an absent answer must not
  // silently undo a real one, and the default with no cookie is "granted",
  // which is the right default for the deployments that have no header.
  if (!country) return response;

  const marked = request.cookies.get(REGION_COOKIE)?.value === REGION_CONSENT_REQUIRED;
  if (consentRequiredIn(country)) {
    // Only when it is not already there. A `Set-Cookie` on every page response
    // is a header a shared cache has to think about, and this one says the
    // same thing it said an hour ago. The cost is that the day is a fixed
    // window rather than a sliding one, which is the behaviour that was wanted
    // anyway: the region is re-derived daily from a fresh header.
    if (!marked) setRegion(response, request);
  } else if (request.cookies.has(REGION_COOKIE)) {
    // Someone who was in the EEA and is not any more. Left alone, the stale
    // cookie would keep asking a question their law no longer asks.
    response.cookies.delete(REGION_COOKIE);
  }
  return response;
}

function setRegion(response: NextResponse, request: NextRequest): void {
  response.cookies.set(REGION_COOKIE, REGION_CONSENT_REQUIRED, {
    path: "/",
    maxAge: REGION_MAX_AGE_S,
    sameSite: "lax",
    // Not HttpOnly, and that is load-bearing: the pre-hydration script reads
    // this with `document.cookie` before any bundle exists.
    httpOnly: false,
    secure: request.nextUrl.protocol === "https:",
  });
}

export const config = {
  // Page routes only. The three exclusions, in the order they are written:
  // Next's own build output, the API (whose routes are never rendered and
  // whose responses must not carry this cookie), and anything with a dot in
  // it — every static asset, plus the file-shaped routes `favicon.ico`,
  // `robots.txt`, `sitemap.xml` and `llms.txt`. No page segment in this app
  // contains a dot, which is what makes that last rule safe.
  matcher: ["/((?!api/|_next/|.*\\..*).*)"],
};
