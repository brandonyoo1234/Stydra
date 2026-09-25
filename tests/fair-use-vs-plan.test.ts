/**
 * The two tables that decide how much a plan gets, checked against each other.
 *
 * There are two, and until now nothing anywhere compared them. `PLAN_*_QUOTA`
 * in lib/plan.ts is what a plan is *sold* — it is the number the pricing page
 * prints and the number the refusal sentence quotes. `LIMITS[route].perMonth`
 * in lib/rate-limit.ts is the hidden fair-use ceiling, and its comment used to
 * say it applied to every plan, "including Max".
 *
 * Both are enforced, in that order, so what a subscriber actually gets is the
 * lower of the two — and the lower one was sometimes the hidden one. Photo
 * solves: Pro was sold 40 and Max was sold `Infinity`, the fair-use cap was 40
 * for everybody, and so the 41st solve was refused on both plans. $24.99 bought
 * zero extra solves over $7.99, and the sentence Pro was shown on the way out
 * read "Upgrade to Max for unlimited."
 *
 * A number in one file quietly repealing a number in another file is not the
 * sort of thing a type check or a route test can see: both tables were
 * internally consistent, both were enforced correctly, and every test passed.
 * The only way to catch it is to state the relation between them, which is what
 * this file is.
 *
 * It deliberately does not pin the numbers. They are a pricing judgement and
 * they are meant to be edited. What it pins is the shape that made the bug
 * impossible to notice — so whatever numbers land here next, they can't
 * reproduce it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LIMITS, fairUseCap, type RouteName } from "../lib/rate-limit";
import {
  PLANS,
  FAIR_USE_HEADROOM,
  quotaFor,
  PLAN_PACK_QUOTA,
  PLAN_PODCAST_QUOTA,
  PLAN_SOLVE_QUOTA,
  PRICE_USD,
  type Plan,
} from "../lib/plan";
import { firstPaymentUsd } from "../lib/checkout";
import { MAX_NOTES_CHARS } from "../lib/notes-limits";
import { outputTokens } from "../lib/i18n/content-language";
import { LOCALES, type Locale } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";

/** The routes that also carry a per-plan quota, and which table it is. */
const QUOTAS: Partial<Record<RouteName, Record<string, number>>> = {
  generate: PLAN_PACK_QUOTA,
  podcast: PLAN_PODCAST_QUOTA,
  solve: PLAN_SOLVE_QUOTA,
};

const routes = Object.keys(LIMITS) as RouteName[];

const read = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

/** What the plan is advertised, or Infinity where no table names the route. */
function sold(route: RouteName, plan: Plan): number {
  const table = QUOTAS[route];
  return table ? quotaFor(table, plan) : Infinity;
}

/**
 * What the plan actually gets: both checks run, so the lower one is the answer.
 * This is the number the student experiences, and the one nothing computed.
 */
function allowed(route: RouteName, plan: Plan): number {
  return Math.min(sold(route, plan), fairUseCap(route, plan));
}

test("a stronger plan is never allowed less than a weaker one", () => {
  for (const route of routes) {
    for (let i = 1; i < PLANS.length; i++) {
      const [below, above] = [PLANS[i - 1], PLANS[i]];
      assert.ok(
        allowed(route, above) >= allowed(route, below),
        `${route}: ${above} gets ${allowed(route, above)} and ${below} gets ${allowed(route, below)} — paying more for less`,
      );
    }
  }
});

test("a plan sold more than the one below it actually gets more", () => {
  for (const route of routes) {
    for (let i = 1; i < PLANS.length; i++) {
      const [below, above] = [PLANS[i - 1], PLANS[i]];
      if (sold(route, above) <= sold(route, below)) continue; // not sold as an upgrade
      assert.ok(
        allowed(route, above) > allowed(route, below),
        `${route}: ${above} is sold ${sold(route, above)} against ${below}'s ${sold(route, below)}, ` +
          `but both are allowed ${allowed(route, below)} — the fair-use cap has repealed the upgrade`,
      );
    }
  }
});

test("the fair-use cap never pre-empts the quota's own sentence", () => {
  // A finite plan quota comes with a refusal written for it — "you've used all
  // 5 free problem solves, upgrade to Pro". The fair-use refusal is a different
  // sentence: "reach out if you genuinely need more". If the hidden cap sits at
  // or below the quota it answers first, and the student is told to email us
  // instead of being told what to buy.
  for (const route of routes) {
    for (const plan of PLANS) {
      const quota = sold(route, plan);
      if (!isFinite(quota)) continue;
      assert.ok(
        fairUseCap(route, plan) > quota,
        `${route}/${plan}: fair-use cap ${fairUseCap(route, plan)} is not above the ${quota} the plan is sold`,
      );
    }
  }
});

test("photo solves: the case this file was written for", () => {
  // Named rather than left to the sweep above, because this is the one that
  // shipped. Max's ceiling used to equal Pro's exactly — both 40, both from
  // LIMITS.solve.perMonth — while Max was sold "unlimited photo problem solves".
  assert.equal(sold("solve", "max"), Infinity, "Max is still sold unlimited solves");
  assert.ok(
    allowed("solve", "max") > allowed("solve", "pro"),
    `Max gets ${allowed("solve", "max")} solves and Pro gets ${allowed("solve", "pro")}`,
  );
  assert.equal(allowed("solve", "pro"), 40, "Pro is refused by its own quota, with its own sentence");
});

test("study packs: unlimited is more than free, and more again on Max", () => {
  assert.equal(allowed("generate", "free"), 3, "the free plan quota still binds first");
  assert.ok(allowed("generate", "pro") > allowed("generate", "free"));
  assert.ok(allowed("generate", "max") > allowed("generate", "pro"));
});

test("an unreadable or unrecognised plan gets the most generous ceiling", () => {
  // Same call cardTarget and enforcePlanFeature already make: a tier added to
  // Lemon Squeezy before it is added here, or a profiles read that failed,
  // should cost us margin rather than cost a subscriber what they paid for.
  for (const route of routes) {
    const top = fairUseCap(route, "max");
    assert.equal(fairUseCap(route, null), top, `${route}: a failed plan read is capped below Max`);
    assert.equal(fairUseCap(route, undefined), top, `${route}: an absent plan is capped below Max`);
    assert.equal(fairUseCap(route, "ultra"), top, `${route}: a tier this file hasn't heard of is capped below Max`);
  }
});

test("every route has a usable ceiling on every plan", () => {
  for (const route of routes) {
    for (const plan of PLANS) {
      const cap = fairUseCap(route, plan);
      assert.ok(
        Number.isInteger(cap) && cap > 0,
        `${route}/${plan}: ceiling is ${cap}, which is not a whole number of requests`,
      );
      assert.ok(cap >= LIMITS[route].perMinute, `${route}/${plan}: a single minute can exhaust the month`);
    }
  }
});

test("the free tier is the base the rest scale from", () => {
  // Not decoration: `meterRequest` checks `perMonth` before it knows the plan,
  // and only goes and reads the plan if that ceiling has been reached. If free
  // were ever *above* another tier's cap, that shortcut would let the stronger
  // plan past its own limit.
  assert.equal(FAIR_USE_HEADROOM.free, 1);
  for (const route of routes) {
    assert.equal(fairUseCap(route, "free"), LIMITS[route].perMonth, `${route}`);
    for (const plan of PLANS) {
      assert.ok(
        fairUseCap(route, plan) >= LIMITS[route].perMonth,
        `${route}/${plan}: capped below the free tier, and the meter would never notice`,
      );
    }
  }
});

test("only routes with a stated reason set their paid ceilings by hand", () => {
  // An override is a claim that the default scaling is wrong for the route, and
  // an override added without a reason is a number nobody will revisit. Two
  // routes have one:
  //
  // - youtube is bounded by Supadata's shared transcript quota, which is
  //   somebody else's plan rather than our margin.
  // - generate is sold as "no pack limit" on Pro and Max, and the scaled 30 a
  //   month was a ceiling a real student could reach while being told so. Its
  //   override raises the ceiling to keep that sentence true, and the pack
  //   tests further down hold it between two a day and, in English, the first
  //   month's price.
  //
  // `extract` used to have one too. Its override held subscribers at 90/240
  // when the free base was cut to 10; the economics audit cut those to 30/80,
  // which is FAIR_USE_HEADROOM applied to the base — so the override stopped
  // claiming anything and was deleted rather than left restating the default.
  // If it comes back, it needs a reason of its own again.
  const overridden = routes.filter((r) => LIMITS[r].paidPerMonth);
  assert.deepEqual(overridden, ["generate", "youtube"]);
  // Supadata's allowance is shared, so Max doesn't get the full 8× Pro's base.
  assert.ok(
    fairUseCap("youtube", "max") / fairUseCap("youtube", "pro") <
      FAIR_USE_HEADROOM.max / FAIR_USE_HEADROOM.pro,
  );
});

test("the free YouTube and vision-extract allowances stay small", () => {
  // Neither is tied to the 3-pack quota, so a free account could spend 60
  // transcripts and 30 vision calls a month on nothing.
  assert.ok(fairUseCap("youtube", "free") <= 10);
  assert.ok(fairUseCap("extract", "free") <= 10);
});

test("a plan sold with no pack limit can build two packs a day, every day", () => {
  // The floor under the ceiling below. "No pack limit" is a promise with a
  // fair-use clause behind it, and the terms say that clause is against
  // automated or abusive use and set "well above normal study activity" — so a
  // student who builds a pack after each lecture on a busy day, or retries one
  // that came out wrong, must never meet it. The scaled ceiling was 30, one a
  // day, which a real student can reach. Voided attempts count toward it, so
  // this is two tries a day, not two kept packs.
  const promised = [en.nudge.lastFreePack, en.landing.pricing.proF3];
  assert.equal(sold("generate", "pro"), Infinity, "Pro is no longer sold unlimited packs; revisit this floor");
  for (const plan of PLANS) {
    if (isFinite(sold("generate", plan))) continue;
    const ceiling = allowed("generate", plan);
    assert.ok(
      ceiling >= 60,
      `generate/${plan}: pack ${ceiling + 1} of the month is refused, which is under two a day, ` +
        `while the app says "${promised.join('" and "')}"`,
    );
  }
});

/**
 * English notes, measured: .claude/million/w5/ECONOMICS.md §0.3 counted 3.67
 * characters a token with the provider's own counter. `MAX_NOTES_CHARS`'s own
 * "~20k tokens" is 4 a token, which is about 9% light.
 */
const NOTES_CHARS_PER_TOKEN = 3.67;

/**
 * Everything in the request but the notes: the system prompt, the language
 * instruction and the user turn's wrapper. Measured at 787 tokens in English
 * and 886 with the Sinhala instruction (ECONOMICS §0.4); 2,000 is the
 * allowance, so this side errs high.
 */
const PROMPT_TOKENS = 2000;

/**
 * The most one pack can cost on Sonnet 4.6 ($3 / $15 per million tokens), for a
 * pack written in `language`: a full paste of English notes in, and the
 * route's own output ceiling for that language out. Voided attempts count
 * toward the ceiling, so ceiling × this is the most a subscriber can make us
 * spend on packs in a month — for English notes. Notes in a dense script cost
 * more on the way in, which the comment in lib/rate-limit.ts says and this does
 * not model.
 */
function worstPackUsd(language: Locale): number {
  const input = MAX_NOTES_CHARS / NOTES_CHARS_PER_TOKEN + PROMPT_TOKENS;
  return (input * 3 + outputTokens(8000, language) * 15) / 1_000_000;
}

test("the cost model below asks for what the route asks for", () => {
  // Everything that follows prices the output side as outputTokens(8000,
  // language). If the route's ceiling changes — a cap for dense scripts, a new
  // English budget — every figure below and in the comment is wrong at once.
  assert.match(
    read("app/api/generate/route.ts"),
    /max_tokens: outputTokens\(8000, language\),/,
    "/api/generate's output ceiling is no longer outputTokens(8000, language); re-price the pack ceiling",
  );
});

test("a subscriber at their pack ceiling costs less than their first month pays, in English", () => {
  // English only, and the title says so because the claim is only true there:
  // the next test is every other language. This one is what decides how high
  // the ceiling may go.
  for (const plan of PLANS) {
    if (plan === "free") continue;
    const spend = fairUseCap("generate", plan) * worstPackUsd("en");
    assert.ok(
      spend < firstPaymentUsd(PRICE_USD[plan]),
      `generate/${plan}: ${fairUseCap("generate", plan)} English packs can cost $${spend.toFixed(2)}, ` +
        `and the first month pays $${firstPaymentUsd(PRICE_USD[plan]).toFixed(2)}`,
    );
  }
});

test("the generate comment says what the ceiling costs in every language a pack is written in", () => {
  // The test above is English only, and it has to be: the route gives a
  // Sinhala pack 3.9 times English's output before it is cut off, and at a
  // ceiling that keeps "no pack limit" true (60 or more) no price we charge
  // covers that. That is a pricing decision, not a test failure — but it has to
  // be written down where the ceiling is set, in numbers that move when the
  // ceiling does. So the table in lib/rate-limit.ts is recomputed here, row by
  // row, from fairUseCap and outputTokens.
  const src = read("lib/rate-limit.ts");
  const comment = src.slice(src.indexOf("// Study packs"), src.indexOf("generate: {"));
  const [pro, max] = [fairUseCap("generate", "pro"), fairUseCap("generate", "max")];
  assert.match(
    comment,
    new RegExp(`^\\s*//\\s+pack written in\\s+worst pack\\s+Pro at ${pro}\\s+Max at ${max}\\s*$`, "m"),
    `the table's header should name the ceilings, Pro at ${pro} and Max at ${max}`,
  );

  const byBudget = new Map<number, Locale[]>();
  for (const language of LOCALES) {
    const budget = outputTokens(8000, language);
    byBudget.set(budget, [...(byBudget.get(budget) ?? []), language]);
  }
  const usd = (n: number, places = 2) => `$${n.toFixed(places)}`;
  for (const [, languages] of [...byBudget].sort(([a], [b]) => a - b)) {
    const pack = worstPackUsd(languages[0]);
    const cells = [[...languages].sort().join(" "), usd(pack, 3), usd(pro * pack), usd(max * pack)];
    const row = new RegExp(`^\\s*//\\s+${cells.map((c) => c.replace(/[$.]/g, "\\$&")).join("\\s+")}\\s*$`, "m");
    assert.match(
      comment,
      row,
      `lib/rate-limit.ts's generate comment has no row "${cells.join("  ")}". The table is out of date; ` +
        `recompute it, then re-read the sentences under it and OWNER-DO-THIS item 8d`,
    );
  }
});

test("the owner's page prices a pack at today's ceiling", () => {
  // .claude/million/OWNER-DO-THIS.md is where the price gets decided, so a
  // stale figure there is a wrong decision waiting. Item 8d is what a Sinhala
  // subscriber at the ceiling costs; when the ceiling moves, so does it.
  const owner = read(".claude/million/OWNER-DO-THIS.md");
  const item = owner.slice(owner.indexOf("**8d."), owner.indexOf("**8e."));
  const pro = fairUseCap("generate", "pro");
  const figure = `$${(pro * worstPackUsd("si")).toFixed(2)}`;
  assert.match(item, new RegExp(`\\b${pro}-pack ceiling`), `item 8d should name Pro's ${pro}-pack ceiling`);
  assert.ok(item.includes(figure), `item 8d should say a Sinhala Pro subscriber at it costs ${figure}`);

  // And the lever it names for Max must still reach Max's packs. FAIR_USE_HEADROOM
  // scales every route but the ones that set their own ceiling, so once packs
  // set theirs, a paragraph that names only the headroom is naming a lever
  // that no longer touches the biggest Anthropic line.
  const pricing = owner.slice(owner.indexOf("**Max at $39.99 is not aesthetic.**"), owner.indexOf("**LAUNCH30"));
  assert.ok(pricing.length > 0, "the owner's pricing paragraph has moved; point this test at it");
  if (LIMITS.generate.paidPerMonth?.max !== undefined) {
    assert.match(
      pricing,
      /LIMITS\.generate\.paidPerMonth/,
      "Max's pack ceiling is set by hand, so FAIR_USE_HEADROOM no longer bounds it; the owner's lever has to say so",
    );
  }
});

// ── the wiring, which no unit test reaches ─────────────────────────────────
/**
 * `fairUseCap` being right is half of it. The other half is `enforceRateLimit`
 * actually handing `meterRequest` someone to ask — and that call needs a
 * Request, a JWT and a database, so it is the one part of this that has no unit
 * test underneath it. Left unchecked, the whole fix reverts to the bug by
 * deleting one argument, with every test above still green.
 */

test("the limiter asks who is paying", () => {
  const src = read("lib/rate-limit.ts");
  const call = src.slice(src.indexOf("export async function enforceRateLimit"));
  const meter = call.slice(call.indexOf("meterRequest("), call.indexOf("} catch"));
  assert.match(meter, /planOf\(token, userId\)/, "the plan is never fetched, so every plan gets free's cap");
  assert.match(meter, /knownPlan === undefined/, "a plan the route already read is fetched a second time");
});

test("the route that already knows the plan hands it over", () => {
  // /api/generate reads profiles once for three decisions. Dropping the plan
  // here doesn't break anything visibly — it just puts a second read of the
  // same row in front of every pack a subscriber builds at their ceiling.
  const src = read("app/api/generate/route.ts");
  assert.match(src, /enforceRateLimit\(request, user\.id, "generate", plan\)/);
});
