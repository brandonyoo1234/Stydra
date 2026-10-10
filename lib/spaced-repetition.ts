import { dayKey, localDateKey } from "@/lib/dates";

/**
 * The three ratings, hardest first.
 *
 * The order is not decoration: it is the order of the buttons under a flipped
 * card, and `ratingKey` hands back `EASES[n - 1]` for the digit `n` printed on
 * each of them. tests/card-rating.test.ts holds the three to that.
 */
export const EASES = ["hard", "medium", "easy"] as const;

/**
 * How a student rated a card. Three values, and the only three.
 *
 * Read off the list above so the two cannot drift, and this is the one place
 * either is written. The union used to be spelled out in eight: a second
 * `type Ease` in lib/review-session.ts, `ratingKey`'s return in lib/keyboard.ts,
 * and five more on the pack screen.
 */
export type Ease = (typeof EASES)[number];

/**
 * `value` as an `Ease`, or null for anything else.
 *
 * `card_progress.ease` is a text column with no constraint on it, so a read
 * hands back a `string` however carefully the write path is typed — and both
 * screens took that string at its word. The pack screen put it straight into
 * `t(`pack.${ease}`)`, and `translate` answers a key it can't find with the
 * key, so an unreadable rating would have rendered as the text "pack.whatever"
 * under the card; the same screen's other "last rated" line, two hundred lines
 * further down, called anything it didn't recognise "Hard". Nothing writes such
 * a row today — the column just has nothing stopping one. Narrowing at the read
 * is what keeps the screens' answer to that question a single one, and it costs
 * one map over a list the page has already read.
 */
export function toEase(value: unknown): Ease | null {
  return (EASES as readonly unknown[]).includes(value) ? (value as Ease) : null;
}

/**
 * When a card graded `ease` should next come up, as a local YYYY-MM-DD key.
 *
 * `reviewCount` is how many times the card has already been recalled — rung 0
 * is a card being scheduled for the very first time. Callers should go through
 * `gradeCard` rather than calling this directly; getting that offset wrong is
 * exactly what went wrong before, and `gradeCard` is where the convention is
 * now stated once.
 *
 * `now` is injectable so the schedule can be tested against a fixed clock
 * rather than whatever day the suite happens to run on.
 *
 * `examDate` is the student's date for this pack, when they have set one. It
 * can only ever shorten the interval the ladder picked — see `clampToExam`.
 */
export function getNextReviewDate(
  ease: Ease,
  reviewCount: number,
  now: Date = new Date(),
  examDate?: string | null,
): string {
  const next = new Date(now);
  let daysUntilReview = 1;

  if (ease === "easy") {
    // Easy cards come back after longer intervals
    if (reviewCount === 0) daysUntilReview = 3;
    else if (reviewCount === 1) daysUntilReview = 7;
    else if (reviewCount === 2) daysUntilReview = 14;
    else daysUntilReview = 30;
  } else if (ease === "medium") {
    // "Got it", the middle button and the default success, so this is the
    // ladder a steady student lives on. It used to stop at a week: 1, 3, then 7
    // for every rung after. A card recalled every time it was asked came back
    // every seven days for ever — nineteen sittings in 120 days — and across a
    // library that is a seventh of it every day, 43 cards a day on 300 known
    // ones, all of it spent on cards that had been right many times running.
    // The most regular students got the most of it, and nothing they owned was
    // ever more than a week out, so a week away made the pile the whole library.
    //
    // So it keeps climbing, to 14 and then 21. Every rung stays at or under
    // Easy's on the same rung (3, 7, 14, 30), or the better rating would be the
    // one that brings a card back sooner; tests/spaced-repetition.test.ts holds
    // that on every rung, with and without an exam, in three time zones.
    if (reviewCount === 0) daysUntilReview = 1;
    else if (reviewCount === 1) daysUntilReview = 3;
    else if (reviewCount === 2) daysUntilReview = 7;
    else if (reviewCount === 3) daysUntilReview = 14;
    else daysUntilReview = 21;
  } else {
    // Hard cards come back tomorrow
    daysUntilReview = 1;
  }

  daysUntilReview = clampToExam(daysUntilReview, examDate, now);

  // setDate walks local calendar days, so a DST boundary inside the interval
  // doesn't shift the result — unlike adding milliseconds, which would.
  next.setDate(next.getDate() + daysUntilReview);
  return localDateKey(next);
}

/**
 * What to store and when to show a card again, for a card just graded `ease`.
 *
 * `priorCount` is the card's `review_count` as it stands *before* this rating —
 * 0 for a card being rated for the first time. `currentDue` is its
 * `next_review`, also as it stands before this rating.
 *
 * Three rules live here. The first two did not survive at the call sites, and
 * the third is one neither caller ever had.
 *
 * The first is the ladder offset. `getNextReviewDate` counts rungs from 0, but
 * both callers incremented the stored count and passed the new total, so every
 * card started on rung 1 and rung 0 was unreachable. A brand-new card marked
 * easy came back in a week instead of three days. That first interval is the
 * one that matters most — the forgetting curve is steepest right after you
 * learn something, which is the entire reason to review on day three.
 *
 * The second is the lapse reset. `review_count` only ever went up, including
 * when you got the card wrong, so failing a card cost you nothing: hard today,
 * easy tomorrow, next due in thirty days. A card failed four times running and
 * then recalled once was scheduled a month out — the card the student is least
 * likely to remember, given the longest interval in the system. Resetting the
 * count on a lapse is the mechanism that makes an interval mean "how well you
 * know this" instead of "how many times you have seen it".
 *
 * The third is early review. The pack screen deals the whole deck whether or not
 * it is due — "Study", "Study again", `?study=1` and Recall all do — and every
 * success there climbed a rung as though a full interval had gone by. A re-read
 * ten minutes after the last one is not a spaced recall. Four easy passes in
 * one evening put a new card thirty days out, the due queue and the home screen
 * went quiet for a month, and the reminder cron skipped the student for as long:
 * the students it happened to were the ones who had studied the most.
 *
 * So when `currentDue` is still in the future and the card is recalled, the
 * count stays where it is and the card keeps the earlier of the date it already
 * had and the one this rating would give from the same rung. An early success
 * can pull a card in — medium on a card two weeks out brings it to a week — but
 * never push one further out. A lapse is a lapse whenever it happens: hard still
 * resets the count and means tomorrow. A card due today or overdue climbs as it
 * always did, and so does one with no readable date, because that card has
 * never been scheduled. It also means a card rated hard and then easy in one
 * sitting comes back tomorrow, not in three days — the easy came before it was
 * due.
 *
 * The pack screen passes `currentDue`, and so does components/ReviewSession.tsx,
 * through `gradeQueuedCard` in lib/review-queue.ts. On /review the rule changes
 * nothing — its cards are due today or earlier, or new. It matters on
 * /weak-spots, the other screen the session runs, whose cards were rated hard
 * and are usually due tomorrow: an easy there now holds the rung and the date.
 *
 * `review_count` is never shown to anyone, so it is free to mean precisely what
 * the scheduler needs it to mean: consecutive successful recalls. Rows written
 * before this fix carry inflated counts and will read as further along the
 * ladder than they are, until their first lapse resets them.
 *
 * `examDate` is optional and passed straight through to the ladder, where it
 * can only shorten the interval. It does not touch `reviewCount`: an exam is a
 * deadline, not evidence about how well the card is known, so a card rated easy
 * the week of the exam still climbs a rung even though it comes back tomorrow.
 */
export function gradeCard(
  ease: Ease,
  priorCount: number,
  now: Date = new Date(),
  examDate?: string | null,
  currentDue?: string | null,
): { reviewCount: number; nextReview: string } {
  const scheduled = getNextReviewDate(ease, priorCount, now, examDate);
  // Through `dayKey`, so a timestamp in the column reads as its day and an
  // unreadable one as no date at all.
  const due = dayKey(currentDue);
  if (ease !== "hard" && due !== "" && due > localDateKey(now)) {
    return { reviewCount: priorCount, nextReview: scheduled < due ? scheduled : due };
  }
  return {
    reviewCount: ease === "hard" ? 0 : priorCount + 1,
    nextReview: scheduled,
  };
}

/**
 * Local midnight for a stored day, or null if there isn't one.
 *
 * Through `dayKey` rather than a prefix regex of its own. The regex that used to
 * live here was the app's third way of reading the same kind of column, and one
 * of three was always going to be the one that drifted.
 */
function localMidnight(stored: string): Date | null {
  const key = dayKey(stored);
  if (!key) return null;
  const d = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)));
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Whole calendar days from today until the exam. 0 means the exam is today,
 * negative means it's past.
 *
 * Deliberately not `new Date(examDate) - Date.now()`. `new Date("2026-12-01")`
 * is parsed as UTC midnight while `now` is local, so the difference carried the
 * timezone offset and the ceil rounded it into a whole extra day — or lost one.
 * A student in Los Angeles saw "exam today" on the evening before their exam,
 * and one in Sydney saw "1 day left" on the morning of it. The number also goes
 * into the study-plan prompt, so the AI planned for the wrong number of days.
 *
 * Both sides are normalised to LOCAL midnight and the difference is rounded,
 * which is what makes it survive a DST change inside the window: that day is 23
 * or 25 hours long, and truncating would drop or add a day.
 */
export function getDaysUntilExam(examDate: string, now: Date = new Date()): number {
  const exam = localMidnight(examDate);
  if (!exam) return 0;

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((exam.getTime() - today.getTime()) / 86_400_000);
}

/**
 * `days` from the ladder, shortened so the card comes back before the exam.
 *
 * The ladder is written for a student with no deadline: rate four cards easy
 * four times and they go thirty days away. Set an exam for a week on Friday and
 * that is the same as deleting them — /review says "All caught up!" for the six
 * days that actually decide the grade, on the one product whose promise is that
 * it remembers for you. The student who most needs the cards is the one the
 * schedule goes quiet on.
 *
 * Half the remaining days, floored, is the rule: it leaves room for at least
 * one more sighting after this one, and it tightens on its own as the date
 * approaches — ten days out is five, four days out is two, the day before is
 * tomorrow. `Math.max(1, …)` is what keeps the last day from collapsing to
 * `floor(1 / 2) === 0`, which would schedule the card for today, and today is
 * already behind the session the student is sitting in.
 *
 * Three things it deliberately does not do:
 *
 * **It never lengthens.** `Math.min` only. A hard card is due tomorrow whatever
 * the exam says, and an exam three months out must not push a new card past the
 * three days the forgetting curve asks for.
 *
 * **A passed exam is the same as no exam.** A date stays set after the day goes
 * by — `getDaysUntilExam` answers -4 for a student who still has the pack open —
 * and clamping on a negative number would pin every card to tomorrow forever.
 * The exam day itself (0) is the same: there is nothing left to schedule before.
 *
 * **Garbage is the same as no exam.** `getDaysUntilExam` answers 0 for anything
 * `dayKey` can't read, so an unparseable column falls through the `left > 0`
 * gate into today's behaviour rather than into a one-day interval.
 */
export function clampToExam(
  days: number,
  examDate?: string | null,
  now: Date = new Date(),
): number {
  const ceiling = examCeilingDays(examDate, now);
  return ceiling === null ? days : Math.min(days, ceiling);
}

/**
 * The longest a card may wait with this exam ahead, in days — or null when
 * there is no exam to wait for: none set, one already sat, the day itself, or a
 * column nothing can read.
 *
 * The rule `clampToExam` is documented with, held in one place because two
 * things now ask it: the rating that is being scheduled, and the cards that
 * were scheduled before the date was typed (`examCeilingDate`). A second copy
 * of "half the days left, at least one" is a second answer to when a student
 * with an exam should be asked back.
 */
function examCeilingDays(examDate: string | null | undefined, now: Date): number | null {
  if (!examDate) return null;
  const left = getDaysUntilExam(examDate, now);
  if (left <= 0) return null;
  return Math.max(1, Math.floor(left / 2));
}

/**
 * The latest day a card of this pack may be due with this exam ahead, as a
 * local YYYY-MM-DD key — or null when the exam asks for nothing (see
 * `examCeilingDays`).
 *
 * `clampToExam` only speaks when a card is rated. So a student who studied a
 * pack first — Easy, Easy, Easy, every card weeks out — and set the exam for
 * next Friday afterwards kept every one of those dates: the app said "all
 * caught up" through the week that decides the grade, the reminder had nothing
 * due to send, and the exam went by. Typing the date is the one moment a
 * student tells the app when they need to be back, and the order they did the
 * two things in is not something they should have to get right.
 *
 * This is the day an Easy at the top of the ladder would be given today with
 * that exam set — the furthest out any rating could put a card — so pulling a
 * card in to it leaves the pack no later than if the date had been there all
 * along. tests/exam-reschedule.test.ts holds the two to each other.
 */
export function examCeilingDate(examDate?: string | null, now: Date = new Date()): string | null {
  const days = examCeilingDays(examDate, now);
  if (days === null) return null;
  // setDate, for the reason `getNextReviewDate` gives: local calendar days.
  const day = new Date(now);
  day.setDate(day.getDate() + days);
  return localDateKey(day);
}

/**
 * `rows` with every card due after `ceiling` brought in to it — what the
 * screen holds, after `saveExamDate` has done the same to the table.
 *
 * Only ever earlier. A card due on or before the ceiling, overdue, or with no
 * readable date is handed back as it was, and nothing but `next_review` is
 * touched: the rung and the rating are what the student knows, and a deadline
 * is not evidence about that. The same array comes back when nothing moved, so
 * a caller's `setState` with it is not a render.
 */
export function pullInToCeiling<R extends { next_review?: string | null }>(
  rows: R[],
  ceiling: string | null,
): R[] {
  if (!ceiling) return rows;
  let moved = false;
  const next = rows.map((row) => {
    if (dayKey(row.next_review) <= ceiling) return row;
    moved = true;
    return { ...row, next_review: ceiling };
  });
  return moved ? next : rows;
}

/**
 * The longest study plan the app asks for, in days.
 *
 * A ceiling rather than a target: past a week a day-by-day schedule written
 * from today's ratings is describing a student who no longer exists, and the
 * model is being paid to write days nobody will read.
 */
export const MAX_PLAN_DAYS = 7;

/**
 * How many days a study plan covers, from the days left on the exam.
 *
 * Shared because two places have to give the same answer to it, and they are on
 * opposite sides of a request. app/api/study-plan/route.ts puts this number in
 * the prompt — "Write a 5-day study plan" — and the browser prints which day of
 * it the student is on when it restores one (lib/study-plan-store.ts). A copy
 * of the formula in either place is a copy that can say "day 6 of 7" over a
 * plan that was written in three days.
 *
 * Floored at one because a plan of no days is not a plan, and a negative
 * `daysLeft` is routine rather than exotic: an exam date stays set after the
 * day goes by, so `getDaysUntilExam` answers -3 for a student who still has the
 * pack open. One day is what is actually left to plan.
 */
export function studyPlanDays(daysLeft: number): number {
  return Math.min(Math.max(Math.floor(daysLeft) || 0, 1), MAX_PLAN_DAYS);
}

export type ExamUrgency = "over" | "soon" | "scheduled";

/**
 * How loud the exam pill should be about a date, given the days left on it.
 *
 * Lives here rather than in components/ExamPill.tsx because both screens that
 * draw the pill also tint the card around it on the same answer, and the rule
 * written out a second time at a call site is how the pill drifted apart to
 * begin with. `null` days is no date set. The day of the exam counts as soon —
 * it is the most urgent day there is.
 */
export function examUrgency(daysLeft: number | null): ExamUrgency | null {
  if (daysLeft === null) return null;
  if (daysLeft < 0) return "over";
  return daysLeft <= 3 ? "soon" : "scheduled";
}

/**
 * How ready a pack is, 0-100: easy cards count full, medium half, everything
 * else nothing.
 *
 * Clamped because the counts come from two different reads — the pack's cards
 * and its progress rows — and nothing guarantees they agree. Progress left
 * behind by a card that was since removed made the bar read over 100%.
 */
export function getReadinessScore(
  totalCards: number,
  easyCards: number,
  mediumCards: number
): number {
  if (totalCards <= 0) return 0;
  const score = ((easyCards * 100 + mediumCards * 50) / (totalCards * 100)) * 100;
  return Math.max(0, Math.min(100, Math.round(score)));
}
