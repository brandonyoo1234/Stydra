/**
 * A stored day is read one way, everywhere.
 *
 * Three columns hold a day the app then compares as a string: `studied_at`,
 * `next_review` and `exam_date`. All three are written from `localDateKey` and
 * all three are read back as whatever the column's type is — and the repo
 * cannot say which, because db/ holds migration snippets rather than the
 * schema. A `date` comes back "2026-07-29". A `timestamptz` comes back
 * "2026-07-29T00:00:00+00:00": the same day, a longer string, and the opposite
 * answer to every `<=` and `>` and `Set.has` in the app.
 *
 * That is a failure with no symptom to chase. No card ever comes due, no
 * studied day ever lights a heatmap cell, and nothing throws or logs — the
 * spaced-repetition loop and the calendar are simply gone, for everyone, for
 * good.
 *
 * The reads knew this: four of them sliced ten characters off, `getDaysUntilExam`
 * ran its own prefix regex, and six did nothing at all. Three defences is one
 * more than none in the way that matters — whichever copy is wrong stops
 * defending without failing. So there is one reader now, `dayKey`, and what
 * this file holds is that no seventh read grows a fourth spelling.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayKey, localDateKey, streakFromDays } from "../lib/dates";
import { buildReviewQueue, isDue } from "../lib/review-queue";
import { getDaysUntilExam } from "../lib/spaced-repetition";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ================================================================== the reading

test("a bare day key is the day it says", () => {
  assert.equal(dayKey("2026-07-29"), "2026-07-29");
});

test("a timestamp is the day it falls on, as stored", () => {
  // Every shape PostgREST has for a moment: the `date` form, the two
  // `timestamptz` forms, and the `timestamp` form with no zone at all.
  assert.equal(dayKey("2026-07-29T14:03:00.000Z"), "2026-07-29");
  assert.equal(dayKey("2026-07-29T00:00:00+00:00"), "2026-07-29");
  assert.equal(dayKey("2026-07-29T00:00:00"), "2026-07-29");
});

test("the day is the one in the text, not the one a Date would make of it", () => {
  // The whole reason this is a string operation. `new Date("2026-07-29T23:30:00Z")`
  // is the 30th in Tokyo and the 29th in Los Angeles, so parsing would hand two
  // students different days for one row — and the row was written from the
  // student's own local key in the first place, so there is nothing to convert.
  assert.equal(dayKey("2026-07-29T23:30:00.000Z"), "2026-07-29");
  assert.equal(dayKey("2026-07-29T00:30:00.000Z"), "2026-07-29");
});

test("whitespace around a stored value doesn't change the day", () => {
  assert.equal(dayKey("  2026-07-29 "), "2026-07-29");
  assert.equal(dayKey("2026-07-29 14:03:00+00"), "2026-07-29");
});

test("anything that isn't a day is no day, rather than a guess", () => {
  // "" and not null: every caller puts this straight into a string comparison
  // or a Set, and a null would have to be handled at each one — which is how
  // six reads came to handle it differently.
  // "row-2026-07-29" is in there for the anchor: a day has to be what the value
  // starts with, not something found inside it.
  for (const junk of [null, undefined, "", "   ", "not a date", "2026-07", "26-07-29", "row-2026-07-29", 20260729, {}]) {
    assert.equal(dayKey(junk), "", `${JSON.stringify(junk)} was read as a day`);
  }
});

test("a day with no zero-padding is not a day", () => {
  // Postgres never emits this and `localDateKey` pads, so a value in this shape
  // is a hand-written row or a bug. Accepting it would put "2026-7-9" into a
  // string comparison, where it sorts after "2026-12-31".
  assert.equal(dayKey("2026-7-9"), "");
});

test("a day that reads is a day that sorts", () => {
  // The one property every caller leans on: string order is calendar order.
  const days = ["2026-01-02T05:00:00Z", "2025-12-31", "2026-01-10T23:00:00+00:00"];
  assert.deepEqual(days.map(dayKey).sort(), ["2025-12-31", "2026-01-02", "2026-01-10"]);
});

// ============================================================ what it changes

test("a card due today is due, whichever shape its date arrives in", () => {
  const today = "2026-07-29";
  assert.equal(isDue("2026-07-29", today), true);
  // The bug, in one line. Raw, `"2026-07-29T00:00:00+00:00" <= "2026-07-29"` is
  // false, so the card is held back — and it is held back again tomorrow, and
  // every day after, because the comparison never gets shorter.
  assert.equal(isDue("2026-07-29T00:00:00+00:00", today), true);
  assert.equal(isDue("2026-07-28T09:15:00.000Z", today), true, "overdue is due");
});

test("a card due later is not due yet", () => {
  const today = "2026-07-29";
  assert.equal(isDue("2026-07-30", today), false);
  assert.equal(isDue("2026-07-30T00:00:00+00:00", today), false);
});

test("a card with no readable date is not due", () => {
  // Not scheduled is not the same as scheduled for today. Guessing it into the
  // session puts a card in front of a student on the strength of a value we
  // couldn't read.
  for (const junk of [null, undefined, "", "whenever"]) {
    assert.equal(isDue(junk, "2026-07-29"), false, `${JSON.stringify(junk)} came up as due`);
  }
});

test("the daily review offers a card whose due date arrived as a timestamp", () => {
  const packs = [{ id: 1, title: "Bio", flashcards: [{ question: "Q", answer: "A" }] }];
  const progress = [{ pack_id: 1, card_index: 0, review_count: 2, next_review: "2026-07-29T00:00:00+00:00" }];

  const queue = buildReviewQueue(packs, progress, "2026-07-29");
  assert.equal(queue.length, 1);
  assert.equal(queue[0].isNew, false, "a scheduled card was offered as a new one");
});

test("a card the review can't read a date for isn't quietly reintroduced as new", () => {
  // `seen` is keyed on the row existing, not on its date, so the card stays out
  // of both halves rather than coming back with its history reset.
  const packs = [{ id: 1, title: "Bio", flashcards: [{ question: "Q", answer: "A" }] }];
  const progress = [{ pack_id: 1, card_index: 0, review_count: 4, next_review: "corrupt" }];
  assert.deepEqual(buildReviewQueue(packs, progress, "2026-07-29"), []);
});

test("the exam countdown reads a timestamp as the day on it", () => {
  const now = new Date(2026, 6, 29, 18, 0, 0);
  assert.equal(getDaysUntilExam("2026-08-05", now), 7);
  assert.equal(getDaysUntilExam("2026-08-05T00:00:00+00:00", now), 7);
  assert.equal(getDaysUntilExam("2026-07-29T00:00:00+00:00", now), 0, "today is 0, not a day either side");
});

test("the streak counts a day once, however its rows are shaped", () => {
  // Two rows for one day — the check-then-insert in logStudySession can write
  // that — arriving in two different shapes. Unsliced they are two strings and
  // neither matches today's key, so the streak reads zero.
  const today = localDateKey();
  const rows = [{ studied_at: today }, { studied_at: `${today}T14:03:00.000Z` }];
  assert.equal(streakFromDays(rows.map((r) => dayKey(r.studied_at))), 1);
});

test("a heatmap cell is looked up by the key StudyHeatmap draws", () => {
  // The component builds each cell's key with localDateKey and asks the set for
  // it, so a set holding anything longer answers no to every cell it has.
  const today = localDateKey();
  const studied = new Set([{ studied_at: `${today}T14:03:00.000Z` }].map((s) => dayKey(s.studied_at)));
  assert.equal(studied.has(today), true);
  assert.match(src("components/StudyHeatmap.tsx"), /studiedDates\.has\(key\)/);
});

// ============================================================== one reading

/** The columns that hold a day the app compares as a string. */
const DAY_COLUMNS = ["studied_at", "next_review", "exam_date"];

/**
 * The functions allowed to receive one straight off a row.
 *
 * `dayKey` is the reader. The other two are the two rules built on it — "is
 * this card due" and "how many days until the exam" — and each is checked below
 * for actually going through `dayKey`, so this list can't become a way to opt
 * out by wrapping a raw comparison in a new name.
 */
const READERS = ["dayKey", "isDue", "getDaysUntilExam"];

/**
 * Every read of a day column that doesn't go through one of them.
 *
 * A read is a member access — `row.next_review`, `exam?.exam_date`,
 * `res.data[0].exam_date`. The leading dot is what keeps type declarations
 * (`next_review?: string`), object literals (`{ exam_date: examDate }`) and
 * column lists (`"pack_id, exam_date"`) out of it: none of those is a value
 * anyone compares.
 */
export function rawDayReads(source: string): string[] {
  const code = withoutComments(source);
  const out: string[] = [];
  const re = new RegExp(`\\.(${DAY_COLUMNS.join("|")})\\b`, "g");
  for (let m = re.exec(code); m; m = re.exec(code)) {
    // Left to the front of the whole expression, so `dayKey(res.data[0].x)`
    // reads as wrapped rather than as `[0].x` sitting on its own.
    let i = m.index;
    while (i > 0 && /[A-Za-z0-9_$.?[\]]/.test(code[i - 1])) i--;
    const before = code.slice(0, i);
    if (READERS.some((r) => before.endsWith(`${r}(`))) continue;
    // The whole line, because that is what someone has to go and look at.
    const from = code.lastIndexOf("\n", m.index) + 1;
    const to = code.indexOf("\n", m.index);
    out.push(code.slice(from, to === -1 ? code.length : to).trim());
  }
  return out;
}

test("the scanner finds a raw read, and only a raw read", () => {
  const fixture = `
    // A comment about row.next_review is not a read of it.
    /** Nor is exam.exam_date in a docblock. */
    type P = { next_review?: string; exam_date: string };
    const cols = "pack_id, exam_date";
    const write = { exam_date: input, studied_at: today };
    const a = dayKey(row.studied_at);
    const b = isDue(prog?.next_review, today);
    const c = getDaysUntilExam(exam.exam_date);
    const d = dayKey(res.data[0].exam_date);
    const bad1 = prog.next_review <= today;
    const bad2 = new Set(rows.map((s) => s.studied_at));
    const bad3 = String(r.studied_at).slice(0, 10);
  `;
  const hits = rawDayReads(fixture);
  assert.deepEqual(hits, [
    "const bad1 = prog.next_review <= today;",
    "const bad2 = new Set(rows.map((s) => s.studied_at));",
    "const bad3 = String(r.studied_at).slice(0, 10);",
  ]);
});

test("the scanner reads code, not the comments about it", () => {
  // lib/dates.ts names `.next_review` inside its own docblock, so a scan that
  // skipped stripping would fail on the file that fixes the bug.
  assert.deepEqual(rawDayReads("// row.next_review <= today\n/* s.studied_at */\n"), []);
});

test("nothing in the app reads a stored day for itself", () => {
  const guilty = sources()
    .flatMap(([rel, code]) => rawDayReads(code).map((hit) => `${rel} — ${hit}`))
    .sort();
  assert.deepEqual(guilty, [], "these compare a day the app hasn't read yet");
});

test("the two rules on the list are rules about a day dayKey read", () => {
  // Otherwise READERS is a way in: name a function, take the row raw, compare.
  assert.match(src("lib/review-queue.ts"), /export function isDue\([\s\S]*?\{\n  const due = dayKey\(nextReview\);/);
  assert.match(src("lib/spaced-repetition.ts"), /const key = dayKey\(stored\);/);
  assert.equal(READERS.length, 3, "a fourth reader needs the same proof");
  assert.equal(DAY_COLUMNS.length, 3, "a fourth day column needs to be scanned too");
});

test("the day columns this file names are the ones the app stores", () => {
  // A column renamed out from under the scan takes the scan with it, silently.
  for (const col of DAY_COLUMNS) {
    const written = sources().filter(([, code]) => new RegExp(`\\b${col}:`).test(withoutComments(code)));
    assert.ok(written.length > 0, `nothing writes ${col} — is it still a column?`);
  }
});

test("nobody hand-rolls the reading any more", () => {
  // The two spellings this replaced. Either one reappearing is a second answer
  // to a question that now has one.
  const guilty = sources()
    .filter(([rel]) => rel !== "lib/dates.ts")
    .filter(([, code]) => {
      const c = withoutComments(code);
      return /\bstudied_at\b[^\n]*slice\(0,\s*10\)|\bnext_review\b[^\n]*slice\(0,\s*10\)|\bexam_date\b[^\n]*slice\(0,\s*10\)/.test(c)
        || /\/\^\(?\\d\{4\}\)?-/.test(c);
    })
    .map(([rel]) => rel);
  assert.deepEqual(guilty, [], "a second way to read a stored day");
});

test("the review queue, the pack badge and the dashboard badge ask the same question", () => {
  // Three screens count "due today". They had three copies of the comparison,
  // which is two chances for a badge to disagree with the session it opens.
  //
  // Sharing `isDue` closed the date half of that and left the rest open: the
  // two screens still decided for themselves which rows to run it over, and
  // both got it wrong in a different direction. They ask `dueCardsByPack` for
  // the cards now, so the date comparison has exactly one caller.
  const callers = sources()
    .filter(([, code]) => /\bisDue\(/.test(withoutComments(code)))
    .map(([rel]) => rel)
    .sort();
  assert.deepEqual(callers, ["lib/review-queue.ts"]);
});
