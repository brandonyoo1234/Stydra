/**
 * The place to cancel has one name.
 *
 * Every paid screen links to the same Lemon Squeezy customer portal, and the
 * money screens promise that a subscriber can cancel there. Until w23 that one
 * place went by four names in English alone:
 *
 *  - Settings' button said "Manage billing";
 *  - /upgrade and /profile said "Manage subscription";
 *  - the wall a paid account meets said "Manage your subscription";
 *  - the pricing promise said "from your account", and the checkout line said
 *    "from Settings", and the FAQ told the reader to open "Manage subscription",
 *    a button Settings does not have.
 *
 * A student who reads "Cancel any time" before paying comes back to that
 * sentence when they want out, and looks for the words it used. So the three
 * buttons now carry Settings' own label, and the three sentences give the path
 * a student actually follows: the Settings screen, then that button.
 *
 * Settings' label is the one kept because the Terms, the Privacy Policy and the
 * warning above Delete account already name it (tests/cancel-before-delete).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { LOCALES, type Locale } from "../lib/i18n/config";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import de from "../lib/i18n/dictionaries/de";
import en, { type Dictionary } from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICTS: Record<Locale, Dictionary> = { de, en, es, fr, hi, ja, ko, pt, si, zh };

/** Every control that opens the customer portal, by the key its label comes from. */
const BUTTONS = {
  "settings.manageBilling": (d: Dictionary) => d.settings.manageBilling,
  "profile.manageSub": (d: Dictionary) => d.profile.manageSub,
  "upgradeWall.paidPortal": (d: Dictionary) => d.upgradeWall.paidPortal,
} as const;

/** Every sentence that tells a reader where to cancel. */
const DIRECTIONS = {
  "landing.pricing.riskBody": (d: Dictionary) => d.landing.pricing.riskBody,
  "landing.faq.a4": (d: Dictionary) => d.landing.faq.a4,
  "upgrade.trustShort": (d: Dictionary) => d.upgrade.trustShort,
} as const;

// Two scripts write some of these marks with a composed and a decomposed
// spelling of one letter, which compare unequal as strings.
const nfc = (s: string) => s.normalize("NFC");

test("every button that opens the customer portal carries the same label", () => {
  for (const locale of LOCALES) {
    const d = DICTS[locale];
    const labels = new Map<string, string[]>();
    for (const [key, read] of Object.entries(BUTTONS)) {
      const label = nfc(read(d));
      labels.set(label, [...(labels.get(label) ?? []), key]);
    }
    assert.equal(
      labels.size, 1,
      `${locale}: the portal button goes by ${labels.size} names — ${[...labels].map(([l, k]) => `"${l}" (${k.join(", ")})`).join(" / ")}`,
    );
  }
});

test("every sentence about cancelling names the screen, then that button", () => {
  for (const locale of LOCALES) {
    const d = DICTS[locale];
    const button = nfc(d.settings.manageBilling);
    const screen = nfc(d.nav.settings);
    for (const [key, read] of Object.entries(DIRECTIONS)) {
      const said = nfc(read(d));
      const at = said.indexOf(button);
      assert.ok(at >= 0, `${locale} ${key} never names the button a student has to press ("${button}"): ${said}`);
      const from = said.lastIndexOf(screen, at);
      assert.ok(
        from >= 0,
        `${locale} ${key} names "${button}" without the screen it is on ("${screen}") before it: ${said}`,
      );
      // The two read as one path, not as two mentions a sentence apart.
      assert.ok(at - (from + screen.length) <= 4, `${locale} ${key} separates "${screen}" from "${button}": ${said}`);
    }
  }
});

test("the screen the sentences name has the button they name", () => {
  // Settings draws the portal link with that label, so the path the copy gives
  // ends at something a student can press.
  const settings = withoutComments(src("app/settings/page.tsx"));
  assert.ok(settings.includes('t("settings.manageBilling")'), "Settings no longer draws the Manage billing button");
  // And the other two portal links read their label from the keys held equal above.
  assert.ok(withoutComments(src("app/upgrade/page.tsx")).includes('t("profile.manageSub")'), "/upgrade's portal link has another label source");
  assert.ok(withoutComments(src("app/profile/page.tsx")).includes('t("profile.manageSub")'), "/profile's portal link has another label source");
  assert.ok(withoutComments(src("components/UpgradeWall.tsx")).includes('t("upgradeWall.paidPortal")'), "the wall's portal link has another label source");
});

// ── the page those buttons open ─────────────────────────────────────────────
//
// It has one name too. Until w24 the sentences around those buttons called
// it the "customer portal" in six places and the "billing portal" in two, in
// every locale. French also had an "espace client", and Sinhala had a
// "customer page". A student told to find their customer portal is looking at
// a button about billing. Each locale already had a billing portal built on
// its own button's word (settings.onPro and settings.onMax), so that is the
// name kept, and no locale got a word it did not already use.

/** Per locale: the button's word, every way of naming the portal, and the one name kept. */
const PORTAL: Record<Locale, { word: string; names: RegExp; name: string }> = {
  en: { word: "billing", names: /portal/gi, name: "billing portal" },
  si: { word: "බිල්පත්", names: /ද්වාර|පාරිභෝගික පිටු/g, name: "බිල්පත් ද්වාර" },
  es: { word: "facturación", names: /portal/gi, name: "portal de facturación" },
  fr: { word: "facturation", names: /portail|espace client/gi, name: "portail de facturation" },
  pt: { word: "cobrança", names: /portal/gi, name: "portal de cobrança" },
  de: { word: "Abrechnung", names: /portal/gi, name: "Abrechnungsportal" },
  hi: { word: "बिलिंग", names: /पोर्टल/g, name: "बिलिंग पोर्टल" },
  zh: { word: "账单", names: /门户/g, name: "账单门户" },
  ja: { word: "請求", names: /ポータル/g, name: "請求ポータル" },
  ko: { word: "결제", names: /포털/g, name: "결제 포털" },
};

type Leaf = string | { [k: string]: Leaf };
function leaves(node: Leaf, prefix = "", out = new Map<string, string>()): Map<string, string> {
  if (typeof node === "string") return out.set(prefix, nfc(node));
  for (const [k, v] of Object.entries(node)) leaves(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
}
const count = (s: string, re: RegExp) => s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`))?.length ?? 0;
const occurrences = (s: string, sub: string) => s.split(sub).length - 1;

test("the portal's one name is built on the word its button already uses", () => {
  assert.deepEqual(Object.keys(PORTAL).sort(), [...LOCALES].sort(), "PORTAL has a row for every locale and no other");
  for (const locale of LOCALES) {
    const { word, name } = PORTAL[locale];
    const button = nfc(DICTS[locale].settings.manageBilling).toLowerCase();
    assert.ok(button.includes(nfc(word).toLowerCase()), `${locale}: "${word}" is not the button's word ("${button}")`);
    assert.ok(nfc(name).includes(nfc(word)), `${locale}: "${name}" is not built on "${word}"`);
  }
});

test("every sentence that mentions the portal calls it by that one name", () => {
  const enMentions = [...leaves(en as unknown as Leaf)].filter(([, v]) => count(v, PORTAL.en.names) > 0).map(([k]) => k);
  // The English copy names it in eight places; a row for a sentence that stops
  // naming it would read as passing below.
  assert.ok(enMentions.length >= 8, `English names the portal in only ${enMentions.length} places`);
  for (const locale of LOCALES) {
    const { names, name } = PORTAL[locale];
    const all = leaves(DICTS[locale] as unknown as Leaf);
    for (const [key, said] of all) {
      const mentions = count(said, names);
      if (mentions === 0) continue;
      assert.equal(
        occurrences(said, nfc(name)), mentions,
        `${locale} ${key} names the portal something other than "${name}": ${said}`,
      );
    }
    // And a translation doesn't drop the name where English gives it.
    for (const key of enMentions) {
      assert.ok(occurrences(all.get(key) ?? "", nfc(name)) > 0, `${locale} ${key} no longer says "${name}": ${all.get(key)}`);
    }
  }
});
