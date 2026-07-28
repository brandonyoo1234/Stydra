/**
 * The pricing table, held to what the code actually does.
 *
 * tests/plan-cards.test.ts exists because "25 flashcards per pack" was sold in
 * nine languages and delivered in none. It was not the only one. An audit of
 * the other eighteen bullets found two more of the same shape:
 *
 *   - "Friends & leaderboard" was the seventh thing Pro unlocked. Nothing in
 *     lib/ or app/api gates friends or the leaderboard, and nothing ever did —
 *     every free account already had both, so the bullet was simultaneously a
 *     false promise to the people who paid and a feature we forgot to advertise
 *     to the people who hadn't.
 *   - "Priority AI generation" was Max's fifth. There is one hardcoded model per
 *     route and no queue; there is no mechanism by which a Max request could go
 *     first, and building one is not free.
 *
 * The pattern is worth naming: every one of these was a sentence somebody wrote
 * on the marketing page describing a feature they intended to build, translated
 * eight times, shipped, and never connected to anything. Nothing failed. The
 * page is the least likely file in the repo to be re-read, and the only file a
 * buyer reads closely.
 *
 * So the numbers are checked against the tables they describe, and the two
 * claims above are checked against the mechanism that would have to exist for
 * them to be true. Reinstating either bullet without building the thing fails
 * here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { PLAN_PACK_QUOTA, PLAN_SOLVE_QUOTA, PLAN_PODCAST_QUOTA } from "../lib/rate-limit";
import { apiRoutes, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";

const DICT_DIR = "lib/i18n/dictionaries";

const dictionaries = () =>
  readdirSync(`${import.meta.dirname}/../${DICT_DIR}`)
    .filter((f) => f.endsWith(".ts") && f !== "index.ts")
    .map((f) => [f.replace(/\.ts$/, ""), src(`${DICT_DIR}/${f}`)] as const);

/** `40` as a number in prose, not the `40` inside `140` or `400`. */
const says = (text: string, n: number) => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(text);

function entry(source: string, key: string): string {
  const m = new RegExp(`\\b${key}:\\s*\\n?\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(source);
  assert.ok(m, `${key} is missing`);
  return m[1];
}

/**
 * One key out of one namespace: `subtitle` exists under both `hero` and
 * `finalCta`, and `step2Desc` under both `how` and `scrollStory`, so a bare
 * search for either reads whichever comes first in the file.
 */
function scoped(source: string, ns: string, key: string): string {
  const i = source.indexOf(`${ns}: {`);
  assert.ok(i > 0, `the ${ns} block is gone`);
  return entry(source.slice(i), key);
}

/** Every bullet the pricing table renders, in English, as one blob. */
function englishBullets(): string {
  const p = en.landing.pricing as Record<string, unknown>;
  const bullets = Object.entries(p)
    .filter(([k]) => /^(free|pro|max)F\d+$/.test(k))
    .map(([, v]) => String(v));
  assert.ok(bullets.length >= 17, `only ${bullets.length} pricing bullets found`);
  return bullets.join("\n").toLowerCase();
}

test("every bullet the table renders is a key that exists", () => {
  // The render arrays name their keys one by one, so deleting a claim from the
  // dictionaries and forgetting the array is a crash on the highest-traffic
  // page in the app — in production only, since `t()` is resolved at runtime.
  const page = src("app/landing-page.tsx");
  const keys = [...page.matchAll(/t\("landing\.pricing\.((?:free|pro|max)F\d+)"\)/g)].map(
    (m) => m[1],
  );
  assert.ok(keys.length >= 17, `only ${keys.length} bullets rendered`);
  const p = en.landing.pricing as Record<string, unknown>;
  assert.deepEqual(
    keys.filter((k) => typeof p[k] !== "string"),
    [],
    "the pricing table renders keys that no longer exist",
  );
});

test("no bullet is written and then never rendered", () => {
  // The converse, and the cheaper mistake: a claim left in all nine
  // dictionaries after the column stopped showing it reads as live copy to the
  // next person who greps for it.
  const page = src("app/landing-page.tsx");
  const p = en.landing.pricing as Record<string, unknown>;
  const orphans = Object.keys(p)
    .filter((k) => /^(free|pro|max)F\d+$/.test(k))
    .filter((k) => !page.includes(`"landing.pricing.${k}"`));
  assert.deepEqual(orphans, [], "translated in nine languages, shown in none");
});

test("every language quotes the free plan's real pack quota", () => {
  const dicts = dictionaries();
  assert.ok(dicts.length >= 9, `only ${dicts.length} dictionaries found`);
  for (const [locale, source] of dicts) {
    const claim = entry(source, "freeF1");
    assert.ok(
      says(claim, PLAN_PACK_QUOTA.free),
      `${locale} freeF1 promises something the limiter won't allow: ${claim}`,
    );
  }
});

test("every language quotes the real solve quotas", () => {
  // Free's was missing from the table entirely until the audit that wrote this
  // file: five photo solves a month, given to every account since the feature
  // shipped and advertised to nobody. An undersell is cheaper than a lie and
  // still costs — the photo solver is one of the six things the comparison
  // table names as a genuine difference, and the column a visitor reads before
  // deciding whether to sign up did not mention they could try it.
  for (const [locale, source] of dictionaries()) {
    for (const [key, quota] of [
      ["freeF6", PLAN_SOLVE_QUOTA.free],
      ["proF4", PLAN_SOLVE_QUOTA.pro],
    ] as const) {
      const claim = entry(source, key);
      assert.ok(
        says(claim, quota),
        `${locale} ${key} promises something the limiter won't allow: ${claim}`,
      );
    }
  }
});

test("the plans the table calls unlimited are unlimited", () => {
  // Three bullets say the word, and each of them is a row in a table above.
  assert.equal(isFinite(PLAN_PACK_QUOTA.pro), false, "proF1 sells unlimited packs");
  assert.equal(isFinite(PLAN_PACK_QUOTA.max), false, "maxF2 sells unlimited packs");
  assert.equal(isFinite(PLAN_SOLVE_QUOTA.max), false, "maxF5 sells unlimited solves");
  // And the one exclusive that is a real gate rather than a bigger number.
  assert.equal(PLAN_PODCAST_QUOTA.free, 0, "maxF3 calls audio recaps exclusive");
  assert.equal(PLAN_PODCAST_QUOTA.pro, 0, "maxF3 calls audio recaps exclusive");
  assert.ok(PLAN_PODCAST_QUOTA.max > 0, "and Max is the plan that has them");
});

test("the sentences describing one paste name no card count", () => {
  // "…key concepts and 20 flashcards — generated in about eight seconds" sat in
  // How It Works, one scroll above a pricing table offering 10 and 25. A number
  // in copy every plan reads is a number that is wrong for every plan, and this
  // one had been wrong for all of them since before the table existed.
  //
  // Eight is the generation time, spelled out in seven locales and written as a
  // digit in ja and zh, so it is the one integer these two sentences may carry.
  for (const [locale, source] of dictionaries()) {
    for (const [ns, key] of [
      ["hero", "subtitle"],
      ["how", "step2Desc"],
    ] as const) {
      const claim = scoped(source, ns, key);
      const numbers = [...claim.matchAll(/(?<!\d)(\d+)(?!\d)/g)].map((m) => m[1]);
      assert.deepEqual(
        numbers.filter((n) => n !== "8"),
        [],
        `${locale} ${ns}.${key} states a number that has to hold for every plan: ${claim}`,
      );
    }
  }
});

test("no landing copy outside the pricing table counts flashcards", () => {
  // English only, and deliberately: en is the source of truth the other eight
  // are translated from, and a digit-next-to-a-noun rule cannot be written once
  // for nine languages. It catches the mistake where it is made.
  //
  // The two exceptions are labels printed inside the fake app window the page
  // draws — the same "Review 16 cards" button the real dashboard shows. They
  // are a picture of the product, not a promise about it, and 16 is a number
  // out of one imaginary student's queue rather than anything a plan grants.
  const MOCK_UI = new Set(["toolkit.reviewCards", "scrollStory.reviewCards"]);
  const p = en.landing as unknown as Record<string, Record<string, unknown>>;
  const offending: string[] = [];
  for (const [ns, block] of Object.entries(p)) {
    if (ns === "pricing" || typeof block !== "object" || block === null) continue;
    for (const [key, value] of Object.entries(block)) {
      if (typeof value !== "string" || MOCK_UI.has(`${ns}.${key}`)) continue;
      if (/\d+[\s-]*(flash)?cards?\b|\bcards?\W+\d+/i.test(value)) offending.push(`${ns}.${key}`);
    }
  }
  assert.deepEqual(offending, [], "a card count belongs in the column that sells it");
});

test("the paste-to-pack promise contains nothing only Max can do", () => {
  // The hero says what happens when you paste. Audio recaps are Max-only —
  // PLAN_PODCAST_QUOTA is 0 on free and 0 on Pro — so listing one among the
  // things that "build in seconds" is a promise broken within a minute of
  // signup, for everyone who reads it. The toolkit section is left alone: it
  // markets the feature rather than putting it in the base flow.
  assert.equal(PLAN_PODCAST_QUOTA.free, 0, "if recaps become free this test is the one to delete");
  const flow = [
    en.landing.hero.subtitle,
    en.landing.how.step2Desc,
    en.landing.scrollStory.step2Desc,
    en.landing.finalCta.subtitle,
  ];
  for (const sentence of flow) {
    assert.equal(
      /audio|recap|podcast|voice/i.test(sentence),
      false,
      `sells a Max-only feature as part of what one paste produces: ${sentence}`,
    );
  }
});

test("friends and the leaderboard are not sold as an upgrade", () => {
  // They are free for everyone, and should be: the free tier is the ad channel,
  // and a leaderboard nobody can join is a leaderboard nobody sees. If this
  // ever becomes a paid unlock, the gate goes in first and this test names the
  // file it goes in.
  const gates = withoutComments(src("lib/rate-limit.ts")) + withoutComments(src("lib/plan.ts"));
  const gated = /friend|leaderboard/i.test(gates);
  const paid = [4, 5, 6, 7, 8]
    .flatMap((i) => [`proF${i}`, `maxF${i}`])
    .map((k) => String((en.landing.pricing as Record<string, unknown>)[k] ?? ""))
    .join("\n");
  const sold = /friend|leaderboard/i.test(paid);
  assert.equal(
    sold && !gated,
    false,
    "a paid column claims friends or the leaderboard, and nothing in the app gates either",
  );
});

test("nothing claims a speed the plans cannot deliver", () => {
  // Every AI route spells its model as a bare string literal — eleven of them,
  // one line each. A model chosen by plan cannot be a literal, so this is a
  // cheap, exact reading of "the route knows who is asking". Priority, faster
  // generation and a shorter queue all need at least that much.
  //
  // "Priority support" is left alone deliberately: it is a promise about a human
  // answering email, and no test here can check it.
  const perPlanModel = apiRoutes().some(([, raw]) =>
    [...withoutComments(raw).matchAll(/model:\s*(\S)/g)].some((m) => m[1] !== '"'),
  );
  const speed = /(priorit|fastest|faster|queue|instant)\w*[^\n]*\b(ai|generat|process|render|pack)/;
  const claims = englishBullets()
    .split("\n")
    .filter((b) => speed.test(b) || /\b(ai|generat)\w*[^\n]*(priorit|fastest|faster|queue)/.test(b));
  assert.deepEqual(
    perPlanModel ? [] : claims,
    [],
    "these sell speed, and every route still hardcodes one model for everyone",
  );
});
