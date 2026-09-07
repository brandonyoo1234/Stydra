/**
 * A screen may only wall on the plan when the plan decides what it draws.
 *
 * `<PlanUnknown>` is a full-screen "we couldn't check your plan", with a Retry
 * and nothing else. It is the right answer for /deepdive and /podcast, where
 * the plan is the whole question — free gets a paywall, paid gets the feature,
 * and a screen that does not know which cannot honestly draw either one.
 *
 * It was the wrong answer on /voice-tutor, and had been since `5f32415` made
 * the tutor free for ten replies a month. From that commit on, nothing on that
 * screen read `plan`: the meter is drawn off `usage`, the upsell fires off
 * `usage.used >= usage.quota`, and the transcript, the microphone and the
 * subject menu never asked. The `plan === null` gate outlived the last thing
 * behind it, so a profile read that flaked — one dropped request against one
 * table — put a wall in front of a free feature, and the paid traffic this app
 * is buying lands on exactly that screen.
 *
 * The rule these tests hold is the general form of that, because the same gate
 * can be pasted onto the next free screen tomorrow:
 *
 *  1. A `plan === null` wall has to be paid for by a second reading of `plan`
 *     in the same file. One use of a value is not a decision.
 *  2. Not knowing *who* is here is still worth a wall — there is no quota to
 *     spend and no packs to list — so /voice-tutor's surface is gated on the
 *     session instead, and that is what it must stay gated on.
 *  3. The plan is read once per visit, and its failure stops nothing else.
 *
 * Source-scanning, with everything that costs: these assert about text, and
 * text can be arranged to satisfy them while the screen does something else.
 * Each one was checked by making the change it exists to catch and watching it
 * fail; the four mutations and their results are in the commit that added this
 * file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Every page under app/ that renders the wall, path → comment-free source. */
function wallScreens(): Map<string, string> {
  const out = new Map<string, string>();
  for (const rel of readdirSync("app", { recursive: true }) as string[]) {
    if (!rel.endsWith(".tsx")) continue;
    const source = withoutComments(src(`app/${rel}`));
    if (source.includes("<PlanUnknown")) out.set(`app/${rel}`, source);
  }
  return out;
}

/**
 * Whether `plan` decides anything here beyond the wall itself.
 *
 * The state declaration and the `usePlanRefresh(userId, plan, …)` argument are
 * both uses that read the value without asking anything of it, and so is the
 * `plan === null` gate under test — a wall cannot be its own justification.
 * What is left is comparisons against a plan *name* and calls that rank or
 * price one: `plan === "free"`, `planRank(plan)`, `quotaFor(q, plan)`.
 */
function decidesOnPlan(source: string): boolean {
  const withoutWall = source.replaceAll(/\bplan\s*===\s*null\b/g, "");
  return /\bplan\s*(===|!==)\s*["'`]/.test(withoutWall)
    || /\b(?:planRank|quotaFor)\s*\([^)]*\bplan\b/.test(withoutWall);
}

test("the wall screens are found at all", () => {
  // The three assertions below are all "for each screen that…", and a walk
  // that found nothing satisfies every one of them.
  const found = [...wallScreens().keys()].sort();
  assert.deepEqual(found, ["app/deepdive/page.tsx", "app/podcast/page.tsx", "app/voice-tutor/page.tsx"],
    "the set of screens behind a plan wall changed; this file's rule needs reading against the new one");
});

test("a plan wall is only allowed where the plan decides the screen", () => {
  for (const [path, source] of wallScreens()) {
    if (!/\bplan\s*===\s*null\b/.test(source)) continue;
    assert.ok(decidesOnPlan(source),
      `${path} hides itself behind an unreadable plan but never asks the plan anything — that is a wall in front of a feature nobody is being charged for`);
  }
});

test("the tutor's wall is gated on the session, not the plan", () => {
  const source = wallScreens().get("app/voice-tutor/page.tsx");
  assert.ok(source, "the tutor stopped importing PlanUnknown; this test is now guarding nothing");
  assert.doesNotMatch(source, /\bplan\s*===\s*null\b/,
    "the tutor is walled on the plan again, and nothing on it reads the plan");
  // One wall, and the `if (…)` immediately above it asks about the session.
  assert.equal(source.split("<PlanUnknown").length - 1, 1, "more than one wall on the tutor");
  const at = source.indexOf("<PlanUnknown");
  const guard = source.slice(source.lastIndexOf("if (", at), at);
  assert.match(guard, /\buserId\s*===\s*null\b/,
    `the tutor's wall is no longer gated on the session read: ${JSON.stringify(guard.trim())}`);
});

test("the tutor reads the plan once, and a failed read stops nothing", () => {
  const source = wallScreens().get("app/voice-tutor/page.tsx")!;
  // `readAllowance` reads the plan itself to know what to compare a count
  // against and hands it back — see lib/usage-month.ts. Calling `readPlan`
  // first is a second round trip to the same row, and it was the one whose
  // failure walled the screen.
  assert.doesNotMatch(source, /\breadPlan\s*\(/, "the tutor reads the profile twice again");
  assert.match(source, /\bplan:\s*p\b/, "the tutor no longer takes the plan from readAllowance");
  // Everything after the plan comes back has to still run. The subject menu is
  // the load-bearing one: a tutor that does not know what the student is
  // studying is a tutor with nothing to teach.
  const from = source.indexOf("readAllowance(");
  const to = source.indexOf("readOwnedAndShared", from);
  assert.ok(from > 0 && to > from, "the tutor's packs read no longer follows its allowance read");
  // `if (!alive) return;` is the unmount guard after every await and is not a
  // decision about anything; it is dropped so that what is left is the shape
  // being ruled out — a `return` taken because an answer came back wrong.
  const between = source.slice(from, to).replaceAll(/if\s*\(!alive\)\s*return;/g, "");
  assert.doesNotMatch(between, /\breturn\s*;/,
    "a bare return sits between the plan read and the packs read: an unreadable plan takes the subject menu down with it");
});
