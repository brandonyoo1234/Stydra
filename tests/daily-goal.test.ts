/**
 * The daily-goal ring, and the count behind it.
 *
 * This is the one place the app tells a student their effort today counted, so
 * every way it can be wrong is a way to lose the person it exists to keep. Both
 * screens used to compute `Math.max(10, reviewed + due)` and call that a goal:
 * clear a three-card queue and you were shown 3/10, no celebration, for
 * finishing everything the app asked of you.
 *
 * The count underneath it had two of its own: it returned 0 whenever
 * localStorage was blocked (Safari private mode), so a real review session
 * showed an empty ring; and its key is date-stamped, so it left one dead key
 * per study day, forever, in the 5 MB store it shares with the auth session.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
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
    assert.equal(dailyGoal(reviewed, 1).met, false, `${reviewed} reviewed, 1 due`);
    assert.ok(dailyGoal(reviewed, 1).progress < 100, `${reviewed} reviewed, 1 due`);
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
    assert.ok(Number.isInteger(s.progress), `${r}/${d}: ${s.progress}`);
    assert.ok(s.progress >= 0 && s.progress <= 100, `${r}/${d}: ${s.progress}`);
  }
});

test("junk from storage can't produce a NaN ring", () => {
  for (const [r, d] of [[NaN, 5], [-4, 5], [5, NaN], [5, -4], [NaN, NaN], [Infinity, 2]]) {
    const s = dailyGoal(r, d);
    assert.ok(Number.isInteger(s.progress) && Number.isInteger(s.goal), `${r}/${d}`);
    assert.ok(s.goal > 0, `${r}/${d}: goal ${s.goal}`);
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
});

test("a review is counted and survives a reload", () => {
  assert.equal(incrementReviewedToday(1), 1);
  assert.equal(incrementReviewedToday(1), 2);
  assert.equal(getReviewedToday(), 2);
  assert.equal(fake.map.get(`stydra-reviewed-${todayKey()}`), "2");
});

test("blocked storage still counts this session's reviews", () => {
  fake.block(true);
  assert.equal(incrementReviewedToday(1), 1, "a real review reported as none done");
  assert.equal(incrementReviewedToday(1), 2);
  assert.equal(getReviewedToday(), 2, "the ring reads empty after a study session");
});

test("a session counted in memory yields to storage once it works again", () => {
  fake.block(true);
  incrementReviewedToday(5);
  fake.block(false);
  fake.map.set(`stydra-reviewed-${todayKey()}`, "12");
  assert.equal(getReviewedToday(), 12);
});

test("yesterday's keys don't pile up forever", () => {
  for (const day of ["2026-07-01", "2026-07-02", "2026-07-03", "2025-01-01"]) {
    fake.map.set(`stydra-reviewed-${day}`, "9");
  }
  fake.map.set("stydra-theme", "dark");
  fake.map.set("stydra-milestone-7", "1");

  incrementReviewedToday(1);

  const left = [...fake.map.keys()].filter((k) => k.startsWith("stydra-reviewed-"));
  assert.deepEqual(left, [`stydra-reviewed-${todayKey()}`]);
  assert.equal(fake.map.get("stydra-theme"), "dark", "pruned an unrelated key");
  assert.equal(fake.map.get("stydra-milestone-7"), "1", "pruned a milestone");
});

test("pruning several old days removes all of them, not every other one", () => {
  // Removing while walking by index skips entries — the classic version of this bug.
  for (let d = 1; d <= 10; d++) {
    fake.map.set(`stydra-reviewed-2026-06-${String(d).padStart(2, "0")}`, "1");
  }
  incrementReviewedToday(1);
  const left = [...fake.map.keys()].filter((k) => k.startsWith("stydra-reviewed-"));
  assert.deepEqual(left, [`stydra-reviewed-${todayKey()}`]);
});

test("a tampered count reads as zero rather than poisoning the ring", () => {
  for (const junk of ["abc", "-5", "", "NaN", "1e400"]) {
    fake.map.set(`stydra-reviewed-${todayKey()}`, junk);
    const n = getReviewedToday();
    assert.ok(Number.isInteger(n) && n >= 0, `${junk} → ${n}`);
  }
});

test("today's count is read for today, not whatever was written last", () => {
  fake.map.set("stydra-reviewed-2026-07-01", "40");
  assert.equal(getReviewedToday(), 0);
});
