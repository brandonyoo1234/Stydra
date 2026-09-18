/**
 * Every page on disk has an answer to "should Google have this?", written down.
 *
 * There are exactly two answers. A page is in `PUBLIC_PAGES` — submitted in the
 * sitemap, with a lastmod and a priority — or it declares
 * `robots: { index: false }`. Today every one of the 33 routes is one or the
 * other, and nothing in the repo said so, because both halves are things a
 * person has to remember to write.
 *
 * Forgetting is the default in both directions, and both cost:
 *
 *  - **A new app screen with no noindex** ships indexable. These pages prerender
 *    as static shells, so what Google gets is a sign-in wall or an empty
 *    dashboard under the brand — a soft 404 on the property, which is the same
 *    class of Search Console error this repo has already been burned by twice
 *    (see the docblocks in lib/public-pages.ts). Twenty-two routes carry that
 *    noindex today and every one of them was added by hand.
 *
 *  - **A new marketing page missing from `PUBLIC_PAGES`** is never submitted.
 *    It stays crawlable, so it is found eventually through an internal link, but
 *    with no lastmod and no priority and on Google's schedule rather than ours.
 *    This branch exists to add pages of exactly that kind.
 *
 * The third rule here is the one that was actually broken. `/quiz` sat behind
 * the sign-in gate while robots.txt said `/quiz/` — a prefix that covers
 * `/quiz/[id]` and stops one character short of the picker screen above it. It
 * was the only route in the tree a signed-out visitor could not use and a
 * crawler could still fetch.
 *
 * Nothing here restates a list. The routes come off disk, the rules come from
 * calling `app/robots.ts`, the submitted set comes from `PUBLIC_PAGES`, and the
 * gate is `needsSession` itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import robotsTxt from "../app/robots";
import { PUBLIC_PAGES } from "../lib/public-pages";
import { LIBRARY_LISTED, LIBRARY_PATH, libraryRobots } from "../lib/public-library";
import { needsSession } from "../lib/protected-routes";
import { routesOnDisk } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

/**
 * Every route, with the files whose `metadata` reaches it: its own page, then
 * each layout from its folder up to `app/`.
 *
 * Walked off disk rather than rebuilt from the URL. A route group — `app/(x)/y`
 * — is `/y` in a browser, so a path-to-folder guess would look for
 * `app/y/layout.tsx` and miss the layout that actually applies. There are no
 * groups today; there is also nothing stopping one, and a walk that quietly
 * stops finding the declaration it exists to find is a test that passes by
 * looking at less.
 *
 * The route list this produces is checked against `routesOnDisk` below, so the
 * two walkers cannot drift into disagreeing about what a route is.
 */
function routeMetadata(): { route: string; files: string[] }[] {
  const out: { route: string; files: string[] }[] = [];
  const walk = (dir: string, urlPath: string, above: string[]) => {
    const here = existsSync(join(dir, "layout.tsx")) ? [join(dir, "layout.tsx"), ...above] : above;
    if (existsSync(join(dir, "page.tsx"))) {
      out.push({ route: urlPath || "/", files: [join(dir, "page.tsx"), ...here] });
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name === "api" || entry.name.startsWith("_")) continue;
      if (entry.name.startsWith("(")) { walk(join(dir, entry.name), urlPath, here); continue; }
      walk(join(dir, entry.name), `${urlPath}/${entry.name}`, here);
    }
  };
  walk(join(ROOT, "app"), "", []);
  return out.sort((a, b) => a.route.localeCompare(b.route));
}

const ROUTES = routeMetadata();

/** Where a route says not to index it, or null if nothing on its chain does. */
function noindexedIn(files: string[]): string | null {
  for (const f of files) {
    if (/index:\s*false/.test(withoutComments(readFileSync(f, "utf8")))) return f.slice(ROOT.length + 1);
  }
  return null;
}

/** What the nearest `index: false` says about following the links out. */
function followsFrom(files: string[]): boolean | null {
  for (const f of files) {
    const m = withoutComments(readFileSync(f, "utf8")).match(/index:\s*false,\s*follow:\s*(true|false)/);
    if (m) return m[1] === "true";
  }
  return null;
}

/**
 * The Disallow rules, from calling the route rather than reading its text.
 *
 * `rules` is one object or several, and each `disallow` is one string or
 * several — all four shapes are legal and the type says so, so all four are
 * handled. A regex over the source would have read the list this file is
 * written on, which is the list, but only while it stays spelled that way.
 */
const DISALLOW: string[] = (() => {
  const { rules } = robotsTxt();
  return (Array.isArray(rules) ? rules : [rules]).flatMap((r) =>
    typeof r.disallow === "string" ? [r.disallow] : (r.disallow ?? [])
  );
})();

/**
 * Would a crawler be told to leave this path alone?
 *
 * A Disallow is a prefix, not a path segment and not an exact match: `/notes`
 * blocks `/notesapp` as well as `/notes`. Read here the way Googlebot reads it,
 * because the direction that matters is a public page silently blocked by a
 * rule written for something else — and a laxer reading is a guard that says
 * nothing while it happens.
 */
const crawlBlocked = (path: string) => DISALLOW.some((rule) => path.startsWith(rule));

// ── The walk is looking at what it claims to look at ───────────────────────

test("both walkers agree about what the routes are", () => {
  assert.deepEqual(ROUTES.map((r) => r.route), routesOnDisk());
  assert.ok(ROUTES.length > 30, `only found ${ROUTES.length} routes — the walk is wrong`);
  assert.ok(DISALLOW.length > 20, `only found ${DISALLOW.length} disallow rules — the read is wrong`);
  // Every route resolves at least one file, or "no noindex found" below would
  // mean "nothing was read" rather than "nothing says so".
  for (const { route, files } of ROUTES) assert.ok(files.length >= 2, `${route} has no layout above it`);
});

// ── Every page has an answer, and only one ─────────────────────────────────

/**
 * The routes whose answer is a value rather than a sentence in a file.
 *
 * `/library` is a directory of curated packs, and whether it should be indexed
 * is the same question as whether it has anything on it — so it states its
 * `robots` as `libraryRobots()` and lib/public-pages.ts submits it on the same
 * condition. A regex over the source can read neither, and worse, would go on
 * passing while the two drifted apart. The test below asks both at runtime,
 * which is what this one was approximating.
 */
const DATA_DRIVEN = new Set<string>([LIBRARY_PATH]);

test("every page is either submitted to Google or told not to be indexed", () => {
  const submitted = new Set(PUBLIC_PAGES.map((p) => p.path));
  for (const { route, files } of ROUTES) {
    if (DATA_DRIVEN.has(route)) continue;
    const noindex = noindexedIn(files);
    if (submitted.has(route)) {
      assert.equal(
        noindex,
        null,
        `${route} is in the sitemap and ${noindex} says not to index it — that is Search Console's "Submitted URL marked noindex"`
      );
      continue;
    }
    assert.ok(
      noindex,
      `${route} is neither in PUBLIC_PAGES nor noindexed: add it to lib/public-pages.ts, or give it a layout with robots: { index: false } like the other ${ROUTES.length - PUBLIC_PAGES.length - 1}`
    );
  }
});

test("the library is submitted exactly when it has something to list", () => {
  // The two halves the exemption above takes out of the text-reading rule, put
  // back as one statement. Either direction is a real Search Console error on a
  // property that has already collected two: a page in the sitemap that lists
  // nothing is the soft 404, and a shelf full of packs that the sitemap never
  // names is the traffic that simply never arrives.
  assert.equal(
    PUBLIC_PAGES.some((p) => p.path === LIBRARY_PATH),
    LIBRARY_LISTED,
    LIBRARY_LISTED
      ? `${LIBRARY_PATH} lists packs and is not in PUBLIC_PAGES`
      : `${LIBRARY_PATH} has nothing on it and is being submitted anyway`
  );
  assert.equal(libraryRobots().index, LIBRARY_LISTED, `${LIBRARY_PATH}'s robots disagree with its own shelf`);
  // Fetchable and unindexed while it is empty is only worth anything if a
  // crawler can still walk out of it to the pages that ask for the sale — the
  // same rule the share and invite routes are held to at the bottom of this file.
  assert.equal(libraryRobots().follow, true, `${LIBRARY_PATH} is a dead end`);
  // And the route is really there, so this cannot start passing by asking about
  // a page nobody has written.
  assert.ok(ROUTES.some((r) => r.route === LIBRARY_PATH), `${LIBRARY_PATH} has no page`);
});

test("nothing is submitted that isn't a page any more", () => {
  // The other direction of the same rot. A renamed or deleted page still listed
  // in PUBLIC_PAGES submits a 404 to Google, which is an error against the
  // property rather than against the page.
  const routes = new Set(ROUTES.map((r) => r.route));
  for (const { path } of PUBLIC_PAGES) {
    assert.ok(routes.has(path), `the sitemap submits ${path}, which has no page`);
  }
});

test("a dynamic route is never one we submit", () => {
  // `/pack/[id]` is not a URL. A sitemap entry has to be a concrete address, so
  // a route with a segment in brackets can only ever be in the noindex half.
  for (const { path } of PUBLIC_PAGES) {
    assert.doesNotMatch(path, /\[/, `${path} is a route pattern, not a URL a crawler can fetch`);
  }
});

// ── robots.txt and the route tree ──────────────────────────────────────────

test("nothing behind the sign-in gate costs a crawl", () => {
  // A page that answers a signed-out request with a redirect has nothing for a
  // crawler to read, so fetching it is budget spent on a shell. The gate is
  // `needsSession` itself, so this cannot fall behind the list it reads.
  for (const { route } of ROUTES) {
    if (!needsSession(route)) continue;
    assert.ok(crawlBlocked(route), `${route} needs a session and robots.txt still invites a crawler in`);
  }
});

test("no rule blocks a path that no longer exists", () => {
  // A stale rule is how a real page gets blocked later: the folder is reused,
  // and nothing reads a robots.txt back. `/api/` is the one entry that is not a
  // page.
  for (const rule of DISALLOW) {
    if (rule === "/api/") continue;
    assert.ok(
      ROUTES.some(({ route }) => route.startsWith(rule)),
      `robots.txt disallows ${rule}, which matches no route`
    );
  }
});

test("nothing we ask Google to crawl is a page we told it to skip", () => {
  // Submitting a URL and disallowing it are the two halves of one Search
  // Console error, and both lists are in this repo. Lived in
  // tests/sitemap.test.ts, over a regex across the source and an exact match on
  // rules without a trailing slash — which would have passed a public page
  // named `/notesapp` straight into the block written for `/notes`.
  for (const { path } of PUBLIC_PAGES) {
    assert.ok(!crawlBlocked(path), `${path} is in the sitemap and disallowed by robots.txt`);
  }
});

test("a page a crawler may fetch but not index still lets it follow the way out", () => {
  // Three pages are deliberately fetchable and deliberately unindexed: /auth, so
  // a crawler that lands on the sign-in form can walk back to the marketing
  // pages, and the share and invite routes, because a Disallow would kill the
  // link preview in the group chat a pack was shared into — the note in
  // app/robots.ts spells that out. `follow: false` on any of them throws away
  // the only reason to let them be fetched at all. On a blocked page it is
  // unobservable, so it isn't asked.
  const fetchable = ROUTES.filter(({ route, files }) => noindexedIn(files) && !crawlBlocked(route));
  assert.ok(fetchable.length >= 3, `only ${fetchable.length} fetchable noindex routes — the filter is wrong`);
  // Named, because these are the two a Disallow once silently took the preview
  // from — /invite/ sat on the list until its head learned to name the pack.
  for (const route of ["/share/[share_id]", "/invite/[token]"]) {
    assert.ok(fetchable.some((r) => r.route === route), `${route} is blocked from crawlers, so a pasted link previews as a bare URL`);
  }
  for (const { route, files } of fetchable) {
    assert.equal(followsFrom(files), true, `${route} is fetchable, unindexed, and nofollow — a dead end`);
  }
});
