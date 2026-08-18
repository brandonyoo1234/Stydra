/**
 * "Today is locked in", at the end of a quiz that never wrote today down.
 *
 * The quiz results badge is drawn from `studyLogged`, a ref holding the promise
 * of today's `study_sessions` write. Only one thing ever filled it: answering a
 * question. Every other path to the results screen left it `null`, and the
 * badge asked `(await studyLogged.current) !== false` — which is `null !== false`,
 * which is `true`. Nobody could read it came out the same as it came back yes.
 *
 * There is nothing exotic about the path that gets there. A student answers the
 * last question of a ten-question quiz, reads the explanation, and closes the
 * tab. lib/quiz-run-store.ts keeps that run for a week and hands it back with
 * `current` still on the last question and its answer already filled in, so the
 * only control on screen when they return is "See results". Pressing it is the
 * entire visit: `handleNext` finishes the quiz, `showStreak` reads a streak that
 * is real — `streakFromDays` anchors on yesterday too, so a student who studied
 * yesterday still scores whatever they scored — and prints "🔥 12 day streak,
 * today is locked in" over a day with no row behind it. Tomorrow the walk breaks
 * and the twelve is gone, and the screen that told them it was safe is the last
 * one they saw.
 *
 * The rule this file encodes, on both halves:
 *
 *   The badge may claim today is on record only from a write this run made and
 *   heard the answer to. However a run reaches the results screen — however many
 *   of its answers were given in this sitting and however many in the last, down
 *   to none at all — the sentence has to agree with the server.
 *
 * and the other side of the same coin, because a fix that only ever says "not
 * saved" would satisfy the first half:
 *
 *   Finishing a quiz is studying. If the day was not on record and the write
 *   would take, the run makes it take.
 *
 * The functions under test are lifted out of app/quiz/[id]/page.tsx and run —
 * not paraphrased here. `showStreak` and the answer handler's logging statement
 * are the page's own text, compiled with the database, the logger and the two
 * state setters handed in, so what these cases exercise is the code that ships.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logStudySession } from "../lib/streak";
import { src, block, blockEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const QUIZ = withoutComments(src("app/quiz/[id]/page.tsx"));

/** The day every case is on. Fixed so nothing here depends on the clock. */
const DAY = "2026-08-18";

/** A fresh student per case: `logStudySession` memoises today per account. */
let ids = 0;
const someone = () => "44444444-4444-4444-4444-" + String(++ids).padStart(12, "0");

// ───────────────────────── the page's own code, lifted ─────────────────────────

/** The `{…}` body of the declaration `marker` opens, with the braces off. */
function liftBody(marker: string): string {
  const at = QUIZ.indexOf(marker);
  assert.notEqual(at, -1, `couldn't find ${marker} in the quiz page`);
  const body = block(QUIZ, QUIZ.indexOf("{", at)).slice(1, -1);
  assert.ok(body.trim().length > 20, `${marker} lifted an empty body`);
  return body;
}

/** The whole statement starting at `marker`, braces balanced. */
function liftStatement(marker: string): string {
  const at = QUIZ.indexOf(marker);
  assert.notEqual(at, -1, `couldn't find ${marker} in the quiz page`);
  const stmt = QUIZ.slice(at, blockEnd(QUIZ, QUIZ.indexOf("{", at)));
  assert.ok(stmt.trim().length > 20, `${marker} lifted an empty statement`);
  return stmt;
}

type Ref = { current: Promise<boolean> | null };
type Logger = (client: SupabaseClient, userId: string) => Promise<boolean>;

type Forget = (recorded: boolean) => boolean;

type ShowStreak = (
  supabase: SupabaseClient,
  uid: string,
  studyLogged: Ref,
  setDayRecorded: (recorded: boolean) => void,
  setStreak: (streak: number | null) => void,
  logStudySession: Logger,
  getStreak: (client: SupabaseClient, userId: string) => Promise<number | null>,
  forgetIfMissed: Forget,
) => Promise<void>;

type AnswerLog = (
  supabase: SupabaseClient,
  userId: string | null,
  studyLogged: Ref,
  logStudySession: Logger,
  forgetIfMissed: Forget,
) => void;

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as
  new (...args: string[]) => ShowStreak;

const showStreak: ShowStreak = new AsyncFunction(
  "supabase", "uid", "studyLogged", "setDayRecorded", "setStreak",
  "logStudySession", "getStreak", "forgetIfMissed",
  liftBody("async function showStreak"),
);

const answerLog = new Function(
  "supabase", "userId", "studyLogged", "logStudySession", "forgetIfMissed",
  liftStatement("if (userId && !studyLogged.current)"),
) as AnswerLog;

/**
 * The page's own `forgetIfMissed`, bound to one run's ref.
 *
 * Both statements above close over it, so it has to come in with them — and
 * lifted rather than written out here, because a paraphrase of it is a
 * paraphrase of half of what these cases are watching.
 */
const forgetRaw = new Function(
  "studyLogged", "recorded", liftBody("function forgetIfMissed"),
) as (ref: Ref, recorded: boolean) => boolean;
const forgetFor = (ref: Ref): Forget => (recorded) => forgetRaw(ref, recorded);

// ───────────────────────────────── the server ─────────────────────────────────

/** The five ways the write can go, and the two of them that keep the day. */
const MOODS = ["ok", "already", "readFails", "insertFails", "throws"] as const;
type Mood = (typeof MOODS)[number];

/**
 * A `study_sessions` table that answers slowly enough to be watched.
 *
 * The delay is what makes "the streak is read after the write lands" a question
 * with an answer: without it a read issued first still sees the row, because
 * both settle in the same tick.
 */
function fakeDb(mood: Mood) {
  const state = { logged: mood === "already" };
  const slow = <T>(value: T) => new Promise<T>((r) => setTimeout(() => r(value), 5));
  const client = {
    from() {
      if (mood === "throws") throw new Error("the connection went away");
      return {
        select() {
          const chain = {
            eq: () => chain,
            then(resolve: (v: unknown) => unknown) {
              return slow(
                mood === "readFails"
                  ? { data: null, error: { message: "unreachable" } }
                  : { data: state.logged ? [{ id: 1 }] : [], error: null },
              ).then(resolve);
            },
          };
          return chain;
        },
        insert() {
          if (mood === "insertFails") return slow({ error: { message: "denied" } });
          return slow(null).then(() => {
            state.logged = true;
            return { error: null };
          });
        },
      };
    },
  } as unknown as SupabaseClient;
  return { db: client, state };
}

/** Console noise from the deliberate failures, kept out of the report. */
function quiet<T>(run: () => Promise<T>): Promise<T> {
  const original = console.error;
  console.error = () => {};
  return run().finally(() => {
    console.error = original;
  });
}

// ───────────────────────────────── the corpus ─────────────────────────────────

/** Deterministic, so a failure is the same failure on the next run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Shape = {
  /** How long the quiz is. */
  questions: number;
  /** How many of its answers were given in this sitting; the rest were resumed. */
  answeredNow: number;
  mood: Mood;
};

/**
 * Every shape of run that can press "See results".
 *
 * A run gets there with all of its questions answered, so the only thing that
 * varies is where the answering happened. `answeredNow === 0` is the resumed run
 * that had nothing left to do, and is the shape the badge was wrong about; the
 * corpus is built so it is a large minority rather than a curiosity.
 */
function corpus(): Shape[] {
  const random = rng(20260818);
  const shapes: Shape[] = [];
  for (let i = 0; i < 72; i++) {
    const questions = 1 + Math.floor(random() * 12);
    // A third of the runs finish on a visit that answered nothing.
    const answeredNow = random() < 0.34 ? 0 : 1 + Math.floor(random() * questions);
    shapes.push({ questions, answeredNow, mood: MOODS[i % MOODS.length] });
  }
  return shapes;
}

type Outcome = {
  /** What the badge claimed: `dayRecorded`. */
  claimed: boolean | null;
  /** Whether the server ends the run with today on record. */
  logged: boolean;
  /** Whether answering started the write, before the results screen ran. */
  startedByAnswer: boolean;
  /** What the server looked like when the streak was read back. */
  loggedAtStreakRead: boolean | null;
};

async function finish(shape: Shape): Promise<Outcome> {
  const { db, state } = fakeDb(shape.mood);
  const uid = someone();
  const ref: Ref = { current: null };
  const log: Logger = (client, userId) => logStudySession(client, userId, DAY);
  const forget = forgetFor(ref);

  for (let i = 0; i < shape.answeredNow; i++) answerLog(db, uid, ref, log, forget);
  const startedByAnswer = ref.current !== null;
  if (ref.current) await ref.current;

  let claimed: boolean | null = null;
  let loggedAtStreakRead: boolean | null = null;
  await showStreak(
    db, uid, ref,
    (recorded) => { claimed = recorded; },
    () => {},
    log,
    async () => { loggedAtStreakRead = state.logged; return 12; },
    forget,
  );
  return { claimed, logged: state.logged, startedByAnswer, loggedAtStreakRead };
}

// ────────────────────────────────── the rule ──────────────────────────────────

test("the badge agrees with the server on every way a quiz can be finished", async () => {
  await quiet(async () => {
    for (const shape of corpus()) {
      const where = `${shape.questions} questions, ${shape.answeredNow} answered now, ${shape.mood}`;
      const out = await finish(shape);

      // The whole rule in one line: the sentence and the row say the same thing.
      assert.equal(out.claimed, out.logged, `the badge and the server disagree — ${where}`);

      // And said the same way round. A screen that claimed "locked in" over a
      // missing row is the defect; one that claimed "not saved" over a row that
      // is there would be the mirror of it, and just as false.
      if (!out.logged) {
        assert.equal(out.claimed, false, `claimed a day that was never written — ${where}`);
      }
    }
  });
});

test("finishing a quiz records the day, whichever sitting the answers came from", async () => {
  await quiet(async () => {
    for (const shape of corpus()) {
      if (shape.mood !== "ok") continue;
      const where = `${shape.questions} questions, ${shape.answeredNow} answered now`;
      const out = await finish(shape);
      // Including the run that answered nothing today. Pressing "See results" on
      // a quiz you sat down to a week ago is still finishing a quiz, and the
      // write is memoised per day and per account, so on the ordinary path this
      // costs nothing at all.
      assert.equal(out.logged, true, `the day went unwritten — ${where}`);
      assert.equal(out.claimed, true, `the day was written and the badge doubted it — ${where}`);
    }
  });
});

test("answering is still what starts the day, not the results screen", async () => {
  await quiet(async () => {
    for (const shape of corpus()) {
      if (shape.answeredNow === 0) continue;
      // Backstopping the results screen must not turn into replacing the answer
      // handler: a student who answers six questions and wanders off has studied,
      // and their day is written while they are still on the quiz.
      assert.equal(
        (await finish(shape)).startedByAnswer, true,
        `an answered question left the day unwritten — ${shape.answeredNow} of ${shape.questions}`,
      );
    }
  });
});

test("the streak is read back after the day is on record, not before", async () => {
  await quiet(async () => {
    for (const shape of corpus()) {
      if (shape.mood !== "ok" && shape.mood !== "already") continue;
      // The number under the sentence is read from the server. Reading it before
      // today's row lands shows the streak the student had yesterday on the
      // screen whose only job is to say today counted.
      assert.equal(
        (await finish(shape)).loggedAtStreakRead, true,
        `the streak was read before the day landed — ${shape.answeredNow} of ${shape.questions}, ${shape.mood}`,
      );
    }
  });
});

test("a write that rejects is not an answer of yes, on either path", async () => {
  // `logStudySession` promises not to reject, and both call sites hold a `.catch`
  // anyway because a promise nobody is watching is not the place to depend on
  // that. What the catch answers is the whole point of it: a write whose outcome
  // is unknown has to read as a day that was not kept.
  const { db } = fakeDb("ok");
  const refused: Logger = () => Promise.reject(new Error("the tab was closing"));

  const fromResults: Ref = { current: null };
  let claimed: boolean | null = null;
  await showStreak(
    db, someone(), fromResults,
    (recorded) => { claimed = recorded; },
    () => {},
    refused,
    async () => 12,
    forgetFor(fromResults),
  );
  assert.equal(claimed, false, "a rejected write was read as a day on record");

  const fromAnswer: Ref = { current: null };
  const started = (() => {
    answerLog(db, someone(), fromAnswer, refused, forgetFor(fromAnswer));
    return fromAnswer.current;
  })();
  assert.notEqual(started, null, "an answer has to start the day");
  assert.equal(await started, false, "a rejected write was held as a yes");
});

test("a signed-out reader writes nothing", async () => {
  // The answer handler runs for anyone with the quiz on screen. There is no day
  // to record for a student the page never identified, and `logStudySession`
  // takes a `userId` it would have to invent.
  const { db, state } = fakeDb("ok");
  const ref: Ref = { current: null };
  answerLog(db, null, ref, (client, userId) => logStudySession(client, userId, DAY), forgetFor(ref));
  assert.equal(ref.current, null, "the quiz logged a day for nobody");
  assert.equal(state.logged, false);
});

// ──────────────────────── the corpus exercises the shapes ────────────────────────

test("the corpus contains the runs this rule is about", () => {
  const shapes = corpus();
  assert.ok(shapes.length >= 60, `only ${shapes.length} runs generated`);

  // The shape the badge was wrong about: every answer given on a previous visit,
  // so nothing in this one ever touched `study_sessions`.
  const resumedToTheEnd = shapes.filter((s) => s.answeredNow === 0);
  assert.ok(resumedToTheEnd.length >= 12, `only ${resumedToTheEnd.length} runs finish without answering`);

  // …and of those, the ones where the old code's answer was flatly wrong rather
  // than accidentally right: the day was not already on record when they sat
  // down. Without these the corpus could pass on a screen that never checks.
  const wouldHaveLied = resumedToTheEnd.filter((s) => s.mood !== "already");
  assert.ok(wouldHaveLied.length >= 8, `only ${wouldHaveLied.length} runs could catch the claim`);

  // The ordinary run is still the bulk of it.
  const answeredNow = shapes.filter((s) => s.answeredNow > 0);
  assert.ok(answeredNow.length >= 30, `only ${answeredNow.length} runs answer anything`);

  // A run that answers every question in one sitting, and one that answers some
  // of them — the two halves of "the rest were resumed".
  assert.ok(shapes.some((s) => s.answeredNow === s.questions && s.questions > 1), "no run answered in one sitting");
  assert.ok(shapes.some((s) => s.answeredNow > 0 && s.answeredNow < s.questions), "no run was resumed part-way");

  // Every way the server can answer, enough times to land on both kinds of run.
  for (const mood of MOODS) {
    const runs = shapes.filter((s) => s.mood === mood);
    assert.ok(runs.length >= 12, `${mood} appears ${runs.length} times`);
    assert.ok(runs.some((s) => s.answeredNow === 0), `${mood} never meets a resumed run`);
    assert.ok(runs.some((s) => s.answeredNow > 0), `${mood} never meets an answered run`);
  }

  // Both sides of the claim occur. A corpus in which the day always saved could
  // not tell a screen that checks from a screen that says yes.
  const kept = shapes.filter((s) => s.mood === "ok" || s.mood === "already");
  assert.ok(kept.length >= 24 && shapes.length - kept.length >= 24, "the server always answers the same way");
});

test("what these cases run is the page's own text", () => {
  // The lift is the load-bearing part: paraphrasing `showStreak` here would give
  // a test that passes over a page saying anything at all.
  const body = liftBody("async function showStreak");
  assert.match(body, /logStudySession\(supabase, uid\)/, "the results screen never starts a write");
  assert.match(body, /setDayRecorded\(/);
  assert.match(body, /getStreak\(supabase, uid\)/);
  assert.ok(
    body.indexOf("logStudySession") < body.indexOf("setDayRecorded"),
    "the claim is made before the write it is about",
  );

  const stmt = liftStatement("if (userId && !studyLogged.current)");
  assert.match(stmt, /studyLogged\.current = logStudySession\(supabase, userId\)/);
});
