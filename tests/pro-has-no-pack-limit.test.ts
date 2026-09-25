/**
 * The student who runs out of packs is told, first, that Pro has no pack limit.
 *
 * Three sentences sell Pro to a free account on its way to the ceiling: the
 * nudge on the home screen after pack two (`nudge.body`), the line under the
 * packs meter on the last free pack (`nudge.lastFreePack`), and the refusal on
 * the fourth (`upload.errQuotaFree`, and the server's English for the same
 * refusal in lib/rate-limit.ts). Until w23 not one of them said the thing the
 * last two readers are asking about. The nudge sold cards, the tutor and deep
 * dives; the meter line said "this is your last free pack" and stopped; the
 * refusal led with "more flashcards from the same notes" and put the answer —
 * "doesn't count packs" — in a subordinate clause that reads like billing
 * small print. A student whose only question was "can I make another one?"
 * had to infer yes from a price.
 *
 * So, per locale and by meaning rather than by the English:
 *
 *  - all three sentences say that Pro's pack limit is gone, in the words that
 *    locale uses for it (LIMIT_GONE below — one phrase per language, the same
 *    one in all three places, so the claim reads as one promise);
 *  - the two that are the answer to "another pack" say it before anything
 *    about cards, and the nudge, which is asked before the limit is reached,
 *    still leads with cards — the split lib/rate-limit.ts's comment explains;
 *  - the server's English is the English dictionary's sentence, word for word,
 *    so the refusal a non-UI caller logs is the one a student reads;
 *  - and the refusal has a way to the rest of Pro that is not the buy button:
 *    a same-tab link to /upgrade under it.
 *
 * The fourth place is the home screen's Free banner (`home.planBannerSub`),
 * which sits under "You're on the Free plan" and linked to /upgrade from the
 * crown card and beside the checkout on the wide one. It was a bare list —
 * "Unlimited AI tutor replies, deep dives and unlimited study packs." — that
 * never said whose, so under that title it read as the free plan's features.
 * It now names Pro before it lists anything, says the same no-pack-limit
 * phrase as the other three, and lists only what lib/plan.ts gives Pro over
 * Free.
 *
 * What this does not re-check is the numbers. `{quota}` and `{cards}` holes,
 * and the absence of a typed allowance, are tests/plan-quota.test.ts and
 * tests/plan-cards.test.ts; this file is about what the sentences promise.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { LOCALES, type Locale } from "../lib/i18n/config";
import { PLAN_CARDS, PLAN_CHAT_QUOTA, PLAN_CONTRACT, PLAN_PACK_QUOTA } from "../lib/plan";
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

/**
 * "Pro has no pack limit", as each locale says it.
 *
 * A phrase with its negation in it, not the word for "limit" alone: every one
 * of these sentences already talked about a limit — the tutor's monthly cap —
 * and the old refusal in several languages said "doesn't count packs", which
 * is the claim this file exists to replace with a plain one.
 */
const LIMIT_GONE: Record<Locale, RegExp> = {
  en: /no pack limit/,
  es: /no tiene límite de packs/,
  fr: /n’a pas de limite de packs/,
  pt: /não tem limite de pacotes/,
  de: /kein Paketlimit/,
  hi: /पैक की कोई सीमा नहीं/,
  zh: /没有学习包数量限制/,
  ja: /パック数の上限[がはも]ありません/,
  ko: /팩 개수 제한이 없/,
  si: /පැකේජ සීමාවක් නැත/,
};

/** Where each locale starts talking about flashcards, if it does. */
const CARDS: Record<Locale, RegExp> = {
  en: /flashcard|\bcards?\b|\{cards\}/i,
  es: /tarjeta|\{cards\}/,
  fr: /carte|\{cards\}/,
  pt: /flashcard|cart(ão|ões)|\{cards\}/,
  de: /Karte|\{cards\}/,
  hi: /कार्ड|\{cards\}/,
  zh: /卡片|\{cards\}/,
  ja: /カード|\{cards\}/,
  ko: /카드|\{cards\}/,
  si: /කාඩ්|\{cards\}/,
};

const at = (text: string, probe: RegExp) => text.search(probe);

test("every locale has a phrase for the limit, and only the locales there are", () => {
  assert.deepEqual(Object.keys(LIMIT_GONE).sort(), [...LOCALES].sort());
  assert.deepEqual(Object.keys(CARDS).sort(), [...LOCALES].sort());
});

test("the refusal, the last-pack line and the nudge all say Pro has no pack limit", () => {
  for (const locale of LOCALES) {
    const d = DICTS[locale];
    for (const [key, text] of [
      ["upload.errQuotaFree", d.upload.errQuotaFree],
      ["nudge.lastFreePack", d.nudge.lastFreePack],
      ["nudge.body", d.nudge.body],
    ] as const) {
      assert.match(
        text, LIMIT_GONE[locale],
        `${locale} ${key} never says Pro has no pack limit — the one thing a student ` +
        `running out of packs is asking: ${text}`,
      );
    }
  }
});

test("where the reader has asked for another pack, the limit comes before the cards", () => {
  for (const locale of LOCALES) {
    const d = DICTS[locale];
    for (const [key, text] of [
      ["upload.errQuotaFree", d.upload.errQuotaFree],
      ["nudge.lastFreePack", d.nudge.lastFreePack],
    ] as const) {
      const limit = at(text, LIMIT_GONE[locale]);
      const cards = at(text, CARDS[locale]);
      assert.ok(
        cards < 0 || limit < cards,
        `${locale} ${key} sells cards before it answers "can I make another pack": ${text}`,
      );
    }
  }
});

test("the nudge, asked before the limit bites, still leads with cards", () => {
  for (const locale of LOCALES) {
    const body = DICTS[locale].nudge.body;
    const cards = body.indexOf("{cards}");
    assert.ok(cards >= 0, `${locale} nudge.body lost its card count: ${body}`);
    assert.ok(
      cards < at(body, LIMIT_GONE[locale]),
      `${locale} nudge.body leads with the pack limit — on pack two the cap that bites is cards: ${body}`,
    );
  }
});

test("the server's English refusal is the English dictionary's sentence", () => {
  // A non-UI caller, and every log line, reads `error`; a student reads the
  // translation of `code`. Two sentences for one refusal is how the pair
  // drifted before: the dictionary could be rewritten and the log keep saying
  // the old thing, with nothing in the suite comparing them.
  const code = withoutComments(src("lib/rate-limit.ts"));
  const tail = code.indexOf('code: "quota_packs_free"');
  assert.ok(tail > 0, "lib/rate-limit.ts no longer answers the pack quota with quota_packs_free");
  const sentence = /error:\s*`([^`]*)`\s*,\s*$/.exec(code.slice(0, tail));
  assert.ok(sentence, "no template-literal `error` directly before quota_packs_free");
  const server = sentence[1].replace("${quota}", "{quota}").replace(/'/g, "’");
  assert.equal(server, en.upload.errQuotaFree, "the server's English and the dictionary's disagree");
  assert.match(server, LIMIT_GONE.en);
});

test("the refusal links to the rest of Pro, in this tab", () => {
  // Under the price, not instead of it. The sentence names one limit; the
  // reader who wants the whole plan before paying needs somewhere to read it
  // that is not the checkout.
  const code = withoutComments(src("components/UpgradePrompt.tsx"));
  const free = code.slice(code.indexOf('if (kind === "plan")'));
  const planReturn = free.indexOf("return (");
  const freeBranch = free.slice(free.indexOf("return (", planReturn + 1));
  const link = /<Link\s+href="\/upgrade"[^>]*>\s*\{t\("common\.whatProIncludes"\)\}\s*<\/Link>/.exec(freeBranch);
  assert.ok(link, "the free branch of UpgradePrompt has no same-tab link to /upgrade");
  assert.doesNotMatch(link[0], /target=/, "the /upgrade link opens a second tab");
  assert.match(code, /^import Link from "next\/link";$/m);
  for (const locale of LOCALES) {
    assert.match(DICTS[locale].common.whatProIncludes, /Pro/, `${locale} common.whatProIncludes does not name Pro`);
  }
});

test("the Free banner names Pro before it lists anything, and lists only what Pro adds", () => {
  // What the sentence claims, held to the tables that grant it. If lib/plan.ts
  // stops giving Pro one of these over Free, the banner is promising it in ten
  // languages and this is where to find out.
  assert.ok(!isFinite(PLAN_PACK_QUOTA.pro) && isFinite(PLAN_PACK_QUOTA.free), "Pro no longer lifts the pack limit");
  assert.ok(PLAN_CARDS.pro > PLAN_CARDS.free, "Pro no longer builds more cards per pack than Free");
  assert.ok(!isFinite(PLAN_CHAT_QUOTA.pro) && isFinite(PLAN_CHAT_QUOTA.free), "Pro's tutor has a monthly cap again");
  const features = (plan: string) => PLAN_CONTRACT.find((c) => c.plan === plan)?.features ?? "";
  assert.match(features("pro"), /deep dives/, "Pro no longer includes deep dives");
  assert.doesNotMatch(features("free"), /deep dives/, "Free has deep dives now — the banner is selling what it already has");

  for (const locale of LOCALES) {
    const sub = DICTS[locale].home.planBannerSub;
    // The first clause, in whichever punctuation the locale uses. The title
    // above says "Free", so a list that has not yet said whose it is reads as
    // the reader's own.
    const opening = sub.split(/[,，、。।.]/)[0];
    assert.match(opening, /\bPro\b/, `${locale} planBannerSub lists features before it says they are Pro's: ${sub}`);
    assert.match(sub, LIMIT_GONE[locale], `${locale} planBannerSub does not say Pro has no pack limit: ${sub}`);
    assert.doesNotMatch(
      sub, /\d/,
      `${locale} planBannerSub types a number, and nothing is sent into it — a copy of lib/plan.ts: ${sub}`,
    );
  }
});
