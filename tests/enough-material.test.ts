/**
 * "Is there enough text here to study from" must mean the same thing in every
 * language the app speaks.
 *
 * Three routes ask that question — /api/extract-image, /api/extract-doc and
 * /api/extract-pdf — and all three used to ask it of `String.length`, which
 * counts code units. Code units are a fair measure of material only in
 * alphabetic script. lib/demo-packs holds the same study pack written out in
 * all ten locales, which makes the size of the error measurable rather than
 * arguable: 5,065 code units in English, 1,664 in Chinese, 2,301 in Japanese,
 * 2,522 in Korean. A floor written in code units therefore asked a Chinese
 * student for about three times the material it asked an English one for.
 *
 * What that cost the student is worse than a refusal. /api/extract-image had
 * already metered the extraction and does not refund on this path, so the page
 * was rejected and paid for. /api/extract-pdf treated a good text layer as
 * absent, metered a vision call per page, and said "This PDF has no selectable
 * text" about a PDF that had one — the app stating as fact something it had
 * only measured wrongly.
 *
 * So the rule under test is not "materialChars returns these numbers". It is:
 * ten locales holding the same material must get the same verdict from each of
 * these floors. The corpus is the demo packs, because they are the one place in
 * the repo where identical content exists in all ten languages, and the floors
 * are read out of the route sources so this file cannot drift from them.
 *
 * Ceilings are deliberately not covered. `checkExtracted` in lib/input-limits
 * is an agreement with a payload cap about a string the server measures, and it
 * tells the student the count — a different question, correctly in code units.
 * The floors on /upload and /try (NOTES_MIN_CHARS, TRY_MIN_CHARS) have the same
 * defect but also show a "add N more characters" countdown, so fixing them
 * means keeping that number countable by the student; that is its own unit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, DEFAULT_LOCALE, type Locale } from "../lib/i18n/config";
import type { StudyPack } from "../lib/pack-shape";
import { materialChars } from "../lib/i18n/format";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

import en from "../lib/demo-packs/en";
import es from "../lib/demo-packs/es";
import fr from "../lib/demo-packs/fr";
import pt from "../lib/demo-packs/pt";
import de from "../lib/demo-packs/de";
import hi from "../lib/demo-packs/hi";
import zh from "../lib/demo-packs/zh";
import ja from "../lib/demo-packs/ja";
import ko from "../lib/demo-packs/ko";
import si from "../lib/demo-packs/si";

const PACKS: Record<Locale, StudyPack> = { en, es, fr, pt, de, hi, zh, ja, ko, si };
const OTHERS = LOCALES.filter((l) => l !== DEFAULT_LOCALE);

/** The routes that ask the question. */
const ROUTES = [
  "app/api/extract-image/route.ts",
  "app/api/extract-doc/route.ts",
  "app/api/extract-pdf/route.ts",
] as const;

/** Every string in a pack, in a fixed order, so two packs line up position by
 *  position. Same order as tests/demo-pack.test.ts, for the same reason. */
function strings(pack: StudyPack): string[] {
  return [
    pack.title,
    ...pack.study_guide.flatMap((s) => [s.heading, s.content]),
    ...pack.key_concepts.flatMap((c) => [c.term, c.definition]),
    ...pack.flashcards.flatMap((c) => [c.question, c.answer]),
  ];
}

/**
 * A page of notes, grown one string at a time.
 *
 * A single flashcard answer is not what these routes measure — an extraction is
 * a whole photo or a whole document. Prefixes of the pack are the closest thing
 * the repo has to "the same page, at every length", and they sweep every length
 * from one title to the full pack past both floors.
 */
function prefixes(pack: StudyPack): string[] {
  const parts = strings(pack);
  return parts.map((_, i) => parts.slice(0, i + 1).join("\n"));
}

/**
 * The floors the routes actually enforce, read out of their source.
 *
 * Restating `40` and `200` here would let this file keep passing after someone
 * moved a floor, which is the failure a guard is written to prevent.
 */
function floorsInSource(): number[] {
  const found = new Set<number>();
  for (const rel of ROUTES) {
    const code = withoutComments(src(rel));
    const consts = new Map<string, number>();
    for (const m of code.matchAll(/const\s+([A-Z_][A-Z_0-9]*)\s*=\s*(\d+)\s*;/g)) {
      consts.set(m[1], Number(m[2]));
    }
    for (const m of code.matchAll(/materialChars\([^()]*(?:\([^()]*\))?[^()]*\)\s*[<>]=?\s*([\w$]+)/g)) {
      const raw = m[1];
      const value = /^\d+$/.test(raw) ? Number(raw) : consts.get(raw);
      assert.ok(value !== undefined, `${rel}: floor "${raw}" is not a number this file can read`);
      found.add(value as number);
    }
  }
  return [...found].sort((a, b) => a - b);
}

test("the routes' floors are readable, and there is more than one of them", () => {
  const floors = floorsInSource();
  assert.ok(floors.length >= 2, `expected at least two distinct floors, found ${floors.join(", ")}`);
  for (const floor of floors) assert.ok(floor > 0, `floor ${floor} is not a floor`);
});

test("ten locales holding the same page get the same verdict at every floor", () => {
  const floors = floorsInSource();
  const english = prefixes(PACKS[DEFAULT_LOCALE]);
  for (const floor of floors) {
    for (const locale of OTHERS) {
      const theirs = prefixes(PACKS[locale]);
      assert.equal(theirs.length, english.length, `${locale}: pack is a different shape`);
      for (let i = 0; i < english.length; i++) {
        assert.equal(
          materialChars(theirs[i]) >= floor,
          materialChars(english[i]) >= floor,
          `${locale}: the same page, ${i + 1} strings in, is ${
            materialChars(english[i]) >= floor ? "refused" : "accepted"
          } where English is not, at floor ${floor}`,
        );
      }
    }
  }
});

test("code units fail that same rule, so the measure is doing work", () => {
  const floors = floorsInSource();
  const english = prefixes(PACKS[DEFAULT_LOCALE]);
  for (const floor of floors) {
    let disagreements = 0;
    for (const locale of OTHERS) {
      const theirs = prefixes(PACKS[locale]);
      for (let i = 0; i < english.length; i++) {
        if ((theirs[i].length >= floor) !== (english[i].length >= floor)) disagreements++;
      }
    }
    assert.ok(
      disagreements > 0,
      `at floor ${floor}, String.length already agreed across all ten locales — this corpus ` +
        `cannot tell the two measures apart, so the test above proves nothing`,
    );
  }
});

test("the whole pack measures the same in every locale, which code units do not", () => {
  const whole = (locale: Locale) => strings(PACKS[locale]).join("\n");
  const englishMaterial = materialChars(whole(DEFAULT_LOCALE));
  const englishUnits = whole(DEFAULT_LOCALE).length;

  const materialRatios: number[] = [];
  const unitRatios: number[] = [];
  for (const locale of LOCALES) {
    const material = materialChars(whole(locale)) / englishMaterial;
    const units = whole(locale).length / englishUnits;
    materialRatios.push(material);
    unitRatios.push(units);
    // Translation genuinely changes length — French runs about a fifth longer
    // than English in this pack, Sinhala a couple of percent shorter, and both
    // are real. Three times is not. The measured spread is 0.98x to 1.20x; the
    // band is wider than that and still an order tighter than code units.
    assert.ok(
      material >= 0.9 && material <= 1.25,
      `${locale}: the same pack measures ${material.toFixed(2)}x English in material`,
    );
  }

  const spread = (r: number[]) => Math.max(...r) / Math.min(...r);
  assert.ok(
    spread(unitRatios) >= 2,
    `String.length spread across locales is only ${spread(unitRatios).toFixed(2)}x — the band ` +
      `asserted above is not excluding anything`,
  );
  assert.ok(
    spread(materialRatios) < spread(unitRatios) / 2,
    `material spread ${spread(materialRatios).toFixed(2)}x is not meaningfully tighter than ` +
      `code units at ${spread(unitRatios).toFixed(2)}x`,
  );
});

test("alphabetic script is counted exactly, not approximately", () => {
  // Every script the app ships that is not CJK sits below U+1100, where the
  // measure is one per character — so callers that were counting English, and
  // the Hindi and Sinhala students who were already being measured fairly, see
  // no change at all.
  for (const locale of ["en", "es", "fr", "pt", "de", "hi", "si"] as const) {
    const whole = strings(PACKS[locale]).join("\n");
    assert.equal(
      materialChars(whole),
      Array.from(whole).length,
      `${locale}: material count drifted from the character count`,
    );
  }
  assert.equal(materialChars(""), 0);
  assert.equal(materialChars("hello world"), 11);

  // A character a reader sees once is counted once, however many code units it
  // took to store — the whole reason this is not `.length`.
  assert.equal(materialChars("📚🔬"), 2);
  assert.equal(materialChars("学"), 4);
});

/** Mulberry32 — a seeded generator, so a failure here reproduces. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABETS = [
  "abcdefghijklmnopqrstuvwxyz ",
  "áéíóúñü",
  "अआइईउऊकखगघङचछजझ",
  "අආඇඉඊකඛගඝඞචඡජ",
  "的一是不了人我在有他这为之大来以个中",
  "あいうえおかきくけこアイウエオカキクケコ",
  "가나다라마바사아자차카타파하",
  "📚🧪🔬",
];

function randomText(next: () => number, maxLen: number): string {
  const len = Math.floor(next() * maxLen);
  let out = "";
  for (let i = 0; i < len; i++) {
    const alphabet = ALPHABETS[Math.floor(next() * ALPHABETS.length)];
    const chars = Array.from(alphabet);
    out += chars[Math.floor(next() * chars.length)];
  }
  return out;
}

test("the measure behaves like a count on mixed script", () => {
  const next = rng(20260818);
  for (let trial = 0; trial < 500; trial++) {
    const a = randomText(next, 60);
    const b = randomText(next, 60);

    assert.ok(Number.isInteger(materialChars(a)), `not a whole number of characters: ${a}`);
    assert.ok(materialChars(a) >= 0);

    // Adding text never removes material.
    assert.ok(
      materialChars(a + b) >= materialChars(a),
      `appending shrank the count: ${JSON.stringify(a)} + ${JSON.stringify(b)}`,
    );

    // And two pages pasted together hold what the two pages held, give or take
    // the single rounding at the end.
    assert.ok(
      Math.abs(materialChars(a + b) - materialChars(a) - materialChars(b)) <= 1,
      `not additive: ${JSON.stringify(a)} + ${JSON.stringify(b)}`,
    );

    // ASCII is its own character count, whatever else is in the corpus.
    const ascii = Array.from(a).filter((c) => (c.codePointAt(0) ?? 0) < 0x80).join("");
    assert.equal(materialChars(ascii), Array.from(ascii).length);
  }
});

test("no extraction floor reads a bare .length again", () => {
  for (const rel of ROUTES) {
    const code = withoutComments(src(rel));
    const consts = new Map<string, number>();
    for (const m of code.matchAll(/const\s+([A-Z_][A-Z_0-9]*)\s*=\s*(\d+)\s*;/g)) {
      consts.set(m[1], Number(m[2]));
    }
    // Deliberately not anchored to what is on the left of `.length`. The first
    // version of this guard asked for an identifier there and so read straight
    // past `text.trim().length < 40` — a guard that stops finding the thing it
    // was written to find, without failing, which is the worst kind.
    for (const m of code.matchAll(/\.length\s*([<>]=?)\s*([\w$]+)/g)) {
      const raw = m[2];
      const value = /^\d+$/.test(raw) ? Number(raw) : consts.get(raw);
      // A comparison against zero or a handful is "is there anything at all" or
      // "how many files" — no script disagrees about that. A comparison against
      // a real amount of text is the question this file is about.
      if (value === undefined || value < 20) continue;
      assert.fail(
        `${rel}: \`${m[0]}\` decides whether there is enough text by counting code units. ` +
          `Forty code units of Chinese is most of a paragraph — use materialChars.`,
      );
    }
  }
});
