/**
 * A page that asks for money tells you who you are paying and how to reach them.
 *
 * Nine of the ten landing pages did not. `/es`, `/fr`, `/pt`, `/de`, `/hi`,
 * `/zh`, `/ja`, `/ko` and `/si` rendered the full pricing section — a live
 * $7.99 figure and a button into checkout — and then ended in a bare `<nav>`
 * listing the other nine languages. No Terms, no Privacy, no contact, and no
 * `<footer>` element on the document at all. Measured on the live `/si`:
 * `hasTermsLink`, `hasPrivacyLink`, `hasFeedbackLink` and `footerEl` all false.
 *
 * Those nine are the ad markets, so the pages with no legal floor were the ones
 * paid traffic lands on, and the ones with it were the ones nobody was buying
 * from.
 *
 * Nothing in this suite noticed, and that is the part worth fixing. Every
 * existing guard on those pages asks a question about a string: does this key
 * resolve, do the placeholders match, is there English left in the Sinhala
 * dictionary. The footer's absence is not a wrong string — it is the absence of
 * markup, and no amount of checking the words that are there finds the block
 * that isn't. So the rules below are about structure: a `<footer>` element, the
 * four destinations inside it, and the address sitting next to the sentence
 * that names it.
 *
 * Comments are stripped before every scan. This file's own docblocks name
 * `/terms` and `SupportContact` in prose, and a scan that counts those is a
 * scan that passes on a page that mentions the footer it no longer renders.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";

const FOOTER = "components/PublicFooter.tsx";
/** The two surfaces that render a price to a signed-out stranger. */
const PRICED = ["app/landing-page.tsx", "components/LocalizedLanding.tsx"];

const code = (rel: string) => withoutComments(src(rel));

/**
 * The four links a priced public page owes its reader.
 *
 * `/privacy#choices` is the standing way back to the ad-measurement switch and
 * is checked as its own destination: it is not satisfied by the bare `/privacy`
 * row above it, because the anchor is the only thing that opens the control.
 */
const DESTINATIONS = ["/feedback", "/privacy", "/terms", "/privacy#choices"];

test("the shared footer is a real footer element", () => {
  const s = code(FOOTER);
  assert.match(s, /<footer\b/, `${FOOTER} renders no <footer> element`);
});

test("the shared footer carries all four legal destinations", () => {
  const s = code(FOOTER);
  for (const href of DESTINATIONS) {
    assert.ok(
      s.includes(`href("${href}")`),
      `${FOOTER} has no link to ${href} — a priced page without it is the /si defect again`,
    );
  }
});

test("every footer row is a 44px target", () => {
  const s = code(FOOTER);
  // One shared class string, so a row cannot be added at a different size:
  // the rows have to be 44px apart as well as 44px tall, which is why the list
  // carries no gap and each row carries min-h-11.
  const rows = [...s.matchAll(/<Link\b[^>]*className=\{ROW\}/g)];
  assert.equal(rows.length, DESTINATIONS.length, "a footer row stopped using the shared ROW class");
  const ROW = s.match(/const ROW = "([^"]+)"/);
  assert.ok(ROW, `${FOOTER} no longer declares ROW`);
  for (const cls of ["min-h-11", "min-w-11"]) {
    assert.ok(ROW[1].includes(cls), `footer rows lost ${cls}`);
  }
});

test("both priced pages render the legal floor", () => {
  for (const rel of PRICED) {
    const s = code(rel);
    assert.match(
      s,
      /<(PublicFooter|LegalLinks)\b/,
      `${rel} shows a price and renders neither <PublicFooter> nor <LegalLinks>`,
    );
  }
});

test("the language switcher stays inside the translated footer", () => {
  const s = code("components/LocalizedLanding.tsx");
  // It was the footer's stand-in for a year: nine sibling locales and nothing
  // else. Moving it inside <PublicFooter> is what closed the finding, so the
  // guard is that it is still handed over rather than left standing alone.
  // Since w44 the nav is the home's own <LocaleLinks> rather than a second
  // copy of the list, so the anchors and their hrefLang live in that file.
  assert.match(s, /languageNav=\{\s*<LocaleLinks\b/, "LocalizedLanding no longer hands its language nav to the footer");
  assert.match(code("components/LocaleLinks.tsx"), /hrefLang=/, "the sibling-locale anchors lost hrefLang");
});

test("the refund promise prints the address it names", () => {
  // `landing.pricing.riskBody` is "Email us within 7 days of your first
  // payment" in all ten locales. The address has to be in the same block, not
  // merely somewhere in the tree: on /upgrade it is one line below the promise
  // and that is the page this one was measured against.
  for (const rel of PRICED) {
    const s = code(rel);
    // Two spellings, one key: the client page reads it through `t("landing.
    // pricing.riskBody")` and the server page off the dictionary object it
    // already holds, as `L.pricing.riskBody`.
    const promise = s.search(/\bpricing\.riskBody\b/);
    assert.notEqual(promise, -1, `${rel} no longer renders the refund promise`);
    const contact = s.indexOf("<SupportContact", promise);
    assert.notEqual(contact, -1, `${rel} promises a refund by email and prints no address after it`);
    assert.ok(
      contact - promise < 400,
      `${rel} prints the address ${contact - promise} characters after the promise — too far to read as its answer`,
    );
  }
});

test("the contact offers a route that survives a webview", () => {
  const s = code(FOOTER);
  // Two routes, and the footer hand-rolls neither. Most of this product's paid
  // traffic arrives inside Instagram's in-app browser, where `mailto:` often
  // does nothing and does it silently; `CopyEmail` keeps the address on screen
  // in every state and /feedback is a form that works signed out.
  //
  // `CopyEmail` does carry a `mailto:` of its own now — the composer is the
  // route a working mail client deserves, and the copy is what survives its
  // absence. What this line still forbids is the footer typing one out itself,
  // which is how it would get a destination with no copy behind it. That the
  // control inside `CopyEmail` is never *only* a destination is checked where
  // it lives, in tests/copy-address-stays.test.ts.
  assert.match(s, /<CopyEmail\b/, "the contact stopped printing the address itself");
  assert.doesNotMatch(s, /mailto:/, "a bare mailto: is not a route in an in-app browser");
});

test("every key the footer reads resolves in every locale", async () => {
  const keys = [
    "landing.footer.feedback",
    "landing.footer.privacy",
    "landing.footer.terms",
    "landing.footer.accountLegal",
    "landing.footer.copyright",
    "landing.footer.legalEnglish",
    "common.privacyChoices",
  ];
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of keys) {
      const value = translate(locale, key);
      assert.notEqual(value, key, `${locale} has no ${key}`);
      assert.ok(value.trim().length > 0, `${locale}'s ${key} is empty`);
    }
  }
});

test("the reader is told where the English-only documents are English", async () => {
  // /terms and /privacy are untranslated by deliberate decision — a
  // machine-translated contract reads as binding and is not. The honest
  // version of that decision is saying so where the reader decides to tap,
  // which means the sentence has to be in their language even though the
  // documents are not. A missing key would fall back to English here and look
  // exactly like a shipped one.
  await loadDictionary("en");
  const english = translate("en", "landing.footer.legalEnglish");
  for (const locale of LOCALES) {
    if (locale === "en") continue;
    await loadDictionary(locale);
    assert.notEqual(
      translate(locale, "landing.footer.legalEnglish"),
      english,
      `${locale} falls back to the English note about English-only documents`,
    );
  }
});
