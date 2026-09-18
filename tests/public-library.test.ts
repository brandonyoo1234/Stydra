/**
 * What may be published, and what a share link is not.
 *
 * The expensive mistake this file exists to prevent has one shape: listing a
 * pack because it has a `share_id`. That reads as consent and is not — pressing
 * Share hands a link to a group chat — and the homepage FAQ promises, in ten
 * languages, that a shared pack stays visible only to the people it was sent
 * to. A pack wrongly published here is in somebody else's index before anyone
 * notices, and deleting the row afterwards does not take it back.
 *
 * So the invariant checked hardest below is the boring one: with nothing
 * curated, every share page ships exactly the head it ships today.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CURATED,
  LIBRARY_LISTED,
  LIBRARY_PATH,
  MAX_DESCRIPTION_CHARS,
  MIN_LISTED_CARDS,
  type CuratedPack,
  isCurated,
  libraryRobots,
  listedDescription,
  listedShare,
  sharePath,
} from "../lib/public-library";
import { canonicalUrl } from "../lib/public-pages";
import { withoutComments } from "./strip-comments";
import sitemap from "../app/sitemap";

const ROOT = join(import.meta.dirname, "..");

// ── consent ────────────────────────────────────────────────────────────────

test("no pack is published that nobody agreed to publish", () => {
  // Today's answer is "none", and that is the assertion. It is allowed to
  // change — the whole module is built for it to change — but only by somebody
  // editing this file too, having read why the list is empty.
  assert.deepEqual([...CURATED], [], "a pack was added to CURATED: was its owner asked?");
  assert.equal(LIBRARY_LISTED, false);
});

test("every curated entry carries words a person wrote", () => {
  // A curated shelf is a claim that somebody read the thing. An entry whose
  // title came off `packs.title` is model output on a page with no person in
  // front of it, which is the one thing curation is supposed to rule out.
  for (const pack of CURATED as readonly CuratedPack[]) {
    assert.ok(pack.shareId.trim(), "an entry has no share id");
    assert.ok(pack.title.trim().length > 3, `${pack.shareId}: no title`);
    assert.ok(pack.blurb.trim().length > 10, `${pack.shareId}: no blurb`);
    assert.match(pack.updated, /^\d{4}-\d{2}-\d{2}$/, `${pack.shareId}: ${pack.updated} is not YYYY-MM-DD`);
  }
  const ids = CURATED.map((p) => p.shareId);
  assert.equal(new Set(ids).size, ids.length, "the same pack is listed twice");
});

test("the shelf is a list somebody typed, not a query", () => {
  // The column that could hold a consent does not exist in production:
  // PostgREST answers a select naming `packs.is_public` with `42703 column
  // packs.is_public does not exist`. So a read added here could only reach for
  // `share_id is not null`, which is the consent mistake written in SQL — every
  // pack anyone ever sent a classmate, published.
  const code = withoutComments(readFileSync(join(ROOT, "lib/public-library.ts"), "utf8"));
  assert.doesNotMatch(code, /\.from\(/, "lib/public-library.ts started querying the database");
  assert.doesNotMatch(code, /share_id|is_public/, "the shelf is deciding who to publish from a column");
});

// ── what a share page ships ────────────────────────────────────────────────

test("an ordinary share link is never listed", () => {
  assert.equal(isCurated("some-share-id"), false);
  assert.equal(listedShare("some-share-id", 200), false, "a big pack is still not a published one");
  assert.equal(listedShare("", 20), false);
});

/** A shelf with something on it, which the real one is not allowed to have. */
const SHELF: readonly CuratedPack[] = [
  { shareId: "curated-id", title: "A pack", blurb: "Something a person wrote", updated: "2026-09-18" },
];

test("a curated pack is listed, and a curated pack that lost its cards is not", () => {
  // Curation is the gate; the card count is the one that keeps working after
  // it, for the pack whose cards were emptied a month after somebody vouched
  // for it and nobody came back to re-check the shelf.
  assert.equal(isCurated("curated-id", SHELF), true);
  assert.equal(listedShare("curated-id", MIN_LISTED_CARDS, SHELF), true);
  assert.equal(listedShare("curated-id", MIN_LISTED_CARDS - 1, SHELF), false);
  assert.equal(listedShare("some-other-id", 500, SHELF), false, "a big pack is still not a curated one");
  // And the shelf that actually ships answers no to all of it.
  assert.equal(listedShare("curated-id", MIN_LISTED_CARDS), false);
});

test("the share page still says index: false while nothing is curated", () => {
  // The claim that matters on the day this ships: every link ever pasted into a
  // group chat keeps the head it had. Read off the source, because what the
  // page emits is a branch and the branch that runs today is this one.
  const code = readFileSync(join(ROOT, "app/share/[share_id]/page.tsx"), "utf8");
  assert.match(code, /robots: listed \? \{ index: true, follow: true \} : \{ index: false, follow: true \}/);
  assert.match(code, /const listed = listedShare\(share_id, count\)/);
});

// ── the snippet ────────────────────────────────────────────────────────────

test("a snippet is made of whole questions and fits a search result", () => {
  const out = listedDescription(
    "Krebs cycle",
    ["Where does the Krebs cycle happen?", "What does it produce?", "How many ATP?", "Extra"],
    "fallback",
  );
  assert.ok(out.startsWith("Krebs cycle: "));
  assert.ok(out.length <= MAX_DESCRIPTION_CHARS, `${out.length} chars`);
  assert.ok(!out.includes("Extra"), "a fourth question is past the cut in every result that shows it");
});

test("a question too long to fit is dropped whole, not sliced", () => {
  const long = "x".repeat(400);
  assert.equal(listedDescription("Pack", [long], "fallback"), "fallback");
  const out = listedDescription("Pack", [long, "Short one?"], "fallback");
  assert.equal(out, "Pack: Short one?", "a long first question must not eat the ones that fit");
});

test("blank questions never become a snippet of punctuation", () => {
  assert.equal(listedDescription("Pack", ["", "   ", "\n"], "fallback"), "fallback");
  assert.equal(listedDescription("Pack", [], "fallback"), "fallback");
});

test("whitespace inside a question is flattened", () => {
  // The column holds whatever the model wrote, newlines included, and a meta
  // description with a newline in it is a meta description with a newline in it.
  const out = listedDescription("Pack", ["What\n  is\tthis?"], "fallback");
  assert.equal(out, "Pack: What is this?");
});

// ── the URL a pack is ──────────────────────────────────────────────────────

test("a share path is the page's own address, encoded", () => {
  assert.equal(sharePath("abc123"), "/share/abc123");
  // A `#` or a `?` in the segment would end the URL early, and the sitemap
  // would submit a different page from the one the canonical names.
  assert.equal(sharePath("a#b"), "/share/a%23b");
  assert.equal(sharePath("a?b"), "/share/a%3Fb");
});

// ── the sitemap ────────────────────────────────────────────────────────────

test("the sitemap submits the curated packs and nothing else from /share", () => {
  const entries = sitemap();
  const shares = entries.filter((e) => e.url.includes("/share/"));
  assert.equal(shares.length, CURATED.length);
  for (const pack of CURATED) {
    const url = canonicalUrl(sharePath(pack.shareId));
    assert.ok(shares.some((e) => e.url === url), `${pack.shareId} is curated and not submitted`);
  }
});

test("the sitemap is still the public pages, whole, and submits nothing twice", () => {
  const entries = sitemap();
  const urls = entries.map((e) => e.url);
  assert.equal(new Set(urls).size, urls.length, `duplicate URL in ${urls.join(", ")}`);
  assert.ok(entries.length >= 12, `only ${entries.length} entries — the marketing pages went missing`);
  for (const entry of entries) {
    assert.match(String(entry.lastModified), /^\d{4}-\d{2}-\d{2}$/, `${entry.url}: ${entry.lastModified}`);
  }
});

test("the library page is submitted only once it lists something", () => {
  const listed = sitemap().some((e) => e.url === canonicalUrl(LIBRARY_PATH));
  assert.equal(listed, LIBRARY_LISTED);
  assert.equal(libraryRobots().index, LIBRARY_LISTED);
});
