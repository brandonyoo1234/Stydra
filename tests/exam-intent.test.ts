/**
 * The exam date that is answered on one screen and written on another.
 *
 * Onboarding asks "when is your exam?" before there is a pack to attach the
 * answer to — `exam_dates` is keyed (user_id, pack_id) — so the answer waits in
 * this browser and lands on the first pack /upload saves. That gap is the whole
 * risk, and none of it is visible in a type check:
 *
 *  - the wait has no upper bound, so a date can go by while it is parked;
 *  - it is written on the shared school computer this app keeps being written
 *    for, where the next student must not inherit somebody else's deadline;
 *  - a browser that silently drops writes turns "we kept it" into a lie, and
 *    the screen only claims to have kept it when it did.
 *
 * A date behind today is the one that costs something. `studyPlanDays` counts
 * backwards from it and the pack page's countdown counts down to it, so an
 * exam already sat produces a plan for no days and a countdown at zero — see
 * tests/plan-for-an-exam-already-sat.test.ts.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { EXAM_INTENT_KEY, clearExamIntent, readExamIntent, saveExamIntent } from "../lib/exam-intent";
import { scopedKey } from "../lib/user-scope";
import { forgetAccount } from "../lib/store-sweep";
import { localDateKey } from "../lib/dates";

const USER = "8f14e45f-ceea-467a-9f4d-4e0b3f0a1a11";
const OTHER = "b1946ac9-2eb1-4a7d-9c6e-9f1a7a2b3c4d";
const MINE = scopedKey(EXAM_INTENT_KEY, USER)!;

/** Relative to today, because "past" and "ahead" are the only dates this file has opinions about. */
function daysFromNow(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return localDateKey(d);
}

const SOON = daysFromNow(14);
const GONE = daysFromNow(-1);

/** Node has no Web Storage. `fail` is the private window and the full disk. */
function installStorage(): { store: Map<string, string>; fail: (on: boolean) => void } {
  const store = new Map<string, string>();
  let failing = false;
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failing) throw new DOMException("quota", "QuotaExceededError");
      store.set(k, String(v));
    },
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return { store, fail: (on) => void (failing = on) };
}

let storage = installStorage();
beforeEach(() => {
  storage = installStorage();
});

test("the date given at onboarding is the date the first pack gets", () => {
  assert.equal(saveExamIntent(USER, SOON), true);
  assert.equal(storage.store.get(MINE), SOON, "under this account's key, not a shared one");
  assert.equal(readExamIntent(USER), SOON);
});

test("the next student on the same computer does not inherit the exam", () => {
  saveExamIntent(USER, SOON);

  assert.equal(readExamIntent(OTHER), null);
  assert.equal(readExamIntent(USER), SOON, "and the first student still has theirs");
});

test("an exam already sat is refused rather than parked", () => {
  assert.equal(saveExamIntent(USER, GONE), false);
  assert.equal(storage.store.size, 0);
});

test("a date that goes by while it waits is dropped, not written", () => {
  // The unbounded wait: answered on the 3rd, tab closed, back in May. Planted
  // directly because `saveExamIntent` is what refuses to create this state.
  storage.store.set(MINE, GONE);

  assert.equal(readExamIntent(USER), null);
  assert.equal(storage.store.has(MINE), false, "and it is not left to be re-read next time");
});

test("anything that isn't a day is not a date", () => {
  for (const junk of ["", "tomorrow", "2026", "03/04/2026"]) {
    assert.equal(saveExamIntent(USER, junk), false, junk);
  }
  assert.equal(storage.store.size, 0);
});

test("a browser that won't hold it says so", () => {
  // Onboarding reads the answer: the student is never told the date is kept by
  // a store that threw the write away. /upload asks again where the pack is.
  storage.fail(true);
  assert.equal(saveExamIntent(USER, SOON), false);
});

test("signed out with no account, there is nowhere to put it", () => {
  assert.equal(saveExamIntent(null, SOON), false);
  assert.equal(storage.store.size, 0);
  assert.equal(readExamIntent(null), null);
});

test("the write that consumes it clears it, so it lands on one pack only", () => {
  saveExamIntent(USER, SOON);
  clearExamIntent(USER);

  assert.equal(readExamIntent(USER), null);
  assert.equal(storage.store.has(MINE), false);
});

test("deleting the account takes the exam with it", () => {
  saveExamIntent(USER, SOON);
  saveExamIntent(OTHER, SOON);

  forgetAccount(USER);

  assert.equal(readExamIntent(USER), null);
  assert.equal(readExamIntent(OTHER), SOON, "the other account on this device is untouched");
});
