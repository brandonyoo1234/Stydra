/**
 * The picture on the splash, at the size it is drawn.
 *
 * app/loading-wrapper.tsx paints `var(--logo)` into a 112px box on the
 * server-rendered cover every signed-in page starts under. The variable used to
 * name the display marks themselves: 512px PNGs of 80 to 142 KB, fetched at
 * high priority on a first load beside the scripts. On a 400 kbit/s link, which
 * is what a paid visitor in Instagram's browser can be on, that one picture is
 * two to three seconds of the line.
 *
 * So each theme has a 224px WebP, twice the box for a 2x screen, and `--logo`
 * names that. Nothing in a type check or a build notices if one of the five
 * goes back to the PNG, if a file is missing (a `background-image` that 404s
 * is an empty box, not an error), or if somebody re-exports one at full size.
 * This reads all three, and that the service worker still treats the new names
 * as logos: answered from its cache, refreshed behind the answer.
 *
 * The 512px files stay. The manifest, the apple-touch-icon and the nav's
 * `next/image` read them, and lib/themes.ts is still their list.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { THEMES } from "../lib/themes";
import { withoutCssComments } from "./strip-comments";
import { src } from "./source-scan";

const ROOT = join(import.meta.dirname, "..");
const PUBLIC = join(ROOT, "public");

/** The box in app/loading-wrapper.tsx, in CSS pixels. */
const DRAWN = 112;
/** Twice that: sharp on a 2x phone, and a 3x one upscales by 1.5. */
const SIDE = DRAWN * 2;
/** The five came out at 6.2 to 8.1 KB; a 512px export is several times this. */
const MAX_BYTES = 12 * 1024;

/** Every `--logo` in the sheet, in order. */
function logoUrls(): string[] {
  const css = withoutCssComments(src("app/globals.css"));
  return [...css.matchAll(/--logo\s*:\s*url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map((m) => m[1]);
}

/** Width and height of a WebP, from its first chunk. */
function webpSize(file: Buffer): { width: number; height: number } | null {
  if (file.toString("latin1", 0, 4) !== "RIFF" || file.toString("latin1", 8, 12) !== "WEBP") return null;
  const chunk = file.toString("latin1", 12, 16);
  if (chunk === "VP8X") return { width: file.readUIntLE(24, 3) + 1, height: file.readUIntLE(27, 3) + 1 };
  if (chunk === "VP8 ") return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff };
  if (chunk === "VP8L") {
    const bits = file.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

test("the splash draws the logo at 112px", () => {
  const splash = src("app/loading-wrapper.tsx");
  const at = splash.indexOf('backgroundImage: "var(--logo)"');
  assert.ok(at !== -1, "app/loading-wrapper.tsx no longer paints `var(--logo)`; this file's sizes are about that box");
  const style = splash.slice(splash.lastIndexOf("style={{", at), at);
  assert.match(style, new RegExp(`width:\\s*${DRAWN},`), `the splash logo is no longer ${DRAWN}px wide; resize the five files to twice the new box`);
  assert.match(style, new RegExp(`height:\\s*${DRAWN},`), `the splash logo is no longer ${DRAWN}px tall; resize the five files to twice the new box`);
});

test("every theme's splash logo is the small file, not the 512px mark", () => {
  const urls = logoUrls();
  const themes = Object.values(THEMES);
  assert.equal(urls.length, themes.length, `app/globals.css declares --logo ${urls.length} times for ${themes.length} themes`);
  // One per theme, and the one that theme's mark was made from.
  const want = themes.map((t) => `/${t.logo.replace(/\.png$/, "")}-${SIDE}.webp`);
  assert.deepEqual(
    [...urls].sort(),
    [...want].sort(),
    "each `--logo` should name the 224px WebP of its theme's mark; a `.png` here is 80-142 KB on the first load of every signed-in page",
  );
});

test("each of those files is there, 224px square and a few kilobytes", () => {
  const urls = logoUrls();
  assert.ok(urls.length > 0, "no `--logo` found in app/globals.css");
  for (const url of urls) {
    const path = join(PUBLIC, url);
    assert.ok(existsSync(path), `public${url} is missing: the splash would paint an empty box`);
    const file = readFileSync(path);
    const size = webpSize(file);
    assert.ok(size, `public${url} is not a WebP`);
    assert.deepEqual(size, { width: SIDE, height: SIDE }, `public${url} is ${size.width}x${size.height}, not twice the ${DRAWN}px box`);
    assert.ok(file.length < MAX_BYTES, `public${url} is ${file.length} bytes; the point of it is to be under ${MAX_BYTES}`);
  }
});

test("the 512px marks are still there for the manifest, the icons and the nav", () => {
  for (const t of Object.values(THEMES)) {
    assert.ok(existsSync(join(PUBLIC, t.logo)), `public/${t.logo} is gone; lib/themes.ts and next/image still name it`);
  }
});

test("the service worker treats the small logos as logos", () => {
  const sw = src("public/sw.js");
  // The rule that answers an icon from the cache and refreshes it behind.
  const rule = /if \(\/(.+?)\/\.test\(url\.pathname\)\) \{\s*event\.respondWith\(\s*caches\.match\(key, \{ cacheName: CACHE_VERSION \}\)\.then\(\(cached\) => \{\s*const fresh = fetch/.exec(sw);
  assert.ok(rule, "public/sw.js no longer has the stale-while-revalidate rule for icons and logos");
  const pattern = new RegExp(rule[1]);
  for (const url of logoUrls()) {
    assert.match(url, pattern, `${url} falls through the worker's logo rule: never cached, so the splash has no picture offline`);
  }
  assert.match("/logo2-224.webp", pattern);
  for (const still of ["/logo.png", "/logo4.png", "/icon-192.png", "/icon-forest.png"]) {
    assert.match(still, pattern, `${still} no longer matches the worker's logo rule`);
  }
  for (const not of ["/_next/static/media/logo.webp", "/try", "/photo.webp", "/api/logo.png"]) {
    assert.doesNotMatch(not, pattern, `${not} should not be handled as a logo`);
  }
});
