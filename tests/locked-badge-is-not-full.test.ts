/**
 * A badge that is locked does not also say it is finished.
 *
 * /profile draws each achievement as one card, and the card speaks twice about
 * the same fact. Visually it is the icon and the frame: unlocked gets the
 * badge's own emoji, the primary border and a ✓; locked gets 🔒, greyed, on the
 * plain background. To a screen reader it is an `sr-only` "Unlocked" / "Locked"
 * in the same row. And *only on the locked card* there is a third saying — the
 * `{!done && …}` arm — a progress bar and the percentage printed under it.
 *
 * `achievementProgress` was `Math.min(100, Math.round((value / goal) * 100))`,
 * so it reached a hundred while the badge was still locked. It needs no more
 * than `value / goal >= 0.995`: a student with 249 flashcards saw the "📚 250
 * flashcards" badge padlocked, greyed, announced as "Locked", above a bar
 * filled end to end and the caption "100%". Anyone between 995 and 999 cards
 * saw the same on the 1000-card badge. Neither is an unusual library to own,
 * and the contradiction is between two claims an inch apart on one card.
 *
 * The rule this file holds is not "the two goals that trip it were patched".
 * It is: **a hundred percent is what unlocking looks like, and nothing else
 * is.** `achievementProgress` returns 100 exactly where `isUnlocked` is true —
 * read off the same call the padlock is drawn from — and below that it floors,
 * because at any goal of 200 or more there is a value one short that rounds up,
 * so a badge added later would bring the contradiction back with it.
 *
 * Checked from both ends. On the source: the lock and the bar are drawn from
 * one set of stats, and the percentage is what the locked arm renders — so the
 * two sayings this file makes agree are the two the screen actually prints. On
 * the arithmetic: a seeded corpus of stats weighted onto every badge's
 * boundary, where `progress === 100` and `isUnlocked` must answer alike, the
 * bar may never claim more than has been done, and the corpus is required to
 * contain the cases the old rounding got wrong — otherwise a generator that
 * drifted off the boundary would pass this in silence.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ACHIEVEMENTS,
  achievementProgress,
  isUnlocked,
  type Achievement,
  type AchievementStats,
} from "../lib/achievements";
import { src, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PROFILE = withoutComments(src("app/profile/page.tsx"));

// ── the premise: what the card actually prints ─────────────────────────────

/**
 * The two bindings the achievement card is built from, lifted out of the page.
 *
 * Only the parts that ARE the rule are named: which function each binding
 * calls and which stats object it is called on. The binding names themselves
 * come back as values rather than being written into the pattern, so renaming
 * `done` or `prog` — or moving the whole strip — cannot fail this file for a
 * screen that is still correct.
 */
function cardBindings() {
  const lock = /const (\w+) = isUnlocked\(a, (\w+)\);/.exec(PROFILE);
  const bar = /const (\w+) = achievementProgress\(a, (\w+)\);/.exec(PROFILE);
  assert.ok(lock, "/profile no longer draws a badge's lock from isUnlocked");
  assert.ok(bar, "/profile no longer draws a badge's bar from achievementProgress");
  return { locked: lock[1], lockStats: lock[2], progress: bar[1], progStats: bar[2] };
}

test("the padlock and the bar on one card read one set of numbers", () => {
  // If they were computed from two different objects, "locked" and "100%"
  // could disagree without either function being wrong, and no rule about
  // `achievementProgress` alone could save the card.
  const { lockStats, progStats } = cardBindings();
  assert.equal(lockStats, progStats);
});

test("the percentage is what the locked arm of the card renders", () => {
  const { locked, progress } = cardBindings();

  const arm = PROFILE.indexOf(`{!${locked} && (`);
  assert.notEqual(arm, -1, `nothing on /profile is drawn only when ${locked} is false`);

  // From the `(` that opens the arm to its matching `)`, strings stepped over.
  const open = PROFILE.indexOf("(", arm);
  const body = PROFILE.slice(open, closeParen(PROFILE, open));

  // Twice: the width of the filled part of the bar, and the number under it.
  // Both are the same claim, and this is the arm a padlock is showing in.
  const drawn = body.split(progress).length - 1;
  assert.ok(drawn >= 2, `the locked card draws ${progress} ${drawn} times, expected the bar and its caption`);
});

// ── the corpus ─────────────────────────────────────────────────────────────

/** Seeded, so a failure names the same account every time it is run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** Which stat an achievement reads, discovered by moving one axis at a time. */
const AXES = ["packs", "totalCards", "mastered", "streak", "xp", "sharedJoined"] as const;
type Axis = (typeof AXES)[number];

const ZERO: AchievementStats = {
  packs: 0, totalCards: 0, mastered: 0, streak: 0, xp: 0, sharedJoined: 0,
};

function axisOf(a: Achievement): Axis {
  const found = AXES.filter((axis) => a.value({ ...ZERO, [axis]: 1 }) === 1);
  assert.equal(found.length, 1, `${a.id} reads ${found.length} stats, expected exactly one`);
  return found[0];
}

/**
 * The offsets from a goal that a case is built at.
 *
 * Weighted hard onto the boundary, because that is where the whole question
 * lives: `Math.round` only lies in the last half percent before the goal, and
 * a corpus of random library sizes would step over that band on every draw.
 * The far values are here so the middle of the bar is exercised too — a rule
 * that only ever saw 0% and 100% would be satisfied by a constant.
 */
function offsets(goal: number): number[] {
  const band = Math.max(1, Math.ceil(goal * 0.005));
  return [
    0, 1, 2, band, band + 1, goal,                    // at or past the goal
    -1, -2, -3, -band, -band - 1, -band + 1,          // just short of it
    -Math.floor(goal / 2), -Math.floor(goal / 4), -goal, -goal - 5,
  ];
}

type Case = { stats: AchievementStats; about: string };

function corpus(): Case[] {
  const next = rng(20260820);
  const cases: Case[] = [];

  // Every badge, at every offset, exactly once — the deterministic spine.
  for (const a of ACHIEVEMENTS) {
    const axis = axisOf(a);
    for (const delta of offsets(a.goal)) {
      const stats: AchievementStats = { ...ZERO };
      // The other axes carry noise so no case is a row of zeroes pretending to
      // be a student; the axis under test is set last and exactly.
      for (const other of AXES) stats[other] = Math.floor(next() * 1200);
      stats[axis] = Math.max(0, a.goal + delta);
      cases.push({ stats, about: `${a.id} at ${axis}=${stats[axis]} (goal ${a.goal})` });
    }
  }

  // Plus ordinary accounts, so the rule is checked away from the boundary too.
  for (let i = 0; i < 240; i++) {
    const stats: AchievementStats = { ...ZERO };
    for (const axis of AXES) {
      // A spread of magnitudes rather than a flat draw: most accounts are
      // small, and the 1000-card badge is only interesting on a large one.
      const scale = [1, 10, 100, 1200][Math.floor(next() * 4)];
      stats[axis] = Math.floor(next() * scale);
    }
    cases.push({ stats, about: `account ${i}: ${JSON.stringify(stats)}` });
  }

  return cases;
}

const CASES = corpus();

// ── the corpus is the corpus this rule needs ───────────────────────────────

test("every stat in the corpus is a count a student could have", () => {
  // Negative or fractional stats would make the rule below vacuous in places
  // no account can reach, and would hide a real hole behind an unreal case.
  for (const { stats, about } of CASES) {
    for (const axis of AXES) {
      assert.ok(Number.isInteger(stats[axis]) && stats[axis] >= 0, `${about}: ${axis} is ${stats[axis]}`);
    }
  }
});

test("the corpus contains the cases the old rounding got wrong", () => {
  // `Math.min(100, Math.round((value / goal) * 100))` — the arithmetic this
  // unit replaced — printed 100 on a badge that had not unlocked. If the
  // generator ever stops producing that shape, this file proves nothing, and
  // it must say so rather than pass.
  const wrong = CASES.flatMap(({ stats, about }) =>
    ACHIEVEMENTS.filter((a) =>
      !isUnlocked(a, stats) && Math.min(100, Math.round((a.value(stats) / a.goal) * 100)) === 100
    ).map((a) => `${a.id} · ${about}`),
  );
  assert.ok(wrong.length >= 8, `only ${wrong.length} cases would have shown a full bar on a locked badge`);

  // And the badges shipping today where that is reachable at all, derived
  // rather than listed: a goal of 200 or more always has a value one short
  // that rounds up. If a goal changes, this names the new set.
  const rounds = ACHIEVEMENTS.filter((a) => Math.round(((a.goal - 1) / a.goal) * 100) === 100);
  assert.ok(rounds.length > 0, "no badge has a goal large enough for the boundary to exist");
  for (const a of rounds) assert.ok(a.goal >= 200, `${a.id} rounds up at a goal of only ${a.goal}`);
});

test("the corpus reaches both sides of every badge, and the middle of the bar", () => {
  for (const a of ACHIEVEMENTS) {
    const unlocked = CASES.filter(({ stats }) => isUnlocked(a, stats)).length;
    const locked = CASES.length - unlocked;
    const partway = CASES.filter(({ stats }) => {
      const p = achievementProgress(a, stats);
      return p > 0 && p < 100;
    }).length;
    assert.ok(unlocked > 0, `${a.id} never unlocks in the corpus`);
    assert.ok(locked > 0, `${a.id} is unlocked in every case`);
    // A badge whose goal is one has no middle — it is earned by the first pack
    // or the first shared pack joined, and its bar is only ever empty or full.
    // The exemption is proved rather than assumed, so it cannot quietly widen.
    if (a.goal > 1) assert.ok(partway > 0, `${a.id} is never drawn part-full`);
    else assert.equal(partway, 0, `${a.id} has a goal of ${a.goal} and a middle`);
  }
});

// ── the rule ───────────────────────────────────────────────────────────────

test("a full bar is what unlocking looks like, and nothing else is", () => {
  for (const { stats, about } of CASES) {
    for (const a of ACHIEVEMENTS) {
      assert.equal(
        achievementProgress(a, stats) === 100,
        isUnlocked(a, stats),
        `${a.id} · ${about}: bar says ${achievementProgress(a, stats)}%, lock says ${isUnlocked(a, stats) ? "unlocked" : "locked"}`,
      );
    }
  }
});

test("the bar is a whole percentage between nothing and all of it", () => {
  for (const { stats, about } of CASES) {
    for (const a of ACHIEVEMENTS) {
      const p = achievementProgress(a, stats);
      assert.ok(Number.isInteger(p), `${a.id} · ${about}: ${p} is not a whole percentage`);
      assert.ok(p >= 0 && p <= 100, `${a.id} · ${about}: ${p} is not a percentage`);
    }
  }
});

test("the bar never claims more of the work than has been done", () => {
  // Integer arithmetic on both sides, so this is the floor of value/goal
  // stated as a property rather than as a second copy of the implementation:
  // the bar is at or under what has been earned, and within one point of it.
  for (const { stats, about } of CASES) {
    for (const a of ACHIEVEMENTS) {
      if (isUnlocked(a, stats)) continue;
      const p = achievementProgress(a, stats);
      const earned = a.value(stats) * 100;
      assert.ok(p * a.goal <= earned, `${a.id} · ${about}: bar at ${p}% is ahead of the work`);
      assert.ok((p + 1) * a.goal > earned, `${a.id} · ${about}: bar at ${p}% is more than a point behind`);
    }
  }
});

test("the bar only ever moves forward, and reaches the end at the goal", () => {
  for (const a of ACHIEVEMENTS) {
    const axis = axisOf(a);
    let previous = -1;
    for (let value = 0; value <= a.goal + 5; value++) {
      const p = achievementProgress(a, { ...ZERO, [axis]: value });
      assert.ok(p >= previous, `${a.id}: bar fell from ${previous}% to ${p}% at ${value}`);
      assert.equal(p === 100, value >= a.goal, `${a.id}: bar reads ${p}% at ${value} of ${a.goal}`);
      previous = p;
    }
  }
});

test("an empty account is at the start of every bar, not the end", () => {
  for (const a of ACHIEVEMENTS) {
    assert.equal(achievementProgress(a, ZERO), 0, a.id);
    assert.equal(isUnlocked(a, ZERO), false, a.id);
  }
});
