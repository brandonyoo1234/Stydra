/**
 * The streak line at the end of a daily review.
 *
 * The finish said "Your streak is safe." and no number, on the one screen where
 * the student has just earned the number. It now says how many days, and the
 * thing to hold is when it may: only once today is known to be on record and
 * the days were really read. A day that was not saved is told so and carries
 * no count, and a read nobody could finish leaves the sentence without one. A
 * null is never a zero here, the same rule tests/streak.test.ts holds the home
 * to.
 *
 * Three kinds of check: the decision as a function (`finishStreak`), the read
 * against a scripted database (`readFinishStreak`), and the mount, which no
 * type check sees.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { finishStreak } from "../lib/study-fx";
import { finishStreakOf, readFinishStreak } from "../lib/finish-streak";
import { localDateKey } from "../lib/dates";
import { PAGE_SIZE } from "../lib/paged";
import { dropStudyDay, queueStudyDay } from "../lib/rating-outbox";
import { LOCALES } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";

const src = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

// ── The decision ────────────────────────────────────────────────────────────

const SAVED = { known: true, recorded: true };
const NOT_SAVED = { known: true, recorded: false };
const UNKNOWN = { known: false, recorded: false };

test("a day on record and a streak that was read is the counted sentence", () => {
  assert.deepEqual(finishStreak(SAVED, 3), { line: "days", count: 3 });
  assert.deepEqual(finishStreak(SAVED, 1), { line: "days", count: 1 }, "day one is a streak");
  assert.deepEqual(finishStreak(SAVED, 365), { line: "days", count: 365 });
});

test("a day that was not saved is told so, whatever the read came back with", () => {
  for (const streak of [null, 0, 1, 3, 40]) {
    const line = finishStreak(NOT_SAVED, streak);
    assert.deepEqual(line, { line: "notSaved" }, `streak ${streak}`);
    assert.ok(!("count" in line), "a day that was not saved carries a count");
  }
});

test("a streak nobody could count is the sentence without a number, never a zero", () => {
  assert.deepEqual(finishStreak(SAVED, null), { line: "safe" });
  // Today is on record, so a zero is a read that has not caught up with the
  // write. "0 day streak" on the screen that just counted the day is a lie.
  assert.deepEqual(finishStreak(SAVED, 0), { line: "safe" });
  assert.deepEqual(finishStreak(SAVED, -1), { line: "safe" });
  assert.deepEqual(finishStreak(SAVED, Number.NaN), { line: "safe" });
  assert.deepEqual(finishStreak(SAVED, 2.5), { line: "safe" });
});

test("until the write has answered there is no line at all", () => {
  for (const streak of [null, 0, 3]) assert.deepEqual(finishStreak(UNKNOWN, streak), { line: "none" });
  // `known` is asked first: recorded without known is not a state the claim reaches.
  assert.deepEqual(finishStreak({ known: false, recorded: true }, 3), { line: "none" });
});

test("day one for a student who has studied before is the welcome, in place of the one-day line", () => {
  assert.deepEqual(finishStreak(SAVED, 1, true), { line: "back" });
  assert.deepEqual(finishStreak(SAVED, 1, false), { line: "days", count: 1 }, "a first session ever keeps its line");
  // Only on a count of exactly one, and never past the two gates above it.
  assert.deepEqual(finishStreak(SAVED, 3, true), { line: "days", count: 3 });
  assert.deepEqual(finishStreak(SAVED, null, true), { line: "safe" });
  assert.deepEqual(finishStreak(SAVED, 0, true), { line: "safe" });
  assert.deepEqual(finishStreak(NOT_SAVED, 1, true), { line: "notSaved" });
  assert.deepEqual(finishStreak(UNKNOWN, 1, true), { line: "none" });
});

// ── The read ────────────────────────────────────────────────────────────────

type Op = { table: string; columns: string; eq: [string, string][]; order?: string; range?: [number, number] };
type Answer = { data?: unknown[] | null; error?: unknown };

/** A Supabase stand-in that records each page asked for and answers from a script. */
function fakeDb(pages: (Answer | "throw")[]) {
  const ops: Op[] = [];
  let next = 0;
  const client = {
    from(table: string) {
      return {
        select(columns: string) {
          const op: Op = { table, columns, eq: [] };
          ops.push(op);
          const chain = {
            eq(column: string, value: string) {
              op.eq.push([column, value]);
              return chain;
            },
            order(column: string) {
              op.order = column;
              return chain;
            },
            range(from: number, to: number) {
              op.range = [from, to];
              const page = pages[next++] ?? {};
              if (page === "throw") return Promise.reject(new TypeError("Failed to fetch"));
              return Promise.resolve({ data: "data" in page ? page.data : [], error: page.error ?? null });
            },
          };
          return chain;
        },
      };
    },
  };
  return { db: client as unknown as SupabaseClient, ops };
}

/** A fixed local afternoon, so the tests do not drift with the calendar. */
const TODAY = new Date(2026, 6, 27, 14, 30);
const day = (n: number) => {
  const d = new Date(TODAY);
  d.setDate(TODAY.getDate() - n);
  return localDateKey(d);
};
const rows = (...back: number[]) => back.map((n) => ({ studied_at: day(n) }));

let ids = 0;
const someone = () => "33333333-3333-3333-3333-" + String(++ids).padStart(12, "0");

/** Console noise from the deliberate failures below, kept out of the report. */
function quiet<T>(run: () => Promise<T>): Promise<T> {
  const original = console.error;
  console.error = () => {};
  return run().finally(() => {
    console.error = original;
  });
}

test("three days in a row ending today read as three, in one request", async () => {
  const user = someone();
  const { db, ops } = fakeDb([{ data: rows(2, 1, 0) }]);
  assert.deepEqual(await readFinishStreak(db, user, TODAY), { streak: 3, returning: false });
  assert.equal(ops.length, 1, "the finish asks once");
  assert.equal(ops[0].table, "study_sessions");
  assert.equal(ops[0].columns, "studied_at");
  assert.deepEqual(ops[0].eq, [["user_id", user]]);
  assert.equal(ops[0].order, "id");
  assert.deepEqual(ops[0].range, [0, PAGE_SIZE - 1]);
});

test("a gap ends the count and a timestamp is read as its day", async () => {
  const { db } = fakeDb([{ data: [...rows(5, 1), { studied_at: `${day(0)}T09:00:00` }] }]);
  assert.deepEqual(await readFinishStreak(db, someone(), TODAY), { streak: 2, returning: false });
});

test("no history, studied yesterday, and back after a gap are three different reads", () => {
  // A first session ever: today is the only day there is.
  assert.deepEqual(finishStreakOf([day(0)], TODAY), { streak: 1, returning: false });
  // Yesterday and today: a streak going on, nobody came back from anywhere.
  assert.deepEqual(finishStreakOf([day(1), day(0)], TODAY), { streak: 2, returning: false });
  // Five days, three days away, today.
  assert.deepEqual(finishStreakOf([day(8), day(7), day(6), day(5), day(4), day(0)], TODAY), { streak: 1, returning: true });
  // One day long ago is enough to have been here before.
  assert.deepEqual(finishStreakOf([day(200), day(0)], TODAY), { streak: 1, returning: true });
  // Today not on the list yet: a zero is nobody's return, and the screen prints neither.
  assert.deepEqual(finishStreakOf([day(9), day(8)], TODAY), { streak: 0, returning: false });
  assert.deepEqual(finishStreakOf([], TODAY), { streak: 0, returning: false });
  // An unreadable day is not an earlier day.
  assert.deepEqual(finishStreakOf(["", day(0)], TODAY), { streak: 1, returning: false });
});

test("the read tells a returner from a first session", async () => {
  const back = fakeDb([{ data: rows(8, 7, 6, 5, 4, 0) }]);
  const read = await readFinishStreak(back.db, someone(), TODAY);
  assert.deepEqual(read, { streak: 1, returning: true });
  assert.deepEqual(finishStreak(SAVED, read!.streak, read!.returning), { line: "back" });
  const first = fakeDb([{ data: rows(0) }]);
  const one = await readFinishStreak(first.db, someone(), TODAY);
  assert.deepEqual(one, { streak: 1, returning: false });
  assert.deepEqual(finishStreak(SAVED, one!.streak, one!.returning), { line: "days", count: 1 });
});

test("a read that failed, came back empty-handed, was cut short or threw is null, not a number", async () => {
  const failed = fakeDb([{ error: { message: "network" } }]);
  assert.equal(await quiet(() => readFinishStreak(failed.db, someone(), TODAY)), null);
  const nothing = fakeDb([{ data: null }]);
  assert.equal(await quiet(() => readFinishStreak(nothing.db, someone(), TODAY)), null);
  const full = Array.from({ length: PAGE_SIZE }, (_, i) => ({ studied_at: day(i) }));
  const cut = fakeDb([{ data: full }, { error: { message: "gone" } }]);
  assert.equal(await quiet(() => readFinishStreak(cut.db, someone(), TODAY)), null, "a prefix is not a streak");
  const threw = fakeDb(["throw"]);
  assert.equal(await quiet(() => readFinishStreak(threw.db, someone(), TODAY)), null, "it never rejects");
});

test("an account whose table is really empty reads zero, which the screen does not print", async () => {
  const { db } = fakeDb([{ data: [] }]);
  const streak = await readFinishStreak(db, someone(), TODAY);
  assert.deepEqual(streak, { streak: 0, returning: false });
  assert.deepEqual(finishStreak(SAVED, streak!.streak, streak!.returning), { line: "safe" });
});

test("a day still waiting in this browser's outbox is counted, as the home counts it", async () => {
  const user = someone();
  // Yesterday was studied offline and has not been sent: the table has only
  // today, and the home will say two the moment it opens.
  queueStudyDay(user, day(1));
  try {
    const { db } = fakeDb([{ data: rows(0) }]);
    assert.deepEqual(await readFinishStreak(db, user, TODAY), { streak: 2, returning: false });
    // Somebody else's queue is not this student's streak.
    const other = fakeDb([{ data: rows(0) }]);
    assert.deepEqual(await readFinishStreak(other.db, someone(), TODAY), { streak: 1, returning: false });
    // And a queued day cannot rescue a read that failed.
    const failed = fakeDb([{ error: { message: "network" } }]);
    assert.equal(await quiet(() => readFinishStreak(failed.db, user, TODAY)), null);
  } finally {
    dropStudyDay(user, day(1));
  }
});

// ── The mount ───────────────────────────────────────────────────────────────

const REVIEW = src("components/ReviewSession.tsx");
const FINISH = REVIEW.slice(REVIEW.indexOf("if (finished) {"));

test("the finish shows the count only from finishStreak's answer for this day and this read", () => {
  assert.match(REVIEW, /const streakLine = finishStreak\(\{ known: dayKnown, recorded: dayRecorded \}, streak\?\.streak \?\? null, streak\?\.returning \?\? false\);/);
  assert.match(REVIEW, /const welcomeBack = streakLine\.line === "back";/);
  assert.match(REVIEW, /const streakDays = streakLine\.line === "days" \? streakLine\.count : null;/);
  // The one place the counted sentence is rendered for reading, and what it is given.
  const shown = [...FINISH.matchAll(/<span key="days" className="col-start-1 row-start-1">\{t\("review\.streakDays", \{ count: (\w+) \}\)\}<\/span>/g)];
  assert.deepEqual(shown.map((m) => m[1]), ["streakDays"]);
  assert.match(
    FINISH,
    /\{userId && dayKnown && \(\s*welcomeBack \? \(\s*<span key="back" data-streak-back className="col-start-1 row-start-1">\{t\("review\.streakBack"\)\}<\/span>\s*\) : streakDays !== null \? \(\s*<span key="days" className="col-start-1 row-start-1">\{t\("review\.streakDays", \{ count: streakDays \}\)\}<\/span>\s*\) : \(\s*<span key="plain" className="col-start-1 row-start-1">\{dayRecorded \? t\("review\.streakSafe"\) : t\("review\.dayNotSaved"\)\}<\/span>\s*\)\s*\)\}/,
  );
  // `streak` itself never reaches a t() call: every count on screen went through the gate.
  assert.doesNotMatch(REVIEW, /count: streak\b/);
  // The welcome is drawn once, and its room is held like the others'.
  assert.equal(FINISH.split('t("review.streakBack")').length, 3, "one sizer and one line");
  assert.match(FINISH, /<span aria-hidden data-back-room className="invisible col-start-1 row-start-1">\{t\("review\.streakBack"\)\}<\/span>/);
});

test("the streak is read once, after the day is on record, and never before", () => {
  assert.match(
    REVIEW,
    /useEffect\(\(\) => \{\s*if \(!finished \|\| !dayRecorded \|\| !userId \|\| streakAsked\.current\) return;\s*streakAsked\.current = true;\s*void readFinishStreak\(supabase, userId\)\.then\(setStreak\);\s*\}, \[finished, dayRecorded, userId\]\);/,
  );
  assert.equal(REVIEW.split("readFinishStreak(").length, 2, "one call");
  assert.match(REVIEW, /const \[streak, setStreak\] = useState<FinishStreakRead \| null>\(null\);/);
  // The helper is one paged read of the days and nothing else from the network.
  const helper = src("lib/finish-streak.ts");
  assert.equal(helper.split("supabase.from(").length, 2);
  assert.match(helper, /withQueuedDays\(new Set\(rows\.map\(\(r\) => dayKey\(r\.studied_at\)\)\), readOutbox\(userId\)\)/);
});

test("the line's room is held from the first paint of the finish, so the number arriving moves nothing", () => {
  // Both sentences it can change between are laid out, invisible, in the same
  // grid cell as the one being read; the cell is as tall as the taller.
  assert.match(
    FINISH,
    /<p data-streak-line className="mt-1 grid text-sm"[^>]*>\s*<span aria-hidden className="invisible col-start-1 row-start-1">\{t\("review\.streakSafe"\)\}<\/span>\s*<span aria-hidden className="invisible col-start-1 row-start-1">\{t\("review\.streakDays", \{ count: STREAK_ROOM \}\)\}<\/span>/,
  );
  const room = Number(/const STREAK_ROOM = (\d+);/.exec(REVIEW)?.[1]);
  assert.ok(room >= 100 && room <= 999, "three digits is the widest streak the line holds room for");
});

// ── The words ───────────────────────────────────────────────────────────────

const DICTS = { en, si, es, fr, pt, de, hi, zh, ja, ko } as const;
/** The languages whose grammar has one form for every number. */
const ONE_FORM = new Set(["zh", "ja", "ko"]);

test("every language has the run label and the counted finish, each with its number", () => {
  assert.deepEqual(Object.keys(DICTS).sort(), [...LOCALES].sort());
  for (const [locale, dict] of Object.entries(DICTS)) {
    const review = dict.review as unknown as Record<string, unknown>;
    const label = review.inARow;
    assert.equal(typeof label, "string", `${locale} review.inARow`);
    assert.match(label as string, /\{count\}/, `${locale} review.inARow`);

    const days = review.streakDays as Record<string, string> | undefined;
    assert.ok(days && typeof days === "object", `${locale} review.streakDays is not a plural`);
    assert.deepEqual(Object.keys(days).sort(), ONE_FORM.has(locale) ? ["other"] : ["one", "other"], locale);
    for (const [form, text] of Object.entries(days)) {
      assert.match(text, /\{count\}/, `${locale} streakDays.${form}`);
      assert.match(text, /^🔥 /u, `${locale} streakDays.${form} lost its flame`);
      assert.doesNotMatch(text, /[—–]| - /, `${locale} streakDays.${form} has a dash`);
      assert.ok(text.length <= 60, `${locale} streakDays.${form} is ${text.length} characters on a 320px line`);
    }
    if (locale !== "en") {
      assert.notEqual(label, en.review.inARow, `${locale} review.inARow is the English`);
      assert.notEqual(days.other, en.review.streakDays.other, `${locale} review.streakDays is the English`);
    }
  }
  assert.equal(en.review.inARow, "{count} in a row");
  assert.equal(en.review.streakDays.other, "🔥 {count} day streak. Today is locked in.");
  assert.equal(en.review.streakDays.one, en.review.streakDays.other, "\"1 day streak\" and \"3 day streak\" are the same English");
});

test("every language welcomes a returner in one plain sentence pair, and English opens with the home's words", () => {
  const seen = new Set<string>();
  for (const [locale, dict] of Object.entries(DICTS)) {
    const text = (dict.review as unknown as Record<string, unknown>).streakBack;
    assert.equal(typeof text, "string", `${locale} review.streakBack`);
    const line = text as string;
    assert.doesNotMatch(line, /\{/, `${locale} streakBack takes no number`);
    assert.doesNotMatch(line, /[—–]| - /, `${locale} streakBack has a dash`);
    assert.doesNotMatch(line, /🔥/u, `${locale} streakBack is not the counted line`);
    assert.ok(line.length <= 60, `${locale} streakBack is ${line.length} characters on a 320px line`);
    assert.ok(!seen.has(line), `${locale} streakBack is another language's`);
    seen.add(line);
  }
  assert.equal(en.review.streakBack, "Good to see you back. Day 1 of a new streak.");
  assert.ok(en.review.streakBack.startsWith("Good to see you back."));
});
