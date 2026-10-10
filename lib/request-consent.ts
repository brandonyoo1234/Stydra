import { CONSENT_COOKIE, consentFrom, consentRequiredIn, REGION_CONSENT_REQUIRED } from "@/lib/funnel";

/**
 * The consent rule of lib/funnel.ts, answered by a server route from the
 * request in front of it.
 *
 * The browser refuses to send an event without consent, and that covers the
 * rows the browser writes. It covers nothing a route writes on its own: a
 * refusal logged by /api/try is decided and stored on the server, and no
 * client code stands between the visitor and that row. This is the question
 * such a route asks first.
 *
 * Nothing the *body* claims is consulted: a client that says "I consented" is
 * saying nothing. The three inputs are the request's own: the cookie the
 * browser sends back, the `Sec-GPC` header, and `x-vercel-ip-country` read
 * fresh rather than through the region cookie proxy.ts writes, because the
 * header is the platform's and the cookie is the client's to withhold. An EEA
 * visitor whose browser drops cookies has no region cookie and no stored
 * answer, and the header is the only thing left that knows to treat them as
 * pending.
 *
 * Two routes ask it. /api/events asks before it reads the body, where the cost
 * of being wrong is a report to Meta that cannot be withdrawn: a page cached
 * from before the strip shipped, a hand-made POST, a browser whose stored
 * answer was lost between the head script and the beacon. /api/try asks before
 * it logs a refusal. Both import this function, and
 * tests/try-refusal-consent.test.ts fails a route that grows a rule of its own.
 */
export function requestConsent(request: Request): "granted" | "denied" | "pending" {
  const jar = request.headers.get("cookie") ?? "";
  const found = jar
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${CONSENT_COOKIE}=`));
  return consentFrom({
    stored: found ? found.slice(CONSENT_COOKIE.length + 1) : null,
    region: consentRequiredIn(request.headers.get("x-vercel-ip-country"))
      ? REGION_CONSENT_REQUIRED
      : null,
    // The header spelling of `navigator.globalPrivacyControl`. Only "1".
    gpc: request.headers.get("sec-gpc") === "1",
  });
}
