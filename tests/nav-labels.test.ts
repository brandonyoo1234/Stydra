/**
 * The words under the phone's bottom bar fit the bar.
 *
 * Five tabs and the theme picker share the width of the screen. The picker is
 * 64 px of its own, so on a 320 px phone a tab is (320 − 64) / 5 = 51.2 px and
 * on a 360 px one 59.2 px. A label is one 10 px line that cannot wrap — the bar
 * is 4rem tall and every sticky offset in the app is measured from that — so a
 * word wider than its cell ends in "…".
 *
 * Measured on the local production build, signed in on /dashboard, before this:
 *
 *   si  320 px  පුනරීක්ෂණය 62.6 px · ප්‍රශ්නාවලිය 54.6 px · උසස් කරන්න 62.4 px   (3 of 5 cut)
 *   si  360 px  පුනරීක්ෂණය · උසස් කරන්න                                      (2 of 5 cut)
 *   de  320 px  Wiederholen 57.2 px                                         (1 of 5 cut)
 *   ja  both    アップグレード 68.9 px                                          (1 of 5 cut)
 *
 * Sinhala is the audience the app was localised for, and the tab cut at both
 * widths was Review: the one a student comes back for.
 *
 * So the bar has its own words. `navShort` repeats `nav` wherever the word
 * fits and holds a shorter one where it does not; `nav` stays the tab's name —
 * its accessible name on the bar, and its label everywhere else.
 *
 * A test cannot lay text out, so the budget is the measurement turned into a
 * count. What takes up width is a character that advances the pen: a letter, a
 * spacing vowel sign, a space. A non-spacing mark (Sinhala ු ි ්, Devanagari ्)
 * sits on the letter before it and a joiner draws nothing. Counted that way,
 * every word measured that fitted 51 px was at or under its script's number
 * below, and every word that was cut was over it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, type Locale } from "../lib/i18n/config";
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
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Words = Record<string, string>;
const DICTS: Record<Locale, { nav: Words; navShort: Words }> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

const WRAPPER = "app/loading-wrapper.tsx";

/** The six tabs the bar can draw: four always, and one of the last two. */
const TABS = ["home", "review", "upload", "quiz", "tutor", "upgrade"] as const;

/**
 * How many advancing characters fit 51.2 px at 10 px, by what was measured.
 *
 * Latin (Geist): "Startseite", 10, is 44.5 px and fits; "Wiederholen", 11, is
 * 57.2 px and does not.
 * Japanese and Chinese: a full-width character is 10 px, so five ("チューター",
 * 50 px) is the most a cell holds and seven ("アップグレード") is not close.
 * Korean: a syllable is 8.7 px — "업그레이드", 5, is 43.3 px; a sixth is 52.
 * Sinhala (Noto Sans Sinhala, and Apple's Sangam MN resized to it): "මුල් පිටුව"
 * and "ගුරුවරයා", 6 each, are 43.5 and 45.7 px (44.8 and 49.2 in Apple's);
 * "පුනරීක්ෂණය", 7, is 62.6 and "ප්‍රශ්නාවලිය", 8, is 54.6.
 * Hindi (Noto Sans Devanagari): at most 5.3 px a character in either font
 * ("बनाएँ", 4, 21.1 px), so nine is 48 px.
 */
const BUDGET: Record<Locale, number> = {
  en: 10, es: 10, fr: 10, pt: 10, de: 10,
  ja: 5, zh: 5, ko: 5,
  si: 6,
  hi: 9,
};

/** Characters that advance the pen: everything but non-spacing marks and
 *  format characters (the zero-width joiner in "ප්‍ර"). */
const advances = (word: string) => [...word].filter((ch) => !/[\p{Mn}\p{Cf}]/u.test(ch)).length;

test("the count is the one the measurement was read in", () => {
  assert.equal(advances("Wiederholen"), 11);
  assert.equal(advances("Startseite"), 10);
  assert.equal(advances("アップグレード"), 7);
  assert.equal(advances("මුල් පිටුව"), 6, "the space counts, the vowel signs above and below do not");
  assert.equal(advances("පුනරීක්ෂණය"), 7);
  assert.equal(advances("ප්‍රශ්නාවලිය"), 8, "the joiner inside ප්‍ර was counted as a letter");
  assert.equal(advances("ගුරුවරයා"), 6, "a spacing vowel sign takes room and has to count");
});

test("every locale has a bar word for every tab, and it is a word", () => {
  assert.deepEqual(Object.keys(DICTS).sort(), [...LOCALES].sort(), "a locale is missing from this test");
  for (const locale of LOCALES) {
    assert.deepEqual(Object.keys(DICTS[locale].navShort).sort(), [...TABS].sort(), `${locale}: navShort is not the six tabs`);
    for (const tab of TABS) {
      const word = DICTS[locale].navShort[tab];
      assert.ok(word.trim().length > 0 && word === word.trim(), `${locale}: navShort.${tab} is blank or padded`);
      assert.ok(!/[….]$/.test(word), `${locale}: navShort.${tab} is an abbreviation ("${word}") — pick a whole word`);
    }
  }
});

test("every bar word fits a 51 px cell", () => {
  const over = LOCALES.flatMap((locale) => TABS
    .filter((tab) => advances(DICTS[locale].navShort[tab]) > BUDGET[locale])
    .map((tab) => `${locale} navShort.${tab} "${DICTS[locale].navShort[tab]}" is ${advances(DICTS[locale].navShort[tab])}, budget ${BUDGET[locale]}`));
  assert.deepEqual(over, []);
});

test("the full words that were cut are the ones the bar no longer draws", () => {
  // The four measured cut, by name — so the budgets above cannot be loosened
  // until these read as fitting.
  const cut: [Locale, (typeof TABS)[number]][] = [["si", "review"], ["si", "quiz"], ["si", "upgrade"], ["de", "review"], ["ja", "upgrade"]];
  for (const [locale, tab] of cut) {
    const full = DICTS[locale].nav[tab];
    assert.ok(advances(full) > BUDGET[locale], `${locale} nav.${tab} "${full}" no longer reads as too long: the budget is too loose`);
    assert.notEqual(DICTS[locale].navShort[tab], full, `${locale}: the bar still draws "${full}"`);
  }
});

test("a bar word differs from the tab's name only where the name does not fit", () => {
  // A short word is a second name for the same place. That is a cost — a
  // student sees "Üben" on the bar and "Wiederholen" on the page — so it is
  // paid only where the full word would have been cut.
  for (const locale of LOCALES) {
    for (const tab of TABS) {
      const full = DICTS[locale].nav[tab], short = DICTS[locale].navShort[tab];
      if (advances(full) <= BUDGET[locale]) {
        assert.equal(short, full, `${locale}: nav.${tab} "${full}" fits, and the bar says "${short}" instead`);
      } else {
        assert.ok(advances(short) < advances(full), `${locale}: navShort.${tab} "${short}" is no shorter than "${full}"`);
      }
    }
  }
});

test("the bar draws the short word and is named by the full one", () => {
  const s = withoutComments(src(WRAPPER));
  // Every tab in the tables pairs its name with the same tab's bar word.
  const items = [...s.matchAll(/href: "([^"]+)", icon: "[a-z]+", labelKey: "([^"]+)"(?:, shortKey: "([^"]+)")?/g)];
  assert.equal(items.length, 6, "the bar's tables are no longer six tabs written the way this reads them");
  for (const [, href, labelKey, shortKey] of items) {
    assert.match(labelKey, /^nav\.[a-z]+$/, `${href}: named by ${labelKey}`);
    assert.equal(shortKey, labelKey.replace(/^nav\./, "navShort."), `${href}: the bar draws ${shortKey ?? "no short word"} for ${labelKey}`);
  }
  assert.deepEqual(items.map(([, , labelKey]) => labelKey.slice("nav.".length)).sort(), [...TABS].sort());

  // The label span is the short word, on one line.
  const label = /<span className="([^"]*)"\s+style=\{\{ color: active \? S\.primary : S\.muted \}\}>\{t\(item\.(\w+)\)\}<\/span>/.exec(s);
  assert.ok(label, "the bar's label span is not written the way this reads it");
  assert.equal(label[2], "shortKey", "the bar draws the tab's full name under the icon");
  assert.ok(label[1].split(" ").includes("truncate"), "the label can wrap or bleed into the next tab");
  assert.ok(!s.includes("{t(item.labelKey)}</span>"), "a full name is still drawn in the bar");

  // The link is named by the full word, so a screen reader does not read "Üben"
  // for a tab every other screen calls "Wiederholen".
  const link = /<Link key=\{item\.href\}[^>]*>/.exec(s);
  assert.ok(link, "the bar's tab is not a <Link> keyed by its href");
  assert.ok(link[0].includes("aria-label={t(item.labelKey)}"), "the tab's accessible name is whatever fitted under the icon");

  // And the bar is still one 3.5rem row: a second line of label is the fix
  // this is not, because every sticky offset in the app assumes 4rem.
  assert.ok(s.includes('<div className="grid h-14"'), "the bar's row is no longer 3.5rem");
});
