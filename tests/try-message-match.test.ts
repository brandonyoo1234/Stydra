/**
 * What a cold advert click reads in its first three seconds.
 *
 * /try is the page paid traffic lands on, and a lander that does not say the
 * advert's own sentence back is a click that bounces before anything on the
 * page has run. Three things have to be true above the fold, and each of them
 * has been false at some point:
 *
 *  1. **The offer, plainly.** Paste notes, get flashcards, free, no signup.
 *     The heading said "Watch it turn your notes into flashcards" — "it" named
 *     nothing above it but the logo, and "watch" is not what anybody clicked
 *     an advert to do.
 *  2. **One pack, said before the demo runs.** `ANON_PACKS_PER_IP` is one.
 *     The singular was under the button, which on a phone is below the fold —
 *     so the refusal a second attempt gets was the first time the visitor
 *     heard the word, and a limit first mentioned at the moment it bites reads
 *     as bait-and-switch whether or not it is one.
 *  3. **No price.** The demo sells; pricing is a later screen. A number on the
 *     cold view is a reason to leave before the product has done anything.
 *
 * The owner-facing half of this rule is in META-ADS-RUNBOOK.md: each advert's
 * hook line should be semantically the first line this page shows, per locale.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import si from "../lib/i18n/dictionaries/si";

/** The same shape stated-limit reads them as: prose, nested, nothing optional. */
type Nested = { [k: string]: string | Nested };
const DICTS = { en, es, fr, pt, de, hi, zh, ja, ko, si } as unknown as Record<string, Nested>;
const EN = en.growth.try;
import { ANON_PACKS_PER_IP } from "../lib/anon-quota";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TRY = withoutComments(src("app/try/page.tsx"));

test("the pitch is the first thing on the page, above the box", () => {
  // Source order is render order here: one <main>, no absolute positioning on
  // any of the three.
  const eyebrow = TRY.indexOf('t("growth.try.eyebrow")');
  const heading = TRY.indexOf('t("growth.try.heading")');
  const sub = TRY.indexOf('t("growth.try.sub")');
  const box = TRY.indexOf('id="try-notes"');
  assert.ok(eyebrow > 0 && heading > eyebrow, "the headline is not the first line the page says");
  assert.ok(sub > heading && box > sub, "the pitch has fallen below the input");
});

test("the offer is stated before anything is asked for", () => {
  const g = EN;
  const offer = `${g.eyebrow} ${g.heading} ${g.sub}`.toLowerCase();
  for (const promise of ["flashcard", "free", "no signup"]) {
    assert.ok(offer.includes(promise), `the first viewport never says "${promise}"`);
  }
  assert.ok(!offer.includes("watch it turn"), "the headline still leads with an unnamed 'it'");
});

test("the one free pack is said in the pitch, not first at the refusal", () => {
  assert.equal(ANON_PACKS_PER_IP, 1, "the demo cap moved; the singular below is now a lie");
  // The pitch is the eyebrow, the heading and the sub together — the three
  // lines above the box, in that order (the first test holds the order). The
  // singular moved from the sub to the eyebrow when the sub was cut to one
  // sentence for a phone's fold; which of the three says it matters less than
  // that it is said before the box. English only, because this is the sentence
  // the wording rule is written against. The nine other dictionaries are held
  // to the count by tests/stated-limit.test.ts, which is the test that would
  // catch a digit.
  const pitch = `${EN.eyebrow} ${EN.heading} ${EN.sub}`;
  assert.match(pitch, /\bone free pack\b/i, "the pitch doesn't say how many");
  // It used to be asserted a second time on `growth.try.noAccount`, the line
  // under the build button. That line stopped rendering and the key is gone;
  // the pitch above is now the only place the cap is stated, which is the
  // placement this test's own rule 2 asks for.
});

/**
 * Every string under a dictionary group, however deeply it is nested.
 *
 * This walk used to be two levels of `Object.values` — a string, or the
 * strings one level under it — which is a guard that reads whatever the
 * dictionary happens to be shaped like today and says nothing about the rest.
 * `growth.try` is already two deep in places, and the third level a future
 * sub-group adds would have been dropped silently: the assertion below would
 * still pass, on prose it never opened. A test that gets quieter as the thing
 * it guards gets bigger is worse than no test, because the board stays green.
 */
function prose(node: unknown, out: string[] = []): string[] {
  if (typeof node === "string") out.push(node);
  else if (node && typeof node === "object") for (const v of Object.values(node)) prose(v, out);
  return out;
}

test("no price reaches the page the advert pays for", () => {
  // Every locale, because the cold view is translated and a price only has to
  // appear in one of them to be the first number a visitor sees.
  assert.deepEqual(Object.keys(DICTS).sort(), [...LOCALES].sort(), "a locale ships unchecked here");
  for (const [locale, dict] of Object.entries(DICTS)) {
    const group = (dict.growth as Nested).try as Record<string, unknown>;
    const lines = prose(group);
    // The walk proves it walked. A recursion that returned nothing — a group
    // renamed, a shape changed — would satisfy `doesNotMatch` perfectly.
    assert.ok(lines.length > 20, `${locale}: only ${lines.length} strings read on the demo`);
    assert.doesNotMatch(lines.join(" "), /[$€£¥₹]|\bUSD\b|\/\s*(mo|month)\b/i, `${locale} states a price on the demo`);
  }
});

test("no locale offers a trial", () => {
  // Never, anywhere, in any language: this app has a free plan, not a trial,
  // and a word that implies an expiring one is a refund request later.
  for (const [locale, dict] of Object.entries(DICTS)) {
    const group = (dict.growth as Nested).try as Record<string, unknown>;
    const text = JSON.stringify(group).toLowerCase();
    for (const word of ["free trial", "trial period", "essai gratuit", "prueba gratuita"]) {
      assert.ok(!text.includes(word), `${locale} calls the free plan a trial`);
    }
  }
});
