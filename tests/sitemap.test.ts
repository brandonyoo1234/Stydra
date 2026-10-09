/**
 * The sitemap is the only thing we hand Google that nobody ever reads.
 *
 * It went out of every build claiming all eight pages had changed that minute
 * — `lastModified: new Date()`, on a list that declares the privacy policy
 * `changeFrequency: "yearly"` two properties later. Google's stated response to
 * a `lastmod` it can show to be wrong is to stop believing the value for the
 * whole site, so the cost lands on the pages that genuinely did change. And the
 * homepage was submitted as `https://stydra.xyz/` while the homepage itself
 * declares `rel="canonical" https://stydra.xyz`, which is the mismatch behind
 * "Submitted URL not selected as canonical".
 *
 * Neither of those shows up in a browser, in a typecheck or in a build. They
 * show up in Search Console weeks later, on the one property this product has.
 * So they are pinned here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { localDateKey } from "../lib/dates";
import { PUBLIC_PAGES, SITE_ORIGIN, canonicalUrl } from "../lib/public-pages";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

// ── the URL a page is ──────────────────────────────────────────────────────

test("the homepage is submitted as the URL it calls canonical, with no trailing slash", () => {
  assert.equal(canonicalUrl("/"), "https://stydra.xyz");
  // Next resolves `alternates.canonical: "/"` against metadataBase to the bare
  // origin, so this is the string that has to come back.
  assert.equal(canonicalUrl("/"), SITE_ORIGIN);
});

test("an inner page keeps its path", () => {
  assert.equal(canonicalUrl("/try"), "https://stydra.xyz/try");
  assert.equal(canonicalUrl("/vs/turbolearn"), "https://stydra.xyz/vs/turbolearn");
});

test("a trailing slash someone typed does not become a second URL", () => {
  // Two spellings of one page is the whole failure being prevented; it must not
  // be reintroduced by the way a path was written in the list.
  assert.equal(canonicalUrl("/try/"), canonicalUrl("/try"));
  assert.equal(canonicalUrl("//"), canonicalUrl("/"));
});

test("the origin carries no trailing slash of its own", () => {
  assert.ok(!SITE_ORIGIN.endsWith("/"), `${SITE_ORIGIN} would double the slash on every path`);
});

test("every public page is listed with a leading slash and no trailing one", () => {
  for (const { path } of PUBLIC_PAGES) {
    assert.ok(path.startsWith("/"), `${path} is not a route path`);
    assert.ok(path === "/" || !path.endsWith("/"), `${path} has a trailing slash`);
  }
});

test("no page is submitted twice", () => {
  const paths = PUBLIC_PAGES.map((p) => p.path);
  assert.equal(new Set(paths).size, paths.length, `duplicate path in ${paths.join(", ")}`);
});

// ── the date a page last changed ───────────────────────────────────────────

test("the sitemap does not stamp the build clock onto every page", () => {
  // The defect itself. A clock anywhere in either file means every deploy tells
  // Google that all eight pages changed again.
  for (const rel of ["app/sitemap.ts", "lib/public-pages.ts"]) {
    const code = withoutComments(read(rel));
    assert.doesNotMatch(code, /new Date\(/, `${rel} is reading a clock again`);
    assert.doesNotMatch(code, /Date\.now\(/, `${rel} is reading a clock again`);
  }
});

test("lastModified comes from the page's own recorded date", () => {
  const code = withoutComments(read("app/sitemap.ts"));
  assert.match(code, /lastModified: page\.updated,/);
});

test("every date is a plain day, not a fabricated timestamp", () => {
  // `new Date()` used to render as 2026-07-28T10:09:17.072Z. Millisecond
  // precision on a privacy policy is itself the tell that a build clock wrote
  // it, so the honest precision is the one a person can actually vouch for.
  for (const { path, updated } of PUBLIC_PAGES) {
    assert.match(updated, /^\d{4}-\d{2}-\d{2}$/, `${path}: ${updated} is not YYYY-MM-DD`);
  }
});

test("no page claims to have changed in the future", () => {
  // The later of the UTC day and the day where the suite runs: a page dated on
  // the owner's own morning in Seoul is not in the future because UTC has not
  // turned the page yet.
  const now = new Date();
  const utcDay = now.toISOString().slice(0, 10);
  const localDay = localDateKey(now);
  const today = localDay > utcDay ? localDay : utcDay;
  for (const { path, updated } of PUBLIC_PAGES) {
    assert.ok(updated <= today, `${path} says it changed on ${updated}, which is after ${today}`);
  }
});

test("every recorded date is a day that exists", () => {
  // "2026-07-32" matches the shape above and is not a date. A sitemap with an
  // unparseable lastmod is the same failure as a wrong one.
  for (const { path, updated } of PUBLIC_PAGES) {
    const parsed = new Date(`${updated}T00:00:00Z`);
    assert.ok(!Number.isNaN(parsed.getTime()), `${path}: ${updated} is not a real date`);
    assert.equal(parsed.toISOString().slice(0, 10), updated, `${path}: ${updated} rolled over`);
  }
});

// ── the crawl hints ────────────────────────────────────────────────────────

test("the legal pages are the ones we ask to be crawled least", () => {
  // Not cosmetic: a changeFrequency of "yearly" beside a lastmod that moved
  // this morning is the internal contradiction that makes the whole file look
  // generated. The two have to keep telling the same story.
  const byPath = new Map(PUBLIC_PAGES.map((p) => [p.path, p]));
  for (const p of ["/privacy", "/terms"]) {
    assert.equal(byPath.get(p)?.changeFrequency, "yearly", `${p} should be crawled yearly`);
  }
  assert.equal(byPath.get("/")?.changeFrequency, "weekly");
  assert.equal(byPath.get("/try")?.changeFrequency, "weekly");
});

test("the homepage and the demo outrank the legal pages", () => {
  const byPath = new Map(PUBLIC_PAGES.map((p) => [p.path, p.priority]));
  const home = byPath.get("/")!;
  const demo = byPath.get("/try")!;
  const legal = byPath.get("/privacy")!;
  assert.ok(home > demo, `homepage (${home}) should outrank /try (${demo})`);
  assert.ok(demo > legal, `/try (${demo}) should outrank /privacy (${legal})`);
});

test("every priority is inside the range a sitemap allows", () => {
  for (const { path, priority } of PUBLIC_PAGES) {
    assert.ok(priority > 0 && priority <= 1, `${path}: priority ${priority} is out of range`);
  }
});

// ── the two files that have to agree ───────────────────────────────────────

test("robots.txt points at the sitemap through the same origin", () => {
  // A domain change that missed this line would advertise a sitemap on the old
  // host, which is worse than advertising none.
  const code = withoutComments(read("app/robots.ts"));
  assert.match(code, /sitemap: canonicalUrl\("\/sitemap\.xml"\)/);
  assert.equal(canonicalUrl("/sitemap.xml"), `${SITE_ORIGIN}/sitemap.xml`);
});

// Whether a submitted page is one robots.txt forbids is asked in
// tests/crawl-contract.test.ts, which calls `app/robots.ts` rather than
// scraping its source and reads a rule as the prefix Googlebot reads it as.
// This file used to do it with a regex and an exact match on any rule without a
// trailing slash, which would have let a public page named /notesapp through
// the block written for /notes. Knowing how to match a robots rule belongs in
// exactly one place.

test("the sitemap builds its URLs through the canonical helper", () => {
  const code = withoutComments(read("app/sitemap.ts"));
  assert.match(code, /url: canonicalUrl\(page\.path\)/);
});

// Whether either file spells the origin out instead of reading it is asked in
// tests/site-origin.test.ts, over the whole tree rather than these two — which
// is where it belonged, because `metadataBase` in app/layout.tsx was the copy
// that mattered and this check was never pointed at it.
