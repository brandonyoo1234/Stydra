/**
 * The charge that survives "Yes, delete everything".
 *
 * `/api/delete-account` empties every table in lib/account-delete.ts and then
 * deletes the auth user. The subscription is not in any of those tables. It is
 * an agreement on Lemon Squeezy's servers, and this app holds exactly one Lemon
 * Squeezy credential — `LEMONSQUEEZY_WEBHOOK_SECRET`, which verifies deliveries
 * arriving — so there is no call it could make to end one even if the route
 * wanted to. The card keeps being charged $7.99 or $24.99 a month.
 *
 * Which would be an incomplete deletion and not much more, except that the two
 * acts are ordered the wrong way round. The app's only route to cancelling is
 * `profiles.customer_portal_url`: Lemon Squeezy's signed, per-subscription link,
 * written by the webhook and rendered as "Manage billing" in the Subscription
 * card. The deletion destroys the `profiles` row holding it and the auth user
 * needed to sign in and read it. So the press that deletes the account is the
 * last moment the student can reach the button that stops the money, and the
 * Danger Zone answered that press with "Permanently delete your account and all
 * your data. This cannot be undone." A recurring charge is not data, it is not
 * deleted, and "cannot be undone" is true of precisely the half that matters.
 *
 * Section 5 of the Terms sells cancelling and section 16 sells closing the
 * account, as two separate things. This is the screen that had them as one.
 *
 * What is asserted here, in three parts:
 *
 *  1. The premise, measured rather than believed: nothing in this repo can
 *     cancel a subscription. If somebody ever adds an API key and a real cancel
 *     call, this fails and sends them back to the sentence.
 *  2. The rule, over a seeded corpus: the screen goes silent only for a plan it
 *     has actually read and that does not outrank free — and it agrees, case by
 *     case, with the expression UpgradeWall.tsx already uses to decide the same
 *     student is paying. Two screens asking "is money moving here" must not
 *     answer differently, so the wall's own expression is lifted out of its
 *     source and driven over the same corpus rather than restated.
 *  3. Where it is drawn: above the delete control, outside the confirm step,
 *     and never without the portal link beside it. A warning that appears only
 *     after somebody has committed to typing DELETE is a warning delivered at
 *     the wrong end of the decision, and one with no link is a warning about a
 *     page the student can no longer find.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { PLANS, planRank } from "../lib/plan";
import { billingOutlivesDeletion } from "../lib/cancel-first";
import { sources, src, guardsAt, blockEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── 1. the premise ──────────────────────────────────────────────────────────

test("nothing in this repo can cancel a subscription", () => {
  // The whole unit stands on this. A cancel call would need a Lemon Squeezy API
  // key; the only secret named anywhere is the webhook's, which verifies
  // deliveries coming the other way and authorises nothing outbound.
  const named = new Set<string>();
  for (const [, code] of sources()) {
    for (const match of withoutComments(code).match(/LEMONSQUEEZY_[A-Z_]+/g) ?? []) {
      named.add(match);
    }
  }
  assert.deepEqual(
    [...named].sort(),
    ["LEMONSQUEEZY_WEBHOOK_SECRET"],
    "a Lemon Squeezy credential other than the webhook secret exists now — if the " +
      "deletion can cancel a subscription, settings.cancelBillingFirst is wrong",
  );
});

test("the deletion never reaches billing", () => {
  // Both halves of the deletion, read for any sign that billing is part of it.
  for (const file of ["app/api/delete-account/route.ts", "lib/account-delete.ts"]) {
    const code = withoutComments(src(file)).toLowerCase();
    assert.ok(!code.includes("lemonsqueezy"), `${file} now talks to Lemon Squeezy`);
    assert.ok(!code.includes("subscription"), `${file} now names a subscription`);
  }
});

test("the portal link the deletion destroys is the only way to cancel", () => {
  // `customer_portal_url` lives on `profiles`, and `profiles` is in the list of
  // tables the deletion clears. That pairing is the defect; if either half
  // moves, the sentence needs rereading.
  const del = withoutComments(src("lib/account-delete.ts"));
  assert.match(del, /"profiles"/, "the deletion no longer clears profiles");
  const settings = withoutComments(src("app/settings/page.tsx"));
  assert.ok(
    settings.includes("customer_portal_url"),
    "settings no longer reads the portal URL off the profile row",
  );
});

// ── 2. the corpus ───────────────────────────────────────────────────────────

/** Deterministic, so a failure is the same failure on the next run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Shape = "free" | "paid" | "unlisted" | "spelt-oddly" | "unreadable";
type Case = { value: string | null | undefined; shape: Shape };

/**
 * Every shape a `plan` can arrive in, generated rather than listed.
 *
 * `unlisted` is the one that matters most and is the easiest to leave out of a
 * hand-written list: a tier sold through Lemon Squeezy before this build learns
 * its name. `spelt-oddly` is the same column touched by hand in the Supabase
 * dashboard. `unreadable` is a plan read that failed — and it is not one value
 * but several, because /settings holds `plan` as a string and the honest
 * absence has to be passed in from outside it.
 */
function corpus(): Case[] {
  const next = rng(20260820);
  const out: Case[] = [];

  for (const plan of PLANS) {
    out.push({ value: plan, shape: plan === "free" ? "free" : "paid" });
  }

  const LETTERS = "abcdefghijklmnopqrstuvwxyz";
  const SUFFIX = ["", "-annual", "_yearly", "-team", "2", "-eu"];
  const word = () => {
    let s = "";
    for (let i = 0; i < 3 + Math.floor(next() * 6); i++) {
      s += LETTERS[Math.floor(next() * LETTERS.length)];
    }
    return s;
  };
  const seen = new Set<string>();
  while (seen.size < 34) {
    // Half of them built around a name this file does know, because "ultra" and
    // "promax" are the tiers a store actually adds, and a check that matched on
    // a substring would sail through a list of pure nonsense.
    const stem = next() < 0.5 ? word() : `${PLANS[Math.floor(next() * PLANS.length)]}${word()}`;
    const name = `${stem}${SUFFIX[Math.floor(next() * SUFFIX.length)]}`;
    if ((PLANS as readonly string[]).includes(name) || seen.has(name)) continue;
    seen.add(name);
    out.push({ value: name, shape: "unlisted" });
  }

  for (const plan of PLANS) {
    for (const odd of [plan.toUpperCase(), ` ${plan}`, `${plan} `, plan[0].toUpperCase() + plan.slice(1)]) {
      out.push({ value: odd, shape: "spelt-oddly" });
    }
  }

  for (const blank of [null, undefined, "", " ", "\t", "\n", "   ", "\t \n"]) {
    out.push({ value: blank, shape: "unreadable" });
  }

  return out;
}

const CASES = corpus();

test("the corpus exercises every shape a plan arrives in", () => {
  const count = (shape: Shape) => CASES.filter((c) => c.shape === shape).length;
  assert.equal(count("free"), 1, "free is one plan");
  assert.ok(count("paid") >= 2, `only ${count("paid")} plans this build sells`);
  assert.ok(count("unlisted") >= 30, `only ${count("unlisted")} tiers this build hasn't heard of`);
  assert.ok(count("spelt-oddly") >= 8, `only ${count("spelt-oddly")} odd spellings`);
  assert.ok(count("unreadable") >= 6, `only ${count("unreadable")} ways for a read to come back empty`);

  // Distinctness, or "thirty cases" is one case counted thirty times.
  const names = CASES.filter((c) => typeof c.value === "string").map((c) => c.value);
  assert.equal(new Set(names).size, names.length, "the generated names collide");

  // And the answers are not all the same, which is the shape a predicate takes
  // when a mutant has flattened it.
  const answers = new Set(CASES.map((c) => billingOutlivesDeletion(c.value)));
  assert.deepEqual([...answers].sort(), [false, true], "the rule answers only one way");
});

test("the screen goes silent for one shape only: a plan it read, on free", () => {
  for (const { value, shape } of CASES) {
    const warns = billingOutlivesDeletion(value);
    assert.equal(
      warns,
      shape !== "free",
      `${JSON.stringify(value)} (${shape}) — ${warns ? "warned about" : "passed over"}`,
    );
  }
});

test("a plan read that failed is warned about, not read as free", () => {
  // The one direction that costs money. /settings holds `plan` at its initial
  // "free" when the profile read fails, so a rule that treated an absent plan
  // as free would go quiet for exactly the students it could not check.
  for (const { value } of CASES.filter((c) => c.shape === "unreadable")) {
    assert.equal(billingOutlivesDeletion(value), true, JSON.stringify(value));
  }
  // Stated as the rule and not as a list: nothing that isn't a usable string
  // may ever answer false.
  assert.equal(billingOutlivesDeletion(null), true);
  assert.equal(billingOutlivesDeletion(undefined), true);
});

// ── the other screen that asks the same question ────────────────────────────

/**
 * UpgradeWall's own reading of "this person is already paying us", compiled out
 * of its source.
 *
 * Lifted rather than restated for the reason the wall's comment gives: it used
 * to say `currentPlan === "pro"`, which sent a subscriber on a tier this build
 * hasn't heard of to a fresh Max checkout. Both screens are asking whether
 * money is moving, and a paraphrase here would go on passing on the day that
 * expression is rewritten wrongly again.
 */
function wallSaysPaying(): (plan: unknown) => boolean {
  const code = withoutComments(src("components/UpgradeWall.tsx"));
  const match = code.match(/const alreadyPaying\s*=\s*([^;]+);/);
  assert.ok(match, "UpgradeWall no longer computes alreadyPaying");
  const expression = match[1].trim();
  assert.match(expression, /planRank/, "the wall no longer ranks the plan");
  const compiled = new Function(
    "planRank",
    "requiredPlan",
    "currentPlan",
    `return (${expression});`,
  ) as (rank: typeof planRank, required: string, current: unknown) => boolean;
  // requiredPlan "max" is the arm where the wall asks about the viewer's plan
  // at all; on the Pro arm it never reaches the rank.
  return (plan: unknown) => compiled(planRank, "max", plan);
}

test("this screen and the upgrade wall agree about who is paying", () => {
  const paying = wallSaysPaying();

  // The lift is worth nothing if it answers the same for everything.
  const lifted = new Set(CASES.filter((c) => typeof c.value === "string").map((c) => paying(c.value)));
  assert.deepEqual([...lifted].sort(), [false, true], "the lifted expression is constant");

  for (const { value, shape } of CASES) {
    if (shape === "unreadable") continue; // the wall is handed a default; this screen is handed the truth
    assert.equal(
      billingOutlivesDeletion(value),
      paying(value),
      `${JSON.stringify(value)}: the danger zone and the upgrade wall disagree`,
    );
  }
});

// ── 3. where it is drawn ────────────────────────────────────────────────────

const SETTINGS = withoutComments(src("app/settings/page.tsx"));

/** Where a translated sentence is named on the settings page. */
function at(key: string): number {
  const i = SETTINGS.indexOf(`t("settings.${key}")`);
  assert.notEqual(i, -1, `settings.${key} is not named on the page`);
  return i;
}

test("the warning is drawn before the button it is about", () => {
  assert.ok(
    at("cancelBillingFirst") < at("deleteMyAccount"),
    "the billing warning comes after the delete button",
  );
  // And in the Danger Zone rather than beside the Subscription card, where a
  // subscriber reading about their plan is not deciding to leave.
  assert.ok(at("dangerBlurb") < at("cancelBillingFirst"), "it is outside the danger zone");
});

test("the warning does not wait for the confirm step", () => {
  const guards = guardsAt(SETTINGS, at("cancelBillingFirst"));
  assert.ok(
    guards.some((g) => g.includes("billingOutlivesDeletion")),
    `nothing decides when this is shown: ${JSON.stringify(guards)}`,
  );
  assert.ok(
    !guards.some((g) => g.includes("showDeleteConfirm")),
    "the warning only appears once the student has opened the confirm step",
  );
});

test("the warning asks about a plan, not about a default", () => {
  // `plan` alone is its initial "free" under a failed read. The failure has to
  // reach the rule as an absence, which is the only input it can tell apart.
  const guards = guardsAt(SETTINGS, at("cancelBillingFirst"));
  const guard = guards.find((g) => g.includes("billingOutlivesDeletion"));
  assert.ok(guard, "no billingOutlivesDeletion guard");
  assert.match(
    guard,
    /billingOutlivesDeletion\(\s*[^)]*loadFailed/,
    `a failed profile read is passed as a plan: ${guard}`,
  );
});

test("the warning never appears without the portal link", () => {
  // The link is the whole point: it is the page the deletion makes unreachable.
  // So it has to be inside the same conditional block as the sentence — one
  // condition, both or neither, rather than two that can drift apart.
  const decides = SETTINGS.indexOf("billingOutlivesDeletion(");
  assert.notEqual(decides, -1, "the settings page no longer asks about billing");
  const open = SETTINGS.lastIndexOf("{", decides);
  const end = blockEnd(SETTINGS, open);
  const inside = SETTINGS.slice(open, end);

  assert.ok(inside.includes('t("settings.cancelBillingFirst")'), "the sentence is outside the guard");
  assert.ok(inside.includes("managePlanUrl(portalUrl)"), "the portal link is outside the guard");
  // Labelled, and by the name the Subscription card already uses for it, so a
  // student meets the same words in both places.
  assert.ok(inside.includes('t("settings.manageBilling")'), "the link under the warning has no label");
  // And nothing hand-writes the fallback URL next to it.
  assert.ok(!inside.includes("app.lemonsqueezy.com"), "the fallback URL is written out by hand here");
});

test("every locale says it", () => {
  // Parity is checked tree-wide elsewhere; what is checked here is that this
  // sentence is a sentence in each one rather than a placeholder, and that it
  // is not the English left in place. Sinhala is a real audience.
  const en = src("lib/i18n/dictionaries/en.ts").match(/cancelBillingFirst: "([^"]+)"/)?.[1];
  assert.ok(en && en.length > 40, "the English sentence is missing or too short to say this");
  for (const locale of ["es", "fr", "pt", "de", "hi", "zh", "ja", "ko", "si"]) {
    const said = src(`lib/i18n/dictionaries/${locale}.ts`).match(/cancelBillingFirst: "([^"]+)"/)?.[1];
    assert.ok(said, `${locale} has no cancelBillingFirst`);
    assert.notEqual(said, en, `${locale} still holds the English sentence`);
    assert.ok(said.includes("Stydra"), `${locale} doesn't name what the subscription is for`);
  }
});

test("the two documents a buyer reads before paying say it too", () => {
  // The Danger Zone warns the person who is already inside the app. The Terms
  // and the privacy notice are what a buyer reads *before* entering a card,
  // and both used to describe closing an account as the end of the matter:
  // Terms §16 "You may stop using the Service and close your account at any
  // time", privacy §10 "we will deactivate or delete your account". Neither
  // mentioned the standing charge, and the header of lib/cancel-first.ts is
  // the reason that is not a detail — closing the account destroys the only
  // link this app has to the cancellation page.
  for (const doc of ["app/terms/page.tsx", "app/privacy/page.tsx"]) {
    const text = src(doc);
    assert.match(
      text,
      /Closing your account does not cancel a paid subscription/,
      `${doc} still lets closing the account read as the end of the billing`,
    );
    // And it has to point somewhere: a warning with no route out of it is
    // worse than none, because it names a problem and then abandons it.
    assert.match(text, /Manage billing/, `${doc} warns without naming the way to cancel`);
  }
});
