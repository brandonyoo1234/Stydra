/**
 * The consent gate: one state, three readers, and the edge that seeds it.
 *
 * The rule is `consentFrom` in lib/funnel.ts and everything else is a reading
 * of it — the ES5 transcription in the head script (held to it in
 * tests/pixel-boot.test.ts), the client-side `readConsent` (in
 * tests/funnel-pixel-crawler.test.ts), and the server's own re-derivation in
 * app/api/events/route.ts (in tests/funnel-log.test.ts). This file covers the
 * rule itself and the proxy that tells a browser which regime it is in.
 *
 * The proxy is worth testing for a reason that has nothing to do with privacy:
 * a matcher that catches one path too many makes a static page dynamic, and
 * this app's build gate is 75/75 prerendered pages — the marketing routes an
 * advert lands on are all in that count. So the exclusions are asserted here
 * rather than discovered in a build log.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";

import {
  CONSENT_REQUIRED_COUNTRIES,
  consentFrom,
  consentRequiredIn,
  REGION_CONSENT_REQUIRED,
  REGION_COOKIE,
} from "../lib/funnel";
import { config, proxy } from "../proxy";

// ── The rule ───────────────────────────────────────────────────────────────

test("outside the EEA, with nothing stored, the answer is yes", () => {
  // The state ~100% of this campaign's audience is in, and the one every
  // number in META-ADS-RUNBOOK.md was measured under.
  assert.equal(consentFrom({}), "granted");
  assert.equal(consentFrom({ stored: null, region: null }), "granted");
  assert.equal(consentFrom({ region: "us" }), "granted");
});

test("an EEA visitor with no answer is pending, not granted", () => {
  assert.equal(consentFrom({ region: REGION_CONSENT_REQUIRED }), "pending");
  assert.equal(consentFrom({ region: REGION_CONSENT_REQUIRED, stored: "" }), "pending");
});

test("a stored answer is the answer, wherever they are", () => {
  assert.equal(consentFrom({ stored: "granted", region: REGION_CONSENT_REQUIRED }), "granted");
  assert.equal(consentFrom({ stored: "denied", region: null }), "denied");
  assert.equal(consentFrom({ stored: "denied", region: REGION_CONSENT_REQUIRED }), "denied");
});

test("Global Privacy Control denies, and an explicit grant outranks it", () => {
  assert.equal(consentFrom({ gpc: true }), "denied");
  assert.equal(consentFrom({ gpc: true, region: REGION_CONSENT_REQUIRED }), "denied");
  // A person who pressed Accept on this site said something more specific than
  // a browser default said on their behalf.
  assert.equal(consentFrom({ gpc: true, stored: "granted" }), "granted");
});

test("nothing else in the cookie is an answer", () => {
  // The cookie is not HttpOnly, so its value is whatever anyone put there.
  for (const junk of ["yes", "true", "1", "GRANTED", " granted", "denied ", "{}"]) {
    assert.equal(consentFrom({ stored: junk }), "granted", junk);
    assert.equal(consentFrom({ stored: junk, region: REGION_CONSENT_REQUIRED }), "pending", junk);
  }
});

// ── The country list ───────────────────────────────────────────────────────

test("the list is the EEA plus the UK, and nowhere else", () => {
  for (const inside of ["DE", "FR", "GB", "IE", "IT", "ES", "PL", "NO", "IS", "LI"]) {
    assert.ok(consentRequiredIn(inside), `${inside} is not on the list`);
  }
  // The countries this funnel's traffic actually comes from, none of which
  // needs asking first — a list that crept over them would cost the campaign
  // its measurement for no legal reason at all.
  for (const outside of ["US", "IN", "KR", "LK", "CA", "AU", "BR", "JP", "CH", "TR"]) {
    assert.equal(consentRequiredIn(outside), false, `${outside} was treated as EEA`);
  }
  assert.equal(CONSENT_REQUIRED_COUNTRIES.length, 31, "27 EU + IS/LI/NO + GB");
  assert.equal(new Set(CONSENT_REQUIRED_COUNTRIES).size, 31, "a country is listed twice");
});

test("a missing or malformed country is not an EEA country", () => {
  for (const junk of [null, undefined, "", "  ", "DEU", "de-DE", "XX"]) {
    assert.equal(consentRequiredIn(junk), false, JSON.stringify(junk) ?? "undefined");
  }
  // The header's own casing is not something to depend on.
  assert.ok(consentRequiredIn("de"));
  assert.ok(consentRequiredIn(" GB "));
});

// ── The matcher ────────────────────────────────────────────────────────────

/**
 * The matcher as a regex.
 *
 * Next runs it through path-to-regexp; the pattern here is a bare regular
 * expression inside one capture group, which path-to-regexp passes through, so
 * evaluating it directly answers the same question. Anything more faithful
 * would mean importing Next's own matcher compiler into a unit test.
 */
const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

test("the proxy runs on pages and on nothing else", () => {
  for (const page of ["/", "/try", "/auth", "/claim", "/onboarding", "/upgrade", "/de", "/vs/turbolearn", "/pack/9d1e"]) {
    assert.ok(matches(page), `${page} is a page and the proxy would skip it`);
  }
  for (const skipped of [
    "/api/events",
    "/api/try",
    "/_next/static/chunks/main.js",
    "/_next/image",
    "/favicon.ico",
    "/robots.txt",
    "/sitemap.xml",
    "/llms.txt",
    "/icon.png",
    "/manifest.webmanifest",
  ]) {
    assert.equal(matches(skipped), false, `${skipped} would get a Set-Cookie it has no use for`);
  }
});

// ── The proxy ──────────────────────────────────────────────────────────────

const at = (url: string, headers: Record<string, string> = {}, cookie?: string) =>
  proxy(new NextRequest(url, { headers: cookie ? { ...headers, cookie } : headers }));

const setCookies = (res: { headers: Headers }) => res.headers.getSetCookie();
const regionCookie = (res: { headers: Headers }) =>
  setCookies(res).find((c) => c.startsWith(`${REGION_COOKIE}=`));

test("a German visitor is marked, and the cookie is one the head script can read", () => {
  const cookie = regionCookie(at("https://stydra.xyz/try", { "x-vercel-ip-country": "DE" }));
  assert.ok(cookie, "an EEA visitor was not marked");
  assert.match(cookie, new RegExp(`^${REGION_COOKIE}=${REGION_CONSENT_REQUIRED};`));
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /Max-Age=86400/i, "the region should age out in a day, not a year");
  assert.match(cookie, /SameSite=lax/i);
  // Load-bearing: the pre-hydration script reads this with `document.cookie`.
  assert.doesNotMatch(cookie, /HttpOnly/i, "the script that has to read this cannot");
  assert.match(cookie, /; Secure/i);
});

test("a visitor already marked is not re-marked on every page", () => {
  // A Set-Cookie on every response is a header a shared cache has to reason
  // about, and this one would say what it already said.
  const res = at("https://stydra.xyz/try", { "x-vercel-ip-country": "DE" }, `${REGION_COOKIE}=eu`);
  assert.deepEqual(setCookies(res), []);
  // A cookie holding something else is corrected rather than trusted.
  const fixed = at("https://stydra.xyz/try", { "x-vercel-ip-country": "DE" }, `${REGION_COOKIE}=us`);
  assert.ok(regionCookie(fixed), "a wrong region cookie was left in place");
});

test("an American visitor is marked with nothing at all", () => {
  const res = at("https://stydra.xyz/try", { "x-vercel-ip-country": "US" });
  assert.deepEqual(setCookies(res), [], "the audience this campaign buys was handed a cookie");
});

test("someone who left the EEA stops being asked", () => {
  const res = at("https://stydra.xyz/", { "x-vercel-ip-country": "US" }, `${REGION_COOKIE}=eu`);
  const cookie = regionCookie(res);
  assert.ok(cookie, "the stale region cookie was left in place");
  assert.match(cookie, /Max-Age=0|Expires=Thu, 01 Jan 1970/i, "the cookie was not cleared");
});

test("no country header means no opinion, in either direction", () => {
  // Local development, and any host that does not geolocate. Writing nothing
  // leaves the default, which is granted; clearing would undo a real answer.
  assert.deepEqual(setCookies(at("http://localhost:3000/try")), []);
  assert.deepEqual(setCookies(at("http://localhost:3000/try", {}, `${REGION_COOKIE}=eu`)), []);
});

test("the dev override is how the strip gets tested without a VPN", () => {
  const on = regionCookie(at("http://localhost:3000/try?region=eu"));
  assert.ok(on, "?region=eu did not mark the visitor");
  assert.match(on, new RegExp(`^${REGION_COOKIE}=${REGION_CONSENT_REQUIRED};`));
  // Not Secure on plain http, or the development browser refuses to store it.
  assert.doesNotMatch(on, /; Secure/i);

  const off = regionCookie(at("http://localhost:3000/try?region=us", {}, `${REGION_COOKIE}=eu`));
  assert.ok(off, "?region=us did not clear the cookie");
  assert.match(off, /Max-Age=0|Expires=Thu, 01 Jan 1970/i);
});

test("the override beats the header, which is the point of it", () => {
  const res = at("https://stydra.xyz/try?region=eu", { "x-vercel-ip-country": "US" });
  assert.ok(regionCookie(res), "an override on a real deployment did nothing");
});

test("the proxy rewrites nothing and redirects nobody", () => {
  // The whole static-page claim rests on this: a rewrite or a redirect here
  // would take the marketing routes off the prerender list.
  for (const country of ["DE", "US", undefined]) {
    const res = at(
      "https://stydra.xyz/",
      country ? { "x-vercel-ip-country": country } : {},
    );
    assert.equal(res.status, 200, `${country ?? "no country"} got a non-200 from the proxy`);
    assert.equal(res.headers.get("location"), null, "the proxy redirected somebody");
    assert.equal(res.headers.get("x-middleware-rewrite"), null, "the proxy rewrote a page");
  }
});
