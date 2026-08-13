/**
 * A flashcard says which half is the question in the reader's own script.
 *
 * The /notes screen wrote the two labels on every card it generated as `Q` and
 * `A` — two Latin letters, straight into the JSX, one line under a heading it
 * had translated. For a student reading in Japanese, Korean, Chinese, Hindi or
 * Sinhala those glyphs abbreviate nothing: they are not the first letter of
 * their word for question, they are not letters they read, and the card is left
 * with no indication which half is which. Then /pack/[id] shows the same cards
 * moments later with `t("pack.question")` above them, correctly — so the app
 * contradicted itself between two screens a minute apart, and only for the
 * students who can't read the labels in the first place.
 *
 * `pack.question` and `pack.answer` had been in all ten dictionaries the whole
 * time, and every other read-only card renderer in the app already asked for
 * them. /notes was the single holdout.
 *
 * Nothing caught it because both existing scans need more than one character to
 * see anything. tests/i18n.test.ts looks for `>Prefix{` — a literal butted
 * against an interpolation hole, which is what "Step {n}" spelled out by hand
 * looks like; a lone `Q` has no hole after it. tests/landing-i18n.test.ts calls
 * a literal readable only if it is two or more words. A one-character label
 * falls through the middle of both.
 *
 * So this scans for the short end instead: a bare run of one or two Latin
 * letters, or a `Word:` label, sitting between tags on a screen that speaks the
 * reader's language everywhere else.
 *
 * A general scan rather than one narrowed to flashcard renderers, because the
 * general one turns out to be honest here: across app/ and components/ it finds
 * exactly one string that isn't a defect, and that one is a unit the
 * dictionaries themselves keep in Latin letters in all ten languages. The
 * narrow version would also have missed the shape entirely on /try, which
 * renders a question and an answer and labels neither — it numbers the card and
 * says "tap to reveal", which is fine, and which a rule demanding a `t()` label
 * beside every `.question` would have called a bug.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, sources, skipString } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES, LOCALE_NAMES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";

/**
 * Every JSX text node in `code`, as [text, where it starts].
 *
 * Strings are stepped over rather than read. The quiz screen builds
 * `` `Q: ${f.question}\nA: ${f.answer}` `` to hand a model, and app/api does the
 * same in a dozen prompts: that text is addressed to Claude, never to a
 * student, and reporting it would be reporting text nobody reads.
 *
 * `=>` is not a tag. Sixty of the `>` in this tree close an arrow function whose
 * body opens on the next line, and `=> (` reads as a text node containing "("
 * to anything that doesn't check the character before.
 *
 * The comments come out before any of this runs — a docblock explaining why a
 * label must not be written `Q` contains the word this reads as the label.
 */
function textNodes(code: string): [string, number][] {
  const out: [string, number][] = [];
  const stops = "<>{}\"'`";
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(code, i);
      continue;
    }
    if (c !== ">" || code[i - 1] === "=") continue;
    let j = i + 1;
    while (j < code.length && !stops.includes(code[j])) j++;
    // Only a run that ends at the next `<` is text between two tags. Anything
    // that runs into a brace or a quote first is code, and the walk carries on
    // one character at a time so the quote is entered properly if it is one.
    if (code[j] !== "<") continue;
    const text = code.slice(i + 1, j).trim();
    if (text) out.push([text, i + 1]);
  }
  return out;
}

/**
 * A label made of one or two Latin letters: `Q`, `A`, `XP`.
 *
 * Deliberately not "any short string". The tree is full of `✓`, `✕`, `→`, `🔥`
 * and `(` between tags, and a symbol is a symbol in every language — those are
 * not text a translation would change. Letters are.
 */
const INITIAL = /^[A-Za-z]{1,2}$/;

/** `In Short:`, `Billing:` — a short English label naming what comes after it. */
const LABEL = /^[A-Za-z][A-Za-z ]{0,13}:$/;

/**
 * Labels that are not words, with the reason each is allowed to stand.
 *
 * The test below this one is what keeps the list from becoming the place a
 * failure goes to die: an entry is only allowed if every language that doesn't
 * write in Latin letters still writes this one verbatim in its own prose.
 */
const ALLOWED = new Map([
  ["XP", "the leaderboard's unit — all ten dictionaries write XP inside their own sentences"],
]);

/** Does this file put anything on screen in the reader's language? */
const translates = (code: string) => /\bt\(|\buseI18n\b/.test(code);

/** The screens, as [path, source with the comments taken out]. */
function screens(): [string, string][] {
  return sources()
    .filter(([rel]) => rel.endsWith(".tsx") && (rel.startsWith("app/") || rel.startsWith("components/")))
    .map(([rel, raw]) => [rel, withoutComments(raw)] as [string, string])
    // A file that never translates anything is an English page by decision, not
    // by oversight — /privacy, /terms, /vs/turbolearn and the OG card images.
    // Which pages those are is not this guard's business to relitigate:
    // ENGLISH_ONLY_PATHS and tests/lang-link.test.ts already hold that line, and
    // they check it against the pages rather than against a list.
    .filter(([, code]) => translates(code));
}

/** The labels in `code` this rule objects to. */
function unreadableLabels(code: string): string[] {
  return textNodes(code)
    .map(([text]) => text)
    .filter((text) => (INITIAL.test(text) || LABEL.test(text)) && !ALLOWED.has(text));
}

// ── the labels ─────────────────────────────────────────────────────────────

test("no screen labels part of a card with letters only a Latin reader can read", () => {
  const dead: string[] = [];
  for (const [rel, code] of screens()) {
    for (const [text, at] of textNodes(code)) {
      if (!INITIAL.test(text) && !LABEL.test(text)) continue;
      if (ALLOWED.has(text)) continue;
      dead.push(`${rel}:${code.slice(0, at).split("\n").length} writes "${text}" into the markup`);
    }
  }
  assert.deepEqual(dead.sort(), [], "eight locales are shown this as written");
});

test("the sweep reads the screens, and would still see a bare Q", () => {
  // A scan that matches nothing passes. So: it finds plenty of text, and the
  // markup that shipped the bug is put back through it here as a fixture.
  const all = screens().flatMap(([, code]) => textNodes(code));
  assert.ok(screens().length >= 30, `only ${screens().length} translated screens found`);
  assert.ok(all.length >= 200, `only ${all.length} text nodes found in the whole tree`);

  const shipped = '<p className="text-xs uppercase" style={{ color: S.primary }}>Q</p>'
    + '<p style={{ color: S.text }}>{card.question}</p>'
    + '<p className="text-xs uppercase" style={{ color: S.primary }}>A</p>';
  assert.deepEqual(unreadableLabels(shipped), ["Q", "A"], "the rule no longer sees the label it was written for");

  // And the fix reads as clean, so the rule is about the label rather than
  // about the markup around it.
  const fixed = shipped.replace(">Q<", '>{t("pack.question")}<').replace(">A<", '>{t("pack.answer")}<');
  assert.deepEqual(unreadableLabels(fixed), []);

  // The two things that must not start reading as labels: a symbol, which is
  // the same symbol in every language, and an arrow function's `=> (`.
  assert.deepEqual(unreadableLabels("<span>✓</span><span>→</span>"), []);
  assert.deepEqual(unreadableLabels("{items.map((s) => (\n  <p>{s}</p>\n))}"), []);
});

test("the allow-list holds only terms the languages themselves keep", () => {
  // Otherwise the list is where a failure goes to be silenced. A label earns a
  // place here by turning up untranslated in the languages that don't write in
  // Latin letters at all — if Sinhala and Japanese both print "XP" in their own
  // sentences, "XP" on screen is the word, not an English leftover. "Q" and "A"
  // cannot pass this: neither appears alone in any of those five dictionaries.
  assert.ok(ALLOWED.size <= 3, `${ALLOWED.size} exemptions is a rule with holes in it`);
  const nonLatin = LOCALES.filter((l) => !/[A-Za-z]/.test(LOCALE_NAMES[l]));
  assert.ok(nonLatin.length >= 5, `only ${nonLatin.length} locales are written in another script`);
  for (const [label] of ALLOWED) {
    const written = new RegExp(`(?<![A-Za-z])${label}(?![A-Za-z])`);
    for (const locale of nonLatin) {
      assert.match(
        src(`lib/i18n/dictionaries/${locale}.ts`),
        written,
        `${locale} never writes "${label}", so leaving it in English is not that language's own choice`,
      );
    }
  }
});

// ── the screen it shipped on ───────────────────────────────────────────────

test("the notes screen names both halves of the cards it generates", () => {
  // Stated on its own because the sweep above would name a file and a line
  // without naming what a student was looking at when it mattered: a lecture
  // they had just recorded, turned into cards they can't tell the front of.
  const code = withoutComments(src("app/notes/page.tsx"));
  const start = code.indexOf("{flashcards.length > 0 && (");
  assert.ok(start > 0, "the generated-flashcards section moved");
  const section = code.slice(start, code.indexOf("</section>", start));

  assert.ok(section.includes('t("pack.question")'), "the question label is not coming from the dictionary");
  assert.ok(section.includes('t("pack.answer")'), "the answer label is not coming from the dictionary");
  assert.deepEqual(unreadableLabels(section), []);
  // The heading one line above has been translated since the section was
  // written; the labels inside it disagreeing with it is the whole defect.
  assert.ok(section.includes('t("notes.flashcards"'), "the section heading moved");
});

// ── the strings ────────────────────────────────────────────────────────────

test("every locale names both halves of a card, in its own script", () => {
  const keys = ["pack.question", "pack.answer"];
  const nonLatin = LOCALES.filter((l) => !/[A-Za-z]/.test(LOCALE_NAMES[l]));
  return Promise.all(LOCALES.map((l) => loadDictionary(l))).then(() => {
    for (const key of keys) {
      for (const locale of LOCALES) {
        const out = translate(locale, key);
        assert.notEqual(out, key, `${locale} renders the key path for ${key}`);
        assert.ok(out.trim().length > 0, `${locale} ${key} is blank`);
      }
      // Not "differs from the English", which fr fails honestly: its word for
      // question is spelled Question. What has to be true is the thing the bug
      // broke — that a reader of a language written in another script gets the
      // label in letters they read.
      for (const locale of nonLatin) {
        assert.doesNotMatch(
          translate(locale, key),
          /[A-Za-z]/,
          `${locale} ${key} is still in Latin letters`,
        );
      }
    }
  });
});
