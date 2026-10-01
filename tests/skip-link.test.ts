/**
 * The first tab stop, and the landmark it jumps to.
 *
 * Every screen in this app opens with the same block of chrome: the wordmark,
 * a link or two, the language selector, the theme picker — and on a phone a
 * bottom nav underneath. A keyboard user tabbed through all of it again on
 * every single navigation before reaching anything on the page, and a screen
 * reader user had no landmark to jump to instead.
 *
 * The landing page had a skip link and a `<main id="main" tabIndex={-1}>` from
 * an earlier pass. Thirty-two other screens had neither, which is the failure
 * mode of a per-page rule: one file adopts it and the rest never hear about it.
 * So the link moved into `app/loading-wrapper.tsx`, which wraps every route,
 * and this file is what stops the target drifting out from under it.
 *
 * WCAG 2.4.1 (Bypass Blocks) is Level A — the floor, not the polish.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { src, sources, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { DEFAULT_LOCALE, LOCALES } from "../lib/i18n/config";

const WRAPPER = "app/loading-wrapper.tsx";

/**
 * Route files that render no `<main>` of their own, and the file that renders
 * it for them. A new one has to be added here, which is the point: the entry
 * is what proves somebody checked rather than assumed.
 */
const DELEGATES: Record<string, string> = {
  "app/page.tsx": "app/landing-page.tsx",
  "app/free-flashcard-maker/page.tsx": "components/UseCasePage.tsx",
  "app/pdf-to-flashcards/page.tsx": "components/UseCasePage.tsx",
  "app/youtube-to-notes/page.tsx": "components/UseCasePage.tsx",
  "app/powerpoint-to-flashcards/page.tsx": "components/UseCasePage.tsx",
  "app/handwritten-notes-to-flashcards/page.tsx": "components/UseCasePage.tsx",
  "app/share/[share_id]/page.tsx": "app/share/[share_id]/SharePackView.tsx",
  // Split the same way: the server page reads the invitation and the view draws it.
  "app/invite/[token]/page.tsx": "app/invite/[token]/InviteView.tsx",
  // The nine translated landing pages are metadata shells around one component,
  // the same shape `app/page.tsx` has. Derived from LOCALES so the tenth
  // language cannot arrive without its entry — which would read here as a route
  // with no landmark at all rather than as a missing line in this table.
  ...Object.fromEntries(
    LOCALES.filter((l) => l !== DEFAULT_LOCALE).map((l) => [
      `app/${l}/page.tsx`,
      "components/LocalizedLanding.tsx",
    ]),
  ),
};

/** Every `app/**\/page.tsx`, which is exactly the set of routes. */
function routes(): string[] {
  return (readdirSync(join(import.meta.dirname, "..", "app"), { recursive: true }) as string[])
    .filter((rel) => rel.endsWith("page.tsx"))
    .map((rel) => `app/${rel}`);
}

/** Every opening `<main` tag in the app, by the file it is in. */
function mains(): [string, string][] {
  const out: [string, string][] = [];
  for (const [rel, raw] of sources()) {
    const s = withoutComments(raw);
    for (let i = s.indexOf("<main"); i >= 0; i = s.indexOf("<main", i + 1)) {
      // `<main>` also appears in prose inside comments; those are gone, but a
      // word like `<maintenance` would not be a tag either.
      if (!/[\s>]/.test(s[i + 5] ?? "")) continue;
      out.push([`${rel}:${s.slice(0, i).split("\n").length}`, tag(s, i)]);
    }
  }
  return out;
}

test("there is exactly one skip link, and it is in the wrapper every route passes through", () => {
  // Per-page is how the landing page ended up being the only screen with one.
  const links = sources().filter(([, raw]) => withoutComments(raw).includes('href="#main"'));
  assert.deepEqual(links.map(([rel]) => rel), [WRAPPER]);
});

test("the skip link is hidden until it is focused, and translated", () => {
  const s = withoutComments(src(WRAPPER));
  const start = s.indexOf('<a href="#main"');
  assert.ok(start > 0);
  const link = tag(s, start);
  // sr-only alone would hide it from a keyboard user too; the focus: variant
  // is the half that brings it back when they land on it.
  assert.match(link, /className="sr-only focus:not-sr-only/);
  assert.match(s.slice(start, start + 400), /t\("common\.skipToContent"\)/);
});

test("the skip link is the first thing in the tree", () => {
  // A skip link that is not the first tab stop is a tab stop.
  const s = withoutComments(src(WRAPPER));
  const body = s.slice(s.lastIndexOf("return ("));
  const link = body.indexOf('<a href="#main"');
  assert.ok(link > 0, "the wrapper stopped rendering it");
  for (const before of ["{children}", "<BottomNav", "<AISidebar", "<InstallPrompt", "<ThemePicker"]) {
    const at = body.indexOf(before);
    if (at >= 0) assert.ok(at > link, `${before} renders before the skip link`);
  }
});

test("every main is the skip link's target", () => {
  // `id` is where the link lands. `tabIndex={-1}` is what moves focus there:
  // without it the browser scrolls and leaves focus on the link itself, so the
  // next Tab resumes at the top of the nav — the exact block being bypassed.
  const found = mains();
  assert.ok(found.length > 30, `only ${found.length} <main> tags — did the scan break?`);
  for (const [where, t] of found) {
    assert.match(t, /\bid="main"/, where);
    assert.match(t, /tabIndex=\{-1\}/, where);
  }
});

test("every route reaches a main", () => {
  // Four public entry points — the three search-intent pages and the shared
  // pack a classmate opens — had no <main> anywhere in their tree at all.
  for (const rel of routes()) {
    const own = withoutComments(src(rel)).includes("<main");
    if (own) {
      assert.ok(!(rel in DELEGATES), `${rel} renders its own <main>; drop its DELEGATES entry`);
      continue;
    }
    const via = DELEGATES[rel];
    assert.ok(via, `${rel} renders no <main> and names no file that does`);
    assert.ok(withoutComments(src(via)).includes('<main id="main"'), `${via} (for ${rel})`);
  }
});

test("the screens that replace a page replace its landmark too", () => {
  // These three render instead of the route, not inside it. While one is up
  // the page's own <main> is not in the tree, so without their own the skip
  // link points at nothing on a 404, a crash, or a plan read in flight.
  for (const rel of ["app/not-found-view.tsx", "app/error.tsx", "components/PlanUnknown.tsx"]) {
    assert.match(withoutComments(src(rel)), /<main\s+id="main"/, rel);
  }
});
