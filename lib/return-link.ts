import { urlWithLangParam, type Locale } from "@/lib/i18n/config";
import { signInHref } from "@/lib/safe-path";

/**
 * The address the webview strip's "Copy link" puts on the clipboard.
 *
 * For a visitor with no account it is the page they are on, whole, with the
 * language written in: the query string is what keeps the pasted page in
 * signup mode, headed for /claim and attributed to the advert.
 *
 * For a signed-in student it is the sign-in page, with that same address as
 * where signing in returns to. The strip tells them their sign-in lives in
 * this app and to copy the link to come back in Safari or Chrome — and the
 * browser they paste it into has no session. The page's own address there is
 * a private screen opened by a stranger: `/pack/902` answered "This pack
 * belongs to someone's account" with a button to /try, to the person who had
 * just finished studying it. /review happened to bounce to the sign-in form by
 * itself; the pack page, the one the finish strip sits on, did not.
 *
 * `lang` goes on both addresses. On the outer one so the form is in their
 * language in a browser whose storage has never heard of them, and on the
 * inner one because that is what this link always carried: the reader may
 * have arrived on `?lang=si` and then picked English, and the stale parameter
 * would otherwise ride back in inside the redirect.
 *
 * No token, ever: `signInHref` takes a path and a query and nothing else, and
 * the hash is dropped on the way through. The one press that carries the
 * account across is lib/handoff.ts, and it never touches the clipboard.
 *
 * /auth itself is left alone — a sign-in page that returns to the sign-in page
 * is a loop — and so is anything that will not parse, for the same reason
 * `urlWithLangParam` gives its input back: a link beats no link.
 */
export function copyLinkFor(href: string, locale: Locale, signedIn: boolean): string {
  const own = urlWithLangParam(href, locale);
  if (!signedIn) return own;
  try {
    const url = new URL(own);
    if (url.pathname === "/auth" || url.pathname.startsWith("/auth/")) return own;
    return urlWithLangParam(`${url.origin}${signInHref(`${url.pathname}${url.search}`)}`, locale);
  } catch {
    return own;
  }
}
