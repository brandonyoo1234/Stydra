/**
 * A comparison page offers the demo under its hero, not only at its foot.
 *
 * Someone who lands on /vs/quizlet is already looking for an alternative. On
 * a 390x844 phone the nav's "Try it free" scrolled away with the first swipe
 * and the next link to /try was at y=7456 of 8057 px, about nine screens
 * down; on a 320x568 phone it was at 8778 of 9551. /vs/anki, /vs/solvely and
 * /vs/turbolearn had the same shape: a label, an h1 and one lead paragraph,
 * then five sections, then the only two buttons on the page.
 *
 * Each page now repeats its closing pair (Try the free demo, See pricing)
 * directly under the hero's lead paragraph. The pair is pasted, not shared:
 * these pages are standalone static text, so what keeps the two copies the
 * same is this file. The directory is the list, as in vs-pages-listed, so a
 * fifth comparison page is held to the same shape the day it is added.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const VS_DIR = join(import.meta.dirname, "..", "app/vs");

const pages = readdirSync(VS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => `app/vs/${d.name}/page.tsx`)
  .sort();

/** One opening `<Link … >` tag per match, with its href in group 1. */
const LINK = /<Link\s+href="([^"]*)"[^>]*>/g;

/** The button row: a wrapping flex div holding the demo link, then pricing. */
const PAIR =
  /<div className="mt-8 flex flex-wrap gap-3">\s*<Link href="\/try" className="btn-glow inline-flex items-center justify-center gap-2 px-5 py-3 text-base no-underline">\s*Try the free demo\s*<Icon name="arrowRight" aria-hidden size=\{16\} weight=\{2\.25\} \/>\s*<\/Link>\s*<Link href="\/#pricing" className="btn-ghost inline-flex items-center justify-center px-5 py-3 text-base no-underline">\s*See pricing\s*<\/Link>\s*<\/div>/g;

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

function parts(file: string) {
  const code = withoutComments(src(file));
  const open = code.indexOf("<main");
  const close = code.indexOf("</main>");
  assert.ok(open >= 0 && close > open, `${file} has no <main> to read`);
  const main = code.slice(open, close);
  const firstSection = main.indexOf("<section");
  assert.ok(firstSection > 0, `${file} has no <section> after its hero`);
  return { code, main, hero: main.slice(0, firstSection), rest: main.slice(firstSection) };
}

test("the directory still holds the four comparison pages this was written for", () => {
  for (const slug of ["anki", "quizlet", "solvely", "turbolearn"]) {
    assert.ok(pages.includes(`app/vs/${slug}/page.tsx`), `app/vs/${slug}/page.tsx is gone`);
  }
});

for (const file of pages) {
  test(`${file} links to the demo twice inside <main>: under the hero and at the foot`, () => {
    const { main, hero, rest } = parts(file);
    const hrefs = (s: string) => [...s.matchAll(LINK)].map((m) => m[1]);

    assert.deepEqual(
      hrefs(main).filter((h) => h === "/try"),
      ["/try", "/try"],
      "a comparison page carries exactly two demo links in its body",
    );
    assert.deepEqual(
      hrefs(hero),
      ["/try", "/#pricing"],
      "the hero holds the demo link and then the pricing link, before the first <section>",
    );
    assert.deepEqual(
      hrefs(rest).filter((h) => h === "/try" || h === "/#pricing"),
      ["/try", "/#pricing"],
      "the closing pair is still at the foot",
    );
  });

  test(`${file} draws the hero pair as the same two buttons as the closing pair`, () => {
    const { hero, rest } = parts(file);
    const top = hero.match(PAIR) ?? [];
    const foot = rest.match(PAIR) ?? [];

    assert.equal(top.length, 1, "the hero has no glowing Try the free demo beside a See pricing");
    assert.equal(foot.length, 1, "the closing pair changed shape");
    assert.equal(squash(top[0]), squash(foot[0]), "the two pairs drifted apart");
  });

  test(`${file} puts the hero pair under the lead paragraph, inside the hero wrapper`, () => {
    const { hero } = parts(file);
    const h1 = hero.indexOf("</h1>");
    const lead = hero.indexOf("</p>", h1);
    const pair = hero.search(new RegExp(PAIR.source));

    assert.ok(h1 > 0 && lead > h1, "the hero lost its h1 or its lead paragraph");
    assert.ok(pair > lead, "the buttons are above the lead paragraph");
    assert.equal(
      squash(hero.slice(lead, pair)),
      "</p>",
      "something stands between the lead paragraph and the buttons",
    );
    // The wrapper div closes after the pair and nothing else follows it.
    assert.equal(
      squash(hero.slice(pair).replace(new RegExp(PAIR.source), "")),
      "</div>",
      "the buttons are not the last thing in the hero wrapper",
    );
  });

  test(`${file} is still a server component`, () => {
    assert.ok(!/^\s*["']use client["']/m.test(src(file)), "a comparison page became a client component");
  });
}
