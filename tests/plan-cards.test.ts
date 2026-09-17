/**
 * The number of flashcards a plan actually buys.
 *
 * The pricing table has promised "10 flashcards per pack" on Free and "25
 * flashcards per pack" on Pro since launch, in nine languages, and the upgrade
 * nudge sells the 25 by name. The generation prompt asked for 15-24 cards for
 * everybody. So a free account already got more than one of the seven things
 * Pro is listed as unlocking, and a Max subscriber paying $24.99 a month for
 * "unlimited packs & flashcards" got the same pack as somebody paying nothing.
 *
 * That is a claim on the page the entire funnel lands on, and there was nothing
 * in the repo that could have noticed — the number lived in translated prose,
 * and `PLAN_LIMITS.maxFlashcards`, the one place in code that agreed with it,
 * had zero callers in the whole app.
 *
 * So: one table, read by the route that builds the pack, and held here against
 * every dictionary that quotes it. A number copied into nine translations is
 * exactly the kind of thing that drifts, and this one had drifted from a
 * product that never implemented it in the first place.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { FIRST_PACK_TERMS, PLAN_CARDS, PLAN_CHAT_QUOTA, PLAN_PACK_QUOTA, cardTarget } from "../lib/plan";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DICT_DIR = "lib/i18n/dictionaries";

const dictionaries = () =>
  readdirSync(`${import.meta.dirname}/../${DICT_DIR}`)
    .filter((f) => f.endsWith(".ts") && f !== "index.ts")
    .map((f) => [f.replace(/\.ts$/, ""), src(`${DICT_DIR}/${f}`)] as const);

/** `10` as a number in prose, not the `10` inside `100` or `2010`. */
const says = (text: string, n: number) => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(text);

/** One `key: "…"` string out of a dictionary. */
function entry(source: string, key: string): string {
  const m = new RegExp(`\\b${key}:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(source);
  assert.ok(m, `${key} is missing`);
  return m[1];
}

test("the plans form the ladder the pricing table sells", () => {
  // Free strictly below Pro strictly below Max is the entire argument for
  // paying. Equal numbers wouldn't fail anything else here.
  assert.ok(PLAN_CARDS.free < PLAN_CARDS.pro, "Pro has to be worth more than free");
  assert.ok(PLAN_CARDS.pro < PLAN_CARDS.max, "Max has to be worth more than Pro");
  assert.equal(isFinite(PLAN_CARDS.max), false, "Max is sold as unlimited");
});

test("every language quotes the free plan's real card count", () => {
  const dicts = dictionaries();
  assert.ok(dicts.length >= 9, `only ${dicts.length} dictionaries found`);
  for (const [locale, source] of dicts) {
    const claim = entry(source, "freeF2");
    assert.ok(says(claim, PLAN_CARDS.free), `${locale} freeF2 promises something else: ${claim}`);
  }
});

test("every language quotes the Pro plan's real card count", () => {
  for (const [locale, source] of dictionaries()) {
    const claim = entry(source, "proF2");
    assert.ok(says(claim, PLAN_CARDS.pro), `${locale} proF2 promises something else: ${claim}`);
  }
});

test("the upgrade nudge sells a number the product delivers", () => {
  // nudge.body is the sentence shown to a free account that has run out of
  // packs — the single highest-intent moment in the funnel, and it names the
  // Pro card count outright in all ten languages.
  //
  // This used to assert the sentence *said* 25, which is the copy checked
  // against the original: true until PLAN_CARDS.pro moves, at which point it
  // goes red in ten languages at once and the only way past it is ten
  // translations — the same edit, ten chances to forget one. The number now
  // arrives through `{cards}` from components/UpgradeNudge.tsx, so the check
  // is the stronger one: every locale has somewhere for it to land, none of
  // them states it as well, and the screen still sends it. See
  // tests/a-number-is-sent-not-spelled.test.ts for the same rule applied to
  // every sentence in the app that is handed a number.
  const nudge = withoutComments(src("components/UpgradeNudge.tsx"));
  assert.match(
    nudge,
    /t\("nudge\.body",\s*\{\s*cards:\s*PLAN_CARDS\.pro\s*\}\)/,
    "the nudge no longer sends the Pro card count, so the sentence below has nothing to say",
  );
  for (const [locale, source] of dictionaries()) {
    const i = source.indexOf("nudge: {");
    assert.ok(i > 0, `${locale} has no upgrade-nudge block`);
    const body = entry(source.slice(i), "body");
    assert.ok(body.includes("{cards}"), `${locale} nudge.body has nowhere for the card count to go: ${body}`);
    assert.equal(
      says(body, PLAN_CARDS.pro),
      false,
      `${locale} nudge.body writes ${PLAN_CARDS.pro} as well as being sent it, so the promise goes stale ` +
        `the moment PLAN_CARDS.pro moves: ${body}`,
    );
  }
});

test("an unknown tier costs us margin; an unreadable plan does not", () => {
  // A tier this table hasn't heard of is a real customer whose plan name reached
  // Lemon Squeezy before it reached lib/plan.ts, so it resolves to the most
  // generous target — the rule planRank already applies, for the same reason:
  // not recognising what somebody pays for must not take away what they bought.
  assert.equal(cardTarget("enterprise"), PLAN_CARDS.max);

  // null/undefined/"" are not a tier. They are what a failed profiles read, a
  // missing bearer token and an empty column all look like, and every account
  // can be in that state — including one that has never paid for anything. Read
  // generously, an outage was an unlimited pack for whoever could cause one.
  // `enforcePlanQuota` now answers usage_unavailable before the model is called
  // with an unreadable plan, so this is defence in depth rather than the live
  // path, and defence in depth belongs on the cheap side.
  assert.equal(cardTarget(null), PLAN_CARDS.free);
  assert.equal(cardTarget(undefined), PLAN_CARDS.free);
  assert.equal(cardTarget(""), PLAN_CARDS.free);

  // And the plans it does know are read exactly.
  assert.equal(cardTarget("free"), PLAN_CARDS.free);
  assert.equal(cardTarget("pro"), PLAN_CARDS.pro);
});

test("the first pack an account builds is built at Pro's size", () => {
  const route = withoutComments(src("app/api/generate/route.ts"));

  // The route asks rather than decides, and it hands over the plan it already
  // read: isFirstFreePack is free-only, and a route that compared the plan to
  // "free" itself would be a paywall nothing in tests/pricing-truth.test.ts is
  // looking at.
  assert.match(
    route,
    /const firstPack = await isFirstFreePack\(request, user\.id, plan\)/,
    "the route no longer asks whether this is a free account's first pack",
  );

  // The count has to be taken before the row for this request is written, or
  // the answer is always "you've generated once" and nobody ever qualifies.
  const counted = route.indexOf("isFirstFreePack(request");
  const logged = route.indexOf("await enforceRateLimit(");
  assert.ok(counted > 0 && logged > 0, "the route stopped doing one of these");
  assert.ok(counted < logged, "the prior-generation count now includes this request's own row");

  // And the size is still the table's number, not one typed into the route.
  const instruction = /function cardCountInstruction\([\s\S]*?\n\}/.exec(route);
  assert.ok(instruction, "cardCountInstruction moved");
  assert.match(
    instruction[0],
    /firstPack \? PLAN_CARDS\.pro : cardTarget\(plan\)/,
    "the first pack's size is no longer PLAN_CARDS.pro",
  );
});

test("the first-pack rule is stated where it is promised, and is never a trial", () => {
  // Both numbers, because the sentence is a promise about the gap between them:
  // 25 once, 10 after. Interpolated from the table so it cannot drift from what
  // the route actually builds.
  assert.ok(says(FIRST_PACK_TERMS, PLAN_CARDS.pro), `the Pro size is missing: ${FIRST_PACK_TERMS}`);
  assert.ok(says(FIRST_PACK_TERMS, PLAN_CARDS.free), `the free size is missing: ${FIRST_PACK_TERMS}`);

  // Nothing is switched on and taken away, so it is not a trial — the word is
  // banned in the dictionaries (tests/no-trial.test.ts) and would be a lie here.
  assert.equal(/trial/i.test(FIRST_PACK_TERMS), false, "the first pack is being sold as a trial");

  // The Terms state it rather than describing a free plan it contradicts.
  const terms = withoutComments(src("app/terms/page.tsx"));
  assert.ok(terms.includes("{FIRST_PACK_TERMS}"), "section 5 no longer states the first-pack rule");
});

test("the route asks the model for the caller's number", () => {
  // The whole fix is one interpolation. Without it every plan gets whatever the
  // system prompt happens to say, which is how this started.
  const route = withoutComments(src("app/api/generate/route.ts"));
  assert.match(route, /cardTarget\(/, "the route no longer reads the plan's card count");
  assert.match(
    route,
    /content: `Build the study pack[^`]*\$\{cardCountInstruction\(plan, firstPack\)\}[^`]*SOURCE MATERIAL/,
    "the card count isn't in the message the model is given",
  );
});

test("the plan is known before the pack is built", () => {
  // Reading it after the model call would typecheck, run, and produce the same
  // pack for everybody.
  const route = withoutComments(src("app/api/generate/route.ts"));
  const read = route.indexOf("await callerPlan(");
  const call = route.indexOf("await anthropicFetch(");
  assert.ok(read > 0 && call > 0, "the route stopped doing one of these");
  assert.ok(read < call, "the plan is read after the model has already answered");
});

test("the cached system prompt does not vary by plan", () => {
  // The system block carries `cache_control: ephemeral`. Putting a per-plan
  // sentence in it turns one cache entry into three, paid for on every
  // generation — so the count goes in the user turn, which isn't cached.
  const route = withoutComments(src("app/api/generate/route.ts"));
  const system = /const system = `[^`]*`/.exec(route);
  assert.ok(system, "the system prompt moved");
  assert.equal(
    /plan|cardTarget|cardCountInstruction/.test(system[0]),
    false,
    "the system prompt now varies by plan, and every plan pays a cache miss for it",
  );
  // And the old fixed range is gone from the guidance it used to live in.
  assert.equal(
    /flashcards \(\d+-\d+ cards/.test(route),
    false,
    "the prompt still hardcodes a card count that ignores the plan",
  );
});

/**
 * The one sentence about money that the advertising's own traffic reads.
 *
 * `growth.try.planNote` sits under the save button on /try — the page the
 * campaign lands on — and it is the only commercial copy that page has. It
 * used to name one number, the free pack quota, and describe Pro purely as
 * the thing that happens "if you outgrow it". It now states what Pro is: the
 * card counts on both plans, the pack ceiling, and the tutor.
 *
 * That is four more numbers in ten languages, which is exactly the shape of
 * the defect the top of this file exists for. So: every locale's copy of the
 * sentence has to carry all five holes, and none of them may type one of the
 * table's numbers instead.
 *
 * `{replies}` is the newest and the one that was a lie rather than a literal:
 * the sentence sold the AI tutor as part of what Pro buys, months after
 * 5f32415 metered it and gave the free plan PLAN_CHAT_QUOTA.free of them. A
 * hole cannot stop a sentence being wrong about which side of the paywall a
 * feature is on — only about the number — so this file now at least holds the
 * count to the table it comes from. `tests/i18n.test.ts` checks the ten agree with en
 * on which holes exist, and `tests/i18n-vars.test.ts` checks /try hands over
 * a value for each; neither can tell that the hole is the *right* one, or
 * that a translator did not helpfully expand `{proCards}` to "25".
 */
test("/try's plan sentence takes its numbers from the tables, in every language", () => {
  const dicts = dictionaries();
  assert.ok(dicts.length >= 10, `only ${dicts.length} dictionaries found`);
  let checked = 0;
  for (const [locale, source] of dicts) {
    const note = entry(source, "planNote");
    for (const hole of ["{packs}", "{freeCards}", "{replies}", "{proCards}", "{price}"]) {
      assert.ok(note.includes(hole), `${locale} planNote no longer has ${hole}: ${note}`);
    }
    const tables: readonly [string, number][] = [
      ["PLAN_CARDS.free", PLAN_CARDS.free],
      ["PLAN_CARDS.pro", PLAN_CARDS.pro],
      ["PLAN_PACK_QUOTA.free", PLAN_PACK_QUOTA.free],
      ["PLAN_CHAT_QUOTA.free", PLAN_CHAT_QUOTA.free],
    ];
    for (const [name, n] of tables) {
      assert.equal(
        says(note, n),
        false,
        `${locale} planNote writes ${name} (${n}) as a literal. It goes in as a hole, ` +
          `so changing lib/plan.ts rewrites the sentence in all ten languages: ${note}`,
      );
    }
    checked += 1;
  }
  assert.equal(checked, dicts.length, "not every dictionary was checked");
});
