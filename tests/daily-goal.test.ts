/**
 * The daily-goal ring, and the count behind it.
 *
 * This is the one place the app tells a student their effort today counted, so
 * every way it can be wrong is a way to lose the person it exists to keep. Both
 * screens used to compute `Math.max(10, reviewed + due)` and call that a goal:
 * clear a three-card queue and you were shown 3/10, no celebration, for
 * finishing everything the app asked of you.
 *
 * The count underneath it had three of its own: it returned 0 whenever
 * localStorage was blocked (Safari private mode), so a real review session
 * showed an empty ring; its key is date-stamped, so it left one dead key per
 * study day, forever, in the 5 MB store it shares with the auth session; and
 * the key belonged to the browser rather than to the student, so on a school
 * computer the second person to sign in that day opened a ring already full of
 * someone else's work — and never saw their own streak badge, because the
 * account before them had claimed it once and forever.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  claimMilestoneOnce,
  dailyGoal,
  getReviewedToday,
  incrementReviewedToday,
  todayKey,
  MIN_DAILY_GOAL,
} from "../lib/daily";

// ── The goal ───────────────────────────────────────────────────────────────

test("clearing a small queue is a finished day, not 30% of one", () => {
  const done = dailyGoal(3, 0);
  assert.equal(done.goal, 3);
  assert.equal(done.progress, 100);
  assert.equal(done.met, true);
});

test("the ring fills as the queue empties", () => {
  const steps = [dailyGoal(0, 8), dailyGoal(4, 4), dailyGoal(8, 0)];
  assert.deepEqual(steps.map((s) => s.progress), [0, 50, 100]);
  assert.deepEqual(steps.map((s) => s.goal), [8, 8, 8]);
  assert.deepEqual(steps.map((s) => s.met), [false, false, true]);
});

test("a backlog is reported honestly rather than rounded up", () => {
  const s = dailyGoal(20, 180);
  assert.equal(s.goal, 200);
  assert.equal(s.progress, 10);
  assert.equal(s.met, false);
});

test("cards still due are never a met goal, however many were reviewed", () => {
  for (const reviewed of [1, 10, 50, 500]) {
    const s = dailyGoal(reviewed, 1);
    assert.equal(s.met, false, `${reviewed} reviewed, 1 due`);
    assert.ok(s.progress !== null && s.progress < 100, `${reviewed} reviewed, 1 due`);
  }
});

test("a day with nothing scheduled gets the floor, not a division by zero", () => {
  const s = dailyGoal(0, 0);
  assert.equal(s.goal, MIN_DAILY_GOAL);
  assert.equal(s.progress, 0);
  assert.equal(s.met, false, "nothing done is not a finished day");
});

test("the floor never inflates a real workload", () => {
  for (let due = 1; due <= 20; due++) {
    const s = dailyGoal(0, due);
    assert.equal(s.goal, due, `${due} due`);
  }
});

test("progress is a whole percentage inside 0–100", () => {
  for (const [r, d] of [[0, 0], [1, 2], [7, 3], [999, 1], [1, 999], [3, 0]]) {
    const s = dailyGoal(r, d);
    assert.ok(s.progress !== null, `${r}/${d}: a counted queue lost its fraction`);
    assert.ok(Number.isInteger(s.progress), `${r}/${d}: ${s.progress}`);
    assert.ok(s.progress >= 0 && s.progress <= 100, `${r}/${d}: ${s.progress}`);
  }
});

test("junk in the count of what's done can't produce a NaN ring", () => {
  // The numerator is a localStorage counter, so anything at all can be written
  // over it. Nothing done is the honest reading of a counter that can't be
  // read, and the queue behind it was still counted — so there is still a ring
  // and it is still a whole percentage.
  for (const [r, d] of [[NaN, 5], [-4, 5], [Infinity, 2], [NaN, 0]]) {
    const s = dailyGoal(r, d);
    assert.ok(Number.isInteger(s.progress) && Number.isInteger(s.goal), `${r}/${d}`);
    assert.ok(s.goal !== null && s.goal > 0, `${r}/${d}: goal ${s.goal}`);
  }
});

test("junk in the queue draws no ring at all rather than a full one", () => {
  // The denominator is not symmetric with the numerator, and the asymmetry is
  // the whole point: this is the side where being wrong is flattering. NaN, a
  // negative and an infinity were each flattened to 0 — "nothing left to do",
  // which this function reads as a day finished. See
  // tests/unknown-queue-ring.test.ts for what that put on the screen.
  for (const d of [NaN, -4, Infinity, -Infinity]) {
    const s = dailyGoal(5, d);
    assert.equal(s.goal, null, `${d} due: a target came out of junk`);
    assert.equal(s.progress, null, `${d} due: a fraction came out of junk`);
    assert.equal(s.met, false, `${d} due: junk closed the day`);
  }
});

// ── The count ──────────────────────────────────────────────────────────────

/** A localStorage that behaves, plus a switch to make it behave like Safari's private mode. */
function fakeStorage() {
  const map = new Map<string, string>();
  let blocked = false;
  const store = {
    get length() {
      if (blocked) throw new Error("SecurityError");
      return map.size;
    },
    key(i: number) {
      if (blocked) throw new Error("SecurityError");
      return [...map.keys()][i] ?? null;
    },
    getItem(k: string) {
      if (blocked) throw new Error("SecurityError");
      return map.get(k) ?? null;
    },
    setItem(k: string, v: string) {
      if (blocked) throw new Error("QuotaExceededError");
      map.set(k, v);
    },
    removeItem(k: string) {
      if (blocked) throw new Error("SecurityError");
      map.delete(k);
    },
  };
  return { store, map, block: (on: boolean) => { blocked = on; } };
}

let fake: ReturnType<typeof fakeStorage>;

beforeEach(() => {
  fake = fakeStorage();
  (globalThis as { localStorage?: unknown }).localStorage = fake.store;
  // The blocked-storage fallback is module state and outlives a test. One
  // successful write is what clears it in the product, so use that rather than
  // letting a test inherit the previous one's private-mode session.
  incrementReviewedToday("reset");
  fake.map.clear();
});

/** Two students who share a computer. Real UUID shape: hyphens, no "::". */
const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

/** Where Alice's count for today actually lives. Pins the wire format. */
function aliceToday(): string {
  return `stydra-reviewed-${todayKey()}::${ALICE}`;
}

test("a review is counted and survives a reload", () => {
  assert.equal(incrementReviewedToday(ALICE, 1), 1);
  assert.equal(incrementReviewedToday(ALICE, 1), 2);
  assert.equal(getReviewedToday(ALICE), 2);
  assert.equal(fake.map.get(aliceToday()), "2");
});

test("blocked storage still counts this session's reviews", () => {
  fake.block(true);
  assert.equal(incrementReviewedToday(ALICE, 1), 1, "a real review reported as none done");
  assert.equal(incrementReviewedToday(ALICE, 1), 2);
  assert.equal(getReviewedToday(ALICE), 2, "the ring reads empty after a study session");
});

test("a session counted in memory yields to storage once it works again", () => {
  fake.block(true);
  incrementReviewedToday(ALICE, 5);
  fake.block(false);
  fake.map.set(aliceToday(), "12");
  assert.equal(getReviewedToday(ALICE), 12);
});

test("yesterday's keys don't pile up forever", () => {
  for (const day of ["2026-07-01", "2026-07-02", "2026-07-03", "2025-01-01"]) {
    fake.map.set(`stydra-reviewed-${day}::${ALICE}`, "9");
  }
  fake.map.set("stydra-theme", "dark");
  fake.map.set(`stydra-milestone-7::${ALICE}`, "1");

  incrementReviewedToday(ALICE, 1);

  const left = [...fake.map.keys()].filter((k) => k.startsWith("stydra-reviewed-"));
  assert.deepEqual(left, [aliceToday()]);
  assert.equal(fake.map.get("stydra-theme"), "dark", "pruned an unrelated key");
  assert.equal(fake.map.get(`stydra-milestone-7::${ALICE}`), "1", "pruned a milestone");
});

test("pruning several old days removes all of them, not every other one", () => {
  // Removing while walking by index skips entries — the classic version of this bug.
  for (let d = 1; d <= 10; d++) {
    fake.map.set(`stydra-reviewed-2026-06-${String(d).padStart(2, "0")}::${ALICE}`, "1");
  }
  incrementReviewedToday(ALICE, 1);
  const left = [...fake.map.keys()].filter((k) => k.startsWith("stydra-reviewed-"));
  assert.deepEqual(left, [aliceToday()]);
});

test("a tampered count reads as zero rather than poisoning the ring", () => {
  for (const junk of ["abc", "-5", "", "NaN", "1e400"]) {
    fake.map.set(aliceToday(), junk);
    const n = getReviewedToday(ALICE);
    assert.ok(Number.isInteger(n) && n >= 0, `${junk} → ${n}`);
  }
});

test("today's count is read for today, not whatever was written last", () => {
  fake.map.set(`stydra-reviewed-2026-07-01::${ALICE}`, "40");
  assert.equal(getReviewedToday(ALICE), 0);
});

// ── One computer, two students ─────────────────────────────────────────────

test("two students sharing a computer keep their own counts", () => {
  incrementReviewedToday(ALICE, 7);
  // Bob signs in after Alice signs out. Signing out clears the Supabase
  // session and nothing this app wrote, so an unscoped count would greet him
  // with seven reviews he didn't do — and a ring that says his day is done.
  assert.equal(getReviewedToday(BOB), 0, "Bob inherited Alice's day");
  incrementReviewedToday(BOB, 2);
  assert.equal(getReviewedToday(ALICE), 7, "Bob's session overwrote Alice's count");
  assert.equal(getReviewedToday(BOB), 2);
});

test("pruning old days never touches the other student's count", () => {
  fake.map.set(`stydra-reviewed-2026-07-01::${BOB}`, "9");
  fake.map.set(`stydra-reviewed-${todayKey()}::${BOB}`, "4");
  // Alice studying today sweeps her own stale days. Deleting Bob's is the same
  // bug pointed the other way: his ring resets to zero mid-session.
  incrementReviewedToday(ALICE, 1);
  assert.equal(fake.map.get(`stydra-reviewed-${todayKey()}::${BOB}`), "4");
  assert.equal(fake.map.get(`stydra-reviewed-2026-07-01::${BOB}`), "9");
});

test("the in-memory fallback is per student too", () => {
  fake.block(true);
  incrementReviewedToday(ALICE, 3);
  assert.equal(getReviewedToday(BOB), 0, "Bob was handed Alice's in-memory count");
  assert.equal(getReviewedToday(ALICE), 3);
});

test("a milestone one student claimed is still there for the next", () => {
  assert.equal(claimMilestoneOnce(ALICE, 7), true);
  assert.equal(claimMilestoneOnce(ALICE, 7), false, "Alice was congratulated twice");
  // Bob reaching seven days on the same computer used to get nothing at all:
  // the claim is once per key, forever, and the key wasn't his.
  assert.equal(claimMilestoneOnce(BOB, 7), true, "Bob's seven-day streak passed in silence");
  assert.equal(claimMilestoneOnce(BOB, 3), true);
});

test("a milestone claim survives a reload, and blocked storage claims nothing", () => {
  assert.equal(fake.map.get(`stydra-milestone-7::${ALICE}`), undefined);
  claimMilestoneOnce(ALICE, 7);
  assert.equal(fake.map.get(`stydra-milestone-7::${ALICE}`), "1");
  fake.block(true);
  // Private mode can't remember a claim, so it must not spend one either —
  // returning true here fires the confetti on every single dashboard load.
  assert.equal(claimMilestoneOnce(BOB, 7), false);
});

test("no signed-in student means nothing is counted or claimed", () => {
  // The window between mount and the session resolving. Writing to a shared
  // key here is the whole bug, so these are no-ops rather than fallbacks.
  for (const nobody of [null, undefined, ""]) {
    assert.equal(getReviewedToday(nobody), 0);
    assert.equal(incrementReviewedToday(nobody, 1), 0);
    assert.equal(claimMilestoneOnce(nobody, 7), false);
  }
  assert.deepEqual([...fake.map.keys()], [], "wrote to a browser-wide key");
});

test("keys left by the version before this one are cleaned up, once", () => {
  fake.map.set(`stydra-reviewed-${todayKey()}`, "40");
  fake.map.set("stydra-reviewed-2026-07-01", "9");
  fake.map.set("stydra-milestone-7", "1");

  // Unscoped, so there is no telling whose they were — and every account on
  // the machine reads them. Alice's first review today clears them out.
  assert.equal(getReviewedToday(ALICE), 0, "read a browser-wide count as her own");
  incrementReviewedToday(ALICE, 1);

  assert.deepEqual([...fake.map.keys()], [aliceToday()]);
  assert.equal(claimMilestoneOnce(ALICE, 7), true, "a legacy claim silenced her badge");
});
