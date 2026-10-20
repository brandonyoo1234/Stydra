/**
 * /review's quiet re-read keeps the exam dates it had when its exam read fails.
 *
 * The exam read cannot fail a load (lib/exam-dates.ts): a missing date costs a
 * longer interval, and that is not worth a banner over a queue that loaded. So
 * a failed read arrived as an empty Map, and on a first load that is right.
 * On the read a same-day return makes under a session (w54) it was not: the
 * packs and the ratings came back, the run passed its gate, the session lost
 * the dates it clamps each rating to, and the twenty new cards were dealt
 * newest pack first where the first load had dealt the pack with the nearest
 * exam. Different cards, so an untouched session was replaced by one on another
 * pack, and every rating after it was scheduled as if no exam were set.
 *
 * Run on the page's own `load`, lifted the way tests/review-load.test.ts lifts
 * it, with the refs a page keeps between runs kept between the runs here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { speculate } from "../lib/pack-load";
import { isSessionOutage } from "../lib/supabase-errors";
import { readExamDates, readExamDatesResult } from "../lib/exam-dates";
import { fetchAllRows } from "../lib/paged";
import { buildReviewQueue, sameCards, studyableCards, unseenBeyond, withRatedHere } from "../lib/review-queue";
import { localDateKey } from "../lib/dates";
import { readOutbox, withQueuedRatings } from "../lib/rating-outbox";
import { scheduledElsewhereOf } from "../lib/finish-next-review";
import { reviewEmptyOf } from "../lib/review-empty";
import { toEase } from "../lib/spaced-repetition";

const PAGE = withoutComments(src("app/review/page.tsx"));

const LOAD = (() => {
  const at = PAGE.indexOf("async function load()");
  assert.ok(at > 0, "/review no longer has a load");
  return `async function load() ${block(PAGE, PAGE.indexOf("{", at))}`;
})();

const SETTERS = ["setQueue", "setLoading", "setLoadFailed", "setUserId", "setExamDates", "setStudyPack", "setMoreNew", "setElsewhere", "setCaughtUp", "setDealKey", "setEmail", "setPlan"];
const NAMES = [
  "alive", "supabase", "MOCK_QUEUE", "sharedGetUser", "speculate", "storedUserId", "isSessionOutage", "console",
  "readStudyPacks", "fetchAllRows", "readExamDatesResult", "studyableCards", "buildReviewQueue", "localDateKey",
  "unseenBeyond", "withRatedHere", "ratedHere", "readOutbox", "withQueuedRatings",
  "scheduledElsewhereOf", "reviewEmptyOf", "toEase",
  "quietRun", "shown", "touched", "sameCards", "heldExams", "readPlan",
  ...SETTERS,
];

const makeLoad = (() => {
  const js = ts.transpileModule(`exports.make = (${NAMES.join(", ")}) => ${LOAD};`, {
    fileName: "review-quiet-exam-dates.tsx",
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "load didn't compile");
  return exported.make as (...v: unknown[]) => () => Promise<void>;
})();

type Queued = { packId: number; cardIndex: number; isNew: boolean };
type Exams = ReadonlyMap<number, string>;
/** What the exam_dates read answers on one run: rows, a reported error, or a throw. */
type ExamAnswer = { rows: { pack_id: number; exam_date: string }[] } | { error: unknown } | { throws: unknown };

const USER = "aaaaaaaa-0000-4000-8000-00000000000a";
/** The pack with the exam, made first. */
const A = 1;
/** The pack made yesterday, which is first in line when no exam says otherwise. */
const B = 2;
const deck = (id: number, created_at: string) => ({
  id, title: `pack ${id}`, created_at,
  flashcards: Array.from({ length: 20 }, (_, i) => ({ question: `p${id} q${i + 1}`, answer: `p${id} a${i + 1}` })),
});
/** Newest first, as readStudyPacks answers them. */
const PACKS = [deck(B, "2026-02-01T00:00:00Z"), deck(A, "2026-01-01T00:00:00Z")];

const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return localDateKey(d);
};
const EXAM = inDays(3);

/** Enough of a PostgREST client for `fetchAllRows`: no rating yet, and the exam read as told. */
function database(exam: ExamAnswer) {
  const asked: string[] = [];
  const chain = (answer: () => Promise<{ data: unknown[] | null; error: unknown }>) => {
    const q = { select: () => q, eq: () => q, order: () => q, range: answer };
    return q;
  };
  return {
    asked,
    from(table: string) {
      asked.push(table);
      if (table === "exam_dates") {
        if ("throws" in exam) throw exam.throws;
        return chain(async () => ("error" in exam ? { data: null, error: exam.error } : { data: exam.rows, error: null }));
      }
      return chain(async () => ({ data: [], error: null }));
    },
  };
}

/**
 * A /review page between runs: the state its setters wrote last, and the refs
 * that outlive a run. `run` is one pass of the page's `load`.
 */
function page() {
  const shown = { current: [] as Queued[] };
  const touched = { current: false };
  const heldExams = { current: new Map() as Exams };
  const state: { queue: Queued[]; examDates: Exams; dealKey: number } = { queue: [], examDates: new Map(), dealKey: 0 };

  async function run(exam: ExamAnswer, { quiet = false } = {}) {
    const set: Record<string, unknown[]> = {};
    const errors: unknown[][] = [];
    const db = database(exam);
    const values: Record<string, unknown> = {
      alive: true, supabase: db, MOCK_QUEUE: [],
      sharedGetUser: async () => ({ data: { user: { id: USER } }, error: null }),
      speculate, storedUserId: async () => USER, isSessionOutage,
      readStudyPacks: async () => ({ rows: PACKS, sharedIds: new Set<number>(), complete: true, error: null }),
      fetchAllRows, readExamDatesResult, studyableCards, buildReviewQueue, localDateKey,
      unseenBeyond, withRatedHere, ratedHere: { current: [] },
      readOutbox, withQueuedRatings, scheduledElsewhereOf, reviewEmptyOf, toEase,
      quietRun: quiet, shown, touched, sameCards, heldExams,
      // The plan read beside the rest (the finish's offer); not what this file is about.
      readPlan: async () => "free",
      console: { error: (...a: unknown[]) => { errors.push(a); } },
    };
    for (const s of SETTERS) values[s] = (v: unknown) => { (set[s] ??= []).push(v); };
    for (const name of NAMES) assert.ok(name in values, `nothing supplied for ${name}`);
    // The read's own line on the console, kept off the test's output.
    const said = console.error;
    console.error = (...a: unknown[]) => { errors.push(a); };
    try {
      await makeLoad(...NAMES.map((name) => values[name]))();
    } finally {
      console.error = said;
    }
    if (set.setQueue) state.queue = set.setQueue.at(-1) as Queued[];
    if (set.setExamDates) state.examDates = set.setExamDates.at(-1) as Exams;
    for (const bump of set.setDealKey ?? []) state.dealKey = (bump as (n: number) => number)(state.dealKey);
    assert.ok(db.asked.includes("exam_dates"), "this run never asked for the exam dates");
    return { set, errors };
  }
  return { run, state, shown, touched, heldExams };
}

const packsOf = (cards: Queued[]) => [...new Set(cards.map((c) => c.packId))];
const DOWN: ExamAnswer = { error: { message: "TypeError: Failed to fetch" } };
const SET: ExamAnswer = { rows: [{ pack_id: A, exam_date: EXAM }] };

/** A first load with the exam three days out: twenty new cards, all from the pack it is for. */
async function loaded() {
  const p = page();
  await p.run(SET);
  assert.equal(p.state.queue.length, 20);
  assert.deepEqual(packsOf(p.state.queue), [A], "this case needs the first load to deal the pack with the exam");
  assert.equal(p.state.examDates.get(A), EXAM);
  return p;
}

for (const [how, answer] of [["answers an error", DOWN], ["throws", { throws: new Error("no network") }]] as const) {
  test(`a quiet re-read whose exam read ${how} leaves the twenty cards and the dates where they were`, async () => {
    const p = await loaded();
    const before = p.state.queue;

    const r = await p.run(answer, { quiet: true });

    assert.equal(r.set.setQueue, undefined,
      `one failed request of three dealt another twenty, from pack ${packsOf((r.set.setQueue?.at(-1) ?? []) as Queued[]).join(", ")}`);
    assert.equal(r.set.setDealKey, undefined, "the untouched session was replaced");
    assert.equal(p.state.dealKey, 0);
    assert.equal(p.shown.current, before);
    assert.equal(p.state.examDates.get(A), EXAM,
      "the session lost the date it clamps each rating to, so a card can be scheduled past the exam");
    assert.equal(r.set.setLoading, undefined);
    assert.notEqual(r.set.setLoadFailed?.at(-1), true, "a failed exam read raised the banner");
    assert.equal(r.errors.length, 1, "the failed read should still leave its one line on the console");
  });
}

test("the dates held are the very Map the session already has, so nothing under it re-renders", async () => {
  const p = await loaded();
  const had = p.state.examDates;
  await p.run(DOWN, { quiet: true });
  assert.equal(p.state.examDates, had);
  // And a second failed return in a row is the same again.
  const r = await p.run(DOWN, { quiet: true });
  assert.equal(p.state.examDates, had);
  assert.equal(r.set.setQueue, undefined);
});

test("a quiet re-read that honestly finds no exam date clears it, and deals as an account without one", async () => {
  const p = await loaded();
  const r = await p.run({ rows: [] }, { quiet: true });
  assert.equal(p.state.examDates.size, 0, "a date deleted on another device was kept after a read that worked");
  assert.deepEqual(packsOf(p.state.queue), [B], "with no exam the new cards come from the newest pack");
  assert.equal(p.state.dealKey, 1);
  assert.equal(r.errors.length, 0);
  // And it is not brought back by a failed read after it.
  await p.run(DOWN, { quiet: true });
  assert.equal(p.state.examDates.size, 0);
  assert.deepEqual(packsOf(p.state.queue), [B]);
  assert.equal(p.state.dealKey, 1);
});

test("a quiet re-read that finds a date set since the first load takes it", async () => {
  const p = page();
  await p.run({ rows: [] });
  assert.deepEqual(packsOf(p.state.queue), [B]);
  await p.run(SET, { quiet: true });
  assert.equal(p.state.examDates.get(A), EXAM);
  assert.deepEqual(packsOf(p.state.queue), [A]);
  assert.equal(p.state.dealKey, 1);
});

test("a first load, a Retry or Keep going whose exam read fails takes what it read: no date, no banner", async () => {
  // The loud path is as it was. What it deals is on screen behind a spinner
  // that only it clears, and the dates under that deal are the ones it read.
  const p = await loaded();
  const r = await p.run(DOWN);
  assert.equal(p.state.examDates.size, 0);
  assert.deepEqual(packsOf(p.state.queue), [B]);
  assert.equal(r.set.setLoadFailed?.at(-1), false);
  assert.equal(r.set.setLoading?.at(-1), false);
  assert.equal(r.set.setDealKey, undefined);
  // The quiet read after it holds what that load dealt from, not an older
  // answer: the cards on screen are pack B's, and they stay.
  const again = await p.run(DOWN, { quiet: true });
  assert.equal(again.set.setQueue, undefined, "a failed quiet read dealt over the queue a loud load had just put up");
  assert.equal(p.state.examDates.size, 0);
});

test("a card rated while the quiet read was out still ends the run before the dates are touched", async () => {
  const p = await loaded();
  const had = p.state.examDates;
  p.touched.current = true;
  const r = await p.run({ rows: [] }, { quiet: true });
  assert.deepEqual(r.set, {});
  assert.equal(p.heldExams.current, had, "a run that drew nothing replaced the dates the session is using");
});

/* ------------------------------------------------------------ the read itself */

/** As tests/exam-clamp-reaches-review.test.ts builds it. */
function client(rows: unknown[] | null, error: unknown = null) {
  const q = { select: () => q, eq: () => q, order: () => q, range: () => Promise.resolve({ data: rows, error }) };
  return { from: () => q } as never;
}

test("readExamDatesResult says whether the read worked, and readExamDates is its dates", async () => {
  const rows = [{ pack_id: 7, exam_date: "2026-07-08T00:00:00+00:00" }, { pack_id: 9, exam_date: "nope" }];
  const good = await readExamDatesResult(client(rows), "u1");
  assert.equal(good.ok, true);
  assert.deepEqual([...good.dates], [[7, "2026-07-08"]]);
  assert.deepEqual([...(await readExamDates(client(rows), "u1"))], [[7, "2026-07-08"]]);

  const none = await readExamDatesResult(client([]), "u1");
  assert.deepEqual([none.ok, none.dates.size], [true, 0], "an account with no exam is a read that worked");

  const said = console.error;
  const lines: unknown[][] = [];
  console.error = (...a: unknown[]) => { lines.push(a); };
  try {
    const down = await readExamDatesResult(client(null, { message: "down" }), "u1");
    assert.deepEqual([down.ok, down.dates.size], [false, 0]);
    const thrown = await readExamDatesResult({ from() { throw new Error("no network"); } } as never, "u1");
    assert.deepEqual([thrown.ok, thrown.dates.size], [false, 0]);
    assert.equal(lines.length, 2, "one line on the console per failed read");
  } finally {
    console.error = said;
  }
});

test("the page holds the dates in one ref, written only by a run that drew", () => {
  assert.match(PAGE, /const heldExams = useRef<ReadonlyMap<number, string>>\(new Map\(\)\);/);
  assert.equal(PAGE.match(/heldExams\.current = /g)?.length, 1);
  const at = PAGE.indexOf("async function load()");
  const load = PAGE.slice(at, PAGE.indexOf("load().catch(", at));
  const gate = load.indexOf("if (quietRun && (failed || touched.current)) return;");
  assert.ok(gate > 0 && load.indexOf("heldExams.current = exams;") > gate,
    "the held dates are replaced before the quiet run has decided to draw anything");
  assert.match(load, /heldExams\.current = exams;\s*setExamDates\(exams\);/);
});
