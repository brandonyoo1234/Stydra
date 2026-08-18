/**
 * A page that reports a failure must not describe itself as the product.
 *
 * Every screen in this app states its own `title` and `description`.
 * Twenty-four layouts exist for no other reason, and app/dashboard/layout.tsx
 * writes down why: without one, every screen shares the root title, and a
 * reader with several Stydra tabs open cannot tell them apart. The two screens
 * whose entire content is "there is nothing here" were the ones the rule never
 * reached.
 *
 * `app/not-found.tsx` was a client component, so it could export no `metadata`
 * at all, and the root layout's defaults arrived whole. The built HTML for the
 * 404 carried the homepage's `<title>` byte for byte — "Stydra — Stop
 * re-reading. Start remembering." — the homepage's `<meta description>`, the
 * homepage's `og:title` and `twitter:title`, and, because an absent `images`
 * key is what `mergeStaticMetadata` merges the segment's generated card into,
 * the homepage's card at 1200×630 under `summary_large_image`. `/offline` had
 * a title and nothing else, so it kept the other four.
 *
 * The card is the half that leaves the app. A dead link pasted back into the
 * group chat it came from unfurled as a full-bleed promise of flashcards in
 * seconds, in the one place a reader could still have been warned before
 * clicking it.
 *
 * The rule, then, over any words at all:
 *
 *     a failure page says one thing, says it in the head and on the card
 *     alike, names no image, and claims no space for one
 *
 * and, structurally, every failure route on disk goes through the one helper
 * that does that — while `shareMeta`'s pages, and the boundaries that replace a
 * route rather than being one, deliberately do not.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { SITE_CARD, SITE_NAME, failureMeta, shareMeta } from "../lib/public-pages";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

/**
 * The words the root layout hands to a page that states none — the exact
 * strings the two failure pages used to ship. Read out of the layout rather
 * than retyped, so this file cannot go on testing against a headline the site
 * has since changed.
 */
function rootDefaults(): string[] {
  const layout = withoutComments(src("app/layout.tsx"));
  const out = [...layout.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
    .map((m) => m[1])
    .filter((s) => s.length > 40 && /[.!?]/.test(s));
  assert.ok(out.length >= 4, `only found ${out.length} of the root layout's sentences — the read is wrong`);
  return out;
}

const ROOT_WORDS = rootDefaults();

// ── The rule, over generated words ─────────────────────────────────────────

/** Deterministic, so a failure is the same failure on the next run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

const NOUNS = ["page", "pack", "link", "quiz", "recap", "deck", "note", "lecture"];
const VERBS = ["moved", "expired", "vanished", "went missing", "stopped answering", "timed out"];

type Words = { title: string; description: string };

/**
 * The two real pairs, plus a spread of made-up ones — the rule has to hold for
 * the wording a third failure page arrives with tomorrow, which nobody will
 * think to add here.
 */
function corpus(): Words[] {
  const next = rng(20260818);
  const out: Words[] = [
    { title: "Page not found", description: "This address isn't a page on Stydra." },
    { title: "Page unavailable", description: "Stydra couldn't reach the network for this page." },
  ];
  while (out.length < 60) {
    const n = NOUNS[Math.floor(next() * NOUNS.length)];
    const v = VERBS[Math.floor(next() * VERBS.length)];
    const i = out.length;
    out.push({
      title: `The ${n} ${v} (${i})`,
      description: `Nothing is here: the ${n} ${v}. Case ${i}.`,
    });
  }
  return out;
}

const CORPUS = corpus();

test("the corpus is what the rest of this file thinks it is", () => {
  assert.equal(CORPUS.length, 60);
  assert.equal(new Set(CORPUS.map((w) => w.title)).size, 60, "two cases share a title — injectivity below proves nothing");
  assert.equal(new Set(CORPUS.map((w) => w.description)).size, 60);
  // The two the pages actually pass, so the generated cases are not the only
  // thing the rule has ever been checked against.
  for (const rel of ["app/not-found.tsx", "app/offline/page.tsx"]) {
    const code = withoutComments(src(rel));
    const at = code.indexOf("failureMeta({");
    assert.ok(at > 0, `${rel} does not call failureMeta`);
    const args = block(code, code.indexOf("{", at));
    assert.ok(
      CORPUS.some((w) => args.includes(`"${w.title}"`)),
      `${rel}'s title is not in the corpus: ${args.slice(0, 120)}`
    );
  }
});

test("a failure page says one thing, in the head and on the card alike", () => {
  for (const w of CORPUS) {
    const m = failureMeta(w);
    assert.equal(m.title, w.title);
    assert.equal(m.openGraph.title, w.title, `og:title drifted from <title> for ${w.title}`);
    assert.equal(m.twitter.title, w.title, `twitter:title drifted from <title> for ${w.title}`);
    assert.equal(m.description, w.description);
    assert.equal(m.openGraph.description, w.description);
    assert.equal(m.twitter.description, w.description);
    assert.equal(m.openGraph.siteName, SITE_NAME);
  }
});

test("a failure page names no image, and claims no space for one", () => {
  for (const w of CORPUS) {
    const m = failureMeta(w);
    // Stated empty, not left out. `mergeStaticMetadata` tests the key with
    // `hasOwnProperty`, so an absent one is how app/opengraph-image.tsx reached
    // these two pages — the whole defect, in one missing property.
    for (const [where, blockOf] of [["openGraph", m.openGraph], ["twitter", m.twitter]] as const) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(blockOf, "images"),
        `${where} names no images key for "${w.title}" — the segment's generated card merges in`
      );
      assert.deepEqual(blockOf.images, [], `${where}.images is not empty for "${w.title}"`);
    }
    assert.equal(
      m.twitter.card,
      "summary",
      `"${w.title}" claims summary_large_image with no image — that renders as an empty rectangle`
    );
  }
});

test("a failure page carries none of the homepage's words, and none of its card", () => {
  for (const w of CORPUS) {
    const text = JSON.stringify(failureMeta(w));
    for (const sentence of ROOT_WORDS) {
      assert.ok(!text.includes(sentence), `"${w.title}" ships the root layout's "${sentence.slice(0, 40)}…"`);
    }
    assert.ok(!text.includes(SITE_CARD.url), `"${w.title}" ships the site's preview card`);
    assert.ok(!text.includes(SITE_CARD.alt), `"${w.title}" ships the site card's alt text`);
  }
});

test("the words come from the caller, not from a constant", () => {
  // The defect was a page whose head said the same thing as every other page's.
  // A helper that hard-coded one apology would read as fixed and be the same
  // bug with different words.
  const heads = CORPUS.map((w) => JSON.stringify(failureMeta(w)));
  assert.equal(new Set(heads).size, CORPUS.length, "two different pages resolve to the same head");
  for (const w of CORPUS) {
    const m = failureMeta(w);
    assert.ok(m.openGraph.title.includes(w.title));
    assert.ok(m.twitter.description.includes(w.description));
  }
});

test("a failure page and a public page are told apart", () => {
  // Discrimination, both ways: whatever this file asserts about `failureMeta`
  // must be false of `shareMeta` given the same words, or it is asserting
  // something both helpers happen to do.
  for (const w of CORPUS.slice(0, 20)) {
    const fail = failureMeta(w);
    const share = shareMeta({ path: "/terms", title: w.title, description: w.description });
    assert.equal(share.twitter.card, "summary_large_image");
    assert.notEqual(fail.twitter.card, share.twitter.card, "a failure page claims a large card");
    assert.deepEqual(share.openGraph.images, [SITE_CARD], "the public page lost its card — check shareMeta");
    assert.notDeepEqual(fail.openGraph.images, share.openGraph.images);
    assert.ok("url" in share.openGraph, "a public page states the address it is");
    assert.ok(
      !("url" in fail.openGraph),
      "a failure page claims an address — it renders at whatever address failed, not one of its own"
    );
  }
});

// ── The tree goes through it ───────────────────────────────────────────────

/** Every `not-found.tsx` in the app, wherever it was nested. */
function notFoundFiles(): string[] {
  return (readdirSync(join(ROOT, "app"), { recursive: true }) as string[])
    .filter((rel) => rel.split("/").pop() === "not-found.tsx")
    .map((rel) => `app/${rel}`)
    .sort();
}

/**
 * The routes whose entire content is a report that something is missing or
 * unreachable. Held against the tree below in both directions.
 */
const FAILURE_PAGES = ["app/not-found.tsx", "app/offline/page.tsx"];

test("every failure route on disk states its own words", () => {
  assert.deepEqual(
    notFoundFiles(),
    FAILURE_PAGES.filter((f) => f.endsWith("not-found.tsx")),
    "a not-found.tsx was added or moved — it needs failureMeta too"
  );
  for (const rel of FAILURE_PAGES) {
    assert.ok(existsSync(join(ROOT, rel)), `${rel} is gone`);
    const code = withoutComments(src(rel));
    assert.match(code, /export const metadata/, `${rel} exports no metadata`);
    assert.match(code, /failureMeta\(\{/, `${rel} does not build its metadata with failureMeta`);
    // The words are the page's own, not spelled in a way that reaches the
    // root layout's — the exact regression this file is about.
    for (const sentence of ROOT_WORDS) {
      assert.ok(!code.includes(sentence), `${rel} repeats the root layout's "${sentence.slice(0, 40)}…"`);
    }
  }
});

test("the 404 is a server component, because that is the whole reason it had no head", () => {
  const notFound = src("app/not-found.tsx");
  assert.ok(!withoutComments(notFound).includes('"use client"'), "a client component cannot export metadata");
  // ...and the screen it renders is still the client one, so the copy still
  // follows the reader's language.
  assert.match(notFound, /not-found-view/, "the 404 renders no view");
  assert.match(src("app/not-found-view.tsx"), /^"use client";/, "the 404's body stopped following the reader's language");
});

test("failureMeta is not applied to a page that is not one", () => {
  // The other direction. `/`, `/terms` and the rest are pages in their own
  // right and go through `shareMeta`; app/error.tsx and app/global-error.tsx
  // replace a route whose metadata Next has already resolved, and are client
  // components besides, so neither can or should carry this.
  for (const rel of ["app/page.tsx", "app/terms/page.tsx", "app/privacy/page.tsx"]) {
    const code = withoutComments(src(rel));
    assert.ok(!code.includes("failureMeta"), `${rel} is a real page — it states a URL, and a failure page must not`);
    assert.match(code, /shareMeta\(\{/, `${rel} stopped stating its own share identity`);
  }
  for (const rel of ["app/error.tsx", "app/global-error.tsx"]) {
    const code = withoutComments(src(rel));
    assert.ok(!code.includes("failureMeta"), `${rel} cannot export metadata — it replaces a route, it is not one`);
    assert.match(code, /"use client"/, `${rel} is no longer a boundary — re-check whether it should state a head`);
  }
});
