/**
 * Every route this app writes down is a page that exists.
 *
 * Nothing checked that. A URL is a string, so a typo, a renamed directory or a
 * page that was planned and never built all typecheck, lint, build and deploy,
 * and the first report is a student on a 404.
 *
 * One had been shipping for months. `NAV_ITEMS` in app/loading-wrapper.tsx put
 * a "Quiz" tab in the mobile bottom bar pointing at `/quiz`, and `app/quiz`
 * holds only `[id]/` — a quiz is always a quiz *of a pack*. So one of the four
 * tabs every signed-in student sees on a phone opened a 404, from the day the
 * bar shipped. `/quiz` was in PROTECTED_ROUTES the whole time, and the guard on
 * that list passed it: the gate matches a route's children, which is right for
 * a gate and useless for a link.
 *
 * Two hand-written lists carry the same risk with no UI to notice it in.
 * PUBLIC_PAGES is submitted to Google, where a 404 is an error against the
 * property rather than a page. SIBLINGS in components/UseCasePage.tsx is the
 * cross-link between the search landing pages, whose entire job is catching a
 * stranger who has never heard of Stydra.
 *
 * And four links are `#fragment`s whose target `id` lives in a different file
 * from the CTA — `/#pricing` is written on `/vs/turbolearn` and both use-case
 * CTAs, and the section it scrolls to is in app/landing-page.tsx. Renaming that
 * section silently turns the conversion links on the funnel's landing pages
 * into links that go nowhere.
 *
 * Only literal paths are checked. `/pack/${id}` is a template and its shape is
 * the route's; what this catches is the half that was written by hand.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { sources, src, routesOnDisk } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { PUBLIC_PAGES } from "../lib/public-pages";

const ROOT = join(import.meta.dirname, "..");
const ROUTES = routesOnDisk();

/** Does `path` name a page? `[id]` matches one segment, as Next resolves it. */
function resolves(path: string): boolean {
  return ROUTES.some((route) =>
    route === path ||
    (route.includes("[") &&
      new RegExp(`^${route.replace(/\[[^\]]+\]/g, "[^/]+")}$`).test(path))
  );
}

/**
 * Every absolute path written as a literal, as [path, the files writing it].
 *
 * `href: "…"` is in here for the two arrays — SIBLINGS and NAV_ITEMS — that
 * hold their links as data rather than as JSX, which is exactly why a grep for
 * `href="/quiz"` found nothing while the tab was broken.
 */
function writtenPaths(): Map<string, Set<string>> {
  const patterns = [
    /href="(\/[^"]*)"/g,
    /href=\{"(\/[^"]*)"\}/g,
    /href: "(\/[^"]*)"/g,
    /\.(?:push|replace)\("(\/[^"]*)"/g,
    /redirect\("(\/[^"]*)"/g,
  ];
  const found = new Map<string, Set<string>>();
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (const pattern of patterns) {
      for (const m of code.matchAll(pattern)) {
        // A query or a fragment is not part of the route: /auth?redirect=/claim
        // and /#pricing both resolve to a page named by what comes first.
        const path = m[1].split(/[?#]/)[0] || "/";
        if (!found.has(path)) found.set(path, new Set());
        found.get(path)!.add(rel);
      }
    }
  }
  return found;
}

const WRITTEN = writtenPaths();

// ── the links ──────────────────────────────────────────────────────────────

test("every path written by hand is a page or a file that exists", () => {
  const dead: string[] = [];
  for (const [path, files] of WRITTEN) {
    // Anything with an extension is a file served out of public/, not a route:
    // the favicon and the apple-touch icon are both written this way, and a
    // missing one is a 404 on every page in the app rather than on one.
    const asset = /\.[a-z0-9]+$/i.test(path);
    const ok = asset ? existsSync(join(ROOT, "public", path.slice(1))) : resolves(path);
    if (!ok) dead.push(`${path} ← ${[...files].sort().join(", ")}`);
  }
  assert.deepEqual(dead.sort(), [], "these links go nowhere");
});

test("the sweep for those links actually finds them", () => {
  // A guard that scans nothing passes. These are the counts at the time it was
  // written; the floor is what stops a broken pattern from going quiet.
  assert.ok(WRITTEN.size >= 25, `only found ${WRITTEN.size} distinct paths`);
  assert.ok(WRITTEN.has("/try"), "the demo link is the one every public page carries");
  assert.ok(WRITTEN.has("/quiz"), "the nav tab that was a 404 is written as data, not JSX");
});

test("the bottom nav's tabs all open a page", () => {
  // Stated on its own because this is the one that shipped broken, and because
  // the failure above would name a path without naming the bar it is in.
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  const items = [...code.matchAll(/\{ href: "(\/[^"]*)", icon:/g)].map((m) => m[1]);
  assert.ok(items.length >= 5, `only parsed ${items.length} nav items`);
  for (const href of items) assert.ok(resolves(href), `the bottom nav's ${href} tab is a 404`);
});

// ── the two lists nothing renders a 404 for ────────────────────────────────

test("every page submitted to Google is a page", () => {
  for (const { path } of PUBLIC_PAGES) {
    assert.ok(resolves(path), `${path} is in the sitemap and has no page`);
    // And a concrete one. `/pack/[id]` would resolve, and submitting a route
    // pattern as a URL is a 404 the moment a crawler asks for it literally.
    assert.ok(!path.includes("["), `${path} is a route pattern, not a URL`);
  }
});

test("every cross-link between the landing pages is a page", () => {
  const code = withoutComments(src("components/UseCasePage.tsx"));
  const list = code.match(/const SIBLINGS = \[[\s\S]*?\n\];/);
  assert.ok(list, "SIBLINGS moved — the cross-links are no longer where this reads them");
  const hrefs = [...list[0].matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 5, `only parsed ${hrefs.length} siblings`);
  for (const href of hrefs) assert.ok(resolves(href), `SIBLINGS links ${href}, which has no page`);
});

// ── the fragments ──────────────────────────────────────────────────────────

/** Every `id="…"` in a file, which is every anchor a fragment can land on. */
const idsIn = (rel: string) => new Set([...src(rel).matchAll(/id="([^"]+)"/g)].map((m) => m[1]));

test("every link to a section on the homepage lands on one", () => {
  // `/#pricing` is written on /vs/turbolearn and twice on every use-case page.
  // The section is in app/landing-page.tsx, which renders `/`, so renaming it
  // there breaks the conversion link on all four pages and nowhere else.
  const home = idsIn("app/landing-page.tsx");
  const dead: string[] = [];
  for (const [rel, raw] of sources()) {
    for (const m of withoutComments(raw).matchAll(/href="\/#([^"]+)"/g)) {
      if (!home.has(m[1])) dead.push(`${rel}: /#${m[1]}`);
    }
  }
  assert.deepEqual(dead.sort(), [], "no section on the homepage carries that id");
});

test("every link to a section of the page you're on lands on one", () => {
  const dead: string[] = [];
  for (const [rel, raw] of sources()) {
    const ids = new Set([...raw.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    for (const m of withoutComments(raw).matchAll(/href="#([^"]+)"/g)) {
      // The skip link is the exception, and deliberately: it targets the
      // `id="main"` that every screen's own <main> carries, not the wrapper's.
      if (m[1] === "main") continue;
      if (!ids.has(m[1])) dead.push(`${rel}: #${m[1]}`);
    }
  }
  assert.deepEqual(dead.sort(), [], "nothing in the same file carries that id");
});

test("the fragment sweep finds the nav and the policy contents", () => {
  const nav = [...withoutComments(src("app/landing-page.tsx")).matchAll(/href="#([^"]+)"/g)];
  assert.ok(nav.length >= 8, `only found ${nav.length} anchors on the landing page`);
  const policy = [...withoutComments(src("app/privacy/page.tsx")).matchAll(/href="#([^"]+)"/g)];
  assert.ok(policy.length >= 15, `only found ${policy.length} anchors in the privacy contents`);
});

// ── the picker that closed the 404 ─────────────────────────────────────────

test("the quiz picker does not offer a quiz on a pack with no cards", () => {
  // The quiz prompt is every card joined into one string, so an empty pack asks
  // the model about nothing — a request that spends the student's quota and can
  // only come back with no questions. Both places offering a quiz check first.
  const picker = withoutComments(src("app/quiz/page.tsx"));
  assert.match(picker, /count === 0 \?/, "the picker links every pack again, empty or not");
  assert.match(picker, /href=\{`\/quiz\/\$\{pack\.id\}`\}/);
  const pack = withoutComments(src("app/pack/[id]/page.tsx"));
  assert.match(
    pack,
    /flashcards\.length > 0 && \(\s*<Link href=\{`\/quiz\/\$\{id\}`\}/,
    "the pack screen's quiz button no longer checks it has cards to quiz on",
  );
});
