/**
 * The heading a deep dive is filed under is written in the language the
 * article was ordered in.
 *
 * /api/deepdive tells the model, in so many words, to write "every sentence of
 * instructional prose" in the student's language — and then, when the model
 * answers with the article and no envelope around it, the route has to supply
 * the title itself. It supplied `` `Deep dive: ${title}` ``, an English literal,
 * to a Sinhala reader.
 *
 * That is not a label somebody can re-render later. The browser writes what
 * this route returns into the `deepdives` table, and the saved-dives shelf and
 * the article's own heading read it back from there for as long as the account
 * keeps the article. A stored sentence is frozen in the language it was raised
 * in; raising it in English froze it in English, under a Sinhala article, with
 * a month's Pro generation already spent on it. Switching the interface
 * language afterwards cannot reach it — by then it is a `string` in a column
 * and nothing can tell it was ever a sentence anyone chose.
 *
 * So the rule, and it is a rule rather than a list of ten expected strings:
 *
 *   For every language this app ships in, and for any pack title a student can
 *   give a pack, the fallback heading is that language's own sentence with the
 *   student's title carried through it unchanged — never English's, unless
 *   English is what was asked for; never a template with its hole still in it;
 *   and never a separator with nothing after it.
 *
 * The expected sentence is read out of each dictionary module directly rather
 * than through `translate`, for two reasons. It keeps the assertion about *the
 * locale's own words* instead of about a string written twice. And it leaves
 * the loader untouched: `translate` falls back to English per key when a
 * dictionary is not in memory, so a test that pre-loaded them would pass
 * happily against a helper that never loads anything — which is precisely the
 * production failure, where the process serving the request has loaded no
 * chunk at all.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { deepDiveFallbackTitle } from "../lib/deepdive-title";
import { LOCALES, type Locale } from "../lib/i18n/config";
import type { Dictionary } from "../lib/i18n";
import { apiRoutes, closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

import en from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

/** Every dictionary, by locale — imported, not loaded, so `loadDictionary`
 *  is left to be exercised by the thing under test. */
const DICTS: Record<Locale, Dictionary> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

/** What that locale writes above an article about `title`. */
const template = (locale: Locale) => DICTS[locale].deepdive.fallbackTitle;
/** And what it writes when there is no subject to name. */
const bare = (locale: Locale) => DICTS[locale].deepdive.title;

// ── the corpus ─────────────────────────────────────────────────────────────

/** Seeded, so a failure names the same title every time it is run. */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * The pieces a pack title is built out of.
 *
 * Packs are named by students, from a file name, a lecture, or whatever they
 * typed — so the alphabet here is deliberately not Latin prose. The braces and
 * the bare `{title}` are in it because the title is substituted into a template
 * that is written with braces: a title carrying one of its own must not be
 * read as a hole, and must not have a hole read out of it.
 */
const PIECES = [
  "Photosynthesis", "Sets", "第 3 章", "ප්‍රභාසංශ්ලේෂණය", "प्रकाश संश्लेषण",
  "光合成", "광합성", "Química orgánica", "Révisions", "Zellbiologie",
  "{title}", "{", "}", "{count}", "Ch. 7 — the Krebs cycle",
  "a", "  ", "\t", "\n", "", "…", "«notes»", "1/2", "50% off",
];

/** The pieces with enough in them to build a long title out of. */
const SUBSTANTIAL = PIECES.filter((p) => p.trim().length >= 3);

/** One pack title. Some are blank, some are long, some are only whitespace. */
function packTitle(rnd: () => number): string {
  const roll = rnd();
  if (roll < 0.08) return "";
  if (roll < 0.16) return " ".repeat(1 + Math.floor(rnd() * 4));
  if (roll < 0.30) {
    // Long: `coerceTitle` caps at MAX_TITLE_CHARS, so a real title can be
    // hundreds of characters of somebody's lecture heading.
    return SUBSTANTIAL[Math.floor(rnd() * SUBSTANTIAL.length)].repeat(20 + Math.floor(rnd() * 30));
  }
  const parts = 1 + Math.floor(rnd() * 3);
  let out = "";
  for (let i = 0; i < parts; i++) {
    out += (i ? " " : "") + PIECES[Math.floor(rnd() * PIECES.length)];
  }
  // Leading and trailing whitespace happens: a title pasted off a slide.
  if (rnd() < 0.2) out = ` ${out}`;
  if (rnd() < 0.2) out = `${out} `;
  return out;
}

const TITLES = (() => {
  const rnd = prng(20260818);
  return Array.from({ length: 240 }, () => packTitle(rnd));
})();

/** Every locale against every title. */
const CASES: { locale: Locale; title: string }[] = LOCALES.flatMap((locale) =>
  TITLES.map((title) => ({ locale, title })),
);

// ── the corpus is worth running ────────────────────────────────────────────

test("the corpus holds the shapes the rule is about", () => {
  const blank = TITLES.filter((t) => t.trim() === "").length;
  const braced = TITLES.filter((t) => t.includes("{")).length;
  const nonLatin = TITLES.filter((t) => /[^\p{Script=Latin}\p{White_Space}\p{P}\p{N}]/u.test(t)).length;
  const long = TITLES.filter((t) => t.length >= 100).length;
  const padded = TITLES.filter((t) => t.trim() !== "" && t !== t.trim()).length;

  // A corpus of two hundred and forty "Photosynthesis" would pass every
  // assertion below and prove nothing, so each interesting shape has to be in
  // it in quantity before the rest of this file is allowed to mean anything.
  assert.ok(blank >= 20, `only ${blank} blank titles`);
  assert.ok(braced >= 20, `only ${braced} titles carrying a brace`);
  assert.ok(nonLatin >= 40, `only ${nonLatin} titles outside the Latin script`);
  assert.ok(long >= 20, `only ${long} long titles`);
  assert.ok(padded >= 20, `only ${padded} titles with whitespace around them`);
  assert.equal(CASES.length, LOCALES.length * TITLES.length);
  assert.equal(LOCALES.length, 10);
});

test("the ten dictionaries are ten different sentences", () => {
  // The language rule below is only a rule where the languages differ. If nine
  // dictionaries were copies of the English, every assertion about "not
  // English" would pass by saying nothing.
  const differ = LOCALES.filter((l) => l !== "en" && template(l) !== template("en"));
  assert.equal(differ.length, LOCALES.length - 1, `${differ.length} of 9 locales differ from English`);
  const bares = LOCALES.filter((l) => l !== "en" && bare(l) !== bare("en"));
  assert.equal(bares.length, LOCALES.length - 1, `${bares.length} of 9 bare headings differ from English`);
  // And each one still has the hole the student's title goes into.
  for (const locale of LOCALES) {
    assert.ok(template(locale).includes("{title}"), `${locale} has no {title} hole`);
  }
});

// ── the rule ───────────────────────────────────────────────────────────────

test("the stored heading is the reader's own sentence, carrying their own title", async () => {
  const wrong: string[] = [];
  let named = 0;
  let bared = 0;

  for (const { locale, title } of CASES) {
    const got = await deepDiveFallbackTitle(locale, title);
    const subject = title.trim();
    const want = subject ? template(locale).replace("{title}", () => subject) : bare(locale);
    if (got !== want) {
      wrong.push(`${locale} ${JSON.stringify(title)}: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`);
      continue;
    }
    if (subject) {
      named++;
      // The student's own words, through untouched — a title is not ours to
      // trim into shape beyond the whitespace around it.
      if (!got.includes(subject)) wrong.push(`${locale} ${JSON.stringify(title)}: lost the subject`);
    } else {
      bared++;
      // No separator left hanging over nothing. The heading is saved exactly
      // as it is drawn, so "Deep dive: " would be the article's name forever.
      if (got !== got.trim()) wrong.push(`${locale} blank title: ${JSON.stringify(got)} ends in space`);
      if (got.length >= template(locale).length) {
        wrong.push(`${locale} blank title: still the template — ${JSON.stringify(got)}`);
      }
    }
  }

  assert.deepEqual(wrong.slice(0, 12), []);
  assert.ok(named >= 1500, `only ${named} cases named a subject`);
  assert.ok(bared >= 200, `only ${bared} cases had no subject to name`);
});

test("no reader is handed English because their dictionary was never fetched", async () => {
  // The half of the rule that a passing test can lose without noticing:
  // `translate` answers out of memory and falls back to English per key, so a
  // helper that forgets to fetch the chunk returns a perfectly well-formed
  // English sentence and no error anywhere. Asserted as "not what English
  // would have said", over every locale whose words differ from English's.
  const leaked: string[] = [];
  let checked = 0;

  for (const { locale, title } of CASES) {
    if (locale === "en") continue;
    const got = await deepDiveFallbackTitle(locale, title);
    const english = await deepDiveFallbackTitle("en", title);
    checked++;
    if (got === english) leaked.push(`${locale} ${JSON.stringify(title)}: got English — ${JSON.stringify(got)}`);
  }

  assert.deepEqual(leaked.slice(0, 12), []);
  assert.ok(checked >= 2000, `only ${checked} non-English cases`);
});

test("nothing reaches the column with a hole or a key still in it", async () => {
  const bad: string[] = [];
  for (const { locale, title } of CASES) {
    const got = await deepDiveFallbackTitle(locale, title);
    // The template's own hole, unfilled — what `translate` renders when the
    // var never arrives, and what a student would then read on the shelf.
    if (got.includes("{title}") && !title.includes("{title}")) {
      bad.push(`${locale} ${JSON.stringify(title)}: ${JSON.stringify(got)}`);
    }
    // `translate` answers an unknown key with the key itself, which is how
    // "deepdive.fallbackTitle" would end up saved as an article's name.
    if (/^[a-z][a-zA-Z]*\.[a-zA-Z.]+$/.test(got)) {
      bad.push(`${locale} ${JSON.stringify(title)}: that is a key, not a sentence`);
    }
    if (got.trim() === "") bad.push(`${locale} ${JSON.stringify(title)}: empty heading`);
  }
  assert.deepEqual(bad.slice(0, 12), []);
});

test("a language the request never sent is English, not a crash and not a key", async () => {
  // The body is untrusted: `language` arrives from a browser and can be
  // absent, wrong, or hostile. Same default the prompt instruction beside it
  // takes — English, and its words.
  for (const value of [undefined, null, "", "xx", "es-ES", "EN", 42, {}, [], true]) {
    assert.equal(
      await deepDiveFallbackTitle(value, "Sets"),
      template("en").replace("{title}", () => "Sets"),
      `language ${JSON.stringify(value)}`,
    );
  }
});

// ── and the route has to be the thing that asks ────────────────────────────

test("the deep-dive route names no heading of its own", () => {
  // The helper can be as correct as it likes while the route goes on
  // interpolating an English literal beside it. `readDeepDive`'s second
  // argument is the heading that gets stored, so that is the argument checked.
  const route = apiRoutes().find(([file]) => file === "app/api/deepdive/route.ts");
  assert.ok(route, "app/api/deepdive/route.ts is not on disk");
  const code = withoutComments(route[1]);

  const at = code.indexOf("readDeepDive(");
  assert.ok(at !== -1, "the route no longer reads the model's answer through readDeepDive");
  const args = code.slice(at + "readDeepDive(".length, closeParen(code, code.indexOf("(", at)));
  assert.match(
    args,
    /deepDiveFallbackTitle\s*\(\s*language\s*,/,
    "the stored heading has to come from the reader's dictionary, and be about the language they asked for",
  );

  // And no English sentence left lying in the file to drift back into use.
  assert.equal(
    /Deep dive/i.test(code),
    false,
    "an English heading written into a route is a heading saved in English",
  );
});

test("the helper is what asks the dictionary, not the route", () => {
  // The route runs per request in a serverless process that may never have
  // loaded a chunk; the fetch belongs with the sentence. Reading the module
  // rather than trusting the behaviour above, because a `loadDictionary` that
  // drifts out of this file is invisible to every assertion that pre-loads.
  const code = withoutComments(src("lib/deepdive-title.ts"));
  assert.match(code, /await\s+loadDictionary\s*\(\s*locale\s*\)/);
  assert.match(code, /translate\s*\(\s*locale\s*,/);
});
