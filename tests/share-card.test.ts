/**
 * A page that declares `summary_large_image` has to have an image.
 *
 * `twitter:card: summary_large_image` is a promise about size: X, and every
 * reader that copies it, reserves a full-width rectangle for the picture. With
 * no `twitter:image` behind it the link renders as that rectangle, empty — a
 * worse outcome than the small card the undeclared default would have given,
 * because the space was claimed and then not filled.
 *
 * Two facts about Next decide who has to state the picture, and they pull
 * opposite ways:
 *
 *  1. A segment's `opengraph-image.tsx` is merged into the page's metadata only
 *     when that metadata does not already name images —
 *
 *         if (openGraph && !source?.openGraph?.hasOwnProperty('images')) …
 *
 *     in `mergeStaticMetadata`, and the same line again for `twitter`. It is
 *     `hasOwnProperty`, so `images: undefined` counts as naming them. A page
 *     whose segment draws a card must therefore name none, or its own card is
 *     replaced by whatever was named.
 *
 *  2. A page that declares an `openGraph` replaces the resolved one whole. The
 *     root layout's `images: [SITE_CARD]` is not a default such a page falls
 *     back to — it goes the way the layout's `og:url` went. A page whose
 *     segment draws no card must therefore name one, or it has none at all.
 *
 * Both were wrong at once for the two pages with no generated card. `/privacy`
 * and `/terms` gained an `openGraph`/`twitter` pair — which is what put their
 * own `og:url` on them — and with it lost the site card they had been
 * inheriting, while keeping the `summary_large_image` the pair declares. The
 * built HTML for both carried a `twitter:card` and no `twitter:image`, no
 * `og:image`, no dimensions and no alt text: a legal link pasted into a group
 * chat previewed as an empty box.
 *
 * The rule this file holds the tree to is a biconditional, checked against the
 * files actually on disk rather than against a list typed twice:
 *
 *     a route's share block names images  ⟺  its segment holds no opengraph-image
 *
 * and, on either side of it, every public page ends up with exactly one card
 * that is 1200×630 and carries alt text.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
  PUBLIC_PAGES,
  SITE_CARD,
  drawsOwnCard,
  shareMeta,
  type PageShare,
} from "../lib/public-pages";
import { block, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

/** The file Next looks for to draw `path`'s own card. */
const cardFileFor = (path: string) =>
  join("app", path === "/" ? "" : path.replace(/^\//, ""), "opengraph-image.tsx");

// ── the rule, over generated paths ─────────────────────────────────────────

/** Deterministic, so a failure is the same failure on the next run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

const SEGMENTS = [
  "try",
  "privacy",
  "terms",
  "vs",
  "turbolearn",
  "pdf-to-flashcards",
  "free-flashcard-maker",
  "youtube-to-notes",
  "study-guide",
  "es",
  "ja",
  "2026",
  "a",
];

type Case = { path: string; normal: string; share: PageShare };

/**
 * Every public path, plus a spread of paths that are not — a page added
 * tomorrow is a page with no generated card, and it is the one the rule has to
 * hold for without anybody remembering it.
 */
function corpus(): Case[] {
  const next = rng(20260818);
  const seen = new Set<string>();
  const out: Case[] = [];
  const push = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    const i = out.length;
    const normal = path.replace(/\/+$/, "") || "/";
    out.push({
      path,
      normal,
      share: {
        path,
        title: `Headline ${i} for ${normal}`,
        description: `What page ${i} is, in a sentence.`,
        ...(i % 2 ? { tweet: `Page ${i}, shorter.` } : {}),
      },
    });
  };
  // The eight that exist, in both spellings — a trailing slash must not turn a
  // page that draws its own card into one that doesn't.
  for (const p of PUBLIC_PAGES) {
    push(p.path);
    push(p.path === "/" ? "//" : `${p.path}/`);
  }
  while (out.length < 150) {
    const depth = 1 + Math.floor(next() * 4);
    const parts: string[] = [];
    for (let i = 0; i < depth; i++) parts.push(SEGMENTS[Math.floor(next() * SEGMENTS.length)]);
    const normal = `/${parts.join("/")}`;
    push(next() < 0.25 ? `${normal}${"/".repeat(1 + Math.floor(next() * 2))}` : normal);
  }
  return out;
}

const CASES = corpus();

test("the corpus reaches the shapes the rule is about", () => {
  // A guard on the generator. Every assertion below is worth only what the
  // corpus contains, and a corpus that had quietly stopped producing pages
  // *with* generated cards would let the biconditional pass as a constant.
  assert.ok(CASES.length >= 140, `only ${CASES.length} cases`);
  const own = CASES.filter((c) => drawsOwnCard(c.path));
  const none = CASES.filter((c) => !drawsOwnCard(c.path));
  assert.ok(own.length >= 10, `only ${own.length} cases draw their own card`);
  assert.ok(none.length >= 100, `only ${none.length} cases draw none`);
  // Both sides reached through a trailing slash, which is the spelling that
  // would silently flip a page from one side to the other.
  const slashed = CASES.filter((c) => c.path !== c.normal);
  assert.ok(slashed.length >= 12, `only ${slashed.length} paths carry a trailing slash`);
  assert.ok(slashed.some((c) => drawsOwnCard(c.path)), "no trailing-slash page draws its own card");
  assert.ok(slashed.some((c) => !drawsOwnCard(c.path)), "no trailing-slash page lacks one");
  // And the public eight are all in it, so the rule is not being tested only on
  // paths that do not exist.
  for (const p of PUBLIC_PAGES) {
    assert.ok(CASES.some((c) => c.normal === p.path), `${p.path} is not in the corpus`);
  }
});

test("a page that draws no card of its own states one", () => {
  for (const { share, path } of CASES) {
    if (drawsOwnCard(path)) continue;
    const { openGraph, twitter } = shareMeta(share);
    // Both namespaces. X reads its own first and does not fall back to og:image
    // when a twitter block is present, which is what leaves the box empty.
    for (const [where, images] of [
      ["og", openGraph.images],
      ["twitter", twitter.images],
    ] as const) {
      assert.ok(images, `${path}: ${where} declares a large card with no image`);
      assert.equal(images.length, 1, `${path}: ${where} names ${images.length} images`);
      const [img] = images;
      assert.equal(img.url, SITE_CARD.url);
      assert.equal(img.width, 1200, `${path}: ${where} image is not the card size X renders`);
      assert.equal(img.height, 630);
      assert.ok(img.alt.length > 0, `${path}: ${where} image has no alt text`);
    }
    // The promise and the picture are one decision, so they cannot disagree.
    assert.equal(twitter.card, "summary_large_image");
    assert.deepEqual(openGraph.images, twitter.images, `${path}: the two cards differ`);
  }
});

test("a page that draws its own card names no images at all", () => {
  for (const { share, path } of CASES) {
    if (!drawsOwnCard(path)) continue;
    const { openGraph, twitter } = shareMeta(share);
    // Absent, not undefined. Next tests the key with `hasOwnProperty`, so a
    // present-and-undefined `images` suppresses the generated card exactly as a
    // real one would — and nothing downstream would look any different.
    assert.ok(
      !Object.prototype.hasOwnProperty.call(openGraph, "images"),
      `${path}: names openGraph.images, so its own generated card is discarded`
    );
    assert.ok(
      !Object.prototype.hasOwnProperty.call(twitter, "images"),
      `${path}: names twitter.images, so its own generated card is discarded`
    );
  }
});

test("a trailing slash does not change which card a page gets", () => {
  const byPage = new Map<string, string[]>();
  for (const { path, normal } of CASES) {
    byPage.set(normal, [...(byPage.get(normal) ?? []), path]);
  }
  let compared = 0;
  for (const [normal, spellings] of byPage) {
    if (spellings.length < 2) continue;
    const decided = new Set(spellings.map((p) => drawsOwnCard(p)));
    assert.equal(decided.size, 1, `${normal} draws its own card in one spelling and not another`);
    compared++;
  }
  assert.ok(compared >= 8, `only ${compared} pages were spelled two ways`);
});

// ── the rule, against the files on disk ────────────────────────────────────

test("the list of pages that draw their own card is the list of files that draw one", () => {
  // The biconditional. Neither direction may be assumed: a segment whose
  // opengraph-image.tsx is deleted starts shipping a blank card, and a segment
  // that gains one starts shipping the generic card over its own.
  let generated = 0;
  for (const { path } of PUBLIC_PAGES) {
    const onDisk = existsSync(join(ROOT, cardFileFor(path)));
    assert.equal(
      drawsOwnCard(path),
      onDisk,
      onDisk
        ? `${cardFileFor(path)} exists, but ${path} states the generic card over it`
        : `${path} claims a generated card, but ${cardFileFor(path)} is not there`
    );
    if (onDisk) generated++;
  }
  assert.ok(generated >= 4, `only ${generated} public pages draw their own card — the scan found nothing`);
  assert.ok(generated < PUBLIC_PAGES.length, "every public page draws its own card, so the fallback is untested");
});

test("every public page ends up with exactly one card", () => {
  // Whichever side of the rule it falls on. This is the statement a student
  // actually sees: paste any Stydra link anywhere and a picture comes back.
  for (const { path } of PUBLIC_PAGES) {
    const { openGraph, twitter } = shareMeta({ path, title: "t", description: "d" });
    const stated = Object.prototype.hasOwnProperty.call(openGraph, "images");
    const drawn = existsSync(join(ROOT, cardFileFor(path)));
    assert.ok(stated !== drawn, `${path}: ${stated && drawn ? "two cards" : "no card"}`);
    assert.equal(
      Object.prototype.hasOwnProperty.call(twitter, "images"),
      stated,
      `${path}: og and twitter disagree about who states the card`
    );
  }
});

test("the site card is the homepage's generated one, and it is really there", () => {
  // The fallback is a route, not a file in /public — so a rename that moved it
  // would leave every legal page pointing at a 404 that unfurls as nothing.
  assert.equal(SITE_CARD.url, "/opengraph-image");
  assert.ok(existsSync(join(ROOT, "app/opengraph-image.tsx")), "the fallback card's route is gone");
  assert.equal(SITE_CARD.width, 1200);
  assert.equal(SITE_CARD.height, 630);
  assert.ok(SITE_CARD.alt.length > 0);
});

test("the site-wide block still carries the card for the pages that write no block", () => {
  // /auth writes metadata and no openGraph, so the root layout's images are the
  // only ones it has. Removing them there is invisible to every test above.
  const code = withoutComments(src("app/layout.tsx"));
  for (const key of ["openGraph:", "twitter:"]) {
    const open = code.indexOf("{", code.indexOf(key));
    assert.match(
      block(code, open).replace(/\s+/g, " "),
      /images: \[SITE_CARD\]/,
      `app/layout.tsx: the site-wide ${key.slice(0, -1)} block names no card`
    );
  }
});

test("no page under app/ writes a bare summary_large_image", () => {
  // The tree-wide form of the defect, so it cannot come back by hand in a page
  // that never calls `shareMeta`. A `twitter` block that declares the large
  // card must either name images or sit in a segment that draws them.
  let checked = 0;
  for (const [rel, raw] of sources()) {
    if (!rel.startsWith("app/") || !/\.tsx$/.test(rel)) continue;
    const code = withoutComments(raw);
    for (const m of code.matchAll(/twitter:\s*\{/g)) {
      const open = code.indexOf("{", m.index);
      const body = block(code, open).replace(/\s+/g, " ");
      if (!/summary_large_image/.test(body)) continue;
      checked++;
      if (/images:/.test(body)) continue;
      const segment = rel.replace(/\/[^/]+\.tsx$/, "");
      assert.ok(
        existsSync(join(ROOT, segment, "opengraph-image.tsx")),
        `${rel}: declares summary_large_image, names no images, and ${segment} draws none — the link previews as an empty box`
      );
    }
  }
  assert.ok(checked >= 2, `only ${checked} hand-written large-card blocks found — the scan stopped working`);
});
