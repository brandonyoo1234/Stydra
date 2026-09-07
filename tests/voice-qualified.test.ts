/**
 * The voice promise on the money page, and the browser it is not true in.
 *
 * The Pro card's one-line pitch said "ask it anything, by text or out loud."
 * The bullet one line below it, in the same object literal, already said
 * "text anywhere, live voice in Safari or Chrome" — the qualifier existed and
 * simply was not in the sentence that does the selling. That matters here more
 * than it looks: `proDesc` renders unconditionally at app/upgrade/page.tsx,
 * while the page's own subtitle above it is `hidden sm:block`, so on a 375px
 * screen the pitch is the longest sentence about Pro a buyer reads before
 * pressing the button.
 *
 * And the app refuses the promise outright in exactly that browser.
 * app/voice-tutor/page.tsx returns a "needs Safari or Chrome" panel when
 * `speechSupported` is false, and its own comment says why the ordering is
 * deliberate: Instagram's iOS webview is that browser, and it is where the
 * advertising sends everybody. Selling voice to a reader who cannot have it is
 * taking money for something that will not run.
 *
 * So the rule: inside `landing.pricing`, a sentence that names the tutor *and*
 * names voice has to name the two browsers as well. Text-only claims are
 * untouched, and so is Max's "read aloud by your device's built-in voice",
 * which is the audio recap rather than the tutor and is not browser-gated the
 * same way — it names no tutor, so this file never looks at it.
 *
 * The failure mode this file is built to avoid is its own. A guard of this
 * shape passes silently on the locale whose strings it can no longer find,
 * which is precisely the locale that drifted — a green board over the drift.
 * Hence `the voice promise is findable in every language`: each locale must
 * produce at least one pricing sentence matching both word lists, or this file
 * fails by name and says the word lists have gone stale. It also asserts it
 * looked at all ten.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, type Locale } from "../lib/i18n/config";
import de from "../lib/i18n/dictionaries/de";
import en from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

type Node = { [key: string]: unknown };

const DICTS: Record<Locale, Node> = {
  de: de as Node, en: en as Node, es: es as Node, fr: fr as Node, hi: hi as Node,
  ja: ja as Node, ko: ko as Node, pt: pt as Node, si: si as Node, zh: zh as Node,
};

/**
 * How each language names the tutor, and how it names talking to it. Not
 * derivable — a dictionary is where translations live — which is exactly why
 * the findability test below exists to keep these two tables honest.
 *
 * Matched case-insensitively as substrings, so stems catch inflections:
 * "ගුරුවර" catches ගුරුවරයා and ගුරුවරයෙක්, "හඬ" catches කටහඬින්.
 */
const TUTOR_WORDS: Record<Locale, readonly string[]> = {
  en: ["tutor"],
  de: ["Tutor"],
  es: ["tutor"],
  fr: ["tuteur"],
  pt: ["tutor"],
  hi: ["ट्यूटर"],
  ja: ["チューター"],
  ko: ["튜터"],
  si: ["ගුරුවර"],
  zh: ["导师"],
};

const VOICE_WORDS: Record<Locale, readonly string[]> = {
  en: ["voice", "out loud", "aloud"],
  de: ["Stimme"],
  es: ["voz"],
  fr: ["voix"],
  pt: ["voz"],
  hi: ["आवाज़"],
  ja: ["音声"],
  ko: ["음성"],
  si: ["හඬ"],
  zh: ["语音"],
};

/**
 * The browsers the live voice tutor actually runs in, as
 * app/voice-tutor/page.tsx tells the student when it doesn't. Brand names, so
 * they are the same ten times over and can be checked literally.
 */
const BROWSERS = ["Safari", "Chrome"] as const;

/** Every string under `landing.pricing` for one locale, with its key. */
function pricingStrings(locale: Locale): [string, string][] {
  const landing = DICTS[locale].landing as Node | undefined;
  assert.ok(landing, `${locale}: landing is missing entirely`);
  const pricing = landing.pricing as Node | undefined;
  assert.ok(pricing, `${locale}: landing.pricing is missing entirely`);
  const rows: [string, string][] = [];
  for (const [key, value] of Object.entries(pricing)) {
    if (typeof value === "string") rows.push([`landing.pricing.${key}`, value]);
  }
  assert.ok(rows.length >= 20, `${locale}: landing.pricing has only ${rows.length} strings`);
  return rows;
}

const has = (text: string, words: readonly string[]) => {
  const haystack = text.toLowerCase();
  return words.some((w) => haystack.includes(w.toLowerCase()));
};

/** The pricing sentences that promise a spoken tutor, in one locale. */
const voicePromises = (locale: Locale): [string, string][] =>
  pricingStrings(locale).filter(
    ([, text]) => has(text, TUTOR_WORDS[locale]) && has(text, VOICE_WORDS[locale]),
  );

test("both word lists cover every locale", () => {
  for (const locale of LOCALES) {
    assert.ok(TUTOR_WORDS[locale]?.length, `TUTOR_WORDS is missing ${locale}`);
    assert.ok(VOICE_WORDS[locale]?.length, `VOICE_WORDS is missing ${locale}`);
  }
  assert.equal(Object.keys(TUTOR_WORDS).length, LOCALES.length);
  assert.equal(Object.keys(VOICE_WORDS).length, LOCALES.length);
});

test("the voice promise is findable in every language", () => {
  // The whole point of the file. A locale that matches nothing is not a
  // locale that stopped promising voice — proF5 promises it in all ten — it
  // is a locale whose wording moved out from under the tables above, and the
  // rule below would then wave it through however it drifted.
  let checked = 0;
  const blind: string[] = [];
  for (const locale of LOCALES) {
    if (voicePromises(locale).length === 0) blind.push(locale);
    checked += 1;
  }
  assert.deepEqual(
    blind,
    [],
    `no landing.pricing sentence in ${blind.join(", ")} names both the tutor and voice, ` +
      "so the qualifier rule below cannot see anything there. Either the plan stopped " +
      "selling a spoken tutor in that language, or TUTOR_WORDS/VOICE_WORDS have gone " +
      "stale for it — fix the tables, don't delete the locale.",
  );
  assert.equal(checked, LOCALES.length, "not every locale was checked");
});

for (const locale of LOCALES) {
  test(`a spoken tutor is sold with the browsers it needs — ${locale}`, () => {
    const promises = voicePromises(locale);
    assert.ok(promises.length > 0, `${locale}: nothing to check — see the findability test`);
    for (const [key, text] of promises) {
      for (const browser of BROWSERS) {
        assert.ok(
          text.includes(browser),
          `${locale}: ${key} promises the tutor out loud without naming ${browser}. ` +
            "app/voice-tutor/page.tsx refuses the feature outside Safari and Chrome, and " +
            "Instagram's in-app webview — where this campaign's traffic reads this card — " +
            `is neither. Say what proF5 says, or drop the voice clause: ${text}`,
        );
      }
    }
  });
}
