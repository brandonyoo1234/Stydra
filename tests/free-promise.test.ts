/**
 * What the free account is promised, on the one screen the ads pay for.
 *
 * The save panel on /try is the whole conversion: six flashcards have just
 * streamed, and one paragraph plus one button argues for the signup. That
 * paragraph said, in all ten languages, that a *free* account came "with
 * spaced repetition, quizzes and an AI tutor on top of it."
 *
 * The tutor was Pro. `FEATURE_PLAN.tutor` was `"pro"` in lib/rate-limit.ts,
 * app/api/chat/route.ts refused a free account before it reached the limiter,
 * and the plan tables said so twice over. So the sentence that did the selling
 * was one the product could not honour, and the student found that out after
 * signing up.
 *
 * Since 2026-09-07 the tutor is metered rather than walled — PLAN_CHAT_QUOTA
 * gives a free account ten replies a month — so it is no longer a name this
 * copy may not use. Deep dives are, and are what this file guards now. The
 * rule did not change; the contract under it did, which is the whole reason
 * PRO_ONLY is read out of PLAN_CONTRACT instead of typed here.
 *
 * Nothing caught it. tests/pack-carried.test.ts pins that /try still *calls*
 * `t("growth.try.saveBody")`; no test read what the string said, and a claim
 * about a plan is not something a type can hold. Hence this file.
 *
 * The rule: the free-account copy on /try may not name a feature the free plan
 * does not have. `PRO_ONLY` below is derived from PLAN_CONTRACT — the same
 * table the Terms render — so moving the tutor to free in lib/plan.ts, or
 * adding a fourth paid feature, fails here until this file is updated with it.
 * The translations of those feature names cannot be derived, so they are
 * listed per locale; `every paid feature named here is one the contract calls
 * paid` keeps that list honest at the English end.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAN_CONTRACT } from "../lib/plan";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { src } from "./source-scan";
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
 * The features the contract gives a paid plan and not the free one.
 *
 * Read off PLAN_CONTRACT rather than typed, so this test learns about a new
 * paid feature the moment lib/plan.ts has one.
 */
const featuresOf = (plan: string) =>
  (PLAN_CONTRACT.find((row) => row.plan === plan)?.features ?? "")
    .split(",")
    .map((f) => f.trim().toLowerCase())
    .filter(Boolean);

const PRO_ONLY = featuresOf("pro").filter((f) => !featuresOf("free").includes(f));

/**
 * How each language writes those names. Not derivable — a dictionary is where
 * translations live, and the assertion below is what stops this table from
 * quietly falling behind the one above.
 *
 * Matched case-insensitively as substrings, so "AI tutor" also catches
 * "AI tutors" and Japanese needs no word boundaries to begin with.
 */
const PAID_WORDS: Record<Locale, readonly string[]> = {
  en: ["deep dive"],
  de: ["Deep Dive", "Vertiefung"],
  es: ["análisis a fondo", "profundiza"],
  fr: ["analyse approfondie", "approfondi"],
  pt: ["análise aprofundada", "aprofundad"],
  hi: ["डीप डाइव"],
  ja: ["深掘り"],
  ko: ["심층"],
  si: ["ගැඹුරු"],
  zh: ["深入解析", "深度"],
};

/**
 * The free-account copy on /try: the paragraph above the signup button, and
 * the one an already-signed-in visitor sees in its place. Both argue for a
 * save by a student whose plan, at that moment, is free.
 */
const freeCopy = (locale: Locale): [string, string][] => {
  // Asserted rather than optional-chained: a key that has gone missing from a
  // locale is not a pass, and `Dictionary` marks these groups optional because
  // it is the shape nine translations are checked against, not a promise that
  // any given one is complete. tests/i18n.test.ts is what normally catches a
  // gap; this turns it into a failure here too rather than a silent skip.
  const t = DICTS[locale].growth?.try;
  assert.ok(t, `${locale}: growth.try is missing entirely`);
  const rows: [string, string][] = [];
  for (const key of ["saveBody", "signedInBody"] as const) {
    const text: string | undefined = t[key];
    assert.equal(typeof text, "string", `${locale}: growth.try.${key} is missing`);
    rows.push([`growth.try.${key}`, text as string]);
  }
  return rows;
};

/**
 * The same question asked of the invite screen.
 *
 * `/invite/<token>` is the first Stydra screen a friend of a user ever sees,
 * and it made the identical promise /try had already lost: "{count} flashcards
 * · study guide · AI quiz included" over the card preview, and "Joining gives
 * you the whole pack — study guide, AI quiz…" under it. Both unconditional.
 *
 * The route cannot qualify them even if it wanted to: `PACK_COLUMNS.render` in
 * app/api/invite/[token]/route.ts selects `title, flashcards, user_id` and
 * never reads `study_guide`. And cards-only packs are the normal kind on this
 * path — a pack made at /try, or someone else's shared pack saved to the
 * library, is written with `study_guide: []`, which is why app/pack/[id] draws
 * a whole panel for that shape. So the classmate signed up for a study guide
 * and landed on a pack that has none.
 *
 * The quiz half stays: the quiz link on the pack screen is unconditional, and
 * `PLAN_UNMETERED.free` lists quizzes. Only the guide was the lie.
 */
const invitePromises = (locale: Locale): [string, string][] => {
  const t = DICTS[locale].invite;
  assert.ok(t, `${locale}: invite is missing entirely`);
  const rows: [string, string][] = [];
  const meta = t.meta;
  assert.ok(meta, `${locale}: invite.meta is missing`);
  // `one` is absent in the languages without a plural form, and that is a
  // shape rather than a gap — `other` is the one every locale has.
  for (const form of ["one", "other"] as const) {
    const text: string | undefined = meta[form];
    if (form === "other") assert.equal(typeof text, "string", `${locale}: invite.meta.other is missing`);
    if (typeof text === "string") rows.push([`invite.meta.${form}`, text]);
  }
  const rest: string | undefined = t.previewRest;
  assert.equal(typeof rest, "string", `${locale}: invite.previewRest is missing`);
  rows.push(["invite.previewRest", rest as string]);
  return rows;
};

test("the contract still has paid features for this test to look for", () => {
  // A substring, because the contract's own wording is a sentence rather than
  // a name — "deep dives" today, and the row would still be a paid feature if
  // it read "deep dives on any pack". What this canary is for is the day the
  // last Pro-only feature moves to free and every loop below it starts passing
  // over an empty list, which is exactly how the tutor left: the tutor row was
  // this assertion until 2026-09-07, and it failed here, once, loudly.
  assert.ok(
    PRO_ONLY.some((f) => f.includes("deep dive")),
    `PLAN_CONTRACT no longer lists deep dives as Pro-only (found: ${PRO_ONLY.join(", ")}). ` +
      "If they became free, delete them from PAID_WORDS. If renamed, rename them there too.",
  );
});

test("every paid feature named in PAID_WORDS is one the contract calls paid", () => {
  // The English row is the one that can be checked against the contract, and
  // checking it is what stops the other nine from being a list of arbitrary
  // words that happens to pass.
  for (const word of PAID_WORDS.en) {
    assert.ok(
      PRO_ONLY.some((f) => f.includes(word.toLowerCase()) || word.toLowerCase().includes(f)),
      `PAID_WORDS.en names "${word}", which PLAN_CONTRACT does not list as Pro-only: ${PRO_ONLY.join(", ")}`,
    );
  }
});

test("PAID_WORDS covers every locale", () => {
  for (const locale of LOCALES) {
    assert.ok(PAID_WORDS[locale]?.length, `PAID_WORDS is missing ${locale}`);
  }
});

for (const locale of LOCALES) {
  test(`/try's free-account copy promises nothing paid — ${locale}`, () => {
    for (const [key, text] of freeCopy(locale)) {
      const haystack = text.toLowerCase();
      for (const word of PAID_WORDS[locale]) {
        assert.ok(
          !haystack.includes(word.toLowerCase()),
          `${locale}: ${key} promises "${word}" to an account that will be on the free plan. ` +
            "The free plan does not include it (lib/plan.ts PLAN_UNMETERED.free; " +
            "app/api/chat/route.ts refuses it), so the sentence selling the signup is one " +
            "the product cannot honour. Name something free instead.",
        );
      }
    }
  });
}

/**
 * The other half of the same sentence: a feature the saved *pack* does not
 * have, as opposed to one the free *plan* does not have.
 *
 * `saveBody` and `signedInBody` also promised "a study guide on top of it",
 * and both save paths write `study_guide: []` — app/claim/page.tsx for the
 * signed-out visitor, app/try/page.tsx for the signed-in one. Nothing ever
 * backfills it: app/pack/[id]/page.tsx says so in its own comment, because
 * /upload saves a *new* pack rather than filling in the one being read. So
 * the pack the promise was made about never got the guide, and the student
 * found that out on the pack screen one press later.
 *
 * Spaced repetition and quizzes survive the edit because both are true of a
 * six-card pack with empty `study_guide` and `key_concepts`: the schedule is
 * keyed on `(pack_id, card_index)` (lib/review-queue.ts) and the quiz screen
 * selects `id, title, flashcards` and nothing else (app/quiz/[id]/page.tsx).
 * `PLAN_UNMETERED.free` lists quizzes, so neither clause is Pro's either.
 *
 * The claim to watch is therefore narrower than PAID_WORDS's: a study guide
 * is free, and it is also not in the box. Restoring the words means either
 * generating one at claim time or leaving the sentence alone.
 */
const GUIDE_WORDS: Record<Locale, readonly string[]> = {
  en: ["study guide"],
  de: ["Lernleitfaden"],
  es: ["guía de estudio"],
  fr: ["guide d'étude", "guide de révision"],
  // Two names for one feature: /try's copy says स्टडी गाइड, the invite copy
  // said अध्ययन गाइड. A list with only the first reads the second as no
  // promise at all, which is how the invite screen kept its for eleven
  // months after /try lost it.
  hi: ["स्टडी गाइड", "अध्ययन गाइड"],
  ja: ["学習ガイド"],
  ko: ["학습 가이드"],
  pt: ["guia de estudo"],
  si: ["අධ්‍යයන මාර්ගෝපදේශ"],
  zh: ["学习指南"],
};

test("GUIDE_WORDS names the words these dictionaries actually use", () => {
  // Without this the rule below is a green light over a rename: a locale that
  // starts calling it something else stops matching, and a guard that matches
  // nothing passes. So every locale has to prove its word is still in use
  // somewhere in its own file — freeF3 and signedInNotice both name the guide.
  let checked = 0;
  for (const locale of LOCALES) {
    const words = GUIDE_WORDS[locale];
    assert.ok(words?.length, `GUIDE_WORDS is missing ${locale}`);
    const source = src(`lib/i18n/dictionaries/${locale}.ts`).toLowerCase();
    assert.ok(
      words.some((w) => source.includes(w.toLowerCase())),
      `${locale}: none of GUIDE_WORDS.${locale} (${words.join(", ")}) appears in that ` +
        "dictionary at all, so the check below cannot see a study-guide promise in it. " +
        "The locale renamed the feature — rename it here too.",
    );
    checked += 1;
  }
  assert.equal(checked, LOCALES.length, "not every locale was checked");
});

for (const locale of LOCALES) {
  test(`no screen promises a guide the saved pack won't have — ${locale}`, () => {
    // Both asks, because both are made to someone who has not signed up yet
    // and both are answered by the same cards-only pack.
    for (const [key, text] of [...freeCopy(locale), ...invitePromises(locale)]) {
      const haystack = text.toLowerCase();
      for (const word of GUIDE_WORDS[locale]) {
        assert.ok(
          !haystack.includes(word.toLowerCase()),
          `${locale}: ${key} promises "${word}" on a pack that is saved with study_guide: [] ` +
            "(app/claim/page.tsx and app/try/page.tsx both write it empty, and nothing " +
            "backfills it; app/api/invite/[token]/route.ts does not even read the column). " +
            "Generate one at claim time, or don't name it in the ask.",
        );
      }
    }
  });
}
