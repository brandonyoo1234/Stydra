/**
 * The scheduling and countdown arithmetic behind every study screen.
 *
 * These had no tests, and one of them was wrong in a way that only shows up
 * away from UTC: the exam countdown mixed a UTC-parsed date with a local clock,
 * so the number a student saw depended on which side of Greenwich they were on.
 * Every case below pins a specific local wall-clock time for that reason.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  getNextReviewDate,
  gradeCard,
  getDaysUntilExam,
  getReadinessScore,
  clampToExam,
  EASES,
} from "../lib/spaced-repetition";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { closeParen, skipString, src } from "./source-scan";
import type { LadderSweep } from "./spaced-repetition-ladder.child";
import { withoutComments } from "./strip-comments";

/** A Date at a given LOCAL wall-clock time, whatever the host timezone is. */
function at(y: number, m: number, d: number, h = 12, min = 0): Date {
  return new Date(y, m - 1, d, h, min);
}

test("easy cards stretch out as they're recalled, hard cards always return tomorrow", () => {
  const now = at(2026, 7, 27);
  assert.equal(getNextReviewDate("easy", 0, now), "2026-07-30");
  assert.equal(getNextReviewDate("easy", 1, now), "2026-08-03");
  assert.equal(getNextReviewDate("easy", 2, now), "2026-08-10");
  assert.equal(getNextReviewDate("easy", 3, now), "2026-08-26");
  assert.equal(getNextReviewDate("easy", 99, now), "2026-08-26", "the 30-day step is the ceiling");

  assert.equal(getNextReviewDate("medium", 0, now), "2026-07-28");
  assert.equal(getNextReviewDate("medium", 1, now), "2026-07-30");
  assert.equal(getNextReviewDate("medium", 2, now), "2026-08-03");

  for (const count of [0, 1, 5, 40]) {
    assert.equal(getNextReviewDate("hard", count, now), "2026-07-28", "hard ignores review count");
  }
});

test("a due date late in the day is still the right calendar day", () => {
  // 23:30 plus one day is the next date, not two dates on. This is why the
  // interval is added with setDate rather than by adding milliseconds.
  assert.equal(getNextReviewDate("hard", 0, at(2026, 7, 27, 23, 30)), "2026-07-28");
  assert.equal(getNextReviewDate("hard", 0, at(2026, 7, 27, 0, 1)), "2026-07-28");
});

test("due dates roll over month and year ends", () => {
  assert.equal(getNextReviewDate("easy", 0, at(2026, 12, 30)), "2027-01-02");
  assert.equal(getNextReviewDate("easy", 2, at(2026, 2, 20)), "2026-03-06", "2026 is not a leap year");
  assert.equal(getNextReviewDate("easy", 2, at(2028, 2, 20)), "2028-03-05", "2028 is");
});

test("the exam countdown is zero on the day of the exam, at any hour", () => {
  // The bug: "2026-12-01" parses as UTC midnight while now is local, so west
  // of Greenwich this read -1 ("exam passed") in the morning and east of it
  // read 1 ("one day left") — on the exam day itself.
  for (const hour of [0, 1, 8, 12, 17, 23]) {
    assert.equal(
      getDaysUntilExam("2026-12-01", at(2026, 12, 1, hour)),
      0,
      `exam day should read 0 at ${hour}:00 local`
    );
  }
});

test("the evening before an exam still says one day left", () => {
  // What a student in Los Angeles saw instead was 0 — the countdown told them
  // the exam was today while they still had a night to study.
  assert.equal(getDaysUntilExam("2026-12-01", at(2026, 11, 30, 22, 45)), 1);
  assert.equal(getDaysUntilExam("2026-12-01", at(2026, 11, 30, 0, 5)), 1);
});

test("the countdown counts whole days forward and back", () => {
  const now = at(2026, 7, 27, 9);
  assert.equal(getDaysUntilExam("2026-07-30", now), 3);
  assert.equal(getDaysUntilExam("2026-08-27", now), 31);
  assert.equal(getDaysUntilExam("2026-07-26", now), -1, "yesterday's exam is past, not today");
  assert.equal(getDaysUntilExam("2026-06-27", now), -30);
});

test("a DST change inside the window doesn't cost or add a day", () => {
  // A 23-hour or 25-hour day makes an unrounded division land at 6.96 or 7.04.
  // Both must still be 7. In a UTC test runner these dates are ordinary days,
  // so this asserts the arithmetic, not the host's rules.
  assert.equal(getDaysUntilExam("2026-03-15", at(2026, 3, 8, 12)), 7);
  assert.equal(getDaysUntilExam("2026-11-08", at(2026, 11, 1, 12)), 7);
});

test("a timestamp or a junk exam date doesn't produce a nonsense countdown", () => {
  assert.equal(getDaysUntilExam("2026-12-01T00:00:00+00:00", at(2026, 12, 1, 9)), 0);
  // Not a date at all: 0 reads as "today", which shows the badge rather than
  // NaN, and NaN would fail every comparison the urgency styling makes.
  assert.equal(getDaysUntilExam("", at(2026, 12, 1)), 0);
  assert.equal(getDaysUntilExam("not a date", at(2026, 12, 1)), 0);
});

test("readiness weights easy full and medium half", () => {
  assert.equal(getReadinessScore(10, 10, 0), 100);
  assert.equal(getReadinessScore(10, 0, 10), 50);
  assert.equal(getReadinessScore(10, 5, 5), 75);
  assert.equal(getReadinessScore(10, 0, 0), 0);
  assert.equal(getReadinessScore(3, 1, 1), 50, "rounds");
});

test("readiness stays inside 0-100 when the counts disagree with the pack", () => {
  // Progress rows outlive a card that was removed from the pack, so the two
  // reads can disagree. Over 100% on a progress bar reads as a bug either way.
  assert.equal(getReadinessScore(4, 6, 2), 100);
  assert.equal(getReadinessScore(0, 5, 5), 0, "an empty pack is 0%, not divide-by-zero");
  assert.equal(getReadinessScore(-1, 5, 5), 0);
});

/**
 * `gradeCard` is what the study screens actually call. The ladder above was
 * right on its own terms and both callers used it wrong, so these are the cases
 * that were broken in the app while every test on this page passed.
 *
 * `replay` grades one card through a sequence and reports the gap chosen before
 * each review, which is the only part a student experiences.
 */
function replay(grades: readonly ("easy" | "medium" | "hard")[]): number[] {
  let count = 0;
  const gaps: number[] = [];
  const day = (key: string) => Number(key.slice(-2));
  for (const g of grades) {
    // A fixed early-month date so a plain date-of-month subtraction is the gap.
    const out = gradeCard(g, count, at(2026, 7, 1));
    gaps.push(day(out.nextReview) - 1);
    count = out.reviewCount;
  }
  return gaps;
}

test("a card rated for the first time starts on the first rung, not the second", () => {
  // Both call sites incremented before scheduling, so rung 0 was unreachable
  // and a new card marked easy vanished for a week. Three days is the interval
  // that does the work: the forgetting curve is steepest right after learning.
  assert.deepEqual(gradeCard("easy", 0, at(2026, 7, 1)), { reviewCount: 1, nextReview: "2026-07-04" });
  assert.deepEqual(gradeCard("medium", 0, at(2026, 7, 1)), { reviewCount: 1, nextReview: "2026-07-02" });
});

test("recalling a card repeatedly walks up the ladder one rung at a time", () => {
  assert.deepEqual(replay(["easy", "easy", "easy", "easy", "easy"]), [3, 7, 14, 30, 30]);
  // Got it used to stop at a week: [1, 3, 7, 7] was asserted on this line, and
  // a card recalled every time it was asked came back every seven days for ever.
  assert.deepEqual(
    replay(["medium", "medium", "medium", "medium", "medium", "medium"]),
    [1, 3, 7, 14, 21, 21],
  );
});

/**
 * Got it is the middle button and the default success, so its ladder is the
 * one a steady student lives on. These three are what it costs them: how often
 * a card they know comes back, measured through `gradeCard` the way the review
 * screen calls it — each rating on the day the card fell due, with the date it
 * had handed in as `currentDue`.
 */
function gotItForDays(days: number): { gaps: number[]; ratings: number } {
  const start = at(2026, 1, 5, 19);
  const offset = (key: string) =>
    Math.round((Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) - Date.UTC(2026, 0, 5)) / 86_400_000);
  const gaps: number[] = [];
  let count = 0;
  let due: string | null = null;
  let today = 0;
  while (today <= days) {
    const now = new Date(start);
    now.setDate(now.getDate() + today);
    const out = gradeCard("medium", count, now, null, due);
    gaps.push(offset(out.nextReview) - today);
    count = out.reviewCount;
    due = out.nextReview;
    today = offset(out.nextReview);
  }
  return { gaps, ratings: gaps.length };
}

test("a card rated Got it every time it falls due keeps spacing out past a week", () => {
  // 120 days of one known card. It was 19 ratings — 1, 3, 7 and then sixteen
  // more sevens — which over a library is a seventh of it every day for ever:
  // 300 known cards is 43 a day, all of them cards recalled many times.
  const { gaps, ratings } = gotItForDays(120);
  assert.deepEqual(gaps, [1, 3, 7, 14, 21, 21, 21, 21, 21]);
  assert.equal(ratings, 9, "nine sittings in 120 days, not nineteen");
});

test("Got it tops out at three weeks, under Easy's thirty days", () => {
  const now = at(2026, 7, 1);
  const gap = (ease: "easy" | "medium", rung: number) =>
    Number(getNextReviewDate(ease, rung, now).slice(-2)) - 1;
  assert.deepEqual([0, 1, 2, 3, 4, 5, 12, 99].map((r) => gap("medium", r)), [1, 3, 7, 14, 21, 21, 21, 21]);
  // Easy is never the earlier of the two on any rung, or the better rating
  // would be the one that brings the card back sooner.
  for (let rung = 0; rung <= 12; rung++) {
    assert.ok(gap("easy", rung) >= gap("medium", rung), `rung ${rung}: Easy is sooner than Got it`);
  }
});

test("a Got it after a run of Easy is three weeks out, not back to one", () => {
  // The step down from thirty days was to seven: one honest "Got it" on a card
  // a month out cost the student three weeks of its interval.
  assert.deepEqual(replay(["easy", "easy", "easy", "easy", "medium"]), [3, 7, 14, 30, 21]);
});

/**
 * The same ladder asked everywhere at once. The zone is read when Node starts,
 * so each one is a child process born with TZ set (the pattern is
 * tests/heatmap-today-cell.test.ts's): every day of 2026 at three hours, rungs
 * 0 to 12, no exam and one 3, 10 and 40 days out. Seoul has no clock change,
 * Los Angeles changes at 02:00 and Santiago at midnight, which is the one that
 * makes a day start at 01:00.
 */
const LADDER_CHILD = join(import.meta.dirname, "spaced-repetition-ladder.child.ts");

for (const zone of ["Asia/Seoul", "America/Los_Angeles", "America/Santiago"]) {
  test(`in ${zone}, Easy is never sooner than Got it, nothing is due today, and nothing lands past an exam`, () => {
    const run = spawnSync(process.execPath, ["--import", "tsx", LADDER_CHILD], {
      cwd: join(import.meta.dirname, ".."),
      env: { ...process.env, TZ: zone },
      encoding: "utf8",
      timeout: 60_000,
    });
    assert.equal(run.status, 0, `child in ${zone} exited ${run.status}\n${run.stderr}`);
    const out = JSON.parse(run.stdout) as LadderSweep;
    // A zone name the runtime does not know falls back to UTC without a word.
    assert.equal(out.zone, zone, `the child did not start in ${zone}`);
    assert.ok(out.checked > 50_000, `only ${out.checked} cases were asked`);
    assert.deepEqual(out.violations, []);
  });
}

test("forgetting a card sends it back to the start of the ladder", () => {
  // The bug: review_count only ever went up, so a lapse cost nothing. This card
  // was learned over a month, forgotten, recalled once — and scheduled 30 days
  // out, when what it needs is 3.
  assert.deepEqual(
    replay(["easy", "easy", "easy", "easy", "hard", "easy", "easy"]),
    [3, 7, 14, 30, 1, 3, 7]
  );
});

test("a card failed over and over is not a month away the moment it goes right", () => {
  // The worst case the old arithmetic produced. Four failures walked the
  // counter to 5, and the first correct answer bought a 30-day interval on the
  // card the student had just proved they do not know.
  assert.deepEqual(replay(["hard", "hard", "hard", "hard", "easy"]), [1, 1, 1, 1, 3]);
});

test("a lapse zeroes the stored count, and only a lapse does", () => {
  assert.equal(gradeCard("hard", 9, at(2026, 7, 1)).reviewCount, 0);
  assert.equal(gradeCard("medium", 9, at(2026, 7, 1)).reviewCount, 10);
  assert.equal(gradeCard("easy", 9, at(2026, 7, 1)).reviewCount, 10);
  // Hard always means tomorrow, however far up the ladder the card had climbed.
  assert.equal(gradeCard("hard", 9, at(2026, 7, 1)).nextReview, "2026-07-02");
});

/**
 * The exam clamp. The ladder above is written for a student with no deadline,
 * and four easy ratings put a card thirty days out — which, a week before an
 * exam, is the same as deleting it. Every case here is the rule in one line:
 * half the days left, floored, never longer than the ladder asked for, and
 * never applied once the date has gone by.
 */
const NOW = at(2026, 7, 1, 9);

test("an exam in the future pulls the interval in to half the days left", () => {
  // The table. `days` is what the ladder picked, `left` is the exam, `want` is
  // what the card actually gets.
  const cases: [days: number, examDate: string | null, want: number, why: string][] = [
    [30, null, 30, "no exam: the ladder stands"],
    [30, "", 30, "no exam, spelled as an empty column"],
    [30, "2026-12-01", 30, "exam 153 days out: half of that is longer than the ladder"],
    [30, "2026-07-11", 5, "exam in 10 days: floor(10/2)"],
    [30, "2026-07-08", 3, "exam in 7 days: floor(7/2), the half-day is dropped"],
    [3, "2026-07-04", 1, "exam in 3 days: a new easy card comes back tomorrow"],
    [30, "2026-07-02", 1, "the day before: floor(1/2) is 0, and 0 is today"],
    [30, "2026-07-01", 30, "exam today: nothing left to schedule before it"],
    [30, "2026-06-27", 30, "exam passed: identical to no exam, not a 1-day pin"],
    [30, "not a date", 30, "unreadable column: identical to no exam"],
    [1, "2026-07-11", 1, "the clamp only ever shortens"],
    [1, "2026-12-01", 1, "and never stretches a hard card toward a distant exam"],
  ];
  for (const [days, examDate, want, why] of cases) {
    assert.equal(clampToExam(days, examDate, NOW), want, why);
  }
});

test("a card rated with an exam a week out is scheduled inside the exam window", () => {
  // The finding, end to end: /review said "All caught up!" for the six days
  // that decide the grade because a card rated easy four times went 30 days
  // away, straight past the exam.
  assert.equal(getNextReviewDate("easy", 3, NOW), "2026-07-31", "without a date");
  assert.equal(getNextReviewDate("easy", 3, NOW, "2026-07-08"), "2026-07-04", "with one");
  assert.equal(gradeCard("easy", 3, NOW, "2026-07-08").nextReview, "2026-07-04");
});

test("a passed exam schedules exactly like no exam, on every rung", () => {
  // The case worth pinning: a date stays set after the day goes by, so every
  // student with an old exam on a pack goes through this branch on every
  // rating. Clamping on a negative number would pin the whole deck to tomorrow.
  for (const ease of EASES) {
    for (const count of [0, 1, 2, 3, 9]) {
      const plain = getNextReviewDate(ease, count, NOW);
      for (const examDate of [null, undefined, "", "2026-06-27", "2026-07-01", "not a date"]) {
        assert.equal(
          getNextReviewDate(ease, count, NOW, examDate), plain,
          `${ease}/${count} with exam ${String(examDate)} should match the plain ladder`,
        );
      }
    }
  }
});

test("hard is never lengthened by an exam, however far out it is", () => {
  for (const examDate of ["2026-07-02", "2026-07-11", "2026-12-01"]) {
    assert.equal(getNextReviewDate("hard", 9, NOW, examDate), "2026-07-02");
  }
});

test("an exam shortens the interval without touching the stored count", () => {
  // The count means consecutive successful recalls. An exam is a deadline, not
  // evidence about how well the card is known, so the ladder position survives
  // it — and a lapse still resets, exam or no exam.
  assert.deepEqual(gradeCard("easy", 3, NOW, "2026-07-11"), { reviewCount: 4, nextReview: "2026-07-06" });
  assert.deepEqual(gradeCard("hard", 9, NOW, "2026-07-11"), { reviewCount: 0, nextReview: "2026-07-02" });
});

test("the clamp counts local calendar days across a DST boundary", () => {
  // Same reason as the countdown above: a 23- or 25-hour day makes an unrounded
  // division land either side of the whole number. Eight days out clamps to 4,
  // and the interval is then walked with setDate, so the key is 4 dates on.
  assert.equal(clampToExam(30, "2026-03-15", at(2026, 3, 7, 12)), 4);
  assert.equal(getNextReviewDate("easy", 3, at(2026, 3, 7, 12), "2026-03-15"), "2026-03-11");
  assert.equal(clampToExam(30, "2026-11-08", at(2026, 10, 31, 12)), 4);
  assert.equal(getNextReviewDate("easy", 3, at(2026, 10, 31, 12), "2026-11-08"), "2026-11-04");
});

/**
 * Early review. The pack screen deals the whole deck whether or not it is due,
 * and every success there used to climb a rung — four easy passes in one
 * evening put a new card thirty days out, and the whole pack went quiet for a
 * month. `currentDue` is the card's date before this rating; while it is still
 * in the future, a success holds the card on its rung and can only keep or
 * shorten the date it already had.
 */
const EVENING = at(2026, 7, 1, 20);

test("a card studied again before it is due stays on its rung and keeps its date", () => {
  // Rung 1, back on the 4th. Ten minutes later "Study again" deals it again.
  assert.deepEqual(gradeCard("easy", 1, EVENING, null, "2026-07-04"), { reviewCount: 1, nextReview: "2026-07-04" });

  // The evening from the finding, end to end: a new card and four easy passes.
  // It went 3, 7, 14 then 30 days out; now the first pass sets the date and
  // the other three leave it alone.
  let card = gradeCard("easy", 0, EVENING);
  for (let pass = 0; pass < 3; pass++) {
    card = gradeCard("easy", card.reviewCount, EVENING, null, card.nextReview);
  }
  assert.deepEqual(card, { reviewCount: 1, nextReview: "2026-07-04" });

  // The column may answer with a timestamp. The same day is the same card.
  assert.deepEqual(
    gradeCard("easy", 1, EVENING, null, "2026-07-04T00:00:00+00:00"),
    { reviewCount: 1, nextReview: "2026-07-04" },
  );
});

test("an early rating can pull a card in, and never pushes it further out", () => {
  // Two weeks out on rung 2, rated medium today. Rung 2's medium interval is a
  // week, and a week is sooner, so the card comes in.
  assert.deepEqual(gradeCard("medium", 2, EVENING, null, "2026-07-15"), { reviewCount: 2, nextReview: "2026-07-08" });
  // An exam still clamps, from the same rung: 7 days out halves to 3.
  assert.deepEqual(gradeCard("easy", 3, EVENING, "2026-07-08", "2026-07-20"), { reviewCount: 3, nextReview: "2026-07-04" });
});

test("a lapse is a lapse whenever it happens", () => {
  // Hard before the date still resets the count and means tomorrow.
  assert.deepEqual(gradeCard("hard", 3, EVENING, null, "2026-07-20"), { reviewCount: 0, nextReview: "2026-07-02" });
  // And a card got right straight after it was missed, in the same sitting, is
  // not due until tomorrow — so it stays there instead of going three days out.
  assert.deepEqual(gradeCard("easy", 0, EVENING, null, "2026-07-02"), { reviewCount: 0, nextReview: "2026-07-02" });
});

test("a card due today, overdue or never scheduled climbs as it always did", () => {
  for (const currentDue of ["2026-07-01", "2026-06-20", "2026-07-01T00:00:00+00:00", null, undefined, "", "not a date"]) {
    assert.deepEqual(
      gradeCard("easy", 1, EVENING, null, currentDue), { reviewCount: 2, nextReview: "2026-07-08" },
      `a card with next_review ${String(currentDue)} is due, and a success climbs a rung`,
    );
  }
});

/** One call's arguments, split on the commas that are not inside something. */
function topLevelArgs(inner: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(inner, i); continue; }
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) { out.push(inner.slice(start, i)); start = i + 1; }
  }
  out.push(inner.slice(start));
  // A trailing comma before the `)` is punctuation, not an empty argument.
  const args = out.map((a) => a.trim());
  if (args.length > 1 && args[args.length - 1] === "") args.pop();
  return args;
}

test("the pack screen hands gradeCard the date the card already has", () => {
  // The rule above only runs when a caller passes the date, and the pack screen
  // is where not-due cards get dealt. Read without comments, so a call left in
  // a comment can't answer for the one that runs.
  const code = withoutComments(src("app/pack/[id]/page.tsx"));
  const calls = [...code.matchAll(/\bgradeCard\(/g)];
  assert.ok(calls.length > 0, "no gradeCard call on the pack screen — has rating moved?");
  for (const m of calls) {
    const open = m.index + m[0].length - 1;
    const args = topLevelArgs(code.slice(open + 1, closeParen(code, open) - 1));
    assert.equal(args[1], "existing?.review_count ?? 0",
      "the count is read from the card's own progress row");
    assert.equal(args[4], "dayKey(existing?.next_review)",
      "the same row's next_review is the fifth argument, or a card studied before it is due climbs the ladder");
  }
  // Or, for a correction made with Prev, that card's row as the study deal
  // found it — see lib/study-deck.ts.
  assert.match(code, /const existing = from === undefined \? progressForCard\(cardProgress, cardIndex\) : from \?\? undefined;/,
    "`existing` is the rated card's own row");
});
