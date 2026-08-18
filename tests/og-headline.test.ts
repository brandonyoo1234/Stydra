/**
 * The pack title in the share-link preview image, cut to fit.
 *
 * The preview card is the one picture a classmate sees before deciding whether
 * to open a shared pack, and it is a PNG: whatever it says is baked in, sitting
 * in a group chat, unfixable after it is pasted. The headline on it was cut
 * with `headline.length > 90 ? headline.slice(0, 88) + "…"`.
 *
 * `length` counts UTF-16 code units, which is neither the number of characters
 * a reader sees nor the room they take. That measure is correct for one
 * alphabet out of the ten this app ships in, and it fails the others three
 * different ways:
 *
 *  - It can cut between the halves of a surrogate pair. A title with an emoji
 *    in it — the ordinary way a student names a deck — becomes a lone
 *    surrogate, which is not a character and draws as a hollow box.
 *  - It can cut inside a grapheme. Sinhala writes කො as a consonant plus a
 *    dependent vowel sign; Devanagari, Hangul jamo and any decomposed accent
 *    are the same shape. The cut leaves the mark stranded on its own, at 68px,
 *    in front of the ellipsis.
 *  - It measures a CJK ideograph as one, when it is drawn about twice as wide
 *    as a Latin letter. Ninety of them is roughly a hundred and eighty letters'
 *    worth of headline, so a Japanese or Chinese title sails through the check
 *    and then overflows the card it was measured for.
 *
 * The rule these tests hold is one rule, not three: **the headline is measured
 * in the columns it occupies and cut between graphemes.** Every property below
 * follows from it and none of them names a language — a script this app adds
 * later is covered the day it arrives.
 *
 * The corpus is generated rather than listed. Hand-written examples would only
 * ever prove the three cases somebody thought of, and the interesting cut is
 * the one that lands at a boundary nobody predicted, so titles are built from
 * seven script pools at seeded random lengths and the guards at the bottom
 * assert the corpus actually contains each dangerous shape rather than
 * trusting that it does.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { clampToWidth, displayWidth, graphemeWidth, graphemes } from "../lib/display-width";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The budget the card is drawn around, and the one the route passes. */
const MAX = 90;

/** What the card used to do, kept here so the guards can prove the corpus
 *  contains cases where it is wrong. Never used as an expectation. */
const naive = (text: string) => (text.length > 90 ? text.slice(0, 88) + "…" : text);

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

/**
 * Words in the scripts the app ships dictionaries for, plus the pictographs a
 * student reaches for when naming a deck.
 *
 * The Sinhala and Devanagari entries carry real dependent vowel signs and a
 * zero-width joiner, which is the whole point of having them: they are strings
 * whose grapheme count and whose code-unit count are different numbers.
 */
const POOLS: Record<string, readonly string[]> = {
  latin: ["Cell", "Biology", "revision", "photosynthèse", "Zellbiologie", "mitocôndria", "célula", "Estudio"],
  sinhala: ["කොෂ", "ජීව", "විද්‍යාව", "පුනරීක්ෂණය", "ඉගෙනුම්", "සෛලය", "අධ්‍යයනය"],
  devanagari: ["कोशिका", "जीवविज्ञान", "अध्ययन", "प्रकाश", "संश्लेषण", "स्मृति"],
  han: ["细胞生物学", "光合作用", "复习", "记忆", "日本語", "漢字", "復習"],
  kana: ["みつばち", "こうごうせい", "さいぼう", "ミトコンドリア"],
  hangul: ["세포생물학", "복습", "한국어", "광합성", "기억"],
  emoji: ["📚", "🧬", "🔬", "👩‍🔬", "🇱🇰", "⚗️", "🧠"],
};

const SCRIPTS = Object.keys(POOLS);

/**
 * One title: a random mix of one to three scripts, grown a word at a time until
 * it passes a target code-unit length.
 *
 * Code units rather than columns for the target, deliberately — the target is
 * what decides whether the OLD measure would have fired, and the corpus has to
 * straddle its threshold in order to contain the cases it got wrong.
 */
function makeTitle(next: () => number): string {
  const count = 1 + Math.floor(next() * 3);
  const chosen: string[] = [];
  for (let i = 0; i < count; i++) chosen.push(SCRIPTS[Math.floor(next() * SCRIPTS.length)]);
  const target = 4 + Math.floor(next() * 200);
  const words: string[] = [];
  let units = 0;
  while (units < target) {
    const pool = POOLS[chosen[Math.floor(next() * chosen.length)]];
    const word = pool[Math.floor(next() * pool.length)];
    words.push(word);
    units += word.length + 1;
  }
  // Stored titles are capped at 200 code units by coerceTitle, so the corpus is
  // capped the same way — including the fact that THAT cut is a blunt one, which
  // is exactly the kind of half-a-character this function has to survive being
  // handed.
  return words.join(" ").slice(0, 200);
}

const CORPUS = (() => {
  const next = rng(20260818);
  return Array.from({ length: 1200 }, () => makeTitle(next));
})();

/** A lone half of a surrogate pair — a code unit that is not a character. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** Was `text` cut, i.e. did the clamp have to spend a column on the ellipsis? */
const wasCut = (text: string, out: string) => out !== text;

test("a clamped headline fits the columns the card has", () => {
  for (const title of CORPUS) {
    const out = clampToWidth(title, MAX);
    assert.ok(
      displayWidth(out) <= MAX,
      `"${title}" clamped to ${displayWidth(out)} columns, over ${MAX}`,
    );
  }
});

test("nothing in a clamped headline is half a character", () => {
  for (const title of CORPUS) {
    const out = clampToWidth(title, MAX);
    assert.ok(!LONE_SURROGATE.test(out), `lone surrogate in the clamp of "${title}"`);
  }
});

test("the cut lands between graphemes of the title it came from", () => {
  const original = CORPUS.map((t) => graphemes(t));
  for (const [i, title] of CORPUS.entries()) {
    const out = clampToWidth(title, MAX);
    if (!wasCut(title, out)) continue;
    assert.ok(out.endsWith("…"), `"${title}" was cut without an ellipsis`);
    const kept = out.slice(0, -1);
    // Whole graphemes of the original, in order, from the start: the only
    // shapes a prefix may take. Trailing whitespace is dropped, and a run of
    // whitespace is whole graphemes too, so this stays exact.
    const clusters = original[i];
    let k = 0;
    let built = "";
    while (built.length < kept.length && k < clusters.length) built += clusters[k++];
    assert.equal(built, kept, `"${title}" was cut inside a character`);
  }
});

test("a headline is cut as late as it can be", () => {
  for (const title of CORPUS) {
    const out = clampToWidth(title, MAX);
    if (!wasCut(title, out)) continue;
    const kept = out.slice(0, -1);
    const clusters = graphemes(title);
    let used = 0;
    let k = 0;
    while (k < clusters.length && used + graphemeWidth(clusters[k]) <= MAX - 1) {
      used += graphemeWidth(clusters[k]);
      k++;
    }
    // Everything that fit is kept, bar whitespace nobody would want in front of
    // an ellipsis. So the only graphemes dropped from the front-of-title run
    // are blank ones.
    const fitted = clusters.slice(0, k).join("");
    assert.equal(fitted.replace(/\s+$/u, ""), kept, `"${title}" was cut earlier than it had to be`);
  }
});

test("a headline that fits is left exactly as the student wrote it", () => {
  for (const title of CORPUS) {
    if (displayWidth(title) > MAX) continue;
    assert.equal(clampToWidth(title, MAX), title, `"${title}" fits and was altered anyway`);
  }
});

test("a headline that does not fit is always cut", () => {
  for (const title of CORPUS) {
    if (displayWidth(title) <= MAX) continue;
    const out = clampToWidth(title, MAX);
    assert.notEqual(out, title, `"${title}" is ${displayWidth(title)} columns and was left whole`);
  }
});

test("width counts a drawn shape once, however it is spelled", () => {
  // A grapheme is one shape whatever went into it: precomposed or decomposed,
  // one code point or six. Named cases, because these pin the measure itself
  // rather than the rule built on it.
  assert.equal(displayWidth("\u00E9"), 1, "precomposed é");
  assert.equal(displayWidth("e\u0301"), 1, "e + combining acute");
  assert.equal(displayWidth("කො"), 1);
  assert.equal(displayWidth("कि"), 1);
  assert.equal(displayWidth("abc"), 3);
  // Wide: an ideograph, a kana, a Hangul syllable, an emoji, a joined emoji.
  assert.equal(displayWidth("细"), 2);
  assert.equal(displayWidth("ぼ"), 2);
  assert.equal(displayWidth("복"), 2);
  assert.equal(displayWidth("📚"), 2);
  assert.equal(displayWidth("👩‍🔬"), 2);
  // A zero-width joiner and a variation selector are machinery, not width.
  assert.equal(displayWidth("\u200D"), 1, "a joiner alone still has to cost something");
  assert.equal(displayWidth("⚗️"), 2);
});

/**
 * Every combining mark the ten scripts write with, as escapes: a literal one is
 * a character nobody reviewing this file could see.
 *
 * Two of them — the combining kana voiced sound mark and the ideographic level
 * tone mark — have code points inside the CJK blocks, so a measure that charged
 * a mark by the block it sits in would call those two columns wide. The
 * variation selector U+FE0F is deliberately absent: it does not ask for room of
 * its own, it asks for the emoji rendering of its neighbour, which is a square
 * em, and that is the separate rule pinned above.
 */
const MARKS = [
  "́", // combining acute — decomposed é, in French, Spanish, Portuguese
  "̈", // combining diaeresis — German
  "්", // Sinhala al-lakuna
  "ෙ", // Sinhala vowel sign kombuva
  "्", // Devanagari virama
  "ि", // Devanagari vowel sign i
  "゙", // combining katakana voiced sound mark — inside a wide block
  "〪", // ideographic level tone mark — inside a wide block
  "‍", // zero-width joiner
  "⃣", // combining enclosing keycap
];

/** One drawn shape per script, for the marks to sit on. */
const BASES = ["a", "é", "ක", "क", "か", "细", "복", "📚", "👩‍🔬"];

/**
 * The rule the zero-width set exists to state: **a mark is drawn onto the
 * letter in front of it, so it adds no room to that letter — and a mark that
 * arrives with nothing to attach to is machinery, not a wide glyph.**
 *
 * Written as a property over every base × every mark rather than as examples,
 * because the marks that discriminate are the ones whose code point happens to
 * fall in a block the measure calls wide, and which ones those are is a fact
 * about Unicode's block layout rather than something worth hand-listing.
 */
test("a mark drawn onto a letter does not widen the letter", () => {
  for (const base of BASES) {
    const alone = displayWidth(base);
    for (const mark of MARKS) {
      const cluster = base + mark;
      assert.equal(
        graphemes(cluster).length,
        1,
        `${JSON.stringify(cluster)} is not one grapheme, so it is not the case under test`,
      );
      assert.equal(
        displayWidth(cluster),
        alone,
        `${JSON.stringify(mark)} widened ${JSON.stringify(base)} past ${alone}`,
      );
    }
  }
});

test("a mark with nothing to attach to is one column, never two", () => {
  for (const mark of MARKS) {
    assert.equal(displayWidth(mark), 1, `${JSON.stringify(mark)} alone`);
  }
});

test("the marks include ones whose code points sit in a wide block", () => {
  // Without these the two tests above also pass against a measure that never
  // skips marks at all: outside the CJK blocks a mark's own code point is one
  // column, and one column is what the base beneath it already costs. These are
  // what make the property discriminate.
  const wide = MARKS.filter((m) => /[⺀-〾ぁ-㏿]/u.test(m));
  assert.ok(wide.length >= 2, `only ${wide.length} marks sit inside a wide block`);
});

/**
 * The measure, observed through the corpus rather than asserted about directly.
 *
 * If width is really counted in columns, then how much of a title survives the
 * cut has to depend on the script it is written in — an ideograph is two
 * columns, so a Chinese title keeps about half as many characters as a Spanish
 * one of the same budget, and a Sinhala consonant carrying a vowel sign is one
 * shape and keeps as many as the Spanish. That is a consequence nothing else
 * produces: a clamp counting code units keeps ~89 of everything, and one
 * charging per code point inside a cluster keeps ~50 of the Sinhala.
 */
test("how much of a title survives depends on the script it is written in", () => {
  const bands = [
    // A run of ideographs, kana or Hangul, at two columns each.
    ["wide", /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\s]+$/u, 40, 60],
    // Latin, at one column each: nearly the whole budget's worth of letters.
    ["Latin", /^[\p{Script=Latin}\s]+$/u, 80, MAX],
    // Sinhala and Devanagari: also one column each, because a base letter and
    // its dependent vowel sign are one shape and not two.
    ["Sinhala or Devanagari", /^[\p{Script=Sinhala}\p{Script=Devanagari}\s\u200D]+$/u, 80, MAX],
  ] as const;

  for (const [name, re, low, high] of bands) {
    const kept = CORPUS.filter((t) => re.test(t) && displayWidth(t) > MAX).map(
      (t) => graphemes(clampToWidth(t, MAX).slice(0, -1)).length,
    );
    assert.ok(kept.length >= 20, `only ${kept.length} over-long ${name} titles in the corpus`);
    for (const n of kept) {
      assert.ok(
        n >= low && n <= high,
        `a ${name} title kept ${n} characters, outside ${low}–${high}`,
      );
    }
  }
});

test("the preview card measures its headline in columns", () => {
  const source = withoutComments(src("app/share/[share_id]/opengraph-image.tsx"));
  assert.match(source, /clampToWidth\(headline,/, "the card no longer clamps its headline by width");
  assert.ok(
    !/headline\.(length|slice)/.test(source),
    "the card is measuring or cutting its headline by code unit again",
  );
});

// ── Discrimination guards ─────────────────────────────────────────────────
//
// The tests above pass trivially against a corpus of short Latin titles. These
// assert the corpus is not that: each dangerous shape has to be in it in
// numbers, so a rule that only holds for English cannot pass by accident.

test("the corpus exercises the shapes the old measure got wrong", () => {
  let splitSurrogate = 0;
  let splitGrapheme = 0;
  let overWideButShort = 0;
  let latinClamped = 0;
  let fitsWhole = 0;

  for (const title of CORPUS) {
    const old = naive(title);
    if (LONE_SURROGATE.test(old)) splitSurrogate++;
    if (old !== title) {
      const kept = old.slice(0, -1);
      const clusters = graphemes(title);
      let built = "";
      let k = 0;
      while (built.length < kept.length && k < clusters.length) built += clusters[k++];
      if (built !== kept) splitGrapheme++;
    }
    if (title.length <= 90 && displayWidth(title) > 90) overWideButShort++;
    if (/^[\p{Script=Latin}\s]+$/u.test(title) && displayWidth(title) > MAX) latinClamped++;
    if (displayWidth(title) <= MAX) fitsWhole++;
  }

  assert.ok(splitSurrogate >= 20, `only ${splitSurrogate} titles the old cut split an emoji in half`);
  assert.ok(splitGrapheme >= 20, `only ${splitGrapheme} titles the old cut split a grapheme`);
  assert.ok(
    overWideButShort >= 20,
    `only ${overWideButShort} titles the old measure waved through while over-wide`,
  );
  assert.ok(latinClamped >= 20, `only ${latinClamped} long Latin titles — the case that already worked`);
  assert.ok(fitsWhole >= 20, `only ${fitsWhole} titles short enough to pass through untouched`);
});

test("the corpus spans every script the app has a dictionary for", () => {
  const scripts = [
    ["Latin", /\p{Script=Latin}/u],
    ["Sinhala", /\p{Script=Sinhala}/u],
    ["Devanagari", /\p{Script=Devanagari}/u],
    ["Han", /\p{Script=Han}/u],
    ["Hiragana or Katakana", /\p{Script=Hiragana}|\p{Script=Katakana}/u],
    ["Hangul", /\p{Script=Hangul}/u],
    ["pictographs", /\p{Extended_Pictographic}/u],
  ] as const;
  for (const [name, re] of scripts) {
    const n = CORPUS.filter((t) => re.test(t)).length;
    assert.ok(n >= 20, `only ${n} titles contain ${name}`);
  }
});
