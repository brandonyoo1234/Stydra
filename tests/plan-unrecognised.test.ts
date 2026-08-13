/**
 * A plan name this build hasn't heard of belongs to somebody who paid for it.
 *
 * `planRank` has said so since it was written: an unrecognised name ranks above
 * max on purpose, because "the failure to notice a new tier should cost us
 * margin, not cost them what they paid for". `cardTarget` and `fairUseCap` make
 * the same call, and `enforcePlanFeature` honours it — a tier added to Lemon
 * Squeezy before it is added here is let through the gate on /podcast.
 *
 * Nothing the student could see agreed. The screens decided access by comparing
 * the plan string to a tier name, and every one of those comparisons answers
 * "no" for a name it doesn't know: the wall on /podcast turned the subscriber
 * away that the route behind it would have served, the home screen padlocked
 * the three features they were paying for, both of them and /profile offered a
 * fresh checkout for a plan they may already outrank, and three badges labelled
 * them — Max on /settings, Max on /home, Free on their own profile, all three
 * about a plan nobody had established. `quotaFor` finished the job on the
 * server: an unknown name read as *free*, and `PLAN_PODCAST_QUOTA.free` is 0,
 * so the route the gate had just allowed answered "You've used all 0 audio
 * recaps for this month."
 *
 * Two rules, because there are two ways to get this wrong and they need
 * different fixes. Access is an ordering question and belongs to `planRank`;
 * naming a plan is a question you may not be able to answer, and belongs behind
 * `isPlan`. What is left over is the one safe shape: `plan === "pro" &&`, which
 * shows something extra to a plan it recognises and says nothing about any
 * other. So a comparison against a paid tier may guard, and may not decide.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { blockEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";
import {
  PLANS,
  PLAN_PACK_QUOTA,
  PLAN_PODCAST_QUOTA,
  PLAN_SOLVE_QUOTA,
  isPlan,
  planRank,
  quotaFor,
} from "../lib/plan";

const ROOT = join(import.meta.dirname, "..");

/** Every tier somebody is paying for — the ones a comparison fails closed on. */
const PAID = PLANS.slice(1);
const STRONGEST = PLANS[PLANS.length - 1];

/** A tier sold before this repo heard of it. The whole subject of this file. */
const TOMORROW = "ultra";

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(e.name)) out.push(full);
  }
  return out;
}

/**
 * The screens: everything a student's own browser decides about them.
 *
 * The server's own plan decisions live in lib/rate-limit.ts, go through
 * `planRank` already, and have tests/plan-gate.test.ts. What this sweep is for
 * is the other side — the copy of the decision that runs before any request is
 * made, which is the copy that can turn somebody away without the server ever
 * getting the chance to correct it.
 */
const SCREENS = [...walk(join(ROOT, "app")), ...walk(join(ROOT, "components"))];

/**
 * Is `ident` one of this file's own constants rather than a row from the
 * database?
 *
 * Asked by looking for the file spelling out the whole set of values it can
 * hold — `requiredPlan: "pro" | "max"` in a prop type, `access: "pro"` in a
 * table of feature cards. Something enumerated here can't be a name this build
 * hasn't heard of, so comparing it to one is answering a question that has an
 * answer. A plan off `profiles.plan` is never written like this.
 *
 * A colon, and not an equals sign. `currentPlan = "free"` is a default
 * parameter, which says what to do when the prop is *absent* and nothing at all
 * about what it holds when it is present — the annotation beside it in
 * UpgradeWall is `string`. Accepting that spelling exempted the one comparison
 * on that screen that decides whether somebody is already paying us, which is
 * the comparison that sends a subscriber to a second checkout.
 */
function ourOwnConstant(source: string, ident: string): boolean {
  return new RegExp(`\\b${ident}\\??\\s*:\\s+"(?:${PLANS.join("|")})"`).test(source);
}

/** Is `at` inside a block this file has already established `ident` is a plan in? */
function narrowed(source: string, ident: string, at: number): boolean {
  for (const m of source.matchAll(new RegExp(`\\{[^{}]{0,120}?isPlan\\(${ident}\\)`, "g"))) {
    if (m.index < at && blockEnd(source, m.index) > at) return true;
  }
  return false;
}

/**
 * Every comparison against a paid tier that decides something.
 *
 * `x === "pro" &&` is left alone: an unrecognised name simply isn't it, so the
 * thing behind the `&&` doesn't appear and nothing has been claimed. Every
 * other shape has a branch for "not that tier" — the else of a ternary, the
 * false of a returned boolean, the whole of a `!==` — and that is the branch an
 * unknown name lands in.
 */
function tierDecisions(source: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`([A-Za-z_$][\\w$.]*)\\s*([!=]==)\\s*"(?:${PAID.join("|")})"`, "g");
  for (const m of source.matchAll(re)) {
    const ident = m[1].split(".").pop()!;
    const after = source.slice(m.index + m[0].length);
    if (m[2] === "===" && /^\s*&&/.test(after)) continue;
    if (ourOwnConstant(source, ident)) continue;
    if (narrowed(source, ident, m.index)) continue;
    out.push(m[0]);
  }
  return out;
}

/** A synthetic screen, one knob per way of deciding this by name. */
function screen({
  wall = 'planRank(plan) < planRank("max") ? <UpgradeWall /> : <Main />',
  access = "return planRank(plan) >= planRank(item.access);",
  badge = '{isPlan(plan) && (<span>{plan === "free" ? t("common.free") : plan === "pro" ? "Pro" : "Max"}</span>)}',
  extra = '{plan === "pro" && (<p>{t("home.onPro")}</p>)}',
} = {}): string {
  return `
const TOOLKIT = [{ href: "/podcast", access: "max" }, { href: "/notes", access: "free" }];
function Screen({ plan }: { plan: string | null }) {
  function canAccess(item: { access: string }) {
    ${access}
  }
  return (<div>
    ${badge}
    ${extra}
    {${wall}}
  </div>);
}
`;
}

test("the rule can tell a plan asked its rank from a plan asked its name", () => {
  assert.deepEqual(tierDecisions(screen()), []);

  assert.deepEqual(
    tierDecisions(screen({ wall: 'plan !== "max" ? <UpgradeWall /> : <Main />' })),
    ['plan !== "max"'],
    "the wall this whole file is about: a subscriber turned away by a screen the route disagrees with"
  );
  assert.deepEqual(
    tierDecisions(screen({ access: 'return plan === "pro" || plan === "max";' })),
    ['plan === "pro"', 'plan === "max"'],
    "reads as `any paid plan` and isn't — this is what padlocked the features somebody was paying for"
  );
  assert.deepEqual(
    tierDecisions(screen({ access: 'return plan === "max";' })),
    ['plan === "max"'],
    "a comparison whose false is the answer has already decided"
  );
  assert.deepEqual(
    tierDecisions(screen({ badge: '<span>{plan === "pro" ? "Pro" : "Max"}</span>' })),
    ['plan === "pro"'],
    "the tail of a label ternary is a claim about whatever it couldn't recognise"
  );
  assert.deepEqual(
    tierDecisions(screen({ extra: '{plan === "pro" ? <Portal /> : <Checkout />}' })),
    ['plan === "pro"'],
    "and the same shape decides who gets offered a second subscription to what they already have"
  );

  // The two exemptions, each of which has to keep working or the sweep becomes
  // noise somebody switches off.
  assert.deepEqual(
    tierDecisions(screen({ access: 'return item.access === "pro" ? isPro : isMax;' })),
    [],
    "`access` is spelled out in TOOLKIT above — a constant of ours, not a row from the database"
  );
  assert.deepEqual(
    tierDecisions(screen({ badge: '{isPlan(plan) && (<span>{plan === "pro" ? "Pro" : "Max"}</span>)}' })),
    [],
    "inside isPlan the name really is one of ours, which is the point of asking"
  );

  // And the near-miss of the first exemption, which is how this rule was
  // written the first time. A default is not a domain.
  assert.deepEqual(
    tierDecisions(
      'function W({ currentPlan = "free" }: { currentPlan?: string }) {\n' +
        '  const paying = currentPlan === "pro";\n' +
        "  return paying;\n}"
    ),
    ['currentPlan === "pro"'],
    "`currentPlan = \"free\"` says what to do without one, not what one can be"
  );
});

test("the sweep is looking at the screens, and they have something to look at", () => {
  assert.ok(SCREENS.length > 20, `expected the app and its components, found ${SCREENS.length} files`);
  const compared = SCREENS.filter((f) =>
    new RegExp(`[!=]==\\s*"(?:${PAID.join("|")})"`).test(withoutComments(readFileSync(f, "utf8")))
  );
  assert.ok(compared.length > 0, "no screen compares a plan to a tier at all — this sweep matches nothing");
});

test("no screen decides what a student may use by the name of their plan", () => {
  const guilty: string[] = [];
  for (const file of SCREENS) {
    const found = tierDecisions(withoutComments(readFileSync(file, "utf8")));
    if (found.length) guilty.push(`${relative(ROOT, file)}: ${found.join(", ")}`);
  }
  assert.deepEqual(guilty, [], "each of these answers `no` for a tier sold above the ones listed here");
});

test("isPlan is the list, and the list is not everything", () => {
  assert.deepEqual(PLANS.filter(isPlan), [...PLANS], "a plan this build ships is a plan it can name");
  assert.equal(isPlan(TOMORROW), false);
  assert.equal(isPlan(null), false);
  assert.equal(isPlan(""), false);
});

const TABLES: [string, Record<string, number>][] = [
  ["PLAN_PACK_QUOTA", PLAN_PACK_QUOTA],
  ["PLAN_SOLVE_QUOTA", PLAN_SOLVE_QUOTA],
  ["PLAN_PODCAST_QUOTA", PLAN_PODCAST_QUOTA],
];

test("a tier the feature gate lets through is not then refused for having no allowance", () => {
  // The gate is `planRank(plan) >= planRank(required)` in enforcePlanFeature,
  // and it lets an unrecognised name through deliberately.
  assert.ok(planRank(TOMORROW) >= planRank(STRONGEST), "planRank stopped ranking a new tier above the old ones");

  for (const [name, table] of TABLES) {
    assert.equal(
      quotaFor(table, TOMORROW),
      quotaFor(table, STRONGEST),
      `${name} meters a tier it hasn't heard of as something other than the strongest one it has`
    );
  }

  // The concrete sentence. Free is the one plan whose numbers are the numbers
  // for somebody who has paid nothing, which is what made it the worst possible
  // guess about somebody who has.
  assert.equal(quotaFor(PLAN_PODCAST_QUOTA, "free"), 0, "if recaps ever reach free, this test is telling the wrong story");
  assert.ok(
    quotaFor(PLAN_PODCAST_QUOTA, TOMORROW) > 0,
    "\"You've used all 0 audio recaps for this month\", to somebody who had made none and paid for seven"
  );
});

test("what a plan is metered is still what that plan was sold", () => {
  // The fallback moved; the entries must not have. A table that answered every
  // question with the strongest plan's number would pass the test above and
  // give away the product.
  for (const [name, table] of TABLES) {
    for (const plan of PLANS) {
      assert.equal(quotaFor(table, plan), table[plan], `${name} stopped reading its own row for ${plan}`);
    }
    assert.ok(
      quotaFor(table, PLANS[0]) <= quotaFor(table, STRONGEST),
      `${name} sells the free plan more than the top one`
    );
  }
});
