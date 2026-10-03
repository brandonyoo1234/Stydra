/**
 * The year on the landing page's Pro card: said only when a yearly checkout
 * exists, and said with lib/plan.ts's numbers.
 *
 * Its own file, and not part of tests/price-truth.test.ts, because
 * NEXT_PUBLIC_CHECKOUT_PRO_YEARLY is read once, when lib/checkout.ts loads, and
 * node runs each test file in its own process: the variable is set here before
 * anything that imports that module is loaded, and every such import below is
 * dynamic for that reason. The address is a placeholder on a name that resolves
 * nowhere, and nothing here requests it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

process.env.NEXT_PUBLIC_CHECKOUT_PRO_YEARLY = "https://yearly.localhost/checkout/buy/yearly-placeholder";
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";

const load = async () => ({
  ...(await import("../lib/landing-yearly")),
  yearlyOffer: (await import("../components/YearlyAlt")).yearlyOffer,
  YEARLY_AVAILABLE: (await import("../lib/checkout")).YEARLY_AVAILABLE,
  translate: (await import("../lib/i18n")).translate,
  LOCALES: (await import("../lib/i18n/config")).LOCALES,
  PRICE_KEY: (await import("../lib/launch-price")).PRICE_KEY,
  plan: await import("../lib/plan"),
});

const page = () => readFileSync(join(__dirname, "..", "app/landing-page.tsx"), "utf8");

test("the yearly figure on the Pro card is PRICE_YEARLY_USD, written in the reader's notation", async () => {
  const { landingYearly, YEARLY_AVAILABLE, translate, LOCALES, PRICE_KEY, plan } = await load();
  assert.equal(YEARLY_AVAILABLE, true, "the placeholder variant was not read as configured");

  // The price the owner set, as tests/yearly-alt.test.ts pins it for the app:
  // a change to the constant is a change to what the landing page says.
  assert.equal(landingYearly(translate("en", PRICE_KEY.pro))?.price, "$149.99");

  const [whole, cents] = plan.PRICE_YEARLY_USD.toFixed(2).split(".");
  for (const locale of LOCALES) {
    const label = translate(locale, PRICE_KEY.pro);
    const offer = landingYearly(label);
    assert.ok(offer, `${locale}: no yearly line with a yearly variant configured`);
    assert.match(offer.price, new RegExp(`${whole}[.,]${cents}`), `${locale}: "${offer.price}" is not the yearly price`);
    assert.equal(offer.percent, plan.yearlySavingsPercent(), `${locale}: the saving is not lib/plan's`);
    // The label's own notation: everything around the digits is the translator's.
    const shape = (s: string) => s.replace(/\d+(?:[.,]\d+)?/, "#");
    assert.equal(shape(offer.price), shape(label), `${locale}: the price lost its currency notation`);

    const line = translate(locale, "common.orYearly", offer);
    assert.ok(line.includes(offer.price), `${locale}: the line does not carry the price`);
    assert.ok(line.includes(String(offer.percent)), `${locale}: the line does not carry the saving`);
    assert.doesNotMatch(line, /\{\w+\}/, `${locale}: a placeholder was left unfilled`);
  }
});

test("it is the same offer the in-app yearly link makes", async () => {
  const { landingYearly, yearlyOffer, translate, LOCALES, PRICE_KEY } = await load();
  for (const locale of LOCALES) {
    const label = translate(locale, PRICE_KEY.pro);
    assert.deepEqual(landingYearly(label), yearlyOffer(label), `${locale}: the landing page and the app disagree about the year`);
  }
  assert.deepEqual(landingYearly("no numeral here"), yearlyOffer("no numeral here"));
});

test("nothing is said without a yearly checkout, or without a price to write", async () => {
  const { landingYearly, translate, PRICE_KEY } = await load();
  assert.equal(landingYearly(translate("en", PRICE_KEY.pro), false), null, "a year was offered with no variant to buy");
  assert.equal(landingYearly("free"), null, "a yearly price was written into a label with no numeral");
});

test("the landing page draws that line on the Pro card and types no price of its own", () => {
  const source = page();
  assert.match(source, /yearly: landingYearly\(t\("landing\.pricing\.pricePro"\)\),/, "the Pro card no longer asks for the yearly offer");
  assert.match(source, /\{p\.yearly && \(/, "the yearly line is no longer conditional on there being an offer");
  assert.match(source, /t\("common\.orYearly", \{ price: p\.yearly\.price, percent: p\.yearly\.percent \}\)/, "the line is no longer the app's own yearly sentence");
  assert.equal(source.match(/landingYearly\(/g)?.length, 1, "the year is offered on more than one card");
  // Free and Max say nothing about a year.
  assert.equal(source.match(/yearly: null,/g)?.length, 2);
  assert.doesNotMatch(source, /\b149\b|PRICE_YEARLY_USD\s*=/, "a yearly price is typed into the landing page");
  // The checkout link is in-app machinery: imported here, it would ride in the
  // bundle every signed-out visitor downloads.
  assert.doesNotMatch(source, /YearlyAlt|CheckoutLink/, "the landing page imports the in-app checkout");
});

const localized = () => readFileSync(join(__dirname, "..", "components/LocalizedLanding.tsx"), "utf8");

test("the nine locale landings draw the same line on their Pro card, linked to the year", () => {
  const source = localized();
  // Asked once, of the same label the English landing passes: Pro's monthly
  // price in the locale's own notation.
  assert.equal(source.match(/landingYearly\(/g)?.length, 1, "the year is offered on more than one card, or on none");
  assert.match(source, /const proYearly = landingYearly\(L\.pricing\.pricePro\);/, "the Pro card no longer asks for the yearly offer");
  assert.equal(source.match(/yearly=\{proYearly\}/g)?.length, 1, "the yearly offer is not handed to exactly one card");
  // Drawn only when there is an offer, as the app's own sentence, as a link
  // to the year through sign-up.
  const line =
    /\{yearly && \(\s*<LangLink\s+href=\{signupPath\("\/upgrade\?plan=pro&billing=yearly"\)\}\s+locale=\{locale\}[^>]*>\s*\{translate\(locale, "common\.orYearly", \{ price: yearly\.price, percent: yearly\.percent \}\)\}\s*<\/LangLink>\s*\)\}/;
  assert.match(source, line, "the yearly line is no longer a conditional link to billing=yearly with the app's sentence");
  // Inside the price's element: a sixth child would give the subgrid a row
  // the parent grid never declared.
  const open = source.indexOf('<div className="mt-4">');
  const price = source.slice(open, source.indexOf("</div>", open));
  assert.match(price, line, "the yearly line left the price's element");
  // The cards' own buttons still name the month they quote.
  assert.match(source, /href=\{signupPath\("\/upgrade\?plan=pro&billing=monthly"\)\}/);
  assert.match(source, /href=\{signupPath\("\/upgrade\?plan=max&billing=monthly"\)\}/);
  assert.doesNotMatch(source, /\b149\b|PRICE_YEARLY_USD\s*=/, "a yearly price is typed into the locale landing");
  assert.doesNotMatch(source, /YearlyAlt|CheckoutLink/, "the locale landing imports the in-app checkout");
});
