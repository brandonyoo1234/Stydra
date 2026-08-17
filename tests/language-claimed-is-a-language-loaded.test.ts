/**
 * A page may only say it is in a language it has the words for.
 *
 * `<html lang>` is not a preference. lib/i18n/config.ts already spells out what
 * it is — "a claim about the words on the page, and a screen reader acts on it:
 * `lang="es"` over English prose makes VoiceOver read it aloud through a
 * Spanish voice, phoneme by phoneme" — and ENGLISH_ONLY_PATHS exists because
 * seven routes were making exactly that claim falsely.
 *
 * The same false claim had a second door, and nothing was watching it. Nine of
 * the ten dictionaries are code-split, and `loadDictionary` resolves rather
 * than rejects when a chunk fails, on purpose: a flaky network should leave the
 * UI in English instead of breaking it. `getDictionary` then falls back to
 * English and every word on the page is English. But app/language-provider.tsx
 * awaited that promise and set the locale to the language it had *asked* for,
 * and `HtmlLanguage` writes `<html lang>`, `<html data-lang>` and `<body lang>`
 * from the locale. So a Sinhala reader whose chunk 404s — the ordinary fate of
 * a stale chunk URL after a deploy, and the ordinary fate of any chunk on a
 * train — got a page that said `lang="si"` with not one Sinhala word on it, and
 * a screen reader that pronounced English through a Sinhala voice. It was
 * permanent, not transient: nothing retried and nothing corrected it.
 *
 * `isDictionaryLoaded` was exported for this and asked by no one but a test.
 *
 * The rule these hold is about the raise, not about Sinhala: the locale a page
 * claims may only be raised by something that knows a dictionary arrived. That
 * is `adoptLocale`, and it is the only way in — checked here from both ends, as
 * behaviour (a locale not in memory is claimed as English; one in memory is
 * claimed as itself) and at the source (nothing outside lib/i18n awaits a
 * dictionary and then trusts what it asked for).
 *
 * Order matters in this file. The first test runs before anything has loaded a
 * chunk, which is the only moment the "not in memory" half can be observed —
 * node runs a test file in its own process, and these tests in the order
 * written.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_LOCALE,
  LOCALES,
  adoptLocale,
  isDictionaryLoaded,
  localeToClaim,
  pageLanguage,
  translate,
  type Locale,
} from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PROVIDER = "app/language-provider.tsx";
const SPLIT: Locale[] = LOCALES.filter((l) => l !== DEFAULT_LOCALE);

test("a language whose words have not arrived is not a language the page may claim", () => {
  // Nothing in this process has loaded a chunk yet, so every split locale is a
  // locale the app has no words for. This is the state a failed fetch leaves
  // behind, and it is indistinguishable from it — which is the point:
  // `loadDictionary` resolves either way, so "did it arrive" is the only
  // question with an honest answer.
  assert.ok(SPLIT.length >= 9, `only ${SPLIT.length} code-split locales — the locale list stopped being read`);

  for (const locale of SPLIT) {
    assert.equal(isDictionaryLoaded(locale), false, `${locale}: already in memory — this test can no longer see the failure`);
    assert.equal(
      localeToClaim(locale),
      DEFAULT_LOCALE,
      `${locale}: the page would announce a language it has no words for`,
    );
  }

  // English is bundled, so it is always claimable — and a rule that answered
  // "en" to everything would pass the loop above without knowing anything.
  assert.equal(isDictionaryLoaded(DEFAULT_LOCALE), true);
  assert.equal(localeToClaim(DEFAULT_LOCALE), DEFAULT_LOCALE);
});

test("the words really are English while the claim is English", () => {
  // The other half of the same moment: the fallback is not a courtesy, it is a
  // description. If a not-yet-loaded locale were somehow rendering its own
  // words, claiming English would be the lie instead.
  const key = "common.retry";
  const english = translate(DEFAULT_LOCALE, key);
  assert.notEqual(english, key, "common.retry has no sentence — pick a key that does");
  for (const locale of SPLIT) {
    assert.equal(translate(locale, key), english, `${locale}: rendering its own words before its chunk loaded`);
  }
});

test("a language whose words arrived is claimed as itself", async () => {
  // And this is what `adoptLocale` has to do beyond deciding: actually wait.
  // Skipping the await leaves every one of these at English, because nothing
  // is in memory yet at the top of each iteration.
  for (const locale of LOCALES) {
    assert.equal(await adoptLocale(locale), locale, `${locale}: its dictionary loaded and the page still claimed English`);
    assert.equal(isDictionaryLoaded(locale), true, `${locale}: adopted without ever being loaded`);
    assert.equal(localeToClaim(locale), locale);
  }
});

test("the claim reaches the attribute a screen reader acts on", () => {
  // `pageLanguage` is what `<html lang>` is written from, so the locale the
  // provider settles on has to be the locale that ends up in the attribute —
  // otherwise the rule above is true about a value nothing reads.
  for (const locale of LOCALES) {
    assert.equal(pageLanguage("/upload", locale), locale, `${locale}: a translated route stopped carrying the reader's language`);
  }
  // The seven English-only routes stay English whatever is loaded — the first
  // door, still shut.
  assert.equal(pageLanguage("/privacy", "si"), DEFAULT_LOCALE);
  assert.equal(pageLanguage("/terms/", "ja"), DEFAULT_LOCALE);
});

test("the displayed locale is only ever raised by something that waited for a dictionary", () => {
  const body = withoutComments(src(PROVIDER));

  // Every raise of the state that `<html lang>` is drawn from. A new one added
  // later is caught by the same assertion, because this reads them all rather
  // than naming three.
  const raises = [...body.matchAll(/setLocaleState\(([^)]*(?:\([^)]*\))?[^)]*)\)/g)].map((m) => m[1].trim());
  assert.ok(raises.length >= 3, `only ${raises.length} setLocaleState calls found — the scan stopped finding them`);
  for (const arg of raises) {
    assert.match(
      arg,
      /adoptLocale\(|^(got|gotRemote)$/,
      `the provider raises the claimed locale from \`${arg}\`, which never asked whether a dictionary arrived`,
    );
  }
  // And the values those names hold are themselves adopted, so the allowance
  // above is not a hole a same-named variable could be poured through.
  for (const name of ["got", "gotRemote"]) {
    if (!raises.includes(name)) continue;
    assert.match(
      body,
      new RegExp(`(?:const|let)\\s+${name}\\s*=\\s*await\\s+adoptLocale\\(`),
      `\`${name}\` is set from something other than an awaited adoptLocale`,
    );
  }
});

test("nothing outside lib/i18n awaits a dictionary and then trusts what it asked for", () => {
  // `loadDictionary` is the tempting call and the wrong one: it resolves on a
  // failed fetch, so `await loadDictionary(l)` followed by anything using `l`
  // as a fact is the defect, restated. It stays exported — the tests that
  // sweep all ten dictionaries need it — but the app goes through adoptLocale.
  const body = withoutComments(src(PROVIDER));
  assert.doesNotMatch(body, /\bloadDictionary\b/, "the provider is calling loadDictionary again");
  assert.match(body, /\badoptLocale\b/, "the provider stopped adopting locales");

  // The resolver is where the pair lives, and it is the only place the raw
  // loader may be used to settle a claim.
  const resolver = withoutComments(src("lib/i18n/index.ts"));
  assert.match(resolver, /export async function adoptLocale/, "adoptLocale left lib/i18n");
  assert.match(resolver, /await loadDictionary\(wanted\);\s*\n\s*return localeToClaim\(wanted\);/,
    "adoptLocale stopped waiting for the dictionary before answering");
});
