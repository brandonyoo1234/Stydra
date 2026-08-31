/**
 * A link preview says which page it is a preview of, and it has to be that page.
 *
 * `og:url` is not decoration. Facebook, LinkedIn, Slack and iMessage read it as
 * the identity of the thing being shared — engagement is counted against that
 * URL, and it is the address the card links to — and Google lists it among the
 * signals it weighs when choosing a canonical. So it is a fact about one page,
 * and it was declared once for the whole app: `openGraph.url: SITE_ORIGIN` in
 * the root layout, the homepage's own address, sitting above every route.
 *
 * That is not a default a page falls back to, because Next does not merge
 * `openGraph` — a segment that declares one replaces the resolved block whole,
 * and leaves `url` null when it names none. So the site-wide URL reached
 * exactly the pages that wrote no `openGraph` of their own, which were
 * `/privacy` and `/terms`: both public, both submitted in the sitemap, both
 * declaring `rel="canonical"` at their own address. Each went out with a head
 * naming two different URLs for one page —
 *
 *     <link rel="canonical" href="https://stydra.xyz/terms"/>
 *     <meta property="og:url" content="https://stydra.xyz"/>
 *
 * — so the terms link pasted into a group chat unfurled as the homepage, and to
 * Search Console it is the "Submitted URL not selected as canonical" shape
 * lib/public-pages.ts already carries two docblocks about. `/auth` had it too.
 *
 * The rule this file holds the tree to, in both directions:
 *
 *  1. A page's `og:url` is that page's own canonical, rendered by the same call
 *     the sitemap and the structured data use — not a second string that has to
 *     be kept equal to it.
 *  2. A block that is not one page's may not name a URL at all. Silence is a
 *     true statement; the homepage's address on the terms page is not.
 *
 * Which is why the checks below are not a list of the eight pages. They are the
 * rule, run over a generated corpus of paths — depths, repeated segments, the
 * root, trailing slashes someone typed — and then over the tree as text, so a
 * ninth page cannot state someone else's address.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import sitemap from "../app/sitemap";
import {
  PUBLIC_PAGES,
  SITE_NAME,
  SITE_ORIGIN,
  canonicalUrl,
  shareMeta,
  type PageShare,
} from "../lib/public-pages";
import { block, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { localeHomePath, type Locale } from "../lib/i18n/config";

// ── a corpus of paths, not a list of pages ─────────────────────────────────

/** Deterministic, so a failure is the same failure on the next run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

/** Segments that look like this app's: real ones, a locale, a year, a letter. */
const SEGMENTS = [
  "try",
  "privacy",
  "terms",
  "vs",
  "turbolearn",
  "pdf-to-flashcards",
  "free-flashcard-maker",
  "youtube-to-notes",
  "es",
  "ja",
  "2026",
  "a",
  "study-guide",
  "notes",
];

type Case = {
  /** The path as someone wrote it, trailing slashes and all. */
  path: string;
  /** The one page it names — the path with any trailing slashes taken off. */
  normal: string;
  depth: number;
  share: PageShare;
};

/**
 * Paths a page could plausibly be at, including the two shapes that broke the
 * homepage before: the root, whose canonical collapses to the bare origin, and
 * a trailing slash, which is a second spelling of one page and must not become
 * a second URL.
 */
function corpus(): Case[] {
  const next = rng(20260818);
  const seen = new Set<string>();
  const out: Case[] = [];
  while (out.length < 160) {
    const depth = Math.floor(next() * 5);
    const parts: string[] = [];
    for (let i = 0; i < depth; i++) parts.push(SEGMENTS[Math.floor(next() * SEGMENTS.length)]);
    const normal = depth ? `/${parts.join("/")}` : "/";
    const path = next() < 0.3 ? `${normal === "/" ? "" : normal}${"/".repeat(1 + Math.floor(next() * 3))}` : normal;
    if (seen.has(path)) continue;
    seen.add(path);
    const i = out.length;
    // Distinct per case, so a card carrying the wrong page's words is visible
    // rather than lost in eight copies of the same sentence.
    out.push({
      path,
      normal,
      depth,
      share: {
        path,
        title: `Headline ${i} for ${normal}`,
        description: `What page ${i} is, in a sentence.`,
        ...(i % 2 ? { tweet: `Page ${i}, shorter.` } : {}),
      },
    });
  }
  return out;
}

const CASES = corpus();

test("the corpus reaches the shapes the rule is about", () => {
  // A guard on the generator, not on the app: every assertion below is only
  // worth what the corpus exercises, and a seed change that quietly stopped
  // producing roots or trailing slashes would leave the two cases that have
  // actually broken untested while everything still passed.
  assert.ok(CASES.length >= 140, `only ${CASES.length} cases`);
  const normals = new Set(CASES.map((c) => c.normal));
  assert.ok(normals.size >= 60, `only ${normals.size} distinct pages — the paths are repeating`);
  const depths = new Set(CASES.map((c) => c.depth));
  assert.ok(depths.size >= 4, `only ${depths.size} distinct depths: ${[...depths].join(",")}`);
  const trailing = CASES.filter((c) => c.path !== c.normal);
  assert.ok(trailing.length >= 10, `only ${trailing.length} paths carry a trailing slash`);
  // Two spellings of one page, which is the case the sitemap's homepage bug was.
  const spellings = new Map<string, number>();
  for (const c of CASES) spellings.set(c.normal, (spellings.get(c.normal) ?? 0) + 1);
  assert.ok([...spellings.values()].filter((n) => n > 1).length >= 5, "no page is spelled two ways");
  assert.ok(CASES.some((c) => c.normal === "/"), "the root is not in the corpus");
  assert.ok(CASES.filter((c) => c.share.tweet).length >= 10, "nothing sets a shorter tweet");
  assert.ok(CASES.filter((c) => !c.share.tweet).length >= 10, "everything sets a shorter tweet");
});

test("a page's og:url is the page's own address", () => {
  for (const { share, normal } of CASES) {
    const { openGraph } = shareMeta(share);
    // Absolute, on this site, and the root collapses to the bare origin — the
    // string Next resolves `alternates.canonical: "/"` to. A relative `url`
    // would resolve against metadataBase to `https://stydra.xyz/`, the trailing
    // slash `canonicalUrl` exists to keep out, on the page it costs most.
    assert.equal(openGraph.url, canonicalUrl(normal), `${share.path}: og:url is not this page`);
    assert.ok(openGraph.url.startsWith(`${SITE_ORIGIN}/`) || openGraph.url === SITE_ORIGIN);
    assert.doesNotMatch(openGraph.url, /\/$/, `${share.path}: og:url carries a trailing slash`);
    assert.equal(new URL(openGraph.url).pathname, normal);
    assert.equal(openGraph.url === SITE_ORIGIN, normal === "/", `${share.path}: root-ness disagrees`);
  }
});

test("the canonical and the og:url are two renderings of one path", () => {
  // Not two strings that happen to match. The defect was a head that named the
  // page twice and named two pages.
  for (const { share } of CASES) {
    const meta = shareMeta(share);
    assert.equal(meta.alternates.canonical, share.path);
    assert.equal(canonicalUrl(meta.alternates.canonical), meta.openGraph.url, `${share.path}: head names two URLs`);
  }
});

test("no page's card claims another page's URL", () => {
  // Injective over pages, and constant over spellings of one page: distinct
  // pages must get distinct URLs (the failure was every card claiming one), and
  // `/try` and `/try/` must get the same one.
  const byUrl = new Map<string, Set<string>>();
  for (const { share, normal } of CASES) {
    const url = shareMeta(share).openGraph.url;
    (byUrl.get(url) ?? byUrl.set(url, new Set()).get(url)!).add(normal);
  }
  for (const [url, pages] of byUrl) {
    assert.equal(pages.size, 1, `${url} is claimed by ${[...pages].join(" and ")}`);
  }
  assert.equal(byUrl.size, new Set(CASES.map((c) => c.normal)).size, "two pages share a preview URL");
  assert.ok(byUrl.size >= 60, `only ${byUrl.size} distinct og:urls — something is answering with a constant`);
});

test("a card signs itself, whatever the page forgot to say", () => {
  // The other half of the same trap. A child's `openGraph` replaces the root
  // layout's rather than merging into it, so the five pages that wrote
  // `{ title, description, url }` went out with no og:site_name and no og:type
  // at all — inherited from nowhere, because there is no inheriting. No caller
  // writes them, so no caller can leave them out.
  for (const { share } of CASES) {
    const { openGraph, twitter } = shareMeta(share);
    assert.equal(openGraph.siteName, SITE_NAME);
    assert.equal(openGraph.type, "website");
    assert.equal(openGraph.title, share.title);
    assert.equal(openGraph.description, share.description);
    assert.equal(twitter.card, "summary_large_image");
    assert.equal(twitter.title, share.title);
    // The shorter line where there is one, the page's own description where
    // there isn't — never the other page's, and never empty.
    assert.equal(twitter.description, share.tweet ?? share.description);
    assert.ok(twitter.description.length > 0);
  }
});

// ── the tree, as text ──────────────────────────────────────────────────────

/** `app/try/layout.tsx` → `/try`, `app/page.tsx` → `/`. */
const routeOf = (rel: string) => rel.replace(/^app/, "").replace(/\/(page|layout)\.tsx$/, "") || "/";

/**
 * Which file states each path, from the calls that state one.
 *
 * Two builders, not one. `shareMeta` takes the path directly and is what every
 * page with a single address uses. The translated landing pages go through
 * `localeLandingMetadata`, which takes the locale and derives the path from it
 * — because those pages also have to declare the other nine as alternates, and
 * a `languages` map is not something `shareMeta` has any business knowing about
 * (see lib/public-pages.ts). Either way the address is derived from one
 * argument rather than typed, which is the property this file is about; a page
 * that spelled its own URL out would appear in neither scan and fail below as a
 * submitted page that states nothing.
 */
function declared(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (path: string, rel: string) => out.set(path, [...(out.get(path) ?? []), rel]);
  for (const [rel, raw] of sources()) {
    if (!rel.startsWith("app/")) continue;
    const code = withoutComments(raw);
    for (const m of code.matchAll(/shareMeta\(\{\s*path:\s*"([^"]+)"/g)) add(m[1], rel);
    for (const m of code.matchAll(/localeLandingMetadata\("([^"]+)"\)/g)) {
      add(localeHomePath(m[1] as Locale), rel);
    }
  }
  return out;
}

test("every public page states its own address, and only its own", () => {
  const found = declared();
  assert.deepEqual(
    [...found.keys()].sort(),
    PUBLIC_PAGES.map((p) => p.path).sort(),
    "a page states a share URL the sitemap doesn't submit, or a submitted page states none"
  );
  for (const [path, files] of found) {
    assert.equal(files.length, 1, `${path} is stated in ${files.join(" and ")}`);
    // The file that says it is the file Next renders at it. This is what stops
    // one page's metadata naming another page's URL.
    assert.equal(routeOf(files[0]), path, `${files[0]} claims to be ${path}`);
  }
});

test("the sitemap submits the URL the card advertises", () => {
  // Three renderings of one path — <loc>, rel=canonical, og:url — reached by
  // three different code paths, checked against each other rather than against
  // a string typed here.
  const entries = sitemap();
  assert.equal(entries.length, PUBLIC_PAGES.length);
  for (const [path, files] of declared()) {
    const share = shareMeta({ path, title: "t", description: "d" });
    const entry = entries.find((e) => e.url === share.openGraph.url);
    assert.ok(entry, `${files[0]} advertises ${share.openGraph.url}, which the sitemap does not submit`);
  }
});

/**
 * The one block in the app that is above every page, and so is nobody's.
 * Pinned by name and by reason: a URL here is every page's `og:url` at once,
 * which is how the homepage's address ended up on the terms page.
 */
const NOT_A_PAGE = "app/layout.tsx";

/** Every `openGraph: {…}` literal under `app/`, as [file, block]. */
function openGraphBlocks(): [string, string, number][] {
  const out: [string, string, number][] = [];
  for (const [rel, raw] of sources()) {
    if (!rel.startsWith("app/")) continue;
    const code = withoutComments(raw);
    for (const m of code.matchAll(/openGraph:\s*\{/g)) {
      const open = code.indexOf("{", m.index);
      out.push([rel, block(code, open), open]);
    }
  }
  return out;
}

test("the site-wide block names no page", () => {
  const blocks = openGraphBlocks().filter(([rel]) => rel === NOT_A_PAGE);
  assert.equal(blocks.length, 1, `${NOT_A_PAGE} declares ${blocks.length} openGraph blocks`);
  assert.doesNotMatch(
    blocks[0][1],
    /\burl\s*:/,
    `${NOT_A_PAGE} states a page's own URL sitewide — every page that writes no openGraph of its own then ships it as theirs, beside a canonical that says otherwise`
  );
  // And it is still the fallback it is meant to be, so this doesn't pass by the
  // block having been deleted.
  assert.match(blocks[0][1], /siteName:/);
});

test("every other openGraph names the URL of the page whose canonical sits beside it", () => {
  // The dynamic share route writes its own — it has no path known ahead of
  // time. The rule is the same one `shareMeta` obeys: `og:url` is
  // `canonicalUrl` of the very expression the canonical two lines up uses, so
  // the two cannot drift into naming different pages.
  let checked = 0;
  for (const [rel, body, open] of openGraphBlocks()) {
    if (rel === NOT_A_PAGE) continue;
    const before = withoutComments(src(rel)).slice(Math.max(0, open - 400), open);
    const canonical = [...before.matchAll(/alternates:\s*\{\s*canonical:\s*([^,}]+)[,}]/g)].pop()?.[1].trim();
    assert.ok(canonical, `${rel}: an openGraph block with no canonical beside it`);
    assert.match(
      body.replace(/\s+/g, " "),
      new RegExp(`url: canonicalUrl\\(${canonical.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)`),
      `${rel}: og:url is not canonicalUrl(${canonical})`
    );
    checked++;
  }
  assert.ok(checked >= 3, `only ${checked} hand-written openGraph blocks — the scan stopped finding them`);
});

test("nothing spells a share URL out by hand", () => {
  // Every `og:url` in the app comes from `canonicalUrl`, so a domain change is
  // one line — and so a page cannot type a neighbour's address into its own
  // card. `lib/public-pages.ts` is where the call lives.
  for (const [rel, body] of openGraphBlocks()) {
    const url = body.replace(/\s+/g, " ").match(/url:\s*([^,}]+)/)?.[1];
    if (!url) continue;
    assert.match(url, /^canonicalUrl\(/, `${rel}: og:url is written out rather than resolved`);
  }
  const helper = withoutComments(src("lib/public-pages.ts"));
  // Anchored on the builder by name. Searching from the file's first `return {`
  // walked into `shareMeta`'s return *type* — `openGraph: { url: string }` — the
  // moment another exported function above it happened to return an object
  // literal, and a type annotation contains no `canonicalUrl` call to find. The
  // failure read as "the builder stopped resolving the path" on a builder that
  // had not been touched.
  const builder = helper.indexOf("export function shareMeta");
  assert.ok(builder > 0, "lib/public-pages.ts no longer exports shareMeta");
  const body = helper.indexOf("return {", builder);
  const open = helper.indexOf("{", helper.indexOf("openGraph:", body));
  assert.match(
    block(helper, open).replace(/\s+/g, " "),
    /url: canonicalUrl\(share\.path\)/,
    "the one builder no longer resolves the page's own path"
  );
});
