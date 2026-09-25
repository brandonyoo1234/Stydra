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
