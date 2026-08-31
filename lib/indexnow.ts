/**
 * IndexNow — telling Bing, Yandex, Seznam and Naver that a page exists,
 * instead of waiting to be crawled.
 *
 * Google is the search engine this site cares about and the one IndexNow does
 * not include. The reason to do it anyway is that Bing's index is not only
 * Bing's: it is what Copilot searches, what DuckDuckGo serves, and — the part
 * that matters for a product students ask an assistant about — one of the
 * indexes behind ChatGPT's browsing. A page Bing has never fetched cannot be
 * cited by any of them, and the default path to being fetched is to wait for a
 * crawler that has no reason to prioritise a domain with no history.
 *
 * The protocol is a single POST. There is no account, no dashboard and no
 * verification step beyond hosting a file whose name is the key, which is the
 * whole reason this is worth doing before the Bing Webmaster Tools sign-in
 * that has been sitting on the plan: this needs nothing from the owner.
 *
 * **Two things here are load-bearing and easy to break.**
 *
 *  - **The key file's name is the key.** `public/a75b…5890.txt` contains
 *    `a75b…5890` and nothing else. Rename either half and every submission
 *    from this host is rejected as unowned — silently, because the API answers
 *    202 first and validates afterwards. `tests/indexnow.test.ts` reads the
 *    file off disk and compares it to the constant, which is the only check
 *    that would notice.
 *
 *  - **The URL list is derived, not typed.** Same rule as the sitemap and
 *    llms.txt: a submission list written by hand is right on the day it is
 *    written, and the failure is invisible — the pages left off are simply
 *    never announced, and nothing anywhere reports a page that wasn't sent.
 *    Every URL comes from `PUBLIC_PAGES` through `canonicalUrl`, so the
 *    submission and the sitemap cannot disagree about what this site publishes.
 *
 * Submitting a URL is a request, not an instruction: the engines re-crawl on
 * their own schedule and may ignore a host that submits pages that haven't
 * changed. So this is a script run after a deploy that adds or edits a page —
 * `npm run indexnow` — and deliberately not something the build fires on every
 * push.
 */
import { PUBLIC_PAGES, SITE_ORIGIN, canonicalUrl } from "./public-pages";

/**
 * The shared key, and the name of the file that proves we own this host.
 *
 * Generated once, hardcoded rather than read from the environment: it is not a
 * secret — it is served at a public URL by design, and it has to be, because
 * the file being publicly readable is the entire ownership proof. Putting it in
 * an env var would hide the one value a reader needs to check the file against
 * while protecting nothing.
 */
export const INDEXNOW_KEY = "a75b0c2d8cdd112b64666c5a793d5890";

/** Where the key file is served from — `public/` is the site root. */
export const INDEXNOW_KEY_PATH = `/${INDEXNOW_KEY}.txt`;

/** The endpoint. Any participating engine shares a submission with the rest. */
export const INDEXNOW_ENDPOINT = "https://api.indexnow.org/IndexNow";

/** Every URL this site publishes, in sitemap order. */
export function submittedUrls(): string[] {
  return PUBLIC_PAGES.map((page) => canonicalUrl(page.path));
}

/**
 * The POST body.
 *
 * `host` is the bare hostname and `keyLocation` an absolute URL — the two
 * fields the spec spells differently, and getting `host` wrong by sending the
 * origin is the documented way to have a submission rejected for URLs that
 * "do not belong to the host".
 */
export function indexNowBody(): {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
} {
  return {
    host: new URL(SITE_ORIGIN).host,
    key: INDEXNOW_KEY,
    keyLocation: `${SITE_ORIGIN}${INDEXNOW_KEY_PATH}`,
    urlList: submittedUrls(),
  };
}
