// The Max wall on /podcast and the note under the recap player used to end on
// "premium human-like voice coming soon". No such voice exists: playback is the
// browser's speechSynthesis and the only trace of another one is a comment in
// the route. A free or Pro student read an undated promise as part of the
// reason to pay for the dearest plan, and /upgrade's own plan line already said
// "your device's built-in voice", so the wall contradicted the pricing page.
//
// These two strings may only say what a student gets today, in every language.

import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, type Locale } from "../lib/i18n/config";
import type { Dictionary } from "../lib/i18n";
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

// Imported one by one: the app's own loader answers in English for a locale it
// has not fetched yet, which would pass ten times on the English string.
const DICTS: Record<Locale, Dictionary> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

// The words each locale's promise was made with, read off the strings as they
// stood on main, plus the plain "soon" of that language.
const SOON: Record<Locale, RegExp> = {
  en: /\bsoon\b|rolling out|coming|get better/i,
  es: /pronto|lanzaremos|próximamente/i,
  fr: /bientôt|déployons|prochainement/i,
  pt: /em breve|lançaremos/i,
  de: /\bbald\b|demnächst|führen .* ein/i,
  hi: /जल्द|ला रहे/,
  zh: /即将|很快|推出/,
  ja: /まもなく|近日|登場|導入/,
  ko: /곧|예정|앞으로/,
  si: /ළඟදී|හඳුන්වා/,
};

// What the missing voice was called.
const HUMAN: Record<Locale, RegExp> = {
  en: /human|premium/i,
  es: /humana|premium/i,
  fr: /humaine|premium/i,
  pt: /humana|premium/i,
  de: /menschen|premium/i,
  hi: /मानव|प्रीमियम/,
  zh: /拟人|高级/,
  ja: /人間|プレミアム/,
  ko: /사람|프리미엄/,
  si: /මිනිස්|වාරික/,
};

// A sentence ends on one of these. Hindi's danda and the CJK full stop count.
const STOPS = /[.!?。！？।]/g;

function strings(locale: Locale) {
  const podcast = DICTS[locale].podcast;
  return { wallDesc: podcast.wallDesc, betaBody: podcast.betaBody, betaTitle: podcast.betaTitle };
}

test("en: the Max wall and the player note say what exists, exactly", () => {
  const { wallDesc, betaBody, betaTitle } = strings("en");
  assert.equal(
    wallDesc,
    "Turn your study packs into audio recaps you can listen to while walking, commuting, or relaxing. Available exclusively on the Max plan.",
  );
  assert.equal(betaBody, "Right now recaps use your device’s built-in voice.");
  // The page draws title and body as one note.
  assert.equal(`${betaTitle} ${betaBody}`, "Voice quality is in beta. Right now recaps use your device’s built-in voice.");
});

for (const locale of LOCALES) {
  test(`${locale}: neither podcast line promises a voice that is not built`, () => {
    const { wallDesc, betaBody } = strings(locale);
    for (const [key, value] of Object.entries({ wallDesc, betaBody })) {
      assert.doesNotMatch(value, SOON[locale], `${locale} podcast.${key} still speaks of the future`);
      assert.doesNotMatch(value, HUMAN[locale], `${locale} podcast.${key} still names a premium or human voice`);
      assert.doesNotMatch(value, /[—–]/, `${locale} podcast.${key} carries a dash`);
    }
  });

  test(`${locale}: the wall is two whole sentences and still names Max; the player note is one`, () => {
    const { wallDesc, betaBody } = strings(locale);
    assert.equal(betaBody.match(STOPS)?.length, 1, `${locale} podcast.betaBody is not one sentence`);
    assert.match(betaBody, /[.。।]$/, `${locale} podcast.betaBody does not end on a full stop`);
    assert.equal(wallDesc.match(STOPS)?.length, 2, `${locale} podcast.wallDesc is not two sentences`);
    assert.match(wallDesc, /[.。।]$/, `${locale} podcast.wallDesc does not end on a full stop`);
    assert.doesNotMatch(wallDesc, /[,、，]\s*[.。।]/, `${locale} podcast.wallDesc ends on a dangling clause`);
    assert.match(wallDesc, /Max/, `${locale} podcast.wallDesc no longer says which plan`);
    assert.equal(betaBody, betaBody.trim());
    assert.equal(wallDesc, wallDesc.trim());
  });
}

test("ko: the wall ends as a statement, not on the connective the clause hung from", () => {
  assert.match(strings("ko").wallDesc, /Max 요금제 전용입니다\.$/);
});

test("no other string in any dictionary promises a human-like voice", () => {
  const walk = (node: unknown, path: string, out: [string, string][]) => {
    if (typeof node === "string") out.push([path, node]);
    else if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k, out);
    }
  };
  const named: Record<Locale, RegExp> = {
    en: /human-like|human voice/i,
    es: /tipo humana/i,
    fr: /quasi humaine/i,
    pt: /quase humana/i,
    de: /menschenähnlich/i,
    hi: /मानव-जैसी/,
    zh: /拟人/,
    ja: /人間らしい/,
    ko: /사람에 가까운/,
    si: /මිනිස් හඬ|මිනිස් වැනි/,
  };
  for (const locale of LOCALES) {
    const all: [string, string][] = [];
    walk(DICTS[locale], "", all);
    const hits = all.filter(([, v]) => named[locale].test(v)).map(([p]) => p);
    assert.deepEqual(hits, [], `${locale} still promises a human-like voice`);
  }
});
