/**
 * Every comparison page is linked from the two lists a reader and a crawler
 * actually walk.
 *
 * A /vs page is reached from the sitemap, from the cross-links at the foot of
 * every guide (SIBLINGS in components/UseCasePage.tsx), and from the Guides
 * column of the English landing footer. The sitemap already has its guard —
 * tests/crawl-contract.test.ts fails on a page that is neither submitted nor
 * noindexed — and the preview card, llms.txt and the fixed-language list each
 * hang off the sitemap or the directory in their own tests. The two link
 * lists hang off nothing. A page missing from them still builds, renders and
 * is submitted; it is just an orphan that only Google's sitemap reader knows
 * about, and the footer is how the landing page tells a crawler the page
 * matters.
 *
 * /vs/quizlet was the fourth comparison page and the first one added after
 * this was noticed, so the directory is the list: every app/vs/<slug>/page.tsx
 * has to appear in both.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const VS_DIR = join(import.meta.dirname, "..", "app/vs");

/** `/vs/<slug>` for every comparison page on disk. */
const vsPaths = readdirSync(VS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => `/vs/${d.name}`)
  .sort();

/** The hrefs in SIBLINGS, read the same way tests/links-resolve.test.ts reads them. */
function siblingHrefs(): string[] {
  const code = withoutComments(src("components/UseCasePage.tsx"));
  const list = code.match(/const SIBLINGS = \[[\s\S]*?\n\];/);
  assert.ok(list, "SIBLINGS moved — the cross-links are no longer where this reads them");
  return [...list[0].matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
}

/** The landing page's Guides nav: its hrefs, and the comment that counts them. */
function landingGuides(): { hrefs: string[]; counted: string | undefined } {
  const page = src("app/landing-page.tsx");
  const nav = page.match(/<nav aria-label="Guides">[\s\S]*?<\/nav>/);
  assert.ok(nav, "the landing footer's Guides nav moved — this no longer reads it");
  const hrefs = [...nav[0].matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  const counted = /all (\w+) search and comparison pages are here/.exec(page)?.[1];
  return { hrefs, counted };
}

const NUMBER_WORDS = [
  "zero", "one", "two", "three", "four", "five", "six",
  "seven", "eight", "nine", "ten", "eleven", "twelve",
];

test("the directory walk finds the comparison pages", () => {
  // Passing by finding nothing is what a walk pointed at the wrong folder does.
  assert.ok(vsPaths.length >= 4, `found only ${vsPaths.join(", ")}`);
  assert.ok(vsPaths.includes("/vs/quizlet"));
});

test("every comparison page is linked from the foot of every guide", () => {
  const hrefs = siblingHrefs();
  for (const path of vsPaths) {
    assert.ok(hrefs.includes(path), `${path} is missing from SIBLINGS in components/UseCasePage.tsx`);
  }
});

test("every comparison page is linked from the landing footer", () => {
  const { hrefs } = landingGuides();
  for (const path of vsPaths) {
    assert.ok(hrefs.includes(path), `${path} is missing from the Guides nav in app/landing-page.tsx`);
  }
});

test("the comment above the landing footer counts the links it is above", () => {
  // "all eight search and comparison pages are here" is a promise about the
  // list under it, and a list that grew to nine made it quietly false.
  const { hrefs, counted } = landingGuides();
  assert.ok(counted, "the footer comment no longer says how many pages it lists");
  assert.equal(
    NUMBER_WORDS.indexOf(counted),
    hrefs.length,
    `the comment says ${counted}, the nav links ${hrefs.length}`,
  );
});
