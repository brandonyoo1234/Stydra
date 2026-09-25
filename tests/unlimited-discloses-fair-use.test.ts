/**
 * Where "Unlimited" is sold, the fair-use limit behind it is one tap away.
 *
 * /upgrade and both landing pricing sections list plan features: "Unlimited
 * study packs", "Unlimited AI tutor replies", "Unlimited photo problem solves".
 * The one sentence that bounds them is the fair-use paragraph in /terms, and
 * none of those pages linked to it — a reader deciding whether to pay had no
 * way to find out that "unlimited" had a clause. Each surface now carries one
 * line under its plan cards, `upgrade.fairUseNote`, and the whole line is a
 * link to `/terms#fair-use`.
 *
 * What this file holds:
 * - the anchor exists, on the paragraph that begins "Fair use:";
 * - each priced surface renders the key as a link to that anchor, after the
 *   plan cards' feature lists and before the next section;
 * - the link stays in the same tab and is a 44px row;
 * - each locale's note uses the same words as the rest of the product: its
 *   "fair use" is the one in `errors.rateMonth`, the refusal a student meets at
 *   the ceiling, and its "unlimited" is the one on the Pro card. A note that
 *   names the limit differently from the limit's own message is two limits to
 *   the reader.
 *
 * Comments are stripped before every scan, so a docblock that mentions the
 * link cannot stand in for the link.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";

const code = (rel: string) => withoutComments(src(rel));
const KEY = "upgrade.fairUseNote";
const ANCHOR = "/terms#fair-use";

/** Each priced surface, the last thing of its plan cards, and what follows them. */
const SURFACES: { rel: string; cards: string; next: string }[] = [
  { rel: "app/upgrade/page.tsx", cards: "p.features.map(", next: "CHECKOUT_FAQ.map(" },
  { rel: "app/landing-page.tsx", cards: "p.features.map(", next: 'id="faq"' },
  { rel: "components/LocalizedLanding.tsx", cards: 'planFeatures(pricing, "max")', next: "L.faq.eyebrow" },
];

test("the terms paragraph that bounds 'unlimited' has the anchor the note links to", () => {
  const s = code("app/terms/page.tsx");
  assert.match(
    s,
    /<p id="fair-use"><strong[^>]*>Fair use:<\/strong>/,
    'app/terms/page.tsx: the "Fair use:" paragraph lost id="fair-use", so every note lands at the top of /terms',
  );
  assert.equal(s.split('id="fair-use"').length - 1, 1, 'app/terms/page.tsx: more than one id="fair-use"');
});

for (const { rel, cards, next } of SURFACES) {
  test(`${rel} links the fair-use note under its plan cards`, () => {
    const s = code(rel);
    const at = s.indexOf(`"${KEY}"`);
    assert.ok(at > 0, `${rel} no longer renders ${KEY}`);
    assert.equal(s.split(`"${KEY}"`).length - 1, 1, `${rel} renders ${KEY} more than once`);

    const cardsAt = s.indexOf(cards);
    const nextAt = s.indexOf(next);
    assert.ok(cardsAt > 0 && nextAt > 0, `${rel}: lost the markers "${cards}" / "${next}" this test places the note by`);
    assert.ok(at > cardsAt, `${rel}: the fair-use note comes before the plan cards it qualifies`);
    assert.ok(at < nextAt, `${rel}: the fair-use note has drifted past the pricing section`);

    const open = Math.max(s.lastIndexOf("<Link", at), s.lastIndexOf("<LangLink", at));
    assert.ok(open > cardsAt, `${rel}: the fair-use note is not inside a link`);
    const tag = s.slice(open, s.indexOf(">", s.indexOf("className", open)) + 1);
    assert.ok(tag.includes(`href="${ANCHOR}"`), `${rel}: the note links somewhere other than ${ANCHOR}: ${tag}`);
    assert.ok(!/target=/.test(tag), `${rel}: the note opens a new tab; /terms is our own page`);
    for (const cls of ["inline-flex", "min-h-11", "items-center"]) {
      assert.ok(tag.includes(cls), `${rel}: the note's link lost ${cls}, and with it the 44px row`);
    }
  });
}

/** Each locale's word for "fair use", as the refusal at the ceiling says it. */
const FAIR_USE: Record<Locale, RegExp> = {
  en: /fair[- ]use/i,
  es: /uso razonable/,
  fr: /usage raisonnable/,
  pt: /uso razoável/,
  de: /Fair-Use/,
  hi: /उचित-उपयोग/,
  zh: /合理使用/,
  ja: /公正利用/,
  ko: /공정 사용/,
  si: /සාධාරණ භාවිත/,
};

/** Each locale's word for "unlimited", as the Pro card sells it. */
const UNLIMITED: Record<Locale, RegExp> = {
  en: /unlimited/i,
  es: /ilimitad/,
  fr: /illimité/,
  pt: /ilimitad/,
  de: /unbegrenzt/i,
  hi: /असीमित/,
  zh: /无限/,
  ja: /無制限/,
  ko: /무제한/,
  si: /අසීමිත/,
};

test("every locale's note names the limit and the promise in the product's own words", async () => {
  assert.deepEqual(Object.keys(FAIR_USE).sort(), [...LOCALES].sort(), "a locale is missing from the word table");
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    const note = translate(locale, KEY);
    const refusal = translate(locale, "errors.rateMonth");
    const card = translate(locale, "landing.pricing.proF3");
    assert.match(refusal, FAIR_USE[locale], `${locale}: errors.rateMonth no longer says ${FAIR_USE[locale]}; update the table`);
    assert.match(card, UNLIMITED[locale], `${locale}: landing.pricing.proF3 no longer says ${UNLIMITED[locale]}; update the table`);
    assert.match(note, FAIR_USE[locale], `${locale}: "${note}" calls fair use something the refusal does not`);
    assert.match(note, UNLIMITED[locale], `${locale}: "${note}" calls unlimited something the Pro card does not`);
  }
});
