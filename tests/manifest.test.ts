/**
 * The install manifest, which is the one file a student keeps.
 *
 * Everything else in this repo is replaced on the next deploy. `manifest.json`
 * is copied onto a phone's home screen at install time and re-read only when
 * the platform feels like it — Android on its own update check, iOS never for
 * `start_url`. So the two things pinned here are the two that cannot be fixed
 * by shipping again:
 *
 *   1. `id`. It is what a browser matches an existing install against. Change
 *      it and every installed app becomes a second, different app: the icon on
 *      the home screen keeps launching the old `start_url` forever and the new
 *      one installs beside it.
 *   2. The launch tag. Openings from the home screen are the clearest evidence
 *      of return this app can collect, and they arrive as ordinary page views
 *      of `/` — indistinguishable from a bookmark, a shared link or a search
 *      result unless the query says so.
 *
 * The rest is a shape check: a shortcut that points at a route which no longer
 * exists is a 404 reachable only by long-pressing an icon, which is the last
 * place anybody looks.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { routesOnDisk, src } from "./source-scan";

type Shortcut = { name?: string; url?: string; description?: string };
type Manifest = {
  id?: string;
  start_url?: string;
  icons?: { src?: string }[];
  shortcuts?: Shortcut[];
};

const manifest = JSON.parse(src("public/manifest.json")) as Manifest;

/** Every URL a launcher can start the app at, start_url first. */
function launchUrls(): string[] {
  return [manifest.start_url ?? "", ...(manifest.shortcuts ?? []).map((s) => s.url ?? "")];
}

/** The path half of a manifest URL, with the query the launcher carries. */
function parts(url: string): { path: string; query: URLSearchParams } {
  const parsed = new URL(url, "https://stydra.xyz");
  return { path: parsed.pathname, query: parsed.searchParams };
}

test("the installed app keeps the identity it was installed under", () => {
  // Not derived from start_url, deliberately: with `id` absent a browser falls
  // back to start_url, so tagging start_url would have re-identified every
  // install that already exists.
  assert.equal(manifest.id, "/");
});

test("every way in from the home screen says it came from the home screen", () => {
  for (const url of launchUrls()) {
    assert.notEqual(url, "", "a launch target with no url");
    assert.equal(parts(url).query.get("utm_source"), "pwa", `${url} arrives as untagged traffic`);
  }
});

test("the icon and the long-press shortcuts are told apart", () => {
  // Two different acts — opening the app, and jumping straight at today's
  // review — and one medium for both would report them as one number.
  assert.equal(parts(manifest.start_url ?? "").query.get("utm_medium"), "app");
  for (const shortcut of manifest.shortcuts ?? []) {
    assert.equal(parts(shortcut.url ?? "").query.get("utm_medium"), "shortcut", shortcut.name);
  }
});

test("the tag is a query on the real path, not a new path", () => {
  // `public/sw.js` answers navigations network-first and its offline fallback
  // is not keyed on the query, so a tagged URL is cached and served like any
  // other — as long as it is still the same path.
  const routes = new Set(routesOnDisk());
  assert.equal(parts(manifest.start_url ?? "").path, "/");
  for (const shortcut of manifest.shortcuts ?? []) {
    const { path } = parts(shortcut.url ?? "");
    assert.ok(routes.has(path), `${shortcut.name}: ${path} is not a screen this app has`);
  }
});

test("the shortcuts are worth having", () => {
  // A manifest shortcut with no name is dropped silently by the launcher, and
  // an empty list is the state this file was written to notice changing.
  assert.ok((manifest.shortcuts ?? []).length >= 2, "the home-screen shortcuts went away");
  for (const shortcut of manifest.shortcuts ?? []) {
    assert.ok((shortcut.name ?? "").length > 0, "a shortcut with nothing to label it");
  }
});

test("every icon the install offers is a file that exists", () => {
  // The install prompt is refused outright when an icon 404s, and nothing in a
  // type check or a build looks at these paths.
  const icons = manifest.icons ?? [];
  assert.ok(icons.length > 0, "an app with no icon cannot be installed");
  for (const icon of icons) {
    const rel = (icon.src ?? "").replace(/^\//, "");
    assert.ok(rel !== "" && existsSync(join(import.meta.dirname, "..", "public", rel)), `${icon.src} is missing`);
  }
});
