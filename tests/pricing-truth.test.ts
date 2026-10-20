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
import type { GatedFeature } from "../lib/rate-limit";
import {
  PLAN_PACK_QUOTA, PLAN_SOLVE_QUOTA, PLAN_PODCAST_QUOTA, PLAN_CHAT_QUOTA,
  PLAN_LIMITS, quotaFor, stateLimit,
} from "../lib/plan";
import { apiRoutes, sources, src } from "./source-scan";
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

test("every language quotes the free plan's real tutor allowance", () => {
  // The tutor stopped being a Pro gate and became a metered allowance, and the
  // Free column went on not mentioning it — while the /vs pages still called it
  // Pro-only. freeF8 is the column saying so; this holds it to the table.
  assert.ok(isFinite(PLAN_CHAT_QUOTA.free) && PLAN_CHAT_QUOTA.free > 0, "free has no tutor allowance to quote");
  for (const [locale, source] of dictionaries()) {
    const claim = entry(source, "freeF8");
    assert.ok(
      says(claim, PLAN_CHAT_QUOTA.free),
      `${locale} freeF8 promises something the limiter won't allow: ${claim}`,
    );
  }
});

test("the comparison pages quote the free tutor allowance instead of calling the tutor Pro-only", () => {
  // live#8: each /vs FAQ said "The AI tutor — typed or spoken — … is on Pro"
  // for weeks after a free account started getting replies. The number comes
  // from the table, so the next change to it reaches these pages by itself.
  // The pages are read off the directory: a hand-kept list of three is how
  // the fourth would have shipped with nothing checking its FAQ.
  const rivals = readdirSync(`${import.meta.dirname}/../app/vs`, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  assert.ok(rivals.includes("quizlet") && rivals.length >= 4, `found only ${rivals.join(", ")}`);
  for (const rival of rivals) {
    const code = withoutComments(src(`app/vs/${rival}/page.tsx`));
    assert.match(code, /\$\{PLAN_CHAT_QUOTA\.free\} AI tutor replies a month/,
      `/vs/${rival} stopped quoting the free tutor allowance from lib/plan.ts`);
    assert.doesNotMatch(code, /The AI tutor[^.]*\bon Pro/,
      `/vs/${rival} calls the tutor Pro-only again`);
  }
});

test("the plans the table calls unlimited are unlimited", () => {
  // Three bullets say the word, and each of them is a row in a table above.
  // Max's packs are promised by inheritance — maxF1 is "Everything in Pro",
  // and proF3 is the unlimited-packs bullet — so it is a row too.
  //
  // proF3, not proF1: the Pro column gained "Everything in Free, plus:" as its
  // opening line and everything under it shifted. The key is named here only
  // to say which sentence each number is standing behind, and a name that has
  // gone stale is worse than none — so the test below pins where the claim
  // now lives rather than leaving these three messages to rot quietly.
  assert.equal(isFinite(PLAN_PACK_QUOTA.pro), false, "proF3 sells unlimited packs");
  assert.equal(isFinite(PLAN_PACK_QUOTA.max), false, "maxF1 sells everything in Pro, and proF3 is unlimited packs");
  assert.equal(isFinite(PLAN_SOLVE_QUOTA.max), false, "maxF5 sells unlimited solves");
  // And the one exclusive that is a real gate rather than a bigger number.
  assert.equal(PLAN_PODCAST_QUOTA.free, 0, "maxF3 calls audio recaps exclusive");
  assert.equal(PLAN_PODCAST_QUOTA.pro, 0, "maxF3 calls audio recaps exclusive");
  assert.ok(PLAN_PODCAST_QUOTA.max > 0, "and Max is the plan that has them");
});

test("the Pro column is allowed to claim everything in Free", () => {
  // Max's list had opened with "Everything in Pro" since the table was written,
  // and Pro's opened with a feature. So a reader comparing the two paid columns
  // was told Max contains Pro and left to guess whether Pro contains Free —
  // six bullets against six bullets reads as two offers to choose between, and
  // the four things Free is best known for (quizzes, spaced repetition, friends,
  // the leaderboard) appear in nobody's paid column.
  //
  // The line is a promise about every row of the table above it, so every
  // metered thing has to be at least as generous on Pro as on Free. Audio
  // recaps are the near miss — zero on both — which "everything in Free, plus"
  // survives and a "more of everything" wording would not.
  for (const limit of PLAN_LIMITS) {
    assert.ok(
      quotaFor(limit.quotas, "pro") >= quotaFor(limit.quotas, "free"),
      `Free gets ${stateLimit(limit, "free")} and Pro only ${stateLimit(limit, "pro")}`,
    );
  }
  // English only, deliberately, and unlike the counts above: nine translations
  // of "Everything in Free, plus:" share no word a regex could hold them all
  // to, so this catches the edit in the column where the edit is made.
  const p = en.landing.pricing as Record<string, unknown>;
  assert.match(String(p.proF1), /everything in free/i, "Pro's column stopped saying it contains Free");
  assert.match(String(p.maxF1), /everything in pro/i, "Max's column stopped saying it contains Pro");
  // And the bullet the three messages above name by key, so the next reshuffle
  // of this column fails here rather than leaving them pointing at a number's
  // old neighbour.
  assert.match(String(p.proF3), /unlimited/i, "the unlimited-packs bullet is no longer proF3");
});

test("the sentences describing one paste name no card count", () => {
  // "…key concepts and 20 flashcards — generated in about eight seconds" sat in
  // How It Works, one scroll above a pricing table offering 10 and 25. A number
  // in copy every plan reads is a number that is wrong for every plan, and this
  // one had been wrong for all of them since before the table existed.
  //
  // Twenty is the generation time — "about 20 seconds", the one speed claim the
  // landing makes, written as a digit in every locale since the hero eyebrow
  // states it too — so it is the one integer these two sentences may carry.
  for (const [locale, source] of dictionaries()) {
    for (const [ns, key] of [
      ["hero", "subtitle"],
      ["how", "step2Desc"],
    ] as const) {
      const claim = scoped(source, ns, key);
      const numbers = [...claim.matchAll(/(?<!\d)(\d+)(?!\d)/g)].map((m) => m[1]);
      assert.deepEqual(
        numbers.filter((n) => n !== "20"),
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

/**
 * Every plan comparison the client makes, and what it does with the answer.
 *
 * The first version of the test below read lib/rate-limit.ts and lib/plan.ts,
 * found no mention of friends, and concluded nothing gated them — while
 * app/friends/page.tsx put an <UpgradeWall requiredPlan="pro"> over the whole
 * page. It passed, and the pricing table was edited to sell friends as free on
 * the strength of it. A guard that searches one of the two places a paywall can
 * live is worse than no guard, because it gets quoted as evidence.
 *
 * `withholds` is what a free account cannot reach through this file, in the
 * words the pricing table would use. `feature` is the GatedFeature the server
 * enforces for it — a client gate with no server feature behind it is not a
 * paywall, it is an `if` in a bundle the customer controls, and /friends is
 * what that looks like: walled in the UI, wide open through PostgREST, and
 * sold in nine languages as something Pro unlocks.
 *
 * `null` means the file reads the plan without withholding anything — a badge,
 * a nudge, an upgrade button. Those still have to be listed, because the
 * difference between showing a plan and enforcing one is a line of code.
 */
const PLAN_AWARE: { file: string; withholds: string | null; feature?: GatedFeature }[] = [
  { file: "app/deepdive/page.tsx", withholds: "deep dive", feature: "deepdive" },
  { file: "app/podcast/page.tsx", withholds: "audio recap", feature: "podcast" },
  // /voice-tutor is gone from this list entirely as of 2026-09-07: it no
  // longer compares the plan to anything. The tutor was the headline Pro
  // feature that no free account had ever seen answer a question, so it is
  // metered now rather than walled — PLAN_CHAT_QUOTA in lib/plan.ts,
  // enforceChatQuota in lib/rate-limit.ts — and a spent allowance draws an
  // offer where the wall used to be.
  //
  // The tutor sidebar and its mobile sheet mount for every signed-in student
  // now, so this file withholds nothing; it still reads the plan, to pick the
  // fifth tab in the bottom bar — a crown to /upgrade on free, once the
  // account owns a pack it built, the sample aside (lib/fifth-tab.ts; before
  // that, no fifth tab), where
  // paid gets the mic to /voice-tutor. Both plans reach the same tutor from
  // the home card, so that is a nudge and not a gate.
  { file: "app/loading-wrapper.tsx", withholds: null },
  // Locks the cards for the two above, and prints the plan's name. It
  // withholds nothing of its own — the test below holds it to mirroring.
  { file: "app/signed-in-home.tsx", withholds: null },
  { file: "app/settings/page.tsx", withholds: null },
  { file: "app/profile/page.tsx", withholds: null },
  { file: "components/UpgradeNudge.tsx", withholds: null },
  // The in-app pricing page. Nothing is behind it — it is where the buttons
  // are; the plan read only picks which card wears the "current plan" pill.
  { file: "app/upgrade/page.tsx", withholds: null },
  // One line under the packs meter on the last free pack of the month, and
  // only where a deployment has configured upgrade timing at all.
  { file: "components/LastFreePack.tsx", withholds: null },
  // One line inside the "your pack is ready" banner, saying how many cards the
  // same notes would have made on Pro. It withholds nothing: the free pack it
  // sits under is built, saved and open, and the cap it names is the one the
  // generator already applied.
  { file: "app/upload/page.tsx", withholds: null },
  // The live-notes screen asks lib/free-cap.ts, as /upload does, whether a free
  // account arrives with the month's packs already spent, and draws the offer
  // above the recorder when it has. It withholds nothing: the same free pack
  // allowance the server's generate quota counts, said before the press
  // instead of after it, and hidden again the moment the plan reads paid.
  { file: "app/notes/page.tsx", withholds: null },
  // Added when /pack stopped being the one screen in the funnel with no price
  // on it. Every claimed ad signup is landed here (app/claim/page.tsx →
  // `landingFor`), and the only paid affordance used to be a padlock pill on
  // the voice-tutor button. `withholds: null`: the panel it now draws is an
  // offer and a checkout link, not a wall — nothing on this screen is taken
  // away from a free account, and /api/grade, the thing the panel is offered
  // underneath, is in no `enforcePlanFeature` call at all.
  { file: "app/pack/[id]/page.tsx", withholds: null },
  // /solve asks lib/solve-wall.ts whether the month's solves are spent and
  // draws the offer in the picker's place on arrival, where it used to wait
  // for the 403. It withholds nothing a plan gates: the count is the one
  // enforceSolveQuota refuses on, said before the photo instead of after it.
  { file: "app/solve/page.tsx", withholds: null },
  // The tutor's meter and its wall are a count (PLAN_CHAT_QUOTA), not a plan
  // gate. It asks lib/paid-return.ts one thing: whether a plan read on the way
  // back from checkout is a paid one, so the wall it was selling from goes.
  { file: "app/ai-tutor-chrome.tsx", withholds: null },
  // A quiz that the month's allowance refused reads the plan to decide one
  // thing: whether a link to the plans goes under the refusal, which it does
  // for a free account only. Nothing is withheld here; /api/quiz already said no.
  { file: "app/quiz/[id]/page.tsx", withholds: null },
  // Onboarding reads the plan once, after the name saves, to decide whether the
  // one-time plans step (components/OnboardingPlans.tsx) is shown: free only.
  // It withholds nothing: "Continue with Free" is always on screen.
  { file: "app/onboarding/page.tsx", withholds: null },
  // The daily review reads the plan beside its other reads to decide one thing:
  // whether its finish ends on one Pro line (components/ReviewFinishOffer.tsx),
  // which it does for a free account only. Nothing is withheld: the review runs
  // the same on every plan.
  { file: "app/review/page.tsx", withholds: null },
];

const COMPARES_PLAN = /\bplan\w*\s*[!=]==\s*"(free|pro|max)"/;

/**
 * Screens whose plan comparison lives in a leaf module written for them alone.
 *
 * A component that reaches the supabase client cannot be imported by a test, so
 * the house answer is to move its decision into lib/ — which is exactly where
 * this scan stops looking. A screen that quietly stops counting as plan-aware
 * is how the next paywall goes undeclared.
 *
 * The reason lib/ is skipped still holds: lib/plan.ts is the shared vocabulary
 * and lib/rate-limit.ts is the authority the next test checks against, so
 * neither may sit in the list of things it judges. But a module that compares
 * the plan and is not one of those is not shared policy — it is a screen's own
 * decision, parked where it can be tested. It belongs to every screen that
 * reads it, and each of those has to be declared.
 *
 * Attributed to all of its readers rather than to a sole reader. It used to
 * count only a module with exactly one, on the reasoning that a second reader
 * made it policy — and the day a second component started asking
 * lib/upgrade-nudge.ts about the plan, both of them stopped being plan-aware
 * here at once. That failed loudly, which is the only reason it is being
 * written down rather than found later; a rule that attributes more the more
 * screens delegate is the version that cannot spring that leak again.
 */
/**
 * The two modules that compare a plan on everyone's behalf rather than one
 * screen's: the vocabulary and the server's own quota rules. Importing either
 * is not a paywall, and attributing them would declare half the app.
 */
const SHARED_POLICY = ["lib/plan.ts", "lib/rate-limit.ts"];

function screensDelegatingPlan(all: [string, string][]): Set<string> {
  const out = new Set<string>();
  for (const [rel, raw] of all) {
    if (!rel.startsWith("lib/") || SHARED_POLICY.includes(rel)) continue;
    if (!COMPARES_PLAN.test(withoutComments(raw))) continue;
    const spec = new RegExp(`from "@/${rel.replace(/\.tsx?$/, "")}"`);
    for (const [r, s] of all) {
      if (!r.startsWith("lib/") && spec.test(withoutComments(s))) out.add(r);
    }
  }
  return out;
}

/**
 * Client files that compare the plan to a literal, draw the wall, or hand the
 * plan to a leaf that compares it for them.
 *
 * lib/ is excluded because lib/rate-limit.ts is the server policy the test
 * below reads as its authority — listing the rule alongside the screens that
 * are checked against it would let the rule excuse itself.
 */
function planAware(): string[] {
  const all = sources();
  const delegated = screensDelegatingPlan(all);
  const hits: string[] = [];
  for (const [rel, raw] of all) {
    if (rel.startsWith("lib/")) continue;
    const code = withoutComments(raw);
    if (COMPARES_PLAN.test(code) || /<UpgradeWall/.test(code) || delegated.has(rel)) {
      hits.push(rel);
    }
  }
  return hits.sort();
}

test("every screen that reads the plan is declared", () => {
  const declared = new Set(PLAN_AWARE.map((g) => g.file));
  const found = planAware();
  assert.ok(found.length >= 8, `only ${found.length} plan-aware files found`);
  assert.deepEqual(
    found.filter((f) => !declared.has(f)),
    [],
    "a new paywall, or a new place to forget one — say which above",
  );
  assert.deepEqual(
    [...declared].filter((f) => !found.includes(f)),
    [],
    "declared as plan-aware and no longer reading the plan",
  );
});

test("nothing is withheld that the server does not enforce", () => {
  // UpgradeWall is a component. The table behind /friends is PostgREST with
  // RLS in front of it, and RLS cannot see a plan — so the wall there withheld
  // nothing from anyone who opened devtools, while withholding the whole
  // feature from every free account that didn't.
  const rateLimit = withoutComments(src("lib/rate-limit.ts"));
  for (const gate of PLAN_AWARE) {
    if (gate.withholds === null) continue;
    assert.ok(gate.feature, `${gate.file} withholds ${gate.withholds} with nothing behind it`);
    assert.match(
      rateLimit,
      new RegExp(`\\b${gate.feature}:\\s*"(pro|max)"`),
      `${gate.file} withholds ${gate.withholds}, and FEATURE_PLAN has no ${gate.feature}`,
    );
  }
});

test("the free column promises nothing a screen takes away", () => {
  // The two ends meet here: what the table sells for nothing, against what the
  // app refuses to show a free account.
  const free = [1, 2, 3, 4, 5, 6, 7, 8]
    .map((i) => String((en.landing.pricing as Record<string, unknown>)[`freeF${i}`] ?? ""))
    .join("\n")
    .toLowerCase();
  for (const gate of PLAN_AWARE) {
    if (gate.withholds === null) continue;
    for (const word of gate.withholds.split(" ")) {
      assert.equal(
        new RegExp(`\\b${word}s?\\b`).test(free),
        false,
        `the free column names "${word}", and ${gate.file} withholds ${gate.withholds}`,
      );
    }
  }
});

test("a card is locked only if the page it opens locks too", () => {
  // The home grid draws each tool with an `access` level. It is the only place
  // a student learns a feature is paid before they click it, and it is a second
  // copy of the paywall — /friends and /leaderboard were both marked "pro"
  // there, one in front of a wall and one in front of nothing at all.
  const home = withoutComments(src("app/signed-in-home.tsx"));
  const cards = [...home.matchAll(/href: "([^"]+)"[^}]*access: "(free|pro|max)"/g)];
  assert.ok(cards.length >= 6, `only ${cards.length} tool cards found`);
  const gatedHrefs: Record<string, string> = {
    "/deepdive": "app/deepdive/page.tsx",
    "/podcast": "app/podcast/page.tsx",
    "#ai-tutor": "app/loading-wrapper.tsx",
  };
  for (const [, href, access] of cards) {
    const gate = PLAN_AWARE.find((g) => g.file === gatedHrefs[href] && g.withholds !== null);
    if (!gate) {
      assert.equal(access, "free", `${href} is locked to ${access} and nothing behind it locks`);
      continue;
    }
    assert.notEqual(access, "free", `${href} opens a wall the card says is free`);
  }
});

test("nothing claims a speed the plans cannot deliver", () => {
  // Every AI route names its model as a string literal or as one of the two
  // shared constants in lib/ai-error.ts, which are literals themselves — so
  // every plan gets the same model. A model chosen by plan could be neither,
  // so this is a cheap, exact reading of "the route knows who is asking".
  // Priority, faster generation and a shorter queue all need at least that much.
  //
  // It used to accept only a literal written at the call. When the routes moved
  // to the constants, `AI_MODEL` read as a model chosen per plan, and the check
  // skipped every claim below it: "priority AI" sat in two upgrade lines in all
  // ten languages while this passed.
  //
  // "Priority support" is left alone deliberately: it is a promise about a human
  // answering email, and no test here can check it.
  const shared = ["AI_MODEL", "AI_GENERATE_MODEL"];
  const models = withoutComments(src("lib/ai-error.ts"));
  for (const name of shared) {
    assert.match(models, new RegExp(`export const ${name} = "[^"]+";`), `${name} is no longer one model for everyone`);
  }
  const perPlanModel = apiRoutes().some(([, raw]) =>
    [...withoutComments(raw).matchAll(/model:\s*([^\s,}]+)/g)]
      .some((m) => !m[1].startsWith('"') && !shared.includes(m[1])),
  );
  const speed = /(priorit|fastest|faster|queue|instant)\w*[^\n]*\b(ai|generat|process|render|pack)/;
  // The table, and the two lines that sell the plan outside it: the upgrade
  // box in Settings and the one on the profile.
  const upsell = [en.settings.upgradeBlurb, en.profile.upgradePlanSub].map((s) => s.toLowerCase());
  const claims = [...englishBullets().split("\n"), ...upsell]
    .filter((b) => speed.test(b) || /\b(ai|generat)\w*[^\n]*(priorit|fastest|faster|queue)/.test(b));
  assert.deepEqual(
    perPlanModel ? [] : claims,
    [],
    "these sell speed, and every route still hardcodes one model for everyone",
  );
});

/**
 * The free-plan banner sells Pro, and it stands next to the button that buys it.
 *
 * It used to read "Unlock unlimited packs, friends & audio recaps." One of the
 * three was true. Friends and the leaderboard are free — freeF5 sells them as
 * free, and the tests above pin that they really are — so a free account was
 * being offered something it was already using. Audio recaps are Max-only:
 * PLAN_PODCAST_QUOTA.pro is 0, and the button directly under that sentence buys
 * Pro. So the two concrete reasons to click were the two false ones, and the
 * banner was at its most persuasive exactly where it was wrong.
 *
 * English is checked by vocabulary, because English is where a revert would be
 * written first and the other nine are translated from it afterwards. The nine
 * are checked against their own dictionaries: the words that locale uses for
 * friends, for the leaderboard and for the podcast recap, minus any word its own
 * Pro bullets already use — a word Pro sells is a word a Pro banner may say.
 * That catches a translated revert in any language that puts spaces between
 * words; in the ones that do not it catches a whole-token match only. Worth
 * having, not worth mistaking for full coverage.
 */
// Combining marks are part of a word: Sinhala writes most of its vowels as one,
// so a class of letters alone shatters every Sinhala token into single letters
// and none of them survives the length filter.
const BANNER_WORD = /[\p{L}\p{N}\p{M}]{3,}/gu;

/** The words of a dictionary string, lowercased, short ones dropped. */
function bannerWords(text: string): string[] {
  return (text.toLowerCase().match(BANNER_WORD) ?? []);
}

test("the free-plan banner sells only what Pro adds over free", () => {
  assert.equal(
    PLAN_PODCAST_QUOTA.pro, 0,
    "if Pro ever gets audio recaps, this test's audio clause is what to change",
  );
  assert.match(
    en.landing.pricing.freeF5, /friends/i,
    "freeF5 no longer sells friends as free — this test's premise has moved",
  );
  const sub = en.home.planBannerSub;
  const forbidden: [RegExp, string][] = [
    [/friend|leaderboard/i, "every free account already has (landing.pricing.freeF5)"],
    [/audio|recap|podcast/i, "only Max has, while PLAN_PODCAST_QUOTA.pro is 0"],
  ];
  for (const [probe, why] of forbidden) {
    assert.equal(probe.test(sub), false, `the Free banner offers Pro something ${why}: ${sub}`);
  }
});

test("no translation of the Free banner sells friends or audio recaps", () => {
  for (const [locale, source] of dictionaries()) {
    const sub = scoped(source, "home", "planBannerSub").toLowerCase();
    const proSells = new Set(
      [...source.matchAll(/proF\d:\s*"((?:[^"\\]|\\.)*)"/g)].flatMap((m) => bannerWords(m[1])),
    );
    const probes = [
      scoped(source, "leaderboard", "friends"),
      scoped(source, "leaderboard", "title"),
      entry(source, "tkPodcastTitle"),
    ].flatMap(bannerWords).filter((w) => !proSells.has(w));
    assert.ok(probes.length > 0, `${locale}: no probe word survived — the keys this reads have moved`);
    for (const word of probes) {
      assert.equal(
        sub.includes(word), false,
        `${locale}: the Free banner says "${word}" — that is either free already or Max-only: ${sub}`,
      );
    }
  }
});

test("every place the Free banner appears is a place that sells Pro", () => {
  // The vocabulary tests above only matter while this is true. There are two
  // renders — the phone card at the top links to /upgrade, the wide banner at
  // the bottom stands beside the checkout buttons themselves — and both ask for
  // the same money with the same sentence. If one ever moves somewhere that is
  // not an offer, what it may claim changes, and the tests above should be
  // re-read rather than kept green.
  const page = src("app/signed-in-home.tsx");
  const hits = [...page.matchAll(/home\.planBannerSub/g)].map((m) => m.index ?? 0);
  assert.ok(hits.length > 0, "the Free banner is no longer rendered by app/signed-in-home.tsx");
  for (const at of hits) {
    assert.match(
      page.slice(Math.max(0, at - 800), at + 800),
      /href="\/upgrade"|<CheckoutLink plan="pro"/,
      "a Free banner sits somewhere that does not offer Pro",
    );
  }
});
