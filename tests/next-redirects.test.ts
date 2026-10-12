/**
 * One origin, and the addresses a visitor guesses.
 *
 * Measured on main: `curl -sI https://www.stydra.xyz/auth` answered 200 with
 * the app, so www was a second origin with its own session, localStorage,
 * service worker and push subscription, while every reminder, push and share
 * link names the apex. And /login, /signin, /signup, /register and /pricing
 * answered 404 with a page whose two buttons lead to neither sign-in nor
 * prices. next.config.ts now redirects all of them.
 *
 * Measured on main again a wave later (curl GET, production): /en, /demo,
 * /plans, /faq, /help, /contact, /support, /about, /tos, /terms-of-service
 * and /privacy-policy each answered 404, /en being the one hreflang code with
 * no path while /es and the eight others answered 200. Eleven more rows.
 *
 * Resolved the way the server resolves `redirects()`: the first rule, in
 * order, whose source matches the path and whose `has` matches the request
 * (`matchHas` is Next's own; the source is compiled as `buildCustomRoute` in
 * node_modules/next/dist/server/lib/router-utils/filesystem.js compiles it:
 * strict, one optional trailing slash, case-insensitive).
 *
 * The rule that matters most is the one about what a redirect must NOT take:
 * they are checked before the filesystem, so a rule with no host condition
 * whose source names a page, a locale or /api replaces it for everybody.
 *
 * One `headers()` rule is held here too, being the same kind of promise about
 * an address: the five header logos are kept by the browser for a week.
 * Measured on main: `https://stydra.xyz/logo-224.webp` answered
 * `cache-control: public, max-age=0, must-revalidate`, a conditional round
 * trip on every hard load for the logo above the fold. Resolved as the server
 * resolves headers: every matching rule applies, a later one winning a key.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { matchHas } from "next/dist/shared/lib/router/utils/prepare-destination";
import { modifyRouteRegex } from "next/dist/lib/redirect-status";
import nextConfig, { APEX_ORIGIN, NAV_LOGOS, NAV_LOGO_CACHE, WWW_HOST } from "../next.config";
import { loginPath, signupPath } from "../lib/auth-intent";
import { LOCALES, localeHomePath } from "../lib/i18n/config";
import { SITE_ORIGIN, hreflangAlternates } from "../lib/public-pages";
import { withoutCssComments } from "./strip-comments";

const ROOT = path.resolve(__dirname, "..");
const APEX_HOST = new URL(SITE_ORIGIN).host;

type Rule = Awaited<ReturnType<NonNullable<typeof nextConfig.redirects>>>[number];

async function rules(): Promise<Rule[]> {
  assert.equal(typeof nextConfig.redirects, "function", "next.config.ts sets no redirects");
  assert.equal(nextConfig.experimental?.caseSensitiveRoutes, undefined, "routes became case-sensitive; resolve them that way here");
  assert.equal(nextConfig.basePath, undefined, "a basePath changes what every source means; resolve it here");
  return nextConfig.redirects!();
}

/** The rule that answers `pathname` on `host`, or null when the request reaches the app. */
async function redirectAt(pathname: string, host: string): Promise<Rule | null> {
  const req = { headers: { host } } as IncomingMessage;
  for (const rule of await rules()) {
    const match = getPathMatch(rule.source, { strict: true, removeUnnamedParams: true, regexModifier: (regex) => modifyRouteRegex(regex), sensitive: false });
    if (match(pathname) === false) continue;
    if ((rule.has || rule.missing) && matchHas(req, {}, rule.has, rule.missing) === false) continue;
    return rule;
  }
  return null;
}

/** Every address app/ answers, a dynamic segment filled in; route groups and private folders the way Next reads them. */
function appRoutes(dir = path.join(ROOT, "app"), prefix = ""): string[] {
  const out: string[] = [];
  const entries = readdirSync(dir, { withFileTypes: true });
  if (entries.some((e) => e.isFile() && /^(page|route)\.(tsx?|jsx?)$/.test(e.name))) out.push(prefix || "/");
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith("_")) continue;
    const group = /^\(.*\)$/.test(entry.name) || entry.name.startsWith("@");
    const segment = entry.name.startsWith("[") ? "x" : entry.name;
    out.push(...appRoutes(path.join(dir, entry.name), group ? prefix : `${prefix}/${segment}`));
  }
  return out;
}

const hostless = async () => (await rules()).filter((rule) => !rule.has && !rule.missing);

test("www is not a second origin: exactly one rule reads the host, it is first, and it is permanent", async () => {
  const all = await rules();
  const conditional = all.filter((rule) => rule.has || rule.missing);
  assert.equal(conditional.length, 1, "exactly one redirect may depend on the request");
  const [www] = conditional;
  assert.equal(all[0], www, "the www rule must be first, so no other rule answers on www before it");
  assert.equal(www.source, "/:path*");
  assert.equal(www.missing, undefined);
  assert.equal(www.has?.length, 1);
  assert.equal(www.has![0].type, "host");
  assert.equal(www.permanent, true);
  assert.equal(APEX_ORIGIN, SITE_ORIGIN, "www must lead to the origin every mail, push and share link names");
  assert.equal(www.destination, `${SITE_ORIGIN}/:path*`);
  assert.equal(WWW_HOST, `www.${APEX_HOST}`);
});

test("every path on www goes to the apex, whatever the host's case or port", async () => {
  for (const host of [WWW_HOST, WWW_HOST.toUpperCase(), `${WWW_HOST}:443`]) {
    for (const pathname of ["/", "/auth", "/upgrade", "/ko", "/si", "/pack/3f2b8c1e", "/api/health/ai", "/sw.js", "/login", "/pricing", "/no-such-page/at/all"]) {
      assert.equal((await redirectAt(pathname, host))?.destination, `${SITE_ORIGIN}/:path*`, `${host}${pathname} is still served on www`);
    }
  }
});

test("no other host is sent anywhere: the apex, a local server, a preview, and names that only look like www", async () => {
  const routes = appRoutes();
  assert.ok(routes.includes("/auth") && routes.includes("/upgrade") && routes.includes("/") && routes.some((r) => r.startsWith("/api/")), "app/ was not read");
  const hosts = [APEX_HOST, "localhost:3830", "127.0.0.1:3830", "stydra-abc123.vercel.app", "wwwxstydraxxyz", "wwwxstydra.xyz", `${WWW_HOST}.example.com`, `a.${WWW_HOST}`, `www2.${APEX_HOST}`];
  for (const host of hosts) {
    for (const pathname of [...routes, ...LOCALES.map(localeHomePath), "/sw.js", "/manifest.json", "/api/health/ai"]) {
      assert.equal(await redirectAt(pathname, host), null, `${host}${pathname} is redirected and should not be`);
    }
  }
});

test("the guessed addresses lead where the app's own links lead, temporarily", async () => {
  const expected: Record<string, string> = {
    "/login": loginPath(),
    "/signin": loginPath(),
    "/signup": signupPath(),
    "/register": signupPath(),
    "/pricing": "/upgrade",

    "/en": "/",
    "/demo": "/try",
    "/plans": "/upgrade",
    "/terms-of-service": "/terms",
    "/tos": "/terms",
    "/privacy-policy": "/privacy",
    "/faq": "/#faq",
    "/help": "/#faq",
    "/contact": "/feedback",
    "/support": "/feedback",
    "/about": "/",
  };
  const plain = await hostless();
  assert.deepEqual(plain.map((rule) => rule.source).sort(), Object.keys(expected).sort());
  for (const [source, destination] of Object.entries(expected)) {
    for (const pathname of [source, `${source}/`, source.toUpperCase()]) {
      const rule = await redirectAt(pathname, APEX_HOST);
      assert.ok(rule, `${pathname} is still a not-found page`);
      assert.equal(rule.destination, destination, `${pathname} leads to the wrong page`);
      assert.equal(rule.permanent, false, `${pathname} must not be remembered by a browser as moved for good`);
    }
    // Nothing under a guessed name is taken with it.
    assert.equal(await redirectAt(`${source}/anything`, APEX_HOST), null);
    assert.equal(await redirectAt(`${source}x`, APEX_HOST), null);
  }
});

test("a rule with no host condition takes no page, no locale and nothing under /api, and lands on a page that exists", async () => {
  const routes = new Set(appRoutes().map((route) => route.toLowerCase()));
  const top = new Set(readdirSync(path.join(ROOT, "app")).map((name) => name.replace(/\.[^.]+$/, "").toLowerCase()));
  const publicFiles = new Set(readdirSync(path.join(ROOT, "public")).map((name) => name.toLowerCase()));
  const plain = await hostless();
  const sources = new Set(plain.map((rule) => rule.source.toLowerCase()));
  assert.ok(plain.length > 0);
  for (const rule of plain) {
    assert.match(rule.source, /^\/[a-z0-9-]+$/, `${rule.source} must be one literal segment: a pattern can take pages nobody listed`);
    const name = rule.source.slice(1).toLowerCase();
    assert.ok(!routes.has(rule.source.toLowerCase()), `${rule.source} is a page`);
    assert.ok(!top.has(name), `${rule.source} names something in app/`);
    // The address a locale is served at, not its code: English is `/`, so /en is nobody's page.
    assert.ok(!LOCALES.some((locale) => localeHomePath(locale).toLowerCase() === rule.source.toLowerCase()), `${rule.source} is a locale's page`);
    assert.ok(name !== "api" && name !== "_next", `${rule.source} is reserved`);
    assert.ok(!publicFiles.has(name), `${rule.source} is a file in public/`);

    assert.ok(rule.destination.startsWith("/") && !rule.destination.startsWith("//"), `${rule.destination} leaves the site`);
    const [target, fragment, ...rest] = rule.destination.split("?")[0].split("#");
    assert.equal(rest.length, 0);
    assert.ok(existsSync(path.join(ROOT, "app", target, "page.tsx")), `${rule.destination} is not a page`);
    assert.ok(!sources.has(target.toLowerCase()), `${rule.source} leads to another redirect`);
    if (fragment !== undefined) {
      // The one fragment in the table is a section of the landing page, which `/` draws for a signed-out visitor.
      assert.equal(target, "/", `${rule.destination}: only the landing page's sections are known here`);
      const landing = readFileSync(path.join(ROOT, "app", "landing-page.tsx"), "utf8");
      assert.ok(landing.includes(`id="${fragment}"`), `${rule.destination} names a section the landing page does not have`);
    }
  }
});

test("/en is English's address typed out: it leads to /, which is where English lives and what hreflang names", async () => {
  assert.equal(localeHomePath("en"), "/");
  assert.ok(!existsSync(path.join(ROOT, "app", "en")), "app/en exists; the /en redirect would replace it for everybody");
  const alternates = hreflangAlternates();
  assert.equal(alternates.en, SITE_ORIGIN, "English's hreflang must stay the address that answers 200, not the one that redirects");
  for (const [code, url] of Object.entries(alternates)) assert.ok(!/\/en\/?$/.test(url), `hreflang ${code} names /en, a redirect`);
  assert.equal((await redirectAt("/en", APEX_HOST))?.destination, "/");
  // The nine other codes are pages and stay pages; nothing under /en is taken.
  for (const locale of LOCALES) {
    if (locale === "en") continue;
    assert.equal(await redirectAt(`/${locale}`, APEX_HOST), null, `/${locale} is redirected`);
  }
  for (const pathname of ["/en/try", "/en/upgrade", "/en-us", "/eng"]) assert.equal(await redirectAt(pathname, APEX_HOST), null, `${pathname} is redirected`);
});

test("an address nothing here answers stays a not-found page, and no rule is a real page under another case", async () => {
  for (const pathname of ["/blog", "/blog/", "/docs", "/careers"]) assert.equal(await redirectAt(pathname, APEX_HOST), null, `${pathname} is redirected and nothing answers it`);
  // Sources match case-insensitively, so a row for "/Try" would answer /try itself.
  for (const route of appRoutes()) {
    for (const pathname of [route, route.toUpperCase()]) assert.equal(await redirectAt(pathname, APEX_HOST), null, `${pathname} is a page and a redirect answers it`);
  }
});

/** Every header `pathname` is answered with, keys lower-cased: all matching rules apply, a later one wins a key. */
async function headersAt(pathname: string): Promise<Record<string, string>> {
  assert.equal(typeof nextConfig.headers, "function", "next.config.ts sets no headers");
  const out: Record<string, string> = {};
  for (const rule of await nextConfig.headers!()) {
    assert.ok(!rule.has && !rule.missing, `${rule.source} depends on the request; resolve that here`);
    const match = getPathMatch(rule.source, { strict: true, removeUnnamedParams: true, regexModifier: (regex) => modifyRouteRegex(regex), sensitive: false });
    if (match(pathname) === false) continue;
    for (const header of rule.headers) out[header.key.toLowerCase()] = header.value;
  }
  return out;
}

test("the five header logos are kept for a week, with the security headers still on them, and nothing else is", async () => {
  const css = withoutCssComments(readFileSync(path.join(ROOT, "app", "globals.css"), "utf8"));
  const drawn = [...new Set(css.match(/\/logo\d?-224\.webp/g))].sort();
  assert.deepEqual([...NAV_LOGOS].sort(), drawn, "the logos app/globals.css draws and the ones kept for a week are not the same files");
  assert.equal(NAV_LOGOS.length, 5);

  for (const logo of NAV_LOGOS) {
    assert.ok(existsSync(path.join(ROOT, "public", logo)), `${logo} is not in public/: a renamed logo keeps no cache rule`);
    const headers = await headersAt(logo);
    assert.equal(headers["cache-control"], NAV_LOGO_CACHE, `${logo} is asked for again on every hard load`);
    assert.equal(headers["x-content-type-options"], "nosniff");
    assert.equal(headers["x-frame-options"], "DENY");
    assert.ok(headers["content-security-policy"]);
    assert.equal(headers["referrer-policy"], "strict-origin-when-cross-origin");
  }

  const others = ["/logo.png", "/logo1.png", "/logo-224.webp.map", "/logo5-224.webp", "/logo-224xwebp", "/logo-224.webp/x", "/x/logo-224.webp", "/", "/try", "/auth", "/upgrade", "/ko", "/sw.js", "/manifest.json", "/api/health/ai", "/pack/3f2b8c1e"];
  for (const pathname of others) {
    const headers = await headersAt(pathname);
    assert.equal(headers["cache-control"], undefined, `${pathname} is given a Cache-Control and should keep the server's own`);
    assert.equal(headers["x-frame-options"], "DENY");
  }
});

test("a redrawn logo reaches every browser: a week, a month of stale-while-revalidate behind it, never immutable", () => {
  assert.deepEqual(NAV_LOGO_CACHE.split(",").map((part) => part.trim()), ["public", `max-age=${7 * 24 * 60 * 60}`, `stale-while-revalidate=${30 * 24 * 60 * 60}`]);
  assert.match(NAV_LOGO_CACHE, /max-age=604800/);
  assert.ok(!/immutable/i.test(NAV_LOGO_CACHE), "the names carry no hash; immutable would keep an old logo for good");
});

test("no other rule sets a Cache-Control, and the ones that do are literal file names: a pattern could cache a page or an API answer", async () => {
  const setters = (await nextConfig.headers!()).filter((rule) => rule.headers.some((header) => header.key.toLowerCase() === "cache-control"));
  assert.deepEqual(setters.map((rule) => rule.source).sort(), [...NAV_LOGOS].sort());
  for (const rule of setters) assert.match(rule.source, /^\/[a-z0-9-]+\.webp$/, `${rule.source} must be one literal file name`);
});
