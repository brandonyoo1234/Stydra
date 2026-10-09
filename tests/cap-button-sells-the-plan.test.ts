/**
 * The button under a capped pack sells the plan, not this pack's missing cards.
 *
 * A free pack stops at PLAN_CARDS.free, and app/pack/[id] draws the offer under
 * it with a padlocked tile for every card Pro would have made from the same
 * notes. The button under those tiles said "Unlock all {cards} cards — Pro",
 * in all ten languages ("freischalten", "잠금 해제", "解锁"…). Paying unlocks
 * nothing there. The tiles are drawn from a count and nothing behind them was
 * ever generated; no route adds cards to a pack that already exists; and once
 * the plan is Pro, `offersUpgrade` is false, so the panel and its tiles just
 * vanish and leave the same ten cards. What checkout buys is the size of every
 * pack built after it.
 *
 * The students who read that button are free packs two and three, which are
 * the returning ones, the likeliest first buyer the product has. A first sale
 * made on a promise the next screen breaks would have come with the seven-day
 * refund line printed right under it.
 *
 * Nothing in the suite could see it. tests/i18n.test.ts compares the locales
 * with each other, and all ten made the same promise. And
 * tests/a-number-is-sent-not-spelled.test.ts checks that {cards} arrives
 * through its hole, which it did. So the rule itself, in every language: the
 * panel a capped pack draws never says "unlock", and its button states the
 * per-pack size, which is the thing Pro is sold on.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { LOCALES, type Locale } from "../lib/i18n/config";
import { closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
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

const PAGE = "app/pack/[id]/page.tsx";
const BUTTON = ["pack.offer.capCta", "pack.offer.capCtaFirst"] as const;

/**
 * How each language says "unlock". Matched case-insensitively as substrings,
 * so a stem catches the conjugations ("débloqu" is débloquer and débloquez).
 * English takes "lock" whole, since "locked" makes the same promise about
 * this pack that "unlock" does. Sinhala has no separate verb: "අගුළු හරින්න"
 * is "open the lock", so the noun is the part to look for.
 */
const UNLOCK: Record<Locale, readonly string[]> = {
  en: ["lock"],
  de: ["freischalt", "entsperr"],
  es: ["desbloque"],
  fr: ["débloqu", "déverrouill"],
  pt: ["desbloque"],
  hi: ["अनलॉक"],
  ja: ["解放", "ロック解除"],
  ko: ["잠금 해제", "잠금해제"],
  si: ["අගුළු"],
  zh: ["解锁"],
};

/**
 * The per-pack framing in each language, which is the one thing that makes
 * the number true. "{cards} cards" with nothing after it reads as this deck
 * again. Each phrase is the one the language's own plan copy already uses
 * (`upgrade.anchor`, `growth.try.planNote`), so the button and /upgrade name
 * the plan the same way.
 */
const PER_PACK: Record<Locale, string> = {
  en: "per pack",
  de: "pro Paket",
  es: "por pack",
  fr: "par pack",
  pt: "por pacote",
  hi: "हर पैक में",
  ja: "1パックあたり",
  ko: "팩당",
  si: "පැකේජයකට",
  zh: "每包",
};

/**
 * What each language shipped on this button before, kept as the proof that
 * UNLOCK can see the regression it is here for. A word list that had drifted
 * away from how a language says it would pass every locale below by finding
 * nothing, so it is asked about the exact sentence first.
 */
const SHIPPED: Record<Locale, string> = {
  en: "Unlock all {cards} cards — Pro",
  de: "Alle {cards} Karten freischalten — Pro",
  es: "Desbloquear las {cards} tarjetas — Pro",
  fr: "Débloquer les {cards} cartes — Pro",
  pt: "Desbloquear os {cards} flashcards — Pro",
  hi: "सभी {cards} कार्ड अनलॉक करें — Pro",
  ja: "{cards}枚すべてを解放——Pro",
  ko: "카드 {cards}장 모두 잠금 해제 — Pro",
  si: "කාඩ් {cards}ම අගුළු හරින්න — Pro",
  zh: "解锁全部 {cards} 张卡片——Pro",
};

const promisesUnlock = (locale: Locale, text: string) =>
  UNLOCK[locale].find((word) => text.toLowerCase().includes(word.toLowerCase()));

/** One string leaf, asserted present rather than skipped when it is not. */
function leaf(locale: Locale, key: string): string {
  let node: unknown = DICTS[locale];
  for (const part of key.split(".")) node = (node as Node | undefined)?.[part];
  assert.equal(typeof node, "string", `${locale} has no ${key}`);
  return node as string;
}

/**
 * Every literal key the capped panel draws, read from the page: from where
 * ProOffer decides the pack is capped to the end of the JSX it returns, plus
 * the trust block it renders under the button. Read rather than listed, so a
 * line added to the panel next month is held to the same rule without anyone
 * remembering this file.
 *
 * The end is the return's closing paren, found by walking, and not the next
 * `}` at the start of a line: stripping a JSX comment leaves its braces with
 * the lines between them empty, so the first of those is a column-zero `}`
 * halfway down the panel, above the button.
 */
function panelKeys(): string[] {
  const page = withoutComments(src(PAGE));
  // The declaration, whatever else it also tests: the ready-made sample is
  // never capped (`!sample && …`), and that does not move where the panel starts.
  const from = page.search(/const capped = [^;]*\bcards === PLAN_CARDS\.free\b/);
  assert.ok(from >= 0, `${PAGE} no longer decides a capped pack the way this test reads it`);
  const ret = page.indexOf("return (", from);
  assert.ok(ret > from, `the capped panel in ${PAGE} returns nothing this test can find`);
  const panel = page.slice(from, closeParen(page, ret + "return ".length));
  const keys = new Set<string>();
  const take = (code: string) => {
    for (const m of code.matchAll(/\bt\(\s*"([\w.]+)"/g)) keys.add(m[1]);
  };
  take(panel);
  if (panel.includes("<CheckoutTrust")) take(withoutComments(src("components/CheckoutTrust.tsx")));
  return [...keys].sort();
}

test("the tables here cover every locale", () => {
  for (const locale of LOCALES) {
    assert.ok(UNLOCK[locale]?.length, `UNLOCK is missing ${locale}`);
    assert.ok(PER_PACK[locale], `PER_PACK is missing ${locale}`);
    assert.ok(SHIPPED[locale], `SHIPPED is missing ${locale}`);
  }
});

test("the word lists still catch the button each language shipped", () => {
  for (const locale of LOCALES) {
    assert.ok(
      promisesUnlock(locale, SHIPPED[locale]),
      `UNLOCK.${locale} no longer finds "unlock" in "${SHIPPED[locale]}" — the checks below would pass by seeing nothing`,
    );
    assert.ok(
      !SHIPPED[locale].includes(PER_PACK[locale]),
      `PER_PACK.${locale} ("${PER_PACK[locale]}") is found in the old unlock button too, so it cannot tell the two apart`,
    );
  }
});

test("the button this file checks is the one the capped panel draws", () => {
  const keys = panelKeys();
  for (const key of BUTTON) {
    assert.ok(keys.includes(key), `${PAGE} no longer draws ${key} in the capped panel: ${keys.join(", ")}`);
  }
});

for (const locale of LOCALES) {
  test(`the capped pack's button sells cards per pack — ${locale}`, () => {
    for (const key of BUTTON) {
      const text = leaf(locale, key);
      const word = promisesUnlock(locale, text);
      assert.ok(
        !word,
        `${locale} ${key} says "${word}": "${text}". Paying unlocks nothing in the pack on screen — the ` +
          "missing cards were never generated and nothing adds them — so the button has to name what Pro " +
          "builds from now on, not what this pack would get.",
      );
      assert.ok(
        text.includes(PER_PACK[locale]),
        `${locale} ${key} no longer says "${PER_PACK[locale]}": "${text}". Without it the number reads ` +
          "as this pack's cards, which is the promise the product cannot keep.",
      );
    }
  });

  test(`nothing else in the capped panel promises an unlock — ${locale}`, () => {
    for (const key of panelKeys()) {
      const text = leaf(locale, key);
      const word = promisesUnlock(locale, text);
      assert.ok(!word, `${locale} ${key}, drawn in the capped panel, says "${word}": "${text}"`);
    }
  });
}
