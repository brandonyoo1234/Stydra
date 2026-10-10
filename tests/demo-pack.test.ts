/**
 * The first pack a new account ever holds.
 *
 * Onboarding's last screen has one button on it, and pressing it inserts a
 * ready-made pack straight into the student's real library so they are flipping
 * flashcards a second after signing up. That pack existed once, in English, and
 * every locale got it: a student who found Stydra through a Sinhala post, read
 * a Sinhala landing page, signed up through a Sinhala form and pressed a
 * Sinhala button ended up looking at seven steps of English biology — and,
 * because the button writes a row, it stayed in their library that way.
 *
 * A translated interface wrapped around untranslated content is a particular
 * kind of broken promise, so the pack is now one per locale, loaded on demand.
 *
 * A copy of the same prose per locale is a chance to drift per locale, and
 * none of the drift is visible from the screen that shows one of them. So: the
 * same number of steps, concepts and cards in every language, the same step
 * numbering, nothing blank, the chemistry unchanged — and, the one this file
 * exists for, no locale quietly still holding the English.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { LOCALES, DEFAULT_LOCALE, type Locale } from "../lib/i18n/config";
import { demoPack } from "../lib/demo-pack";
import type { StudyPack } from "../lib/pack-shape";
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

/** Imported statically so a missing file is a compile error, not a skipped
 *  locale. `demoPack` is what the app calls; these are what it should hand back. */
const PACKS: Record<Locale, StudyPack> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

const OTHERS = LOCALES.filter((l) => l !== DEFAULT_LOCALE);

/** Every string in a pack, in a fixed order, so two packs can be compared. */
function strings(pack: StudyPack): string[] {
  return [
    pack.title,
    ...pack.study_guide.flatMap((s) => [s.heading, s.content]),
    ...pack.key_concepts.flatMap((c) => [c.term, c.definition]),
    ...pack.flashcards.flatMap((c) => [c.question, c.answer]),
  ];
}

test("every language the app speaks has a pack of its own", () => {
  for (const locale of LOCALES) {
    assert.ok(PACKS[locale], `no demo pack for ${locale}`);
    assert.ok(
      existsSync(join(import.meta.dirname, "..", "lib", "demo-packs", `${locale}.ts`)),
      `lib/demo-packs/${locale}.ts is missing`,
    );
  }
});

test("the loader can reach every one of them", async () => {
  // The table in lib/demo-pack.ts is typed against Locale, so a missing entry
  // is a compile error — but a *wrong* entry (si pointing at hi) is not, and
  // this is a file nobody re-reads. Resolving each one is the only check that
  // knows which pack came back.
  for (const locale of LOCALES) {
    assert.equal(await demoPack(locale), PACKS[locale], `demoPack("${locale}") handed back the wrong pack`);
  }
});

test("a locale nobody added a pack for still gets a pack", async () => {
  // This is the only button on the last screen of signup. A locale that slipped
  // past the type — or a chunk the network dropped — has to end in a library
  // with a pack in it, in English, rather than an account that finishes signup
  // with an error and nothing to study.
  assert.equal(await demoPack("xx" as Locale), en);
});

test("every language gets the same pack, not a shorter one", () => {
  // A stub — four cards translated and the rest dropped — reads as a finished
  // pack on screen. Nothing about the account it lands in says otherwise.
  for (const locale of OTHERS) {
    const pack = PACKS[locale];
    assert.equal(pack.study_guide.length, en.study_guide.length, `${locale} has ${pack.study_guide.length} steps`);
    assert.equal(pack.key_concepts.length, en.key_concepts.length, `${locale} has ${pack.key_concepts.length} concepts`);
    assert.equal(pack.flashcards.length, en.flashcards.length, `${locale} has ${pack.flashcards.length} cards`);
  }
});

test("the steps are numbered the same way in every language", () => {
  // The study screen renders `step` as the number in the circle, so a locale
  // that lost one to a copy-paste shows two step 4s and no step 5.
  for (const locale of LOCALES) {
    assert.deepEqual(
      PACKS[locale].study_guide.map((s) => s.step),
      en.study_guide.map((s) => s.step),
      `${locale}'s steps are numbered differently`,
    );
  }
});

test("nothing in any pack is blank", () => {
  // `coerceStoredCards` keeps a card that can't be rendered rather than
  // shifting the deck, so a half-translated card arrives on screen as an empty
  // one — visible only to the student it was written for.
  for (const locale of LOCALES) {
    strings(PACKS[locale]).forEach((s, i) => {
      assert.ok(s.trim().length > 0, `${locale} has a blank string at position ${i}`);
    });
  }
});

test("no pack is still the English one", () => {
  // The failure this whole file is about, and the one a screenshot of a
  // finished signup would not show: a locale added to the config, a file
  // copied to hold its place, and eight hundred words never touched.
  for (const locale of OTHERS) {
    const pack = PACKS[locale];
    assert.notEqual(pack.title, en.title, `${locale} still has the English title`);
    pack.flashcards.forEach((card, i) => {
      assert.notEqual(card.question, en.flashcards[i].question, `${locale} card ${i + 1} is still the English question`);
      assert.notEqual(card.answer, en.flashcards[i].answer, `${locale} card ${i + 1} is still the English answer`);
    });
    pack.study_guide.forEach((step, i) => {
      assert.notEqual(step.content, en.study_guide[i].content, `${locale} step ${i + 1} is still English`);
    });
  }
});

test("the chemistry survives being translated", () => {
  // The prose is a translation; the formulas are not, and a locale that
  // "translated" C₆H₁₂O₆ or dropped a subscript is teaching the wrong thing to
  // the only students who would ever see it.
  //
  // Counted, not merely found: every pack states the equation twice, once in
  // the study guide and once on a card, so a locale that mangled one of the two
  // still contains a correct copy of every formula somewhere. Matching English
  // occurrence for occurrence is the check that reads the one that broke — and
  // it holds because the formulas are the part nobody translates.
  const FORMULAS = ["6CO₂", "6H₂O", "C₆H₁₂O₆", "6O₂", "ATP", "NADPH"];
  const EQUATION = /6CO₂ \+ 6H₂O \+ .+ → C₆H₁₂O₆ \+ 6O₂/g;
  const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

  const english = strings(en).join("\n");
  for (const locale of LOCALES) {
    const all = strings(PACKS[locale]).join("\n");
    for (const formula of FORMULAS) {
      const [want, got] = [count(english, formula), count(all, formula)];
      assert.equal(got, want, `${locale} writes ${formula} ${got} times, English writes it ${want}`);
    }
    // Both halves of the equation, in order, with the arrow between them.
    assert.equal(
      (all.match(EQUATION) ?? []).length,
      (english.match(EQUATION) ?? []).length,
      `${locale}'s overall equation is not intact`,
    );
  }
});

// ── How the app reaches them ──

test("signup writes the pack in the language it was asked in", () => {
  // The offer is a component now — the last screen of signup and /upload's
  // carry-lost notice both make it, and one of the two would have gone back to
  // English the first time somebody edited the other.
  const page = withoutComments(src("components/DemoPackOffer.tsx"));
  assert.match(page, /const pack = await demoPack\(locale\);/, "the pack is chosen by locale");
  // Awaited before the insert, not resolved into it: `insert({ title: (await
  // demoPack(locale)).title, … })` would fetch the chunk four times.
  const insert = page.slice(page.indexOf("const pack = await demoPack"));
  assert.match(insert, /insertDemoPack\(supabase, userId, pack\)/, "the insert writes the pack that was resolved");
  // The insert is shared with /upload's sample press (lib/open-demo-pack.ts).
  const shared = withoutComments(src("lib/open-demo-pack.ts"));
  assert.match(shared, /title: pack\.title/, "the shared insert writes some other title than the pack's");
  assert.doesNotMatch(page, /DEMO_PACK/, "a fixed pack is still named on the signup screen");
  const onboarding = withoutComments(src("app/onboarding/page.tsx"));
  // Not self-closed on one line since w51: onboarding hands it `onOpen`, which
  // keeps the exam date typed on the same step (tests/exam-intent.test.ts).
  assert.match(onboarding, /<DemoPackOffer\s+userId=\{userId\}\s/, "signup stopped offering it");
});

test("the loaders are written the way the bundler can read", () => {
  // Same rule as lib/i18n/index.ts, for the same reason: a template literal
  // makes the bundler include every possible match, which puts every pack in
  // the chunk of a screen that shows one.
  const lib = withoutComments(src("lib/demo-pack.ts"));
  assert.doesNotMatch(lib, /import\(`/, "a template-literal import pulls in every pack");
  for (const locale of OTHERS) {
    assert.ok(
      lib.includes(`import("@/lib/demo-packs/${locale}")`),
      `${locale} is not loaded by a literal specifier`,
    );
  }
  // English is the fallback every other path returns, so it is the one that
  // has to be there without a fetch.
  assert.match(lib, /^import en from "@\/lib\/demo-packs\/en";$/m, "English has to be bundled, not fetched");
});

test("a failed chunk is a pack, not a rejection", () => {
  const lib = withoutComments(src("lib/demo-pack.ts"));
  assert.match(lib, /catch \{\s*return en;\s*\}/, "a dropped chunk has to fall back, not throw");
});
