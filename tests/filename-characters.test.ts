/**
 * The name on the file a student downloads their pack as.
 *
 * /pack builds it from the pack's own title -- `exportFilename(pack.title,
 * "csv")` -- and that title is whatever the model called it, in whatever
 * language the student is working in. The name then has to be short enough for
 * a filesystem, so it is cut, and it was cut with `.slice(0, 80)`.
 *
 * `slice` counts UTF-16 code units, which is the right unit for the cap and
 * the wrong one for the cut, and lib/i18n/format.ts already says so on
 * `graphemes`: it "will happily hand back the first half of an emoji or a
 * Sinhala vowel sign with nothing to sit on". Both halves of that sentence
 * were reachable from this one call.
 *
 *  - An emoji is two code units and the ordinary way a student names a deck.
 *    A title with one sitting on the boundary came back ending in a lone
 *    surrogate: not a character, not encodable as UTF-8, and so not a name a
 *    file can be saved under. The browser substitutes for it or drops the name
 *    it was handed.
 *  - Sinhala and Devanagari write a syllable as a consonant plus dependent
 *    signs, so their titles reach 80 units in about 55 characters and the
 *    boundary falls inside a cluster far more often than a Latin one does. The
 *    file then arrives named with a consonant whose vowel sign has been
 *    sheared off, which is a shape no reader of that script would ever write.
 *
 * The rule held below is one rule: **the cap is spent in the machine's unit
 * and the cut is made between the reader's characters.** The cap stays in code
 * units deliberately. A filesystem counts UTF-16 units or UTF-8 bytes and
 * never characters, so a cap of "80 characters" is 240 bytes of Sinhala and
 * creeps towards a real limit that a cap of 80 units cannot reach.
 *
 * The corpus is not a list of hand-picked titles. It is built from the app's
 * own ten dictionaries -- every sentence the product ships, in every script it
 * ships them in -- cut to title lengths at seeded random and sprinkled with
 * the emoji students actually put in deck names. The guards below assert that
 * the corpus really does contain the dangerous shapes rather than trusting it.
 */
import { before, test } from "node:test";
import assert from "node:assert/strict";

import { exportFilename } from "../lib/export";
import { clipToUnits, graphemes } from "../lib/display-width";
import { LOCALES, loadDictionary, getDictionary, type Locale } from "../lib/i18n";

// ---- the corpus -----------------------------------------------------

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

function leaves(node: unknown, out: string[] = []): string[] {
  if (typeof node === "string") {
    out.push(node);
    return out;
  }
  if (node && typeof node === "object") for (const v of Object.values(node as object)) leaves(v, out);
  return out;
}

/**
 * The invisible code points this file needs, written as escapes because a
 * literal one is a character nobody reviewing this could see. U+FE0F asks for
 * the picture rather than the symbol, U+200D joins a woman and a microscope
 * into one scientist, and U+0DCA is the Sinhala virama that binds a consonant
 * to the letter after it.
 */
const VS16 = "️";
const ZWJ = "‍";
const VIRAMA = "්";

/** Emoji students put in deck names: one code point, two, and a joined pair. */
const DECORATIONS = ["\u{1F4DA}", "\u{1F9EC}", `\u{2697}${VS16}`, `\u{1F469}${ZWJ}\u{1F52C}`, "⭐"];

const PROSE = {} as Record<Locale, readonly string[]>;

/**
 * Titles at every length around the boundary, in all ten scripts.
 *
 * Built by joining real sentences until the string is long enough, then
 * trimming to a target length that walks across the cap: the interesting cut
 * is the one that lands where nobody predicted, so the lengths are swept
 * rather than chosen.
 */
let TITLES: readonly { locale: Locale; title: string }[] = [];

function buildTitles(): readonly { locale: Locale; title: string }[] {
  const random = rng(20260818);
  const out: { locale: Locale; title: string }[] = [];
  for (const locale of LOCALES) {
    const pool = PROSE[locale];
    for (let i = 0; i < 120; i++) {
      let text = "";
      while (text.length < 220) text += `${pool[Math.floor(random() * pool.length)]} `;
      // 60..140 units, which straddles the cap from both sides.
      const target = 60 + Math.floor(random() * 81);
      // The raw material is cut with `slice` on purpose: a title is a string
      // somebody else wrote, and it can arrive mid-cluster too.
      let title = text.slice(0, target);
      const roll = random();
      if (roll < 0.45) {
        const emoji = DECORATIONS[Math.floor(random() * DECORATIONS.length)];
        // Sometimes in front, sometimes lying exactly astride the cap.
        title = roll < 0.2 ? `${emoji} ${title}` : `${title.slice(0, 79)}${emoji}${title.slice(79)}`;
      }
      out.push({ locale, title });
    }
  }
  return out;
}

before(async () => {
  for (const locale of LOCALES) await loadDictionary(locale);
  for (const locale of LOCALES) PROSE[locale] = leaves(getDictionary(locale));
  TITLES = buildTitles();
});

/** The cap, discovered from behaviour rather than imported. */
const CAP = exportFilename("x".repeat(400), "csv").length - ".csv".length;

const stemOf = (name: string) => name.slice(0, -".csv".length);

const hasLoneSurrogate = (text: string) =>
  [...text].some((ch) => {
    const cp = ch.codePointAt(0)!;
    return cp >= 0xd800 && cp <= 0xdfff;
  });

/** What `.slice(0, CAP)` produced, so a test can ask whether it differed. */
const oldStem = (title: string) =>
  title
    .normalize("NFC")
    .replace(/[\u0000-\u001F\u007F<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, CAP)
    .replace(/[. ]+$/, "");

// ---- the corpus is worth running against ----------------------------

test("the corpus reaches every script and lands on the cap from both sides", () => {
  assert.equal(TITLES.length, LOCALES.length * 120);
  for (const locale of LOCALES) {
    const mine = TITLES.filter((t) => t.locale === locale);
    assert.equal(mine.length, 120, locale);
    assert.ok(
      mine.some((t) => t.title.length < CAP),
      `${locale}: nothing under the cap`,
    );
    assert.ok(
      mine.filter((t) => t.title.length > CAP).length > 60,
      `${locale}: too little over the cap`,
    );
  }
});

test("the corpus contains the cuts that used to break a character", () => {
  const split = TITLES.filter(({ title }) => oldStem(title) !== stemOf(exportFilename(title, "csv")));
  assert.ok(split.length > 150, `only ${split.length} titles were cut differently`);

  // A lone surrogate is the loudest of the two failures, and the corpus has to
  // contain it or the test proving it gone proves nothing.
  const halved = TITLES.filter(({ title }) => hasLoneSurrogate(oldStem(title)));
  assert.ok(halved.length > 20, `only ${halved.length} titles used to lose half an emoji`);

  // And the quiet one, which is why this is an i18n defect rather than an
  // emoji defect: a cluster of two or more code units cut through the middle,
  // in the two scripts that write their syllables that way.
  for (const locale of ["hi", "si"] as const) {
    const mine = TITLES.filter((t) => t.locale === locale && !hasLoneSurrogate(oldStem(t.title)));
    const broken = mine.filter(({ title }) => oldStem(title) !== stemOf(exportFilename(title, "csv")));
    assert.ok(broken.length > 10, `${locale}: only ${broken.length} cuts changed`);
  }

  // Latin has to be in the corpus and has to be untouched: the discrimination
  // runs both ways, or "cut differently" would only ever mean "cut wrong".
  const en = TITLES.filter((t) => t.locale === "en" && !/[^\p{ASCII}]/u.test(t.title));
  assert.ok(en.length > 20, `only ${en.length} plain-ASCII English titles`);
  for (const { title } of en) {
    assert.equal(exportFilename(title, "csv"), `${oldStem(title) || "stydra"}.csv`, title);
  }
});

// ---- the rule -------------------------------------------------------

test("nothing in a filename is a piece of a character", () => {
  for (const { locale, title } of TITLES) {
    const stem = stemOf(exportFilename(title, "csv"));
    if (stem === "stydra") continue; // fell back; nothing of the title survives
    // Every cluster that came out is a cluster that went in. A halved emoji,
    // or a consonant robbed of its vowel sign, is in neither set.
    const whole = new Set(graphemes(title.normalize("NFC")));
    for (const cluster of graphemes(stem)) {
      if (cluster === " ") continue; // the cleaner writes spaces over reserved characters
      assert.ok(
        whole.has(cluster),
        `${locale}: ${JSON.stringify(cluster)} is not a character of the title`,
      );
    }
  }
});

test("no filename carries half a surrogate pair", () => {
  for (const { locale, title } of TITLES) {
    const name = exportFilename(title, "csv");
    assert.ok(!hasLoneSurrogate(name), `${locale}: ${JSON.stringify(name)}`);
    // A name that cannot round-trip through UTF-8 is not a name a file can be
    // written under, whatever it looks like in a debugger.
    assert.equal(Buffer.from(name, "utf8").toString("utf8"), name, locale);
  }
});

test("the cap is still spent in the unit the filesystem counts", () => {
  assert.ok(CAP > 0 && CAP <= 80, `cap is ${CAP}`);
  for (const { locale, title } of TITLES) {
    const name = exportFilename(title, "csv");
    assert.ok(stemOf(name).length <= CAP, `${locale}: ${stemOf(name).length} units`);
    // 255 is the ceiling on APFS and ext4, and there it is counted in bytes.
    assert.ok(
      Buffer.byteLength(name, "utf8") <= 255,
      `${locale}: ${Buffer.byteLength(name, "utf8")} bytes`,
    );
  }
});

test("a whole character that fits is kept", () => {
  // The cut has to be the *longest* safe prefix and not merely a safe one: a
  // fix that gave up early would satisfy every property above while renaming
  // every student's download to something shorter than it needed to be.
  for (const { locale, title } of TITLES) {
    const kept = clipToUnits(title, CAP);
    assert.ok(title.startsWith(kept), `${locale}: not a prefix`);
    const next = graphemes(title)[graphemes(kept).length];
    if (next === undefined) {
      assert.equal(kept, title, locale);
    } else {
      assert.ok(
        kept.length + next.length > CAP,
        `${locale}: ${JSON.stringify(next)} would still have fitted`,
      );
    }
  }
});

test("a title that already fits is not touched at all", () => {
  let fitted = 0;
  for (const { locale, title } of TITLES) {
    if (title.length > CAP) continue;
    fitted++;
    assert.equal(clipToUnits(title, CAP), title, locale);
  }
  assert.ok(fitted > 100, `only ${fitted} titles were already short enough`);
});

// ---- the two shapes by name -----------------------------------------

test("an emoji on the boundary is dropped, not halved", () => {
  // 79 units of title and a two-unit emoji: `.slice(0, 80)` took the first
  // half of it and left U+D83D sitting on the end of the filename.
  const title = `${"x".repeat(79)}\u{1F4DA}`;
  assert.equal(oldStem(title), `${"x".repeat(79)}\uD83D`);
  assert.equal(exportFilename(title, "csv"), `${"x".repeat(79)}.csv`);
});

test("a Sinhala syllable on the boundary keeps its parts together", () => {
  // U+0D9A U+0DCA U+200D U+0DC2 is a consonant, a virama, a joiner and a
  // second consonant: one written syllable, four code units. Cut at 80 the
  // file was named with a letter carrying a mark that belongs to the letter
  // after it, which is what a sheared vowel sign looks like.
  const ka = "ක";
  const title = `${ka.repeat(78)}${ka}${VIRAMA}${ZWJ}ෂ`;
  assert.ok(oldStem(title).endsWith(VIRAMA), JSON.stringify(oldStem(title).slice(-4)));
  assert.equal(stemOf(exportFilename(title, "csv")), ka.repeat(78));
});

// ---- the helper's own edges -----------------------------------------

test("a budget with no room in it yields a name to fall back from", () => {
  assert.equal(clipToUnits("\u{1F4DA}", 0), "");
  assert.equal(clipToUnits("\u{1F4DA}", -1), "");
  // One cluster, over budget on its own: nothing rather than half of it.
  const scientist = `\u{1F469}${ZWJ}\u{1F52C}`;
  assert.equal(clipToUnits(scientist, 3), "");
  assert.equal(exportFilename(scientist, "csv", "cards"), `${scientist}.csv`);
});
