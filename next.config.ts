import type { NextConfig } from "next";
import { LOCALES, localeHomePath } from "./lib/i18n/config";

/**
 * Security headers, set here rather than in a proxy so they cost nothing per
 * request — `headers()` is compiled into the route manifest, while a proxy is a
 * function invocation on every hit.
 *
 * Deliberately NOT a full Content-Security-Policy: Next inlines hydration data
 * as a script on every page, so a real `script-src` needs per-request nonces,
 * which needs a proxy, which is the cost this file is avoiding. The two CSP
 * directives here need no nonce and no allowlist, so they're free.
 */
const securityHeaders = [
  {
    // Clickjacking. `frame-ancestors` is the modern form; X-Frame-Options below
    // is for browsers that don't read CSP. Nothing in the app frames anything —
    // Lemon Squeezy checkout is a navigation, not an overlay — so DENY is safe.
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  // Stops a browser guessing that a user-uploaded file is HTML and running it.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Share links carry a pack id in the path; don't leak it to third parties.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    // Only features we actually use are granted, and only to our own origin.
    // `microphone` is the voice tutor and the lecture recorder; `camera` is the
    // capture="environment" input on /solve. Removing either breaks a feature —
    // check before you tighten. Unlisted features keep their browser default,
    // which is why `autoplay` (podcast + TTS) isn't named here.
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
  },
];

/**
 * The pages whose own address names somebody's work: a pack, a quiz, a share
 * link, an invite. The global policy above still sends a same-origin request
 * the whole address, and anything leaving the site only the origin; on these
 * the whole address goes nowhere at all, not even to our own routes, so no
 * request made from one of them — a script, an image, a link somebody pasted
 * into a card — carries the id in its Referer. Defence in depth: nothing on
 * them reads a same-origin referrer (the one reader of `document.referrer` is
 * the head script in lib/pixel-boot.ts, which reads it on the landing pages
 * that queue a PageView and only needs to know whether it names an id; no
 * route reads a Referer header), and the pixel already sends nothing from
 * them.
 *
 * Later entries win for the same header (node_modules/next/dist/docs/01-app/
 * 03-api-reference/05-config/01-next-config-js/headers.md), so these override
 * the global value on exactly these paths and every other header stays.
 * `:path+` needs a segment after the prefix, so /quiz — the quiz builder,
 * which names nobody's quiz — keeps the global policy. Next matches these
 * case-insensitively; an uppercase /PACK/<id> is a 404 that gets the stricter
 * policy too, which costs nothing. tests/referrer-policy.test.ts resolves them
 * the way the server does.
 */
const ID_IN_PATH = ["/pack/:path+", "/quiz/:path+", "/share/:path+", "/invite/:path+"];

/**
 * The language of each landing page's words, said in a response header.
 *
 * The served `<html lang>` is "en" on every page — the root layout is one
 * static shell, and lib/i18n/pre-hydration.ts corrects it in the browser — so
 * a crawler that runs no JavaScript (Bing, and Naver and Yandex through
 * IndexNow; the AI crawlers) reads /ko and /si as English pages. A header is
 * the one place a static page can state its language with no script: it is
 * compiled into the route manifest like the ones above, so the pages stay
 * prerendered. `/` is English. Built from `LOCALES`, so a language added to
 * the app is a header here; tests/locale-pages.test.ts checks every one.
 * Bare codes, the same ones the hreflang map uses.
 */
export const LANGUAGE_HEADERS = LOCALES.map((locale) => ({
  source: localeHomePath(locale),
  headers: [{ key: "Content-Language", value: locale }],
}));

/**
 * One origin, and the addresses a visitor guesses.
 *
 * **www.** `www.stydra.xyz` answered 200 with the whole app, which made it a
 * second origin — and everything a student owns in a browser is bound to the
 * origin: the Supabase session and every scoped key in localStorage, the
 * service worker, the push subscription. /auth builds its Google, reset and
 * confirmation returns from `window.location.origin`, so somebody who arrived
 * on www signed up on www, while every reminder mail, push and share link
 * names the apex (`SITE_ORIGIN` in lib/public-pages.ts), where they are signed
 * out with none of it. So www sends every path, query string kept, to the same
 * path on the apex, permanently. First in the list, so nothing below answers
 * on www before it. Next reads a `has` value as a regular expression matched
 * against the whole host, port dropped — hence the escaped dots.
 *
 * **Guessed paths.** /login, /signin, /signup, /register and /pricing are what
 * a visitor types and what an AI answer links; none exists here, and the
 * not-found page's two buttons lead to neither sign-in nor prices. They go
 * where the app's own links go — the destinations are `loginPath()` and
 * `signupPath()`'s output, pinned equal to them by
 * tests/next-redirects.test.ts rather than imported, so this file's load keeps
 * to the i18n config. Temporary, so a page that one day takes one of these
 * names is not shadowed by a browser's memory of a 308.
 *
 * The second block is the same insurance for the next addresses somebody
 * types. /en is the one hreflang code with no path of its own — English is
 * `/` (`localeHomePath`) — so a visitor who edits /es to /en gets the English
 * page. /demo is /try and /plans is /upgrade; the long names of the two legal
 * pages go to the short ones. /faq and /help go to the questions on the
 * landing page, whose `id="faq"` Next keeps in the Location header, so it is
 * still one hop. /contact and /support go to /feedback, the one way to write
 * to us that works signed out and needs no mail client; /about is the landing
 * page, there being no other page about Stydra. /blog stays a not-found page:
 * nothing here answers it. No case variant of a real page (/Try) may ever be
 * listed: sources match case-insensitively, so it would take the page itself.
 *
 * Checked before the filesystem and before proxy.ts (node_modules/next/dist/
 * docs/01-app/03-api-reference/05-config/01-next-config-js/redirects.md), and
 * compiled into the route manifest like `headers()` below, so no page turns
 * dynamic. A rule with no host condition must never name a route under app/,
 * a locale prefix or /api: the test reads app/ and `LOCALES` to hold that.
 */
export const APEX_ORIGIN = "https://stydra.xyz";
export const WWW_HOST = "www.stydra.xyz";

const GUESSED_PATHS = [
  { source: "/login", destination: "/auth" },
  { source: "/signin", destination: "/auth" },
  { source: "/signup", destination: "/auth?mode=signup" },
  { source: "/register", destination: "/auth?mode=signup" },
  { source: "/pricing", destination: "/upgrade" },

  { source: "/en", destination: "/" },
  { source: "/demo", destination: "/try" },
  { source: "/plans", destination: "/upgrade" },
  { source: "/terms-of-service", destination: "/terms" },
  { source: "/tos", destination: "/terms" },
  { source: "/privacy-policy", destination: "/privacy" },
  { source: "/faq", destination: "/#faq" },
  { source: "/help", destination: "/#faq" },
  { source: "/contact", destination: "/feedback" },
  { source: "/support", destination: "/feedback" },
  { source: "/about", destination: "/" },
];

/**
 * The header logo, kept by the browser for a week.
 *
 * Every screen draws one of these five files above the fold from CSS (`--logo`
 * and the four themes' in app/globals.css). A file in public/ is served with
 * `max-age=0`, so each hard load asked the server whether the logo had changed
 * before it could be drawn from cache: one conditional round trip per visit,
 * on a phone, for 6-8 kB that changes about never. For a week the browser now
 * asks nobody, and for thirty days after that it draws the copy it has while
 * it fetches a fresh one behind it.
 *
 * Not `immutable` and not a year: the names carry no hash, so a logo redrawn
 * over the same name has to reach every browser, and a week is how long that
 * may take. Literal paths rather than a pattern, so the rule can take nothing
 * nobody listed (logo.png, a sixth theme, a page). Next lets `headers()` set
 * Cache-Control on anything but its own hashed assets (node_modules/next/dist/
 * docs/01-app/03-api-reference/05-config/01-next-config-js/headers.md);
 * tests/next-redirects.test.ts resolves these the way the server does and
 * holds that each file exists and is one globals.css draws.
 */
export const NAV_LOGOS = ["/logo-224.webp", "/logo1-224.webp", "/logo2-224.webp", "/logo3-224.webp", "/logo4-224.webp"];
export const NAV_LOGO_CACHE = "public, max-age=604800, stale-while-revalidate=2592000";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host" as const, value: WWW_HOST.replaceAll(".", "\\.") }],
        destination: `${APEX_ORIGIN}/:path*`,
        permanent: true,
      },
      ...GUESSED_PATHS.map((rule) => ({ ...rule, permanent: false })),
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      ...ID_IN_PATH.map((source) => ({ source, headers: [{ key: "Referrer-Policy", value: "strict-origin" }] })),
      ...LANGUAGE_HEADERS,
      ...NAV_LOGOS.map((source) => ({ source, headers: [{ key: "Cache-Control", value: NAV_LOGO_CACHE }] })),
    ];
  },
};

export default nextConfig;
