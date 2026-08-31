/**
 * The number of photos a student may upload at once, wherever it is written
 * down in words.
 *
 * `MAX_PHOTOS` lives in app/upload/page.tsx and is enforced there — a sixth
 * photo is refused with `tooManyPhotos`. Four marketing pages state the same
 * number in prose ("photograph up to five pages", "Five photos per upload"),
 * one link-preview card draws it as a chip, and none of them can import the
 * constant: it is a module-local `const` inside a client component, and
 * exporting it from a page module is not a thing Next allows.
 *
 * So the number is copied, and copied numbers drift in one direction — the
 * limit is raised, the screen accepts eight, and the page that a stranger lands
 * on still promises five, which is the version they believe. The reverse is
 * worse: the limit drops, the page still says five, and the visitor's sixth
 * photo bounces off a screen that just told them it wouldn't.
 *
 * This reads the constant out of the source and holds every written count to
 * it. Not a check that the pages *mention* the limit — a check that no page
 * names a different one, which is the failure that has no symptom until a
 * student hits it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, src } from "./source-scan";
import { OG_CARDS } from "../lib/og-copy";

/** Spellings this codebase's prose actually uses, indexed by value. */
const WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];

/** The enforced limit, read from the screen that enforces it. */
function maxPhotos(): number {
  const m = src("app/upload/page.tsx").match(/const MAX_PHOTOS = (\d+);/);
  assert.ok(m, "MAX_PHOTOS is no longer a literal const in app/upload/page.tsx — update this test");
  return Number(m[1]);
}

/**
 * A count immediately in front of "photos" or "pages", in either spelling.
 *
 * Deliberately narrow. "a few pages" and "the first few pages" carry no number
 * to be wrong about, and "three packs a month" is a different limit that has
 * its own source of truth in lib/plan.ts.
 */
const COUNTED = /\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(photos|pages)\b/gi;

test("MAX_PHOTOS is a number this test can spell", () => {
  const n = maxPhotos();
  assert.ok(
    n >= 1 && n < WORDS.length,
    `MAX_PHOTOS is ${n}; WORDS only spells 0-${WORDS.length - 1}`,
  );
});

test("every marketing page that counts photos or pages names the enforced limit", () => {
  const n = maxPhotos();
  const allowed = new Set([WORDS[n], String(n)]);

  const pages = sources().filter(
    ([rel, code]) =>
      /^app\/[^/]+\/page\.tsx$/.test(rel) && code.includes("@/components/UseCasePage"),
  );
  assert.ok(
    pages.length >= 3,
    `only found ${pages.length} search landing pages — the scan is wrong`,
  );

  // At least one of them has to actually say it, or this test passes by
  // matching nothing on the day the sentence is deleted.
  let stated = 0;
  for (const [rel, code] of pages) {
    for (const [phrase, count] of code.matchAll(COUNTED)) {
      assert.ok(
        allowed.has(count.toLowerCase()),
        `${rel} says "${phrase}", but /upload enforces MAX_PHOTOS = ${n}`,
      );
      stated++;
    }
  }
  assert.ok(stated > 0, `no landing page states the photo limit any more — MAX_PHOTOS is ${n}`);
});

test("the link-preview chips name the enforced limit too", () => {
  const n = maxPhotos();
  const allowed = new Set([WORDS[n], String(n)]);
  // The cards are the one surface nobody ever sees rendered for us, so a stale
  // number here outlives a stale number anywhere else. See lib/og-copy.ts.
  for (const [route, card] of Object.entries(OG_CARDS)) {
    for (const chip of card.chips) {
      for (const [phrase, count] of chip.matchAll(COUNTED)) {
        assert.ok(
          allowed.has(count.toLowerCase()),
          `the card for ${route} says "${phrase}", but /upload enforces MAX_PHOTOS = ${n}`,
        );
      }
    }
  }
});
