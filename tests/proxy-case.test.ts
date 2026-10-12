/**
 * A page's address typed with a capital letter.
 *
 * Page routes match by exact case, so /Try was a not-found page while /try is
 * the demo at the top of the funnel; a phone keyboard capitalises the first
 * letter of an address retyped from a video caption. next.config.ts cannot
 * answer it (a redirect source matches case-insensitively and would take the
 * page itself), so proxy.ts does, for a literal list of first segments.
 *
 * What is pinned here: the listed names redirect in one permanent hop with the
 * query kept; only the first segment is ever rewritten, because what follows
 * one (a share id, an invite token, a pack id) is case-sensitive; a lowercase
 * address takes the path it took before, consent cookie included; and every
 * listed name is a page that exists.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { LOCALES } from "../lib/i18n/config";
import { CASE_TYPED_PAGES, config, proxy } from "../proxy";

const ROOT = path.resolve(__dirname, "..");
const ORIGIN = "https://stydra.xyz";

const at = (pathAndQuery: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`${ORIGIN}${pathAndQuery}`, { headers }));

/** Where a redirect leads, as path + query; null when the request passes through. */
function redirectOf(pathAndQuery: string): { status: number; to: string } | null {
  const res = at(pathAndQuery);
  const location = res.headers.get("location");
  if (location === null) return null;
  const url = new URL(location);
  assert.equal(url.origin, ORIGIN, `${pathAndQuery} was sent to another host`);
  return { status: res.status, to: `${url.pathname}${url.search}` };
}

test("a page typed with a capital answers with one permanent redirect to the page, query kept", () => {
  const rows: [string, string][] = [
    ["/Try?utm_source=x", "/try?utm_source=x"],
    ["/TRY", "/try"],
    ["/tRy", "/try"],
    ["/Upgrade", "/upgrade"],
    ["/Auth?mode=signup", "/auth?mode=signup"],
    ["/Auth?next=%2Fpack%2FAbC&mode=signup", "/auth?next=%2Fpack%2FAbC&mode=signup"],
    ["/Si", "/si"],
    ["/DE", "/de"],
    ["/Dashboard", "/dashboard"],
    ["/Upload", "/upload"],
    ["/PDF-to-Flashcards", "/pdf-to-flashcards"],
    ["/Try/", "/try/"],
  ];
  for (const [typed, page] of rows) {
    assert.deepEqual(redirectOf(typed), { status: 308, to: page }, `${typed} did not redirect to ${page}`);
  }
});

test("every listed name redirects from its capitalised and its upper-case form", () => {
  for (const name of CASE_TYPED_PAGES) {
    for (const typed of [name[0].toUpperCase() + name.slice(1), name.toUpperCase()]) {
      assert.deepEqual(redirectOf(`/${typed}`), { status: 308, to: `/${name}` }, `/${typed}`);
    }
  }
});

test("only the first segment is lowercased: what follows it is kept byte for byte", () => {
  assert.deepEqual(redirectOf("/Try/AbC123?Ref=XyZ"), { status: 308, to: "/try/AbC123?Ref=XyZ" });
  assert.deepEqual(redirectOf("/Notes/ToKeN/"), { status: 308, to: "/notes/ToKeN/" });
  assert.deepEqual(redirectOf("/Review?Pack=AbC&utm_content=Reel7"), { status: 308, to: "/review?Pack=AbC&utm_content=Reel7" });
  assert.deepEqual(redirectOf("/Si/Try"), { status: 308, to: "/si/Try" });
});

test("a lowercase address passes through as it did, with the consent cookie", () => {
  for (const pathname of ["/try", "/", "/si", "/upgrade", "/auth?mode=signup", "/try/", "/pdf-to-flashcards"]) {
    const res = at(pathname, { "x-vercel-ip-country": "DE" });
    assert.equal(res.status, 200, `${pathname} got a non-200`);
    assert.equal(res.headers.get("location"), null, `${pathname} was redirected`);
    assert.equal(res.headers.get("x-middleware-rewrite"), null, `${pathname} was rewritten`);
    assert.equal(res.headers.get("x-middleware-next"), "1", `${pathname} is no longer NextResponse.next()`);
    assert.equal(res.headers.getSetCookie().length, 1, `${pathname} lost its consent cookie`);
  }
});

test("an id, a token and a name that is not listed are never touched", () => {
  const untouched = [
    // Case-sensitive tails behind a lowercase segment.
    "/share/AbC123",
    "/invite/ToKeN",
    "/pack/XyZ",
    "/pack/XyZ?Tab=Quiz",
    // Dynamic routes are not listed, whatever case their first segment is in.
    "/Share/AbC123",
    "/Invite/ToKeN",
    "/Pack/XyZ",
    // Nothing answers these (tests/next-redirects.test.ts keeps /blog unanswered).
    "/Blog",
    "/Nonsense",
    "/TRYING",
    "/Tr",
    "/EN",
    // A listed name that is not the first segment.
    "/vs/Try",
    "/pack/Try",
    // An empty first segment, and the two forms a capital can hide in.
    "//",
    "//Try",
    "/%54ry",
    "/Try%2F",
    "/İ",
  ];
  for (const pathname of untouched) {
    const res = at(pathname);
    assert.equal(res.headers.get("location"), null, `${pathname} was redirected to ${res.headers.get("location")}`);
    assert.equal(res.status, 200, `${pathname} got a non-200 from the proxy`);
  }
});

test("a redirect carries no cookie: the page it leads to sets it", () => {
  const res = at("/Try?region=eu", { "x-vercel-ip-country": "DE" });
  assert.equal(res.status, 308);
  assert.deepEqual(res.headers.getSetCookie(), []);
  // And the page it leads to still honours the override that rode along.
  const landed = new URL(res.headers.get("location")!);
  const next = proxy(new NextRequest(landed));
  assert.equal(next.status, 200);
  assert.equal(next.headers.getSetCookie().length, 1);
});

test("every listed name is lowercase, one segment, and a page that exists under app/", () => {
  assert.ok(CASE_TYPED_PAGES.length > 0, "the list is empty");
  assert.equal(new Set(CASE_TYPED_PAGES).size, CASE_TYPED_PAGES.length, "a name is listed twice");
  for (const name of CASE_TYPED_PAGES) {
    assert.match(name, /^[a-z][a-z0-9-]*$/, `${name} is not a lowercase single segment`);
    const dir = path.join(ROOT, "app", name);
    assert.ok(existsSync(path.join(dir, "page.tsx")), `app/${name}/page.tsx does not exist`);
    // The directory listing is read rather than trusted to the path above: on
    // a case-insensitive disk app/Try would "exist" for a route named try.
    assert.ok(readdirSync(path.join(ROOT, "app")).includes(name), `app/ has no entry spelled ${name}`);
  }
});

test("the list holds the funnel's pages and every locale home but English's", () => {
  for (const name of ["try", "auth", "upgrade", "upload", "dashboard", "terms", "privacy"]) {
    assert.ok(CASE_TYPED_PAGES.includes(name), `${name} is not listed`);
  }
  for (const locale of LOCALES) {
    // /en is a redirect row in next.config.ts, which already matches any case.
    assert.equal(CASE_TYPED_PAGES.includes(locale), locale !== "en", `locale ${locale}`);
  }
  // A dynamic route's first segment has no page of its own; its tail is an id.
  for (const name of ["share", "invite", "pack", "api", "_next"]) {
    assert.ok(!CASE_TYPED_PAGES.includes(name), `${name} is listed`);
  }
});

test("the matcher hands a capitalised page to the proxy", () => {
  assert.equal(config.matcher.length, 1);
  const pattern = new RegExp(`^${config.matcher[0]}$`);
  for (const pathname of ["/Try", "/TRY", "/Upgrade", "/Auth", "/Si"]) {
    assert.ok(pattern.test(pathname), `${pathname} never reaches the proxy`);
  }
});
