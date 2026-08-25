/**
 * An unconfigured deployment is today's product, exactly.
 *
 * Everything R16 added is one environment variable away from being nothing:
 * `NEXT_PUBLIC_UPGRADE_NUDGE_AT` moves when the upgrade panel appears and turns
 * on a line under the packs meter, and with the variable unset both of those
 * are what they were before it existed — the panel at three packs, no line at
 * all. That is the acceptance criterion, and it is worth pinning because the
 * two halves fail differently: the threshold falls back to a *number*, and the
 * pre-wall line hangs off whether anything was *said*, so a fallback that
 * confused the two would ship a new sentence to every free account on a deploy
 * that asked for nothing.
 *
 * The environment is fixed at build time in the browser (see
 * `lib/pixel-boot.ts` for why the read has the shape it has), which is why the
 * parsing lives in a function taking a string: a test can put every value a
 * hand-typed Vercel field could hold through it, and the deployment read is
 * then one line with nothing in it to get wrong.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  NUDGE_AT_DEFAULT,
  lastFreePackShows,
  nudgeApplies,
  nudgeThreshold,
  nudgeThresholdFrom,
  nudgeTimingConfigured,
} from "../lib/upgrade-nudge";
import { PLANS, PLAN_PACK_QUOTA } from "../lib/plan";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

test("nothing configured is the threshold this app has always asked at", () => {
  assert.equal(NUDGE_AT_DEFAULT, 3);
  // The value an unset variable actually arrives as, and the values a field
  // filled in badly arrives as. Every one of them is "nobody decided".
  for (const raw of [undefined, null, "", "  ", "two", "2.5", "0", "-1", "NaN", "1e3x"]) {
    assert.equal(
      nudgeThresholdFrom(raw),
      NUDGE_AT_DEFAULT,
      `${JSON.stringify(raw)} moved the upgrade ask`,
    );
  }
});

test("a threshold that was configured is the threshold that is used", () => {
  assert.equal(nudgeThresholdFrom("1"), 1);
  assert.equal(nudgeThresholdFrom("2"), 2);
  assert.equal(nudgeThresholdFrom(" 5 "), 5);
  // And it reaches the question the panel is drawn on, rather than stopping at
  // a number nothing reads.
  assert.equal(nudgeApplies("free", 2, nudgeThresholdFrom("2")), true);
  assert.equal(nudgeApplies("free", 2, nudgeThresholdFrom(undefined)), false);
});

test("this process has no override, and so behaves like today", () => {
  // Guarding the assumption the two lines below are worth anything under: if a
  // future test runner sets it, this says so instead of passing vacuously.
  assert.equal(process.env.NEXT_PUBLIC_UPGRADE_NUDGE_AT, undefined);
  assert.equal(nudgeThreshold(), NUDGE_AT_DEFAULT);
  assert.equal(nudgeTimingConfigured(), false);
});

test("with nothing configured, no account is shown the pre-wall line", () => {
  const quota = PLAN_PACK_QUOTA.free;
  for (const plan of [...PLANS, "ultra-2027"]) {
    for (let used = 0; used <= quota; used++) {
      assert.equal(
        lastFreePackShows(plan, used, quota, false),
        false,
        `"${plan}" at ${used}/${quota} was sold to by an unconfigured deploy`,
      );
    }
  }
});

test("configured, it is the last free pack and nothing else", () => {
  const quota = PLAN_PACK_QUOTA.free;
  assert.ok(quota >= 2, "lib/plan.ts free packs quota is too small for this to mean anything");
  for (let used = 0; used <= quota; used++) {
    assert.equal(
      lastFreePackShows("free", used, quota, true),
      quota - used === 1,
      `free at ${used}/${quota}`,
    );
  }
  // Nothing that is paying for a plan, whether or not this build knows its
  // name — the reason this asks the plan and not the ceiling.
  for (const plan of [...PLANS.filter((p) => p !== "free"), "ultra-2027"]) {
    assert.equal(lastFreePackShows(plan, quota - 1, quota, true), false, `"${plan}" was sold an upgrade`);
  }
  // And not before an answer has arrived: null is "we don't know yet".
  assert.equal(lastFreePackShows(null, quota - 1, quota, true), false);
  // An unlimited plan reaches this as an infinite ceiling, which is never one
  // away from anything.
  assert.equal(lastFreePackShows("free", 0, Infinity, true), false);
  assert.equal(lastFreePackShows("free", Number.NaN, quota, true), false);
});

test("the pre-wall line is drawn from the meter's own numbers, on every screen that draws one", () => {
  // The component is the one place the sentence exists, and it must not be
  // able to appear on a screen that never read an allowance: it takes the same
  // `used`/`quota` the meter beside it was given, so a screen with no number
  // cannot render it at all.
  const comp = withoutComments(src("components/LastFreePack.tsx"));
  assert.match(comp, /lastFreePackShows\(plan, used, quota, nudgeTimingConfigured\(\)\)/);
  // Reported before the early return, like every other surface that shows a
  // price — tests/funnel-wiring.test.ts is the general form of this.
  assert.ok(
    comp.indexOf('useFunnelOnce("upgrade_shown"') < comp.indexOf("if (!shows) return null"),
    "the denominator is behind the early return",
  );
  for (const screen of ["app/upload/page.tsx", "app/notes/page.tsx"]) {
    const s = withoutComments(src(screen));
    const meter = s.indexOf("<UsageMeter used={usage.used} quota={usage.quota}");
    assert.ok(meter !== -1, `${screen} no longer draws a packs meter`);
    const line = s.indexOf("<LastFreePack ");
    assert.ok(line > meter, `${screen} draws the upgrade line somewhere other than under its meter`);
    // Both screens hold the plan the profile row reports, rather than reading
    // the free plan off a finite ceiling.
    assert.match(s, /plan: userPlan/, `${screen} doesn't read the plan it sells against`);
  }
});
