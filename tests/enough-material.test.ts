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
 * The floors students stand in front of — TRY_MIN_CHARS on /try, and
 * NOTES_MIN_CHARS behind /upload's paste box and /notes's live transcript —
 * were the same defect with a second half: each of them also prints "add N more
 * characters" while you type. A shortfall is in material units and that
 * sentence is an instruction to type characters, so moving the floor without
 * moving the count trades a wrong refusal for a number that cannot be acted on.
 * `charsToGo` is that conversion and the tests at the foot of this file are
 * that rule: the count quoted is the count it actually takes, the sentence and
 * the button never disagree about who is short, and the minimum an empty box
 * states is a promise the countdown never breaks.
 *
 * Ceilings are deliberately not covered. `checkExtracted` in lib/input-limits
 * is an agreement with a payload cap about a string the server measures, and it
 * tells the student the count — a different question, correctly in code units.
 * MAX_NOTES_CHARS and TRY_MAX_CHARS are the same kind of agreement, with a
 * route's 413 and with a `slice`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, DEFAULT_LOCALE, type Locale } from "../lib/i18n/config";
import type { StudyPack } from "../lib/pack-shape";
import { materialChars, charsToGo } from "../lib/i18n/format";
import { TRY_MIN_CHARS, demoTooShort, demoCharsToGo, demoNotesHint } from "../lib/demo-limits";
import { NOTES_MIN_CHARS, notesHint, canGenerate } from "../lib/notes-limits";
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

/** Every file that decides whether there is enough text to work with. */
const ROUTES = [
  "app/api/extract-image/route.ts",
  "app/api/extract-doc/route.ts",
  "app/api/extract-pdf/route.ts",
  "app/api/try/route.ts",
  "lib/demo-limits.ts",
  "lib/notes-limits.ts",
  "lib/pdf-in-browser.ts",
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

/**
 * Every floor in the app, including the demo's — which is applied through
 * `demoTooShort` rather than written at its call sites, so it is imported here
 * rather than read out of the source.
 */
function allFloors(): number[] {
  return [...new Set([...floorsInSource(), TRY_MIN_CHARS])].sort((a, b) => a - b);
}

test("ten locales holding the same page get the same verdict at every floor", () => {
  const floors = allFloors();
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
  // Measured on the 67 same-position strings rather than on the growing page,
  // because a single sentence is short enough to straddle a floor and so there
  // is a crossing to disagree about at every one of them. A sentence is not
  // what these routes measure — that is why the rule above is asserted on the
  // page — but it is the corpus that can tell two measures apart.
  const english = strings(PACKS[DEFAULT_LOCALE]);
  for (const floor of allFloors()) {
    let units = 0;
    let material = 0;
    for (const locale of OTHERS) {
      const theirs = strings(PACKS[locale]);
      for (let i = 0; i < english.length; i++) {
        if ((theirs[i].length >= floor) !== (english[i].length >= floor)) units++;
        if ((materialChars(theirs[i]) >= floor) !== (materialChars(english[i]) >= floor)) material++;
      }
    }
    assert.ok(
      units > 0,
      `at floor ${floor}, String.length already agreed across all ten locales — this corpus ` +
        `cannot tell the two measures apart, so the test above proves nothing`,
    );
    assert.ok(
      material < units,
      `at floor ${floor}, counting material disagrees ${material} times against code units' ` +
        `${units} — it is not an improvement on the thing it replaced`,
    );
  }

  // And on the growing page, where the rule above is asserted, code units are
  // wrong somewhere too — so that test is not passing because nothing there
  // ever crosses a floor.
  let onThePage = 0;
  const englishPage = prefixes(PACKS[DEFAULT_LOCALE]);
  for (const floor of allFloors()) {
    for (const locale of OTHERS) {
      const theirs = prefixes(PACKS[locale]);
      for (let i = 0; i < englishPage.length; i++) {
        if ((theirs[i].length >= floor) !== (englishPage[i].length >= floor)) onThePage++;
      }
    }
  }
  assert.ok(onThePage > 0, "code units agreed everywhere on the page corpus too");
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
      // Ceilings are the other question and correctly in code units: they are
      // agreements with a `slice` or with a route's 413 about the string that
      // is actually being sent, and both of those count code units too.
      if (/MAX/.test(raw)) continue;
      assert.fail(
        `${rel}: \`${m[0]}\` decides whether there is enough text by counting code units. ` +
          `Forty code units of Chinese is most of a paragraph — use materialChars.`,
      );
    }
  }
});

test("the demo's floor is the same floor for everyone", () => {
  // /try is the one screen in this product a stranger reaches before they trust
  // it, and its floor is enforced twice — once in the page so the visitor hears
  // it before the press, once in the route because curl reaches it too. Both
  // now ask `demoTooShort`, so this is one verdict, checked on ten translations
  // of one page.
  const english = prefixes(PACKS[DEFAULT_LOCALE]);
  for (const locale of OTHERS) {
    const theirs = prefixes(PACKS[locale]);
    for (let i = 0; i < english.length; i++) {
      assert.equal(
        demoTooShort(theirs[i]),
        demoTooShort(english[i]),
        `${locale}: the same paste, ${i + 1} strings in, is turned away where English is not`,
      );
    }
  }
});

/** Text of one script, `n` characters of it, for asking whether an instruction
 *  to add `n` characters is an instruction that works. */
const SCRIPTS: Record<string, string> = {
  latin: "the mitochondrion makes atp ",
  devanagari: "कोशिका ऊर्जा बनाती है ",
  sinhala: "සෛලය ශක්තිය සාදයි ",
  han: "细胞产生能量的过程",
  kana: "さいぼうはえねるぎをつくる",
  // No spaces in the CJK samples: the guarantee below is that adding what we
  // asked for works when the text ahead is like the text behind, and a space
  // among Hangul is a character worth two and a half times less than its
  // neighbours.
  hangul: "세포는에너지를만든다",
};

/**
 * The smallest number of characters of `chars`, continuing `text` from position
 * `start`, that reaches `floor` material units.
 *
 * Grown one character at a time and measured, rather than reasoned about, so
 * that the number the app is judged against is an observation and not a second
 * copy of the app's own arithmetic sitting in the test file.
 */
function trueCharsToGo(text: string, floor: number, chars: string[], start: number): number {
  let grown = text;
  let k = 0;
  while (materialChars(grown) < floor) {
    grown += chars[(start + k) % chars.length];
    k++;
    assert.ok(k <= floor * 2, "the text stopped growing towards the floor");
  }
  return k;
}

/**
 * Every countdown in the app that would be quoted about this text at this
 * floor.
 *
 * The screens' own are asked where their floor is the one in play, and only
 * for a string trimming would not change — both trim before they count, and a
 * sample that happens to end on a space is not the text they would be counting.
 * Going through the real exported functions rather than through `charsToGo`
 * twice is the point: what the student reads is what `demoNotesHint` and
 * `notesHint` return, and either one is free to do its own arithmetic on the
 * way, which is exactly how they came to be wrong.
 */
function countdowns(text: string, floor: number): [string, number][] {
  const all: [string, number][] = [["charsToGo", charsToGo(text, floor)]];
  if (text !== text.trim()) return all;
  if (floor === TRY_MIN_CHARS) all.push(["the demo's countdown", demoCharsToGo(text)]);
  if (floor === NOTES_MIN_CHARS) {
    const hint = notesHint(text);
    all.push(["the paste box's countdown", hint?.kind === "short" ? hint.needed : 0]);
  }
  return all;
}

test("the count we quote is the number of characters it actually takes", () => {
  // The point of the sentence is that following it works — and that it does not
  // ask for four times the work. A shortfall measured in material units and
  // printed as an instruction to type characters fails on both halves at once:
  // a Chinese visitor a hundred units short is twenty-six characters short, so
  // "add 100 more characters" asks for four times what is needed, and the same
  // subtraction left in code units asks for a number the button no longer
  // agrees with.
  //
  // The bound is the true minimum, or one more than it. An average taken over
  // the text behind cannot see where the rounding of the text ahead will fall,
  // so one spare character is the honest slack; anything wider is the defect.
  for (const floor of allFloors()) {
    for (const [name, sample] of Object.entries(SCRIPTS)) {
      const chars = Array.from(sample);
      // The promise an average can make is about text like the text it was
      // taken from, so these samples have to be of one weight throughout. The
      // katakana prolonged sound mark is where this bites: it is Script=Common,
      // it costs what a Latin letter costs, and one of them in the sample was
      // enough to land a character short of the floor.
      const weights = new Set(chars.map((c) => materialChars(c)));
      assert.equal(weights.size, 1, `${name}: the sample mixes weights ${[...weights].join(", ")}`);
      for (let start = 1; start < floor; start += 7) {
        const text = Array.from({ length: start }, (_, i) => chars[i % chars.length]).join("");
        if (materialChars(text) >= floor) {
          // Nothing to add exactly where the gate lets them through: the
          // sentence and the button may never disagree about whether the
          // visitor is short, and a countdown of zero printed under a textarea
          // that is already long enough is that disagreement.
          for (const [who, go] of countdowns(text, floor)) {
            assert.equal(go, 0, `${name}: past the floor of ${floor}, ${who} still asked for ${go}`);
          }
          continue;
        }
        const need = trueCharsToGo(text, floor, chars, start);
        for (const [who, go] of countdowns(text, floor)) {
          const grown =
            text + Array.from({ length: go }, (_, i) => chars[(start + i) % chars.length]).join("");
          assert.ok(
            materialChars(grown) >= floor,
            `${name}: ${who} asked for ${go} characters, and adding them leaves ` +
              `${materialChars(grown)} of the ${floor} needed`,
          );
          assert.ok(
            go <= need + 1,
            `${name}: ${who} asked for ${go} characters where ${need} would have cleared ` +
              `the floor of ${floor}`,
          );
        }
      }
    }
  }
});

test("nobody is asked for more characters than the shortfall", () => {
  // A character is worth at least one unit, so the honest answer is never above
  // the gap itself — and in alphabetic script it is exactly the gap, which is
  // the number the app has always printed.
  for (const floor of allFloors()) {
    for (const sample of Object.values(SCRIPTS)) {
      const chars = Array.from(sample);
      for (let n = 1; n < floor; n += 5) {
        const text = Array.from({ length: n }, (_, i) => chars[i % chars.length]).join("");
        if (materialChars(text) >= floor) continue;
        assert.ok(charsToGo(text, floor) <= floor - materialChars(text));
      }
    }
    for (let n = 1; n < floor; n += 5) {
      const ascii = "a".repeat(n);
      assert.equal(charsToGo(ascii, floor), floor - n, "the English count changed");
    }
    assert.equal(charsToGo("", floor), floor, "an empty box has nothing to go on but one-per-character");
    assert.equal(charsToGo("x".repeat(floor), floor), 0);
  }
});

test("the demo's live hint and its press quote the same number", () => {
  // They are two sentences about one string, and they were two subtractions.
  // Asserted in both directions, because a hint drawn from its own comparison
  // is wrong in both: it stays silent while the button refuses, and it goes on
  // saying "add more" — nowadays "add 0 more" — under a textarea the button
  // would already accept.
  let short = 0;
  let enough = 0;
  for (const locale of LOCALES) {
    for (const text of prefixes(PACKS[locale])) {
      const hint = demoNotesHint(text);
      if (demoTooShort(text)) {
        short++;
        assert.equal(hint?.kind, "short", `${locale}: too short, but the hint says nothing`);
        assert.equal(
          hint?.kind === "short" ? hint.needed : -1,
          demoCharsToGo(text),
          `${locale}: the live hint and the press quote different numbers`,
        );
      } else {
        enough++;
        assert.notEqual(
          hint?.kind,
          "short",
          `${locale}: the button would take this press, and the hint still asks for ` +
            `${hint?.kind === "short" ? hint.needed : 0} more characters`,
        );
      }
    }
  }
  // Both arms are reached in every locale's pack, or one of them is asserting
  // about nothing.
  assert.ok(short > 0 && enough > 0, `the corpus only exercises one arm: ${short} short, ${enough} enough`);
});

// ── The two screens people have paid to use ────────────────────────────────
/**
 * /upload's paste box and /notes's live transcript share `notesHint`, and
 * shared it with the same defect: `notes.trim().length < NOTES_MIN_CHARS`.
 *
 * Two hundred code units of Chinese is a lecture. `canGenerate` is derived from
 * the same hint, so this was not a sentence a student could press past — the
 * button was disabled underneath it, on the screen the product is built around
 * and on the one that records a lecture that happened once.
 */

test("the paste box's floor is the same floor for everyone", () => {
  const english = prefixes(PACKS[DEFAULT_LOCALE]);
  for (const locale of OTHERS) {
    const theirs = prefixes(PACKS[locale]);
    for (let i = 0; i < english.length; i++) {
      assert.equal(
        notesHint(theirs[i])?.kind === "short",
        notesHint(english[i])?.kind === "short",
        `${locale}: the same page, ${i + 1} strings in, is called too short where English is not`,
      );
      // The button is drawn from the hint, so it has to move with it — that
      // agreement is the whole reason notesHint exists and it is what a floor
      // written a second time beside the button would break.
      assert.equal(
        canGenerate(theirs[i]),
        canGenerate(english[i]),
        `${locale}: the same page, ${i + 1} strings in, cannot be generated from where English can`,
      );
    }
  }
});

test("the stated minimum is a promise the countdown never breaks", () => {
  // The empty box says "Minimum {min} characters" and quotes NOTES_MIN_CHARS —
  // it has no text yet, so it has no evidence of which script it is about to be
  // handed. That figure is honest only if it is an upper bound: whatever the
  // student then types, the characters behind them plus the characters still
  // being asked for must never come to more than the number they were shown.
  //
  // It holds because no character is worth less than one unit, and it is exact
  // in alphabetic script, which is where the sentence's number came from.
  for (const [name, sample] of Object.entries(SCRIPTS)) {
    const chars = Array.from(sample);
    for (let n = 1; n < NOTES_MIN_CHARS; n += 3) {
      const text = Array.from({ length: n }, (_, i) => chars[i % chars.length]).join("");
      if (text !== text.trim()) continue;
      const hint = notesHint(text);
      if (hint?.kind !== "short") continue;
      assert.ok(
        n + hint.needed <= NOTES_MIN_CHARS,
        `${name}: shown a minimum of ${NOTES_MIN_CHARS}, then asked for ${hint.needed} more ` +
          `on top of the ${n} already typed`,
      );
    }
    const weight = materialChars(chars[0]);
    if (weight === 1) {
      const ascii = "a".repeat(50);
      const hint = notesHint(ascii);
      assert.equal(
        hint?.kind === "short" ? 50 + hint.needed : 0,
        NOTES_MIN_CHARS,
        "the English count is no longer the stated minimum",
      );
    }
  }
});

test("the paste box's hint and its button agree about who is short", () => {
  // Two claims about one string, on one screen: a sentence asking for more
  // characters, and a Generate button. `canGenerate` is derived from the hint
  // rather than checked again beside it — this is that derivation asserted as
  // a rule, over ten translations of one page, so a floor written out a second
  // time next to the button fails here rather than in front of a student.
  let short = 0;
  let enough = 0;
  for (const locale of LOCALES) {
    for (const text of prefixes(PACKS[locale])) {
      const hint = notesHint(text);
      if (hint?.kind === "short") {
        short++;
        assert.equal(canGenerate(text), false, `${locale}: asked for more, and the button took it`);
        assert.ok(hint.needed > 0, `${locale}: told to add nothing, and refused anyway`);
      } else {
        enough++;
        assert.equal(canGenerate(text), true, `${locale}: nothing to add, and the button refused`);
      }
      // The floor is measured on the string the count is taken from. Measure
      // one untrimmed and count the other trimmed and a couple of spaces round
      // a 199-character paste clear a floor of 200 — the screen's own number
      // enforced on a string nobody typed. (The ceiling is deliberately the
      // other way: it is an agreement with what the browser actually sends,
      // which is why this only asks about the short arm.)
      const padded = notesHint(`  \n ${text} \t  `);
      assert.equal(
        padded?.kind === "short" ? padded.needed : null,
        hint?.kind === "short" ? hint.needed : null,
        `${locale}: whitespace round the paste changed how short it is`,
      );
    }
  }
  assert.ok(short > 0 && enough > 0, `the corpus only exercises one arm: ${short} short, ${enough} enough`);
});
