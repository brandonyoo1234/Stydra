/**
 * The plan a student paid for, and whether it is still there tomorrow.
 *
 * A study plan is one metered model call — app/api/study-plan/route.ts counts
 * it against the student's month before it spends anything — and it lived in
 * React state and nowhere else. Leaving the pack screen lost it; coming back
 * the next day, which is the entire premise of a day-by-day plan, showed the
 * Generate button again and charged for a second one.
 *
 * So the contract here is not "a value round-trips through localStorage". It is
 * about time: which day of the plan today is, when a plan has nothing left to
 * say, and the two ways a wrong answer to that costs the student money — a plan
 * thrown away while it was still live, or a spent one restored with a day
 * number that isn't a day.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  clearStudyPlan,
  readStudyPlan,
  saveStudyPlan,
  type StoredPlan,
} from "../lib/study-plan-store";
import { MAX_PLAN_DAYS, studyPlanDays } from "../lib/spaced-repetition";
import { isPlanDayHeading, plainPlan } from "../lib/study-plan-text";
import { scopedKey } from "../lib/user-scope";

const USER = "3f2a1c94-77b1-4e0a-9d3c-2b8e1f6a4d05";
const OTHER = "c8e5d0b2-19af-4c76-8a11-5d3e7b0f9c62";
const PACK = 42;
const KEY = scopedKey(`stydra-study-plan-${PACK}`, USER)!;

/** In the shape the route has answered in since w45: plain lines, a colon after the day. */
const PLAN = "Day 1: Krebs cycle, 30 min.\nDay 2: glycolysis, 30 min.\n\nYou've got this.";

/** Node has no Web Storage, and `fail` is how a full disk is spelled. */
function installStorage(): { store: Map<string, string>; fail: (on: RegExp | null) => void } {
  const store = new Map<string, string>();
  let failOn: RegExp | null = null;
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failOn?.test(k)) throw new DOMException("quota", "QuotaExceededError");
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
  return { store, fail: (on) => void (failOn = on) };
}

let storage = installStorage();
beforeEach(() => {
  storage = installStorage();
});

/**
 * A date `n` whole days after `from`, spelled the way the app stores one.
 *
 * Built out of local calendar parts rather than by adding milliseconds:
 * `getDaysUntilExam` normalises both sides to local midnight precisely because
 * a day is not always 86,400,000 ms, and a fixture that assumes it is would
 * disagree with the code under test twice a year.
 */
function dayAfter(from: Date, n: number): string {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + n);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Where some other pack's plan lives. One key per pack is the point of it. */
function planKey(pack: number, userId: string): string {
  return scopedKey(`stydra-study-plan-${pack}`, userId)!;
}

const MONDAY = new Date(2026, 8, 7, 9, 30);
/** `n` days on from the day the plan was written. */
const laterBy = (n: number) => new Date(2026, 8, 7 + n, 9, 30);

/** A plan written on MONDAY for an exam `daysLeft` days out. */
function written(daysLeft: number, over: Partial<StoredPlan> = {}): StoredPlan {
  return {
    plan: PLAN,
    truncated: false,
    examDate: dayAfter(MONDAY, daysLeft),
    daysLeft,
    ...over,
  };
}

// ── It comes back ──────────────────────────────────────────────────────────

test("the plan a student paid for is still there on the next visit", () => {
  const entry = written(5);
  saveStudyPlan(USER, PACK, entry);

  const back = readStudyPlan(USER, PACK, entry.examDate, MONDAY);
  assert.equal(back?.plan, PLAN);
  assert.equal(back?.day, 1, "the day it was written is day one");
  assert.equal(back?.total, 5);
});

test("the note that a plan was cut short comes back with it", () => {
  // Otherwise the second visit renders a plan that stops on day 4 of 7 as one
  // that meant to, which is the bug PartialAnswer exists to prevent.
  const entry = written(7, { truncated: true });
  saveStudyPlan(USER, PACK, entry);

  assert.equal(readStudyPlan(USER, PACK, entry.examDate, MONDAY)?.truncated, true);
});

test("which day of the plan today is counts up as the exam comes closer", () => {
  const entry = written(6);
  saveStudyPlan(USER, PACK, entry);

  for (const [after, day] of [[0, 1], [1, 2], [3, 4], [5, 6]] as const) {
    assert.equal(
      readStudyPlan(USER, PACK, entry.examDate, laterBy(after))?.day,
      day,
      `${after} days on`,
    );
  }
});

test("the day the student is on is counted from the plan, not from the clock", () => {
  // A plan written a fortnight out covers a week of it, and the fortnight is
  // not what the days are numbered against: read on the following Monday, this
  // is day 8 of a 7-day plan and therefore spent — not "day 8 of 14".
  const entry = written(14);
  saveStudyPlan(USER, PACK, entry);

  assert.equal(readStudyPlan(USER, PACK, entry.examDate, laterBy(6))?.day, 7);
  assert.equal(readStudyPlan(USER, PACK, entry.examDate, laterBy(7)), null);
});

// ── It goes away ───────────────────────────────────────────────────────────

test("a plan with no days left in it is not restored", () => {
  const entry = written(3);
  saveStudyPlan(USER, PACK, entry);

  assert.equal(readStudyPlan(USER, PACK, entry.examDate, laterBy(2))?.day, 3);
  // Day 4 would be the exam itself, and a three-day plan has nothing to say
  // about it. "Day 4 of 3" is the alternative.
  assert.equal(readStudyPlan(USER, PACK, entry.examDate, laterBy(3)), null);
  assert.equal(storage.store.has(KEY), false, "and it stops taking up room");
});

test("a plan for a date the student has since changed is not shown against the new one", () => {
  // Every day in a plan is counted from one date. Against a different exam the
  // numbering is meaningless, and the plan's own content is about the wrong
  // amount of time.
  const entry = written(4);
  saveStudyPlan(USER, PACK, entry);

  assert.equal(readStudyPlan(USER, PACK, dayAfter(MONDAY, 9), MONDAY), null);
  assert.equal(storage.store.has(KEY), false);
});

test("and not even when the arithmetic happens to work out", () => {
  // The date this is stored against is the check. Take it away and what is
  // left is a subtraction, and a subtraction says yes whenever the numbers
  // land in range: a plan written for an exam four days out, read against one
  // two days out, comes back as "day 3 of 4" — a real-looking page of a plan
  // about a different exam, on a day the student has two of.
  const entry = written(4);
  saveStudyPlan(USER, PACK, entry);

  assert.equal(readStudyPlan(USER, PACK, dayAfter(MONDAY, 2), MONDAY), null);
  assert.equal(storage.store.has(KEY), false);
});

test("opening one pack takes back the room the spent plans on the others sit in", () => {
  // This screen is the only thing in the app that ever learns one of these keys
  // is there — and it learns them all at once. Without that, the plan for an
  // exam three months gone is still on disk, in the 5 MB the lecture autosave
  // in lib/notes-draft.ts is competing for.
  const spent = JSON.stringify(written(1));
  for (const pack of [7, 8]) storage.store.set(planKey(pack, USER), spent);
  const unreadable = planKey(9, USER);
  storage.store.set(unreadable, "half a plan, from a version that wrote them differently");
  const live = planKey(11, USER);
  storage.store.set(live, JSON.stringify(written(9)));
  const theirs = planKey(7, OTHER);
  storage.store.set(theirs, spent);

  const entry = written(5);
  saveStudyPlan(USER, PACK, entry);
  assert.equal(
    readStudyPlan(USER, PACK, entry.examDate, laterBy(2))?.day, 3,
    "the pack being opened is unaffected",
  );

  // The other student's spent plan is as spent as this one's. It is still not
  // ours to take, and on the shared computer that is the more destructive half
  // of the same bug as reading it.
  assert.deepEqual([...storage.store.keys()].sort(), [KEY, live, theirs].sort());
});

test("another pack's plan is judged on its own exam, not on this one's", () => {
  // The date check above is what stops a plan being renumbered against an exam
  // it was never written for — but that is *this* pack's exam. Another pack is
  // another subject on another date, and a sweep that reused this date would
  // delete every other plan a student has the moment they opened any pack.
  const other = planKey(11, USER);
  storage.store.set(other, JSON.stringify(written(9)));

  const entry = written(5);
  saveStudyPlan(USER, PACK, entry);
  readStudyPlan(USER, PACK, entry.examDate, MONDAY);

  assert.equal(storage.store.has(other), true, "deleted a chemistry plan because the history exam moved");
});

test("clearing a plan removes it rather than leaving it to expire", () => {
  saveStudyPlan(USER, PACK, written(5));
  clearStudyPlan(USER, PACK);

  assert.equal(storage.store.size, 0);
});

// ── Whose it is ────────────────────────────────────────────────────────────

test("one student's plan is never handed to the next on the same browser", () => {
  const entry = written(5);
  saveStudyPlan(USER, PACK, entry);

  assert.equal(readStudyPlan(OTHER, PACK, entry.examDate, MONDAY), null);
  assert.equal(storage.store.has(KEY), true, "and reading as someone else doesn't delete it");
});

test("one pack's plan is not another pack's", () => {
  const entry = written(5);
  saveStudyPlan(USER, PACK, entry);

  assert.equal(readStudyPlan(USER, PACK + 1, entry.examDate, MONDAY), null);
});

test("no account means no write, rather than a write everyone can read", () => {
  // The session resolves a beat after this screen mounts, and a browser-wide
  // key is the whole bug lib/user-scope.ts exists for.
  for (const nobody of [null, undefined, ""]) {
    saveStudyPlan(nobody, PACK, written(5));
  }
  assert.equal(storage.store.size, 0);
  assert.equal(readStudyPlan(null, PACK, dayAfter(MONDAY, 5), MONDAY), null);
});

// ── The half-loaded screen ─────────────────────────────────────────────────

test("a read before the exam date has arrived doesn't delete the plan", () => {
  // The restore runs while the pack screen is loading, and for the moment
  // before the exam row lands there is no date to judge the plan against. If
  // that moment counted as a mismatch, the plan would be deleted on every
  // single visit — the bug this file exists to fix, dressed as its own fix.
  const entry = written(5);
  saveStudyPlan(USER, PACK, entry);

  assert.equal(readStudyPlan(USER, PACK, null, MONDAY), null);
  assert.equal(readStudyPlan(USER, PACK, "", MONDAY), null);
  assert.equal(storage.store.has(KEY), true, "still there for the read that has a date");
  assert.equal(readStudyPlan(USER, PACK, entry.examDate, MONDAY)?.plan, PLAN);
});

test("a pack whose id hasn't been read yet is not a pack", () => {
  saveStudyPlan(USER, null, written(5));
  assert.equal(storage.store.size, 0);
  assert.equal(readStudyPlan(USER, null, dayAfter(MONDAY, 5), MONDAY), null);
  assert.doesNotThrow(() => clearStudyPlan(USER, null));
});

// ── What comes back out of storage is text ─────────────────────────────────

test("a stored value that isn't a plan is dropped rather than rendered", () => {
  // localStorage is user-writable, and this one holds JSON. "It parsed" is not
  // "it is a plan": a numeric `plan` would be handed to the renderer and a
  // string `daysLeft` makes every comparison above quietly false, which is how
  // a student ends up looking at day NaN of NaN.
  const examDate = dayAfter(MONDAY, 5);
  const junk = [
    "not json at all",
    "null",
    '"a plain string"',
    "[]",
    JSON.stringify({ plan: 12, examDate, daysLeft: 5 }),
    JSON.stringify({ plan: "   ", examDate, daysLeft: 5 }),
    JSON.stringify({ plan: PLAN, examDate, daysLeft: "5" }),
    JSON.stringify({ plan: PLAN, examDate: "", daysLeft: 5 }),
    JSON.stringify({ plan: PLAN, examDate, daysLeft: Number.NaN }),
    // JSON has no literal for infinity, which is why it is easy to assume a
    // parsed number is a usable one. It has `1e999`, and that parses to
    // `Infinity`. Caught at the boundary rather than downstream: the day works
    // out to `Infinity` too, and falls outside the range on its own — so the
    // finiteness check earns nothing today and everything the day somebody
    // reads `daysLeft` for anything other than a subtraction.
    `{"plan":${JSON.stringify(PLAN)},"examDate":"${examDate}","daysLeft":1e999}`,
  ];
  for (const raw of junk) {
    storage.store.set(KEY, raw);
    assert.equal(readStudyPlan(USER, PACK, examDate, MONDAY), null, raw.slice(0, 40));
    assert.equal(storage.store.has(KEY), false, `left behind: ${raw.slice(0, 40)}`);
  }
});

// ── A plan written before the cleaner ──────────────────────────────────────

/** What the route answered with before w45, as a model types a plan. */
const OLD_PLAN = [
  "# Study plan for Osmosis",
  "",
  "## Day 1: Foundations",
  "- Review cards 1-5",
  "- **Then** 10 new cards",
  "",
  "---",
  "",
  "### Day 2: Practice",
  "Use `free recall` on the key terms",
  "",
  "**Day 3 \u2014 Review**",
  "> You've got this.",
].join("\n");

test("a plan stored before the cleaner shipped is read back clean", () => {
  // The route cleans what it answers with, but a plan is stored on the device
  // and re-read every day until the exam. One generated before the cleaner is
  // still there with its hashes, hyphens and backticks, and the pack screen
  // draws a plan line as typed.
  const examDate = dayAfter(MONDAY, 5);
  const raw = JSON.stringify({ plan: OLD_PLAN, truncated: false, examDate, daysLeft: 5 });
  storage.store.set(KEY, raw);

  const back = readStudyPlan(USER, PACK, examDate, laterBy(1));
  assert.equal(
    back?.plan,
    [
      "Study plan for Osmosis",
      "",
      "Day 1: Foundations",
      "Review cards 1-5",
      "Then 10 new cards",
      "",
      "Day 2: Practice",
      "Use free recall on the key terms",
      "",
      "Day 3: Review",
      "You've got this.",
    ].join("\n"),
  );
  assert.deepEqual(
    back?.plan.split("\n").filter(isPlanDayHeading),
    ["Day 1: Foundations", "Day 2: Practice", "Day 3: Review"],
    "the three days still open as days",
  );
  // Everything else about it is as it was written down.
  assert.equal(back?.day, 2);
  assert.equal(back?.total, 5);
  assert.equal(back?.examDate, examDate);
  assert.equal(back?.daysLeft, 5);
  assert.equal(back?.truncated, false);
  // A read is a read: no second write path, and the next save is clean anyway.
  assert.equal(storage.store.get(KEY), raw, "reading the plan rewrote it");
});

test("a plan already clean is read back exactly as it was stored", () => {
  // The other half of cleaning on read: every plan generated since w45 goes
  // through the same call on every visit, and must not move by a character.
  const clean = [
    PLAN,
    "Day 1: Monday, May 17\nGo through the 7 cards you forgot, about 20 minutes.\n\n" +
      "Day 2: Tuesday, May 18\nLearn the 17 new cards, 10 at a time.",
    "D\u00eda 1: lunes 18 de agosto\nRepasa las 7 tarjetas.\n\nD\u00eda 2: martes 19 de agosto\nAprende 10 nuevas.",
    "1\u65e5\u76ee\uff1a8\u670818\u65e5(\u6708)\n\u30ab\u30fc\u30c9\u30927\u679a\u5fa9\u7fd2\u3059\u308b\u3002",
    "Day 1-2: the forgotten cards\n- Step 2: free recall on the key terms\n3 * 4 = 12 is the one to remember",
    "Day 1: Monday, the forgotten cards\nDia 2: segunda-feira",
    "\u0394G = \u0394H \u2212 T\u0394S over 10\u201320 km\nThe C\u2014H bond",
  ];
  const examDate = dayAfter(MONDAY, 5);
  for (const plan of clean) {
    saveStudyPlan(USER, PACK, written(5, { plan }));
    assert.equal(readStudyPlan(USER, PACK, examDate, MONDAY)?.plan, plan);
  }
  // And what the read hands back is itself stable: saved and read again, the
  // cleaned old plan is the same text, so a plan cannot drift visit by visit.
  storage.store.set(KEY, JSON.stringify({ plan: OLD_PLAN, examDate, daysLeft: 5 }));
  const once = readStudyPlan(USER, PACK, examDate, MONDAY)!;
  saveStudyPlan(USER, PACK, once);
  assert.equal(readStudyPlan(USER, PACK, examDate, MONDAY)?.plan, once.plan);
});

test("cleaning a plan twice is cleaning it once, however its days were written", () => {
  // Read-time cleaning runs on every visit, so it has to settle in one pass.
  const labels = ["Day 3", "D\u00eda 3", "Tag 3", "\u0daf\u0dd2\u0db1 3", "\u7b2c3\u5929", "3\u65e5\u76ee", "3\uc77c\ucc28"];
  const separators = [" \u2014 ", " \u2013 ", "\u2014", " - ", ": ", "\uff1a"];
  const decorations: ((l: string) => string)[] = [
    (l) => l,
    (l) => `**${l}**`,
    (l) => `## ${l}`,
    (l) => `### **${l}**`,
    (l) => `> ${l}`,
    (l) => `**${l}:**`,
    (l) => `- ${l}`,
  ];
  const bodies = ["- **Review** the `7` cards", "* 3 * 4 = 12", "- Step 2: recall", "---", "", "2**3 and 4**5"];
  let seen = 0;
  for (const label of labels) {
    for (const separator of separators) {
      for (const decorate of decorations) {
        for (const body of bodies) {
          const raw = `${decorate(`${label}${separator}Monday, Aug 18`)}\n${body}\n\n\n${body}`;
          const once = plainPlan(raw);
          assert.equal(plainPlan(once), once, JSON.stringify(raw));
          seen += 1;
        }
      }
    }
  }
  assert.equal(seen, 7 * 6 * 7 * 6);
});

test("a stored plan that is nothing but decoration is not shown as an empty one", () => {
  // Cleaned, it has no line left to read. That is the blank the rule above
  // already refuses, and it is refused the same way: gone, so the pack offers
  // a real plan instead of an empty section.
  const examDate = dayAfter(MONDAY, 5);
  storage.store.set(KEY, JSON.stringify({ plan: "---\n\n***\n", examDate, daysLeft: 5 }));
  assert.equal(readStudyPlan(USER, PACK, examDate, MONDAY), null);
  assert.equal(storage.store.has(KEY), false);
});

test("an empty plan is not written down as one", () => {
  // The screen writes the plan and the failure sentence into the same piece of
  // state, and only calls this on the plan — but "only" is a property of one
  // call site today. Storing a blank would leave the pack showing an empty
  // plan section tomorrow with no way to ask for a real one.
  for (const plan of ["", "   ", "\n\n"]) {
    saveStudyPlan(USER, PACK, written(5, { plan }));
  }
  assert.equal(storage.store.size, 0);
});

test("a cut-short flag that isn't a flag is not one", () => {
  // `truncated` decides whether the student is told their plan stops early.
  // Stored text can say anything, and a truthiness test would read the string
  // "no" as yes — so this is the flag only when it is literally the flag.
  const examDate = dayAfter(MONDAY, 5);
  for (const truncated of ["no", 1, {}]) {
    storage.store.set(KEY, JSON.stringify({ plan: PLAN, examDate, daysLeft: 5, truncated }));
    assert.equal(readStudyPlan(USER, PACK, examDate, MONDAY)?.truncated, false, String(truncated));
  }
});

test("a plan is stored as a plan and nothing else", () => {
  // Whatever the caller hands over, what lands in the shared 5 MB store is the
  // four fields this reads back — not a React state object that happens to
  // carry a deck of flashcards with it.
  saveStudyPlan(USER, PACK, { ...written(5), extra: "cards" } as StoredPlan);

  assert.deepEqual(
    Object.keys(JSON.parse(storage.store.get(KEY)!)).sort(),
    ["daysLeft", "examDate", "plan", "truncated"],
  );
});

// ── Storage being off ──────────────────────────────────────────────────────

test("storage being off costs the memory of the plan, not the plan", () => {
  // Private mode, a blocked third-party context, a full disk. The plan is on
  // screen either way, and none of these may throw into the render that
  // followed the fetch.
  storage.fail(/./);
  assert.doesNotThrow(() => saveStudyPlan(USER, PACK, written(5)));
  assert.doesNotThrow(() => readStudyPlan(USER, PACK, dayAfter(MONDAY, 5), MONDAY));
  assert.doesNotThrow(() => clearStudyPlan(USER, PACK));
});

test("a plan too big to be worth the room is not stored", () => {
  // Quota is per-origin and shared with the lecture autosave in
  // lib/notes-draft.ts — fifty minutes of audio that cannot be recorded again,
  // against a plan that can be regenerated for the price of one request.
  const entry = written(5, { plan: "x".repeat(200_000) });
  saveStudyPlan(USER, PACK, entry);

  assert.equal(storage.store.size, 0);
  assert.equal(readStudyPlan(USER, PACK, entry.examDate, MONDAY), null);
});

// ── The two sides of the same number ───────────────────────────────────────

test("the plan's length is the one the route asked the model for", () => {
  // "Day 3 of 7" is printed by the browser; the 7 in it was decided by
  // app/api/study-plan/route.ts a day earlier, out of the same `daysLeft`. Two
  // copies of that clamp is "day 3 of 7" over a plan written in three days.
  const route = readFileSync(join(import.meta.dirname, "..", "app/api/study-plan/route.ts"), "utf8");
  assert.match(
    route,
    /const planDays = studyPlanDays\(daysLeft\)/,
    "the route works out the plan's length some other way than studyPlanDays",
  );
  assert.equal(
    /Math\.min\(Math\.max\(daysLeft/.test(route), false,
    "the route has its own copy of the clamp again",
  );
});

test("a plan for an exam that has been and gone lasts exactly one day", () => {
  // The date stays set after the day passes, so `getDaysUntilExam` answers -3
  // to a student who still has the pack open. The route floors that at zero
  // through `requestCount` and writes a one-day plan; the browser keeps the
  // raw negative. Both sides have to reach 1, or the restored plan is labelled
  // with a total the model was never asked for.
  assert.equal(studyPlanDays(-3), 1);
  assert.equal(studyPlanDays(0), 1);
  assert.equal(studyPlanDays(1), 1);
  assert.equal(studyPlanDays(Number.NaN), 1);
  assert.equal(studyPlanDays(99), MAX_PLAN_DAYS);
  assert.equal(studyPlanDays(4.7), 4, "whole days, and never a fraction into the prompt");

  const entry = written(-3);
  saveStudyPlan(USER, PACK, entry);
  assert.equal(readStudyPlan(USER, PACK, entry.examDate, MONDAY)?.total, 1);
  assert.equal(readStudyPlan(USER, PACK, entry.examDate, laterBy(1)), null);
});

// ── The screen ─────────────────────────────────────────────────────────────

test("the pack screen keeps no plan storage of its own", () => {
  // Three call sites for one key inside a 2,000-line component is how the
  // ordering bug in lib/notes-draft.ts got in. This module is the only thing
  // that spells the key.
  const page = readFileSync(join(import.meta.dirname, "..", "app/pack/[id]/page.tsx"), "utf8");
  assert.equal(/\b(local|session)Storage\b/.test(page), false);
  assert.equal(page.includes("stydra-study-plan"), false);
});

test("the screen drops the stored plan when the exam date it is about changes", () => {
  // The one change a plan cannot survive. Without this the state clears and the
  // storage doesn't, so the plan comes back on the next visit — attached to a
  // date it was never written for, and rejected there a day later than it
  // should have been.
  const page = readFileSync(join(import.meta.dirname, "..", "app/pack/[id]/page.tsx"), "utf8");
  const save = page.indexOf("async function saveExamDateHere");
  assert.ok(save > 0, "saveExamDateHere was renamed");
  const body = page.slice(save, page.indexOf("\n  }\n", save));
  assert.match(body, /clearStudyPlan\(/, "changing the exam date leaves the old plan in storage");
});
