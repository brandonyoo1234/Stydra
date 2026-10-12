/**
 * The streak.
 *
 * It is the retention mechanic — the number is on the dashboard, the home, the
 * profile and the end of every quiz — so the failure that matters is showing a
 * zero to someone who has one. There are two ways to do that and this file
 * covers both.
 *
 * The first is arithmetic: walking the days wrong. That was the original bug
 * here, and `streakFromDays` is where it lives.
 *
 * The second is epistemic, and it went unnoticed for longer. `getStreak`
 * returned a bare `number`, and a `number` has nowhere to put "I don't know" —
 * so a timeout, a captive portal, or an RLS policy saying no all arrived at the
 * screens as the same value a brand-new account has. The dashboard was the
 * worst of them: the largest number on the page went to `0`, the flame beside
 * it went grey, and the line underneath changed to "Study any pack today to
 * start your streak", which is the app telling someone forty days in that they
 * lost it. It already had a banner for reads that failed — it names four of
 * them — and the streak could not join that list, because there was no value it
 * could carry to say so.
 *
 * So `getStreak` answers `number | null`, and each screen decides what to do
 * with the null. What none of them may do is print it as a zero: zero is a real
 * state with a real sentence attached, and it has to stay reachable only from a
 * read that really came back empty.
 *
 * `logStudySession` is here too. It is the write the whole number rests on, it
 * had no test at all, and both of its callers fire it and walk away.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { bestStreakFromDays, streakFromDays, localDateKey } from "../lib/dates";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { getStreak, getStreaks, logStudySession } from "../lib/streak";
import { PAGE_SIZE } from "../lib/paged";

/** A fixed local Wednesday, so the tests don't drift with the calendar. */
const TODAY = new Date(2026, 6, 27, 14, 30);
const day = (n: number) => {
  const d = new Date(TODAY);
  d.setDate(TODAY.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

test("no sessions is no streak", () => {
  assert.equal(streakFromDays([], TODAY), 0);
});

test("studying today starts a streak of one", () => {
  assert.equal(streakFromDays([day(0)], TODAY), 1);
});

test("consecutive days ending today count", () => {
  assert.equal(streakFromDays([day(0), day(1), day(2), day(3)], TODAY), 4);
});

test("a streak survives the morning before you've studied", () => {
  // The bug this file exists for: the walk compared the newest session against
  // today, so a user who hadn't opened a pack yet saw 0 instead of 30. It came
  // back the moment they studied, which reads as the app losing it and
  // handing it back.
  assert.equal(streakFromDays([day(1), day(2), day(3)], TODAY), 3);

  const thirty = Array.from({ length: 30 }, (_, i) => day(i + 1));
  assert.equal(streakFromDays(thirty, TODAY), 30);
});

// ───────────────────────────────────────────────────────── the grace day
//
// One missed day is bridged and the bridge is spent. These six are the whole
// rule; `streakFromDays` carries the reasoning.

test("one missed day is bridged, not fatal", () => {
  // Studied today, and the three days before last — the gap at day 1 is the
  // late shift this grace exists for, and the four study days still count.
  assert.equal(streakFromDays([day(0), day(2), day(3), day(4)], TODAY), 4);
});

test("a bridged day is not itself a study day", () => {
  // Three dates, four calendar days. The number is the days they studied.
  assert.equal(streakFromDays([day(0), day(2), day(3)], TODAY), 3);
});

test("yesterday missed, today not opened yet, and the streak still stands", () => {
  // The oldest way to lose a streak: miss a day, and by the time you look the
  // app has already deleted it, so there is nothing left to come back for.
  assert.equal(streakFromDays([day(2), day(3), day(4)], TODAY), 3);
});

test("two missed days in a row end the streak", () => {
  assert.equal(streakFromDays([day(0), day(3), day(4)], TODAY), 1);
});

test("a second grace inside the week is not granted", () => {
  // Gaps at day 1 and day 4. The first is bridged; the second is a week too
  // soon, so the walk stops there rather than sewing an every-other-day habit
  // into an unbroken streak.
  assert.equal(streakFromDays([day(0), day(2), day(3), day(5), day(6)], TODAY), 3);
});

test("a second grace a full week further back is granted", () => {
  // Gaps at day 1 and day 10 — more than seven days apart, so both bridge.
  const days = [day(0), ...[2, 3, 4, 5, 6, 7, 8, 9].map(day), day(11), day(12)];
  assert.equal(streakFromDays(days, TODAY), 11);
});

test("a duplicate day doesn't cut the streak short", () => {
  // logStudySession checks then inserts, so two tabs can write the same day.
  assert.equal(streakFromDays([day(0), day(0), day(1), day(2)], TODAY), 3);
});

test("rows in the wrong order still count", () => {
  // The query asks for newest first; nothing should depend on getting it.
  assert.equal(streakFromDays([day(2), day(0), day(3), day(1)], TODAY), 4);
});

// ─────────────────────────────────────────── two clocks, one column of days

/*
 * The keys in `study_sessions` are written by a browser and this function is
 * asked by whoever is reading. On the dashboard those are the same clock. In
 * app/api/cron/reminders they are not: Vercel runs the process in UTC and
 * vercel.json fires it at 14:00, which is already the next day from UTC+10
 * east and still yesterday nowhere. So the newest key can be one day *ahead* of the
 * clock asking, and it means the student's calendar turned over — not that
 * they studied in the future.
 *
 * The guard further down ("no day key in the app is cut out of a UTC
 * timestamp") cannot see any of this. It greps for `toISOString().slice(0,10)`,
 * and the cron never did that — it calls localDateKey() correctly, on a machine
 * whose local time is UTC. Right call, wrong calendar. The only way to reach it
 * is to drive the walk with a clock that disagrees with the days, which is what
 * these do.
 */

const tomorrow = (n = 0) => {
  const d = new Date(TODAY);
  d.setDate(TODAY.getDate() + 1 - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

test("a session dated ahead of the reader's clock is today, not the future", () => {
  // The shipped bug, at its smallest: one student, one session, half past
  // midnight their time. It scored 0 — and 0 is not a small error here, it is
  // the value that changes which email they get.
  assert.equal(streakFromDays([tomorrow()], TODAY), 1);
});

test("a streak counted from east of the reader keeps its whole length", () => {
  // Forty days is the number worth protecting, so check the walk continues off
  // the moved anchor rather than just surviving its first step: today, and
  // every day behind it, are all one further back than this clock thinks.
  const forty = Array.from({ length: 40 }, (_, i) => tomorrow(i));
  assert.equal(streakFromDays(forty, TODAY), 40);
});

test("the day ahead doesn't rescue a streak that really did break", () => {
  // The correction moves the anchor; it must not widen the gap the walk will
  // tolerate. Studied on their tomorrow and then nothing until three days
  // back is one day, the same as it would be read from any other clock.
  assert.equal(streakFromDays([tomorrow(), tomorrow(3), tomorrow(4)], TODAY), 1);
});

test("a student who hasn't opened it yet today still reads from yesterday", () => {
  // The anchor only moves on evidence. Nothing here is ahead, so this is the
  // ordinary case and it has to be untouched by any of the above.
  assert.equal(streakFromDays([day(1), day(2)], TODAY), 2);
});

test("a device with the year wrong doesn't pin the streak at one", () => {
  // A key further out than tomorrow is not a timezone — there isn't one — it
  // is a clock that is simply wrong, and the row outlives the day it was
  // written. Anchoring on it would answer 1 forever, because nothing else in
  // the column is consecutive with it. Dropped, and the real days still count.
  assert.equal(streakFromDays(["2031-01-01", day(0), day(1), day(2)], TODAY), 3);
  // Two days out is the same answer for the same reason. It reads more like a
  // near miss than the year being wrong, which is exactly why the bound is
  // written down: 26 hours is the widest any two calendars are apart.
  assert.equal(streakFromDays([tomorrow(-1), day(0), day(1), day(2)], TODAY), 3);
});

test("a garbled key doesn't count as a study day", () => {
  // dayKey() answers "" for anything it can't read, and "" is below every real
  // key — so it survives the filter above and has to fall out of the walk on
  // its own. It sorts last, which is where a value meaning "no day" belongs.
  assert.equal(streakFromDays(["", day(0)], TODAY), 1);
});

test("the streak counts calendar days, not 24-hour windows", () => {
  // A session at 23:50 and the next at 00:10 is a two-day streak, and one at
  // 09:00 today after 22:00 yesterday is too — what matters is the date key.
  const lateNight = new Date(2026, 6, 27, 0, 10);
  assert.equal(streakFromDays(["2026-07-27", "2026-07-26"], lateNight), 2);
});

test("month and year boundaries don't break the walk", () => {
  const newYearsDay = new Date(2027, 0, 1, 9, 0);
  assert.equal(
    streakFromDays(["2027-01-01", "2026-12-31", "2026-12-30"], newYearsDay),
    3,
    "31 December to 1 January is consecutive"
  );

  const marchFirst = new Date(2028, 2, 1, 9, 0); // 2028 is a leap year
  assert.equal(
    streakFromDays(["2028-03-01", "2028-02-29", "2028-02-28"], marchFirst),
    3,
    "29 February exists in 2028"
  );
});

// ============================================================ reading it back

const USER = "11111111-1111-1111-1111-111111111111";

/**
 * A user id no other test in this file uses.
 *
 * `logStudySession` remembers who it has recorded today, which is the point of
 * it: two tests sharing an id would share that answer, and the second one would
 * never reach the database at all. A fresh id is a fresh student.
 */
let ids = 0;
const someone = () => "22222222-2222-2222-2222-" + String(++ids).padStart(12, "0");

/** The local date key `n` days back from the real now, which is what the
 *  functions below use — they take no clock. */
function realDay(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDateKey(d);
}

/** Console noise from the deliberate failures below, kept out of the report. */
function quiet<T>(run: () => Promise<T>): Promise<T> {
  const original = console.error;
  console.error = () => {};
  return run().finally(() => {
    console.error = original;
  });
}

/** One statement the code under test issued. */
type Op = {
  table: string;
  columns: string;
  eq: [string, string][];
  /** The key the page was sorted on, which is what makes the pages line up. */
  order?: string;
  range?: [number, number];
  insert?: { user_id: string; studied_at: string };
};

type Answer = { data?: unknown[] | null; error?: unknown };

/**
 * A Supabase stand-in that records what was asked and answers from a script.
 *
 * `pages` is consumed in order across every `range()` call, which is how a read
 * that succeeds on its first page and fails on its second gets expressed — the
 * case that separates "no streak" from "we only got part of it".
 */
function fakeDb(answers: { read?: Answer; pages?: Answer[]; insert?: { error?: unknown } } = {}) {
  const ops: Op[] = [];
  let nextPage = 0;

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
              const page = answers.pages?.[nextPage++] ?? {};
              // `"data" in page`, not `?? []`: a script that says `{ data: null }`
              // means null, which is a distinct answer supabase-js really gives.
              return Promise.resolve({
                data: "data" in page ? page.data : [],
                error: page.error ?? null,
              });
            },
            // Awaiting the chain itself is the unpaged read logStudySession does.
            then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
              const r = answers.read ?? {};
              return Promise.resolve({
                data: "data" in r ? r.data : [],
                error: r.error ?? null,
              }).then(resolve, reject);
            },
          };
          return chain;
        },
        insert(row: { user_id: string; studied_at: string }) {
          ops.push({ table, columns: "", eq: [], insert: row });
          return Promise.resolve({ error: answers.insert?.error ?? null });
        },
      };
    },
  };

  return { db: client as unknown as SupabaseClient, ops };
}

/** `n` distinct study days, oldest first, the newest of them `from` days back. */
function studyDays(n: number, from = 0): { studied_at: string }[] {
  return Array.from({ length: n }, (_, i) => ({ studied_at: realDay(from + n - 1 - i) }));
}

test("a failed read is not a streak of zero", async () => {
  const { db } = fakeDb({ pages: [{ error: { message: "network" } }] });
  assert.equal(await quiet(() => getStreak(db, USER)), null,
    "a dropped read has to say it doesn't know");
});

test("a read that returned nothing at all is not a streak of zero", async () => {
  // supabase-js answers `{ data: null, error: null }` when the response isn't
  // what it expected. Neither field says failure, and the old code took the
  // empty list straight through into the walk.
  const { db } = fakeDb({ pages: [{ data: null }] });
  assert.equal(await quiet(() => getStreak(db, USER)), null);
});

test("a truncated read is not a shorter streak", async () => {
  // A full first page and a second that never arrived. What we hold is a prefix
  // by `id` — an arbitrary slice of the calendar, not the recent end of it — so
  // counting it produces a confident wrong number.
  const { db } = fakeDb({ pages: [{ data: studyDays(PAGE_SIZE) }, { error: { message: "gone" } }] });
  assert.equal(await quiet(() => getStreak(db, USER)), null);
});

test("an account that has genuinely never studied has a streak of zero", async () => {
  // The other half of the contract. Null must not swallow the real zero, or
  // "Study any pack today to start your streak" is never shown to the person it
  // was written for.
  const { db } = fakeDb({ pages: [{ data: [] }] });
  assert.equal(await getStreak(db, USER), 0);
});

test("consecutive days are counted, and a gap ends the count", async () => {
  const { db } = fakeDb({
    // A gap of two days, so the grace day in `streakFromDays` doesn't bridge it.
    pages: [{ data: [realDay(0), realDay(1), realDay(2), realDay(5)].map((d) => ({ studied_at: d })) }],
  });
  assert.equal(await getStreak(db, USER), 3);
});

test("a timestamp column is read as the day it falls on", async () => {
  // `studied_at` is a date, but nothing stops it arriving as a full timestamp,
  // and `2026-07-29T14:03:00Z` compared against `2026-07-29` matches nothing.
  const { db } = fakeDb({ pages: [{ data: [{ studied_at: `${realDay(0)}T14:03:00.000Z` }] }] });
  assert.equal(await getStreak(db, USER), 1);
});

test("the read is paged, and paged on the primary key", async () => {
  const { db, ops } = fakeDb({
    pages: [{ data: studyDays(PAGE_SIZE) }, { data: studyDays(3, PAGE_SIZE) }],
  });
  await getStreak(db, USER);

  assert.equal(ops.length, 2, "a full page has to be followed by a request for the next one");
  for (const op of ops) {
    assert.deepEqual(op.eq, [["user_id", USER]], "every page has to be scoped to the user");
    // Not `studied_at`: the unique index on (user_id, studied_at) is a
    // migration, applied since and only where it was run, so days can tie on
    // any other database, and a tie can reshuffle across a page
    // boundary — dropping a day, which shortens a streak by more than a day.
    assert.equal(op.order, "id", "a page without a unique order isn't a page");
  }
  assert.deepEqual(ops[0].range, [0, PAGE_SIZE - 1]);
  assert.deepEqual(ops[1].range, [PAGE_SIZE, 2 * PAGE_SIZE - 1]);
});

test("it reads only the column it uses", async () => {
  const { db, ops } = fakeDb({ pages: [{ data: [] }] });
  await getStreak(db, USER);
  assert.equal(ops[0].table, "study_sessions");
  assert.equal(ops[0].columns, "studied_at");
});

// ============================================================== writing it down

test("a day already logged is not logged again", async () => {
  const { db, ops } = fakeDb({ read: { data: [{ id: 7 }] } });
  await logStudySession(db, someone());
  assert.equal(ops.filter((o) => o.insert).length, 0);
});

test("a day not yet logged is logged, under today's local date", async () => {
  const user = someone();
  const { db, ops } = fakeDb({ read: { data: [] } });
  await logStudySession(db, user);

  const writes = ops.filter((o) => o.insert);
  assert.equal(writes.length, 1);
  // Local, not UTC. A student in KST rolls into a new UTC day at 09:00 their
  // time, and a UTC key would file that morning's session under yesterday —
  // which reads as a broken streak the next time they open the app.
  assert.deepEqual(writes[0].insert, { user_id: user, studied_at: localDateKey() });
});

test("a read it doesn't trust doesn't become a write", async () => {
  // The failure this guards is a duplicate row, not a missing one: a failed
  // read looks exactly like "not logged yet", and writing on that guess adds a
  // second row for a day that already had one.
  const { db, ops } = fakeDb({ read: { error: { message: "network" } } });
  await quiet(() => logStudySession(db, someone()));
  assert.equal(ops.filter((o) => o.insert).length, 0);
});

test("the check is scoped to this user and this day", async () => {
  const user = someone();
  const { db, ops } = fakeDb({ read: { data: [] } });
  await logStudySession(db, user);
  assert.deepEqual(ops[0].eq, [["user_id", user], ["studied_at", localDateKey()]]);
  // `select("id")`, not `.single()`: PostgREST answers PGRST116 for "more than
  // one row" exactly as it does for "no rows", so an existing duplicate read as
  // "not logged yet" and this added a third.
  assert.equal(ops[0].columns, "id");
});

test("losing the race to a second tab is not an error", async () => {
  // 23505 means the row we were about to write is already there, which is the
  // outcome we wanted. Logging it would put a red line in the console of every
  // student who studies with two tabs open.
  const errors: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    const { db } = fakeDb({ read: { data: [] }, insert: { error: { code: "23505" } } });
    await logStudySession(db, someone());
  } finally {
    console.error = original;
  }
  assert.deepEqual(errors, []);
});

test("a write that failed for any other reason is reported", async () => {
  const errors: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    const { db } = fakeDb({ read: { data: [] }, insert: { error: { code: "42501" } } });
    await logStudySession(db, someone());
  } finally {
    console.error = original;
  }
  assert.equal(errors.length, 1, "an outage that loses the day has to leave a trace");
});

test("it doesn't throw, whatever happens", async () => {
  // Both callers fire it and walk away — `logStudySession(supabase, id)` with
  // no await and no catch — so a rejection here is an unhandled one, in the
  // middle of a study session.
  const { db } = fakeDb({ read: { error: { message: "x" } }, insert: { error: { code: "42501" } } });
  await quiet(() => logStudySession(db, someone()));
});

test("a client that throws is reported, not left as an unhandled rejection", async () => {
  // supabase-js answers `{ error }` rather than throwing, which is what made
  // the line above safe. It is the only thing that made it safe, and nothing
  // here holds the promise to catch it if that ever stops being true.
  const throwing = {
    from() {
      throw new Error("the client itself came apart");
    },
  } as unknown as SupabaseClient;
  await quiet(() => logStudySession(throwing, someone()));
});

// ─────────────────────────────── once a day, not once a card ────────────────

test("a session of ratings checks the day once, not once a card", async () => {
  // Every caller fires this per card rated, so a fifty-card review used to
  // issue fifty reads of `study_sessions` to write one row.
  const user = someone();
  const { db, ops } = fakeDb({ read: { data: [] } });
  for (let i = 0; i < 5; i++) await logStudySession(db, user);

  assert.equal(ops.filter((o) => !o.insert).length, 1, "one check for the whole session");
  assert.equal(ops.filter((o) => o.insert).length, 1, "and the one row it was for");
});

test("two cards rated inside one round trip write one row, not two", async () => {
  // The race the check couldn't win: both reads came back empty, both inserted,
  // and the day got two rows. The unique index that would have caught it is in
  // db/one-row-per-key.sql, applied since — where it was run, and nowhere else.
  const user = someone();
  const { db, ops } = fakeDb({ read: { data: [] } });
  await Promise.all([
    logStudySession(db, user),
    logStudySession(db, user),
    logStudySession(db, user),
  ]);
  assert.equal(ops.filter((o) => o.insert).length, 1);
});

test("a check that failed is made again on the next card", async () => {
  // The other half of remembering: an outage must not be remembered as a day
  // recorded, or the streak quietly loses it for the rest of the session.
  const user = someone();
  const failed = fakeDb({ read: { error: { message: "network" } } });
  await quiet(() => logStudySession(failed.db, user));

  const retry = fakeDb({ read: { data: [] } });
  await logStudySession(retry.db, user);
  assert.equal(retry.ops.filter((o) => o.insert).length, 1, "the day was never recorded");
});

test("one student's day is not another's", async () => {
  const first = fakeDb({ read: { data: [] } });
  await logStudySession(first.db, someone());

  const second = fakeDb({ read: { data: [] } });
  await logStudySession(second.db, someone());
  assert.equal(second.ops.filter((o) => o.insert).length, 1,
    "a shared browser would have skipped the second student's day");
});

test("studying past midnight is a new day, not one already recorded", async () => {
  const user = someone();
  const before = fakeDb({ read: { data: [] } });
  await logStudySession(before.db, user, "2026-07-27");

  const after = fakeDb({ read: { data: [] } });
  await logStudySession(after.db, user, "2026-07-28");
  const writes = after.ops.filter((o) => o.insert);
  assert.equal(writes.length, 1, "the new day has to be written");
  assert.equal(writes[0].insert?.studied_at, "2026-07-28");
});

// ================================================================ the screens

const ROOT = join(import.meta.dirname, "..");
const source = (rel: string) => withoutComments(readFileSync(join(ROOT, rel), "utf8"));

const SCREENS: [string, string][] = [
  ["dashboard", "app/dashboard/page.tsx"],
  ["home", "app/signed-in-home.tsx"],
  ["profile", "app/profile/page.tsx"],
  ["quiz", "app/quiz/[id]/page.tsx"],
];

/** The two that page `study_sessions` for the heatmap on the way in. */
const DERIVED = ["app/dashboard/page.tsx", "app/signed-in-home.tsx"];

test("no day key in the app is cut out of a UTC timestamp", () => {
  // `new Date().toISOString().slice(0, 10)` is the UTC date, and every day key
  // in this app is a *local* one: streak days, heatmap cells, daily-review
  // keys, spaced-repetition due dates. A student in KST rolls into the next UTC
  // day at 09:00 their time, so a UTC key files that morning's session under
  // yesterday — the streak reads as broken the next time they open the app, and
  // the heatmap sits a column to the left of the days they remember studying.
  //
  // This is a guard rather than a test because it can only fail on a clock.
  // `localDateKey()` and the UTC slice agree for most of the day in most
  // timezones, and agree all day in UTC — which is where CI runs. A test would
  // pass everywhere and catch it nowhere.
  //
  // A full `toISOString()` is fine and used in several places: an instant is an
  // instant. It's cutting a *date* out of one that's wrong.
  const offenders: string[] = [];
  for (const [file, source] of sources()) {
    for (const m of withoutComments(source)
      .matchAll(/toISOString\(\)\s*\.\s*(?:slice|substring|substr)\(\s*0|toISOString\(\)\s*\.\s*split\(/g)) {
      offenders.push(`${file}: ${m[0].replace(/\s+/g, "")}`);
    }
  }
  assert.deepEqual(offenders, [], "use localDateKey() from lib/dates instead");
});

test("every screen that holds a streak can hold not knowing it", () => {
  for (const [name, path] of SCREENS) {
    assert.match(
      source(path),
      /const \[streak, setStreak\] = useState<number \| null>\(/,
      `${name} declares a streak that can't be unknown`,
    );
  }
});

test("no screen quietly turns an unknown streak back into a zero", () => {
  // `?? 0` is the one move that undoes all of this while still typechecking.
  // It has exactly one honest use — AchievementStats, where an unlocked badge
  // is permanent and so cannot be handed out on a guess. A screen that hands
  // out badges writes it `streak: Math.max(streak ?? 0, ...)`, beside the best
  // run there has been; any other spells it `streak: streak ?? 0`.
  for (const [name, path] of SCREENS) {
    const code = source(path);
    for (const m of code.matchAll(/streak\s*\?\?\s*0/g)) {
      assert.match(code.slice(Math.max(0, m.index - 17), m.index), /streak: (?:Math\.max\()?$/,
        `${name} defaults an unknown streak to zero outside AchievementStats: ` +
        code.slice(Math.max(0, m.index - 40), m.index + 20).replace(/\s+/g, " ").trim());
    }
  }
});

test("the branch for an unknown streak doesn't print a number either", () => {
  // `?? 0` is not the only way back to the bug. A screen that writes
  // `streak === null ? "0"` typechecks, passes the guard above, and puts the
  // same lie in the same 3rem type. Whatever stands in for not knowing, it
  // can't be something a reader will take for a count.
  for (const [name, path] of SCREENS) {
    for (const m of source(path).matchAll(/streak === null \? "([^"]*)"/g)) {
      assert.doesNotMatch(m[1], /\d/,
        `${name} renders an unknown streak as "${m[1]}"`);
    }
  }
});

test("the two screens that already read the study days don't read them twice", () => {
  // Both used to call `getStreak` inside the same `Promise.all` that pages
  // `study_sessions` for the heatmap: a second full scan of the table per load,
  // on the two screens every session starts on, for a number derivable from
  // rows already in hand — and the second scan went out unpaged.
  for (const path of DERIVED) {
    const code = source(path);
    assert.ok(!/\bgetStreak\b/.test(code), `${path} reads the study days a second time`);
    assert.equal(code.match(/"study_sessions"/g)?.length, 1,
      `${path} names study_sessions more than once`);
    assert.match(code, /streakFromDays\(/, `${path} should count the days it already holds`);
  }
});

test("the ring and the flame can't disagree about today", () => {
  // Both screens draw two things about the same day from two different
  // sources: the flame counts `study_sessions`, which is the server's, and the
  // ring counts `reviewedToday`, which is a localStorage tally of this browser
  // (lib/daily.ts opens by saying so). Clear the queue on a phone in the
  // morning, open a laptop in the afternoon, and the streak is right and the
  // ring is empty — "0/10 today" in the largest type on the panel, beside a
  // flame counting that same day, on one visit.
  //
  // The home screen reconciled it the day the ring went in and the dashboard
  // did not, so the app's two signed-in screens answered the same question
  // opposite ways. Whichever one a student opens second is the one that
  // tells them the day didn't count.
  //
  // Read out of the source because the disagreement needs a database, a
  // second device and a signed-in session to reproduce; what the rule is
  // really about is that neither screen loses it in a refactor.
  for (const path of DERIVED) {
    const code = source(path);
    const at = code.indexOf("const dayDoneElsewhere");
    assert.ok(
      at > 0,
      `${path} draws a ring from this browser's counter with no way to say the server ` +
        "already has the day — see `dayDoneElsewhere` in app/signed-in-home.tsx",
    );
    const decl = code.slice(at, at + 400);
    assert.match(decl, /reviewedToday === 0/, `${path} reconciles a count it didn't check`);
    assert.match(
      code.slice(at, code.indexOf("</ProgressRing>", at)),
      /dayDoneElsewhere \? 100 :/,
      `${path} works out that the day is done and still draws the empty ring`,
    );
    assert.match(
      code,
      /dayDoneElsewhere \? \(\s*<Icon name="check"/,
      `${path} fills the ring around a zero instead of printing a tick`,
    );
  }
});

test("a screen that can't count the days says so instead of counting some", () => {
  // `sessionsRes.complete` is what stands between "no streak" and "part of a
  // streak". Drop the check and a truncated read renders as a smaller number,
  // stated with the same confidence as a real one.
  for (const path of DERIVED) {
    const code = source(path);
    const at = code.indexOf("streakFromDays(");
    assert.ok(at > 0, `${path} doesn't count the days at all`);
    assert.match(code.slice(Math.max(0, at - 300), at), /sessionsRes\.complete/,
      `${path} counts study days without checking it got all of them`);
  }
});

// ================================================== the best run there has been

/**
 * A badge is for a streak that was reached. The only number the app could
 * count was the one still running, so the two screens that hand out badges
 * gave them that: twelve days in a row, a missed weekend, and "Reach a 3-day
 * streak" was back behind a padlock on the visit after the lapse.
 */

/** `n` consecutive day keys starting at `first`, by the calendar. */
function run(first: string, n: number): string[] {
  const [y, m, d] = first.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => localDateKey(new Date(y, m - 1, d + i, 12)));
}

test("the best run outlives the gap after it", () => {
  // The brief's student: twelve days running, eighteen days away, then
  // yesterday and today.
  const days = [...run("2026-09-12", 12), "2026-10-11", "2026-10-12"];
  assert.equal(bestStreakFromDays(days), 12);
  assert.equal(streakFromDays(days, new Date(2026, 9, 12, 15)), 2, "and the flame's number is still today's");
});

test("the best run does not depend on order or on a day written twice", () => {
  const days = [...run("2026-09-12", 12), "2026-10-11", "2026-10-12"];
  const shuffled = [...days].reverse();
  shuffled.push(shuffled[3], shuffled[3], shuffled[0]);
  shuffled.unshift(days[5]);
  assert.equal(bestStreakFromDays(shuffled), 12);
  // A duplicate must not count as a second day either.
  assert.equal(bestStreakFromDays(["2026-10-12", "2026-10-12", "2026-10-12"]), 1);
});

test("no days is no run, and one day is a run of one", () => {
  assert.equal(bestStreakFromDays([]), 0);
  assert.equal(bestStreakFromDays(["2026-10-12"]), 1);
  // Two days with one between them are two runs of one, not a run of two:
  // the grace day belongs to the current streak, not to a badge.
  assert.equal(bestStreakFromDays(["2026-10-10", "2026-10-12"]), 1);
});

test("a run goes on across a month end, a leap day and a new year", () => {
  assert.equal(bestStreakFromDays(run("2026-01-29", 5)), 5);
  assert.deepEqual(run("2026-01-29", 5).slice(-2), ["2026-02-01", "2026-02-02"]);
  assert.equal(bestStreakFromDays(["2028-02-28", "2028-02-29", "2028-03-01"]), 3);
  assert.equal(bestStreakFromDays(["2027-02-28", "2027-03-01"]), 2);
  assert.equal(bestStreakFromDays(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]), 4);
  // And the later, longer run wins over an earlier one.
  assert.equal(bestStreakFromDays([...run("2026-03-01", 3), ...run("2026-05-30", 4)]), 4);
});

test("the best run reads a timestamp as its day and drops what is not a day", () => {
  assert.equal(bestStreakFromDays(["2026-10-10T23:30:00.000Z", "2026-10-11", "", "soon", "2026-10-12"]), 3);
});

test("a day the clocks change on is still one day of the run", () => {
  // Each a zone and a week with its change inside it: 23 hours in New York
  // and London in March, 25 in both in the autumn, and Cairo, whose spring
  // day starts at 01:00 because midnight is the hour that is skipped.
  const child = join(import.meta.dirname, "best-streak.child.ts");
  const cases: [string, string][] = [
    ["America/New_York", "2026-03-05"], ["America/New_York", "2026-10-29"],
    ["Europe/London", "2026-03-26"], ["Europe/London", "2026-10-22"],
    ["Africa/Cairo", "2026-04-21"], ["Africa/Cairo", "2026-10-27"],
  ];
  for (const [zone, first] of cases) {
    // Keys by plain calendar counting, so nothing here depends on this
    // process's own zone.
    const [y, m, d] = first.split("-").map(Number);
    const days = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
    const out = spawnSync(process.execPath, ["--import", "tsx", child, ...days], {
      cwd: join(import.meta.dirname, ".."),
      env: { ...process.env, TZ: zone },
      encoding: "utf8",
      timeout: 60_000,
    });
    assert.equal(out.status, 0, `child in ${zone} exited ${out.status}\n${out.stderr}`);
    const answer = JSON.parse(out.stdout) as { zone: string; best: number };
    assert.equal(answer.zone, zone, `the child did not start in ${zone}`);
    assert.equal(answer.best, 7, `${zone}, week of ${first}`);
  }
});

test("one read answers both the current streak and the best one", async () => {
  // Twelve days ending nineteen days ago, then yesterday and today.
  const rows = [...studyDays(12, 19), ...studyDays(2)];
  const { db, ops } = fakeDb({ pages: [{ data: rows }] });
  assert.deepEqual(await getStreaks(db, USER), { current: 2, best: 12 });
  assert.equal(ops.length, 1, "the best run is counted from the rows the streak already read");
  assert.equal(ops[0].table, "study_sessions");
  assert.equal(ops[0].columns, "studied_at");
  assert.deepEqual(ops[0].eq, [["user_id", USER]]);
});

test("a read that did not land in full has no best run to hand a badge for", async () => {
  const truncated = fakeDb({ pages: [{ data: studyDays(PAGE_SIZE) }, { error: { message: "gone" } }] });
  assert.equal(await quiet(() => getStreaks(truncated.db, USER)), null,
    "a thousand days in hand and the rest missing is not a 1000-day badge");
  const failed = fakeDb({ pages: [{ error: { message: "network" } }] });
  assert.equal(await quiet(() => getStreaks(failed.db, USER)), null);
  const empty = fakeDb({ pages: [{ data: [] }] });
  assert.deepEqual(await getStreaks(empty.db, USER), { current: 0, best: 0 });
});

test("getStreak is still the current streak, from the same read", async () => {
  const rows = [...studyDays(12, 19), ...studyDays(2)];
  const { db, ops } = fakeDb({ pages: [{ data: rows }] });
  assert.equal(await getStreak(db, USER), 2);
  assert.equal(ops.length, 1);
});
