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
  const m = new RegExp(`\\b${key}:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(source);
  assert.ok(m, `${key} is missing`);
  return m[1];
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

test("every language quotes the Pro plan's real solve quota", () => {
  for (const [locale, source] of dictionaries()) {
    const claim = entry(source, "proF4");
    assert.ok(
      says(claim, PLAN_SOLVE_QUOTA.pro),
      `${locale} proF4 promises something the limiter won't allow: ${claim}`,
    );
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
