/**
 * Run by tests/spaced-repetition.test.ts, once per timezone, with TZ already in
 * the environment: Node reads the zone when it starts, so the only way to ask
 * "when does a phone in Santiago bring this card back" on a machine in Seoul is
 * a process that was born there.
 *
 *   node --import tsx spaced-repetition-ladder.child.ts
 *
 * One line of JSON comes back: the zone, how many cases were asked, and every
 * case that broke one of the ladder's promises, in words.
 *
 *   - Easy is never sooner than Got it, and Got it never sooner than Forgot.
 *   - Got it never shrinks as a card climbs.
 *   - Nothing is scheduled for today or the past.
 *   - Nothing is scheduled past an exam that is still ahead.
 *
 * Asked of `getNextReviewDate` and of `gradeCard` with a card that is due, which
 * is the call the review screen makes.
 */
import { localDateKey } from "../lib/dates";
import { getNextReviewDate, gradeCard } from "../lib/spaced-repetition";

export type LadderSweep = { zone: string; checked: number; violations: string[] };

/** Calendar days from one YYYY-MM-DD key to another, with no clock in it. */
function daysBetween(from: string, to: string): number {
  const utc = (k: string) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** The key `days` after `key`, by the calendar. */
function addDays(key: string, days: number): string {
  return new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)) + days))
    .toISOString().slice(0, 10);
}

const EXAMS_OUT = [null, 3, 10, 40] as const;
const HOURS: [number, number][] = [[0, 5], [12, 0], [23, 30]];
const violations: string[] = [];
let checked = 0;

for (let dayOfYear = 0; dayOfYear < 365; dayOfYear++) {
  for (const [hour, minute] of HOURS) {
    const now = new Date(2026, 0, 1 + dayOfYear, hour, minute);
    const today = localDateKey(now);
    for (const out of EXAMS_OUT) {
      const exam = out === null ? null : addDays(today, out);
      let lastGotIt = 0;
      for (let rung = 0; rung <= 12; rung++) {
        const where = `${today} ${hour}:${String(minute).padStart(2, "0")} rung ${rung} exam ${exam ?? "none"}`;
        const gap = { hard: 0, medium: 0, easy: 0 };
        for (const ease of ["hard", "medium", "easy"] as const) {
          const key = getNextReviewDate(ease, rung, now, exam);
          gap[ease] = daysBetween(today, key);
          checked++;
          if (gap[ease] < 1) violations.push(`${where}: ${ease} is due ${key}, which is not after today`);
          if (exam && key > exam) violations.push(`${where}: ${ease} is due ${key}, past the exam`);
          // The card is due today, so the rating climbs and takes the ladder's date.
          const graded = gradeCard(ease, rung, now, exam, today).nextReview;
          if (graded !== key) violations.push(`${where}: gradeCard gives ${ease} ${graded}, the ladder ${key}`);
        }
        if (gap.easy < gap.medium) violations.push(`${where}: Easy ${gap.easy}d is sooner than Got it ${gap.medium}d`);
        if (gap.medium < gap.hard) violations.push(`${where}: Got it ${gap.medium}d is sooner than Forgot ${gap.hard}d`);
        if (gap.medium < lastGotIt) violations.push(`${where}: Got it shrank from ${lastGotIt}d to ${gap.medium}d`);
        lastGotIt = gap.medium;
      }
    }
  }
}

const sweep: LadderSweep = {
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  checked,
  // Enough to read; a broken ladder breaks thousands of cases the same way.
  violations: violations.slice(0, 20),
};
process.stdout.write(JSON.stringify(sweep));
