/**
 * There is no trial. There has never been a trial.
 *
 * `TRIAL_DAYS` has been all zeros since 2026-08-24 and lib/subscription.ts's
 * `LIVE` list deliberately omits `on_trial`, so a subscription that arrived on
 * one would read as unsubscribed. The free plan is a free plan: it does not
 * expire, and app/vs/turbolearn/page.tsx says so out loud. A string that calls
 * it a trial is therefore not a wording preference — it is a promise the
 * billing code will not keep, and it comes back as a refund request.
 *
 * A guard for this already existed and could not see the problem. "no locale
 * offers a trial" in tests/try-message-match.test.ts reads `dict.growth.try` —
 * the demo namespace only — and matches four Latin substrings: "free trial",
 * "trial period", "essai gratuit", "prueba gratuita". So it covered neither the
 * pricing block, where the claim actually sells something, nor any of the five
 * locales that do not write in Latin script. Chinese sold 免费试用 — the exact
 * standard phrase for a free trial — on the landing CTA, in the pricing block
 * and on the honest-CTA row, and nothing in the suite could read it.
 *
 * So this reads every string in every locale, and bans the noun. The lists are
 * deliberately noun phrases and not bare verbs: "try it free" is true and is
 * what eight of the ten locales say, and Japanese error copy says もう一度お試し
 * ください ("please try again") in dozens of places. What is banned is the thing
 * that names a *period* — 免费试用, 무료 체험판, essai gratuit, Testphase — plus the
 * Latin word "trial" in any locale, which no dictionary has a legitimate use
 * for.
 *
 * If a locale ever needs one of these words honestly, the fix is to argue it
 * here, in this comment, with the reason — not to drop the entry.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { TRIAL_DAYS } from "../lib/plan";
import { LOCALES, type Locale } from "../lib/i18n/config";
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

/**
 * Banned per locale, and banned everywhere: "trial" itself. Each entry names a
 * period of paid access, which is the thing that does not exist.
 */
const TRIAL_WORDS: Record<Locale, readonly string[]> = {
  en: ["free trial", "trial period"],
  de: ["testphase", "probemonat", "probezeitraum", "gratismonat"],
  es: ["prueba gratuita", "prueba gratis", "período de prueba", "periodo de prueba"],
  fr: ["essai gratuit", "période d'essai", "periode d'essai"],
  pt: ["teste grátis", "teste gratuito", "período de teste", "periodo de teste", "avaliação gratuita"],
  hi: ["ट्रायल", "परीक्षण अवधि"],
  ja: ["無料トライアル", "トライアル", "お試し期間", "無料体験期間", "体験版"],
  ko: ["무료 체험판", "체험판", "무료 평가판", "평가판", "체험 기간"],
  zh: ["免费试用", "试用期", "试用版"],
  si: ["නොමිලේ අත්හදා බැලීමේ කාලය", "අත්හදා බැලීමේ කාලය"],
};

/** Every string in a dictionary, however deeply nested. */
function strings(node: unknown, out: [string, string][] = [], path = ""): [string, string][] {
  if (typeof node === "string") out.push([path, node]);
  else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      strings(value, out, path ? `${path}.${key}` : key);
    }
  }
  return out;
}

test("the product still has no trial for this test to be about", () => {
  // If a trial is ever actually sold, TRIAL_DAYS is where it starts, and this
  // whole file needs rewriting rather than quietly passing.
  for (const [plan, days] of Object.entries(TRIAL_DAYS)) {
    assert.equal(days, 0, `${plan} is sold with a ${days}-day trial now — tests/no-trial.test.ts assumes none exists`);
  }
});

test("TRIAL_WORDS covers every locale", () => {
  for (const locale of LOCALES) {
    assert.ok(TRIAL_WORDS[locale]?.length, `TRIAL_WORDS is missing ${locale}`);
  }
});

for (const locale of LOCALES) {
  test(`no string offers a trial — ${locale}`, () => {
    const banned = [...TRIAL_WORDS[locale], "trial"];
    const offenders: string[] = [];
    for (const [path, text] of strings(DICTS[locale])) {
      const haystack = text.toLowerCase();
      for (const word of banned) {
        if (haystack.includes(word.toLowerCase())) offenders.push(`${path}: "${text}" (contains "${word}")`);
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `${locale} names a trial. This app has a free plan, not a trial: TRIAL_DAYS is all zeros and ` +
        "lib/subscription.ts's LIVE list omits on_trial, so a subscriber who arrived on one reads as " +
        "unsubscribed. Say what is true — the free plan does not expire — rather than naming a period.",
    );
  });
}
