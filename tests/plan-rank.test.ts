/**
 * The plan ordering, which two different files used to own separately.
 *
 * It decides two money questions — does this plan clear a feature gate, and
 * which of a user's duplicate profile rows wins — so the edges matter more than
 * the obvious middle. Both fallbacks are deliberate and neither is obvious from
 * reading the call sites, which is exactly why they're pinned here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { planRank } from "../lib/plan";

test("the three plans sort weakest to strongest", () => {
  assert.ok(planRank("free") < planRank("pro"));
  assert.ok(planRank("pro") < planRank("max"));
});

test("a plan name we don't know outranks max", () => {
  // If a tier ever ships above Max, its subscribers must not be locked out of
  // everything until this table catches up. Not recognising a new tier should
  // cost us margin, never cost them what they paid for.
  assert.ok(planRank("ultra") > planRank("max"));
});

test("an absent plan loses to free", () => {
  // Not a tier — an absence. It has to lose to any real row beside it, or a
  // blank duplicate row would beat the paid one.
  for (const absent of [null, undefined, "", 0, {}, []]) {
    assert.ok(
      planRank(absent) < planRank("free"),
      `${JSON.stringify(absent) ?? "undefined"} should rank below free`
    );
  }
});

test("the strongest row wins when a user has duplicates", () => {
  // The reduce that lib/profile.ts and lib/rate-limit.ts both run, in miniature.
  const strongest = (plans: unknown[]) =>
    plans.reduce<string>((best, plan) => {
      const p = typeof plan === "string" && plan ? plan : "free";
      return planRank(p) > planRank(best) ? p : best;
    }, "free");

  assert.equal(strongest(["free", "max"]), "max");
  assert.equal(strongest(["max", "free"]), "max");
  assert.equal(strongest(["free", "pro", "free"]), "pro");
  assert.equal(strongest([null, undefined, ""]), "free");
  assert.equal(strongest([]), "free");
});
