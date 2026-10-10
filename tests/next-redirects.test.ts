/**
 * One origin, and the five addresses a visitor guesses.
 *
 * Measured on main: `curl -sI https://www.stydra.xyz/auth` answered 200 with
 * the app, so www was a second origin with its own session, localStorage,
 * service worker and push subscription, while every reminder, push and share
 * link names the apex. And /login, /signin, /signup, /register and /pricing
 * answered 404 with a page whose two buttons lead to neither sign-in nor
 * prices. next.config.ts now redirects all of them.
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
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { matchHas } from "next/dist/shared/lib/router/utils/prepare-destination";
import { modifyRouteRegex } from "next/dist/lib/redirect-status";
import nextConfig, { APEX_ORIGIN, WWW_HOST } from "../next.config";
import { loginPath, signupPath } from "../lib/auth-intent";
import { LOCALES } from "../lib/i18n/config";
import { SITE_ORIGIN } from "../lib/public-pages";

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
    for (const pathname of [...routes, ...LOCALES.map((locale) => `/${locale}`), "/sw.js", "/manifest.json", "/api/health/ai"]) {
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
    assert.ok(!(LOCALES as readonly string[]).includes(name), `${rule.source} is a locale`);
    assert.ok(name !== "api" && name !== "_next", `${rule.source} is reserved`);
    assert.ok(!publicFiles.has(name), `${rule.source} is a file in public/`);

    assert.ok(rule.destination.startsWith("/") && !rule.destination.startsWith("//"), `${rule.destination} leaves the site`);
    const target = rule.destination.split("?")[0];
    assert.ok(existsSync(path.join(ROOT, "app", target, "page.tsx")), `${rule.destination} is not a page`);
    assert.ok(!sources.has(target.toLowerCase()), `${rule.source} leads to another redirect`);
  }
});
