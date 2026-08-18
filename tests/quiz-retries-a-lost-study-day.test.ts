/**
 * A quiz that gave up on the streak after one dropped packet.
 *
 * `logStudySession` throws away its memo of a user whenever the attempt behind
 * it failed — "the next card tries again", in its own words — and the daily
 * review collects on that for free, because it calls the function once per card
 * rated. A quiz calls it once. app/quiz/[id]/page.tsx holds the promise in a
 * ref so the second question doesn't write the day a second time, and it held
 * that promise whatever it resolved to. So a run whose first write came back
 * unrecorded — a read that timed out, an insert the server refused, a
 * connection that came apart between the pack loading and the first answer —
 * never wrote the day again. The student answered nine more questions, every
 * one of them found the ref full, and the only thing the results screen could
 * do at the end was report the loss it had spent the whole quiz not retrying.
 *
 * The rule this file encodes:
 *
 *   The ref suppresses a write only while one is in flight or once one has
 *   landed. An attempt that came back unrecorded wrote nothing to be second to,
 *   so the next thing in the run that counts as studying — the next answer, or
 *   failing that the results screen — tries again.
 *
 * and the half that stops the fix from becoming its own defect, because a page
 * that simply wrote on every answer would satisfy the first:
 *
 *   One write at a time and one write per recorded day. Answers given inside a
 *   single round trip issue one attempt between them, and a day already on
 *   record is never written again.
 *
 * Both are checked against a model of the rule rather than a list of expected
 * numbers: a slot that is empty, filled by an attempt, emptied again by a
 * failure and closed for good by a success. The old code is that model with the
 * "emptied again by a failure" arrow deleted.
 *
 * What runs here is the page's own text — `forgetIfMissed`, the answer
 * handler's logging statement and `showStreak`, lifted out of the source and
 * compiled with the database, the logger and the state setters handed in.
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
const someone = () => "55555555-5555-5555-5555-" + String(++ids).padStart(12, "0");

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

/** The page's own `forgetIfMissed`, bound to one run's ref. */
const forgetRaw = new Function(
  "studyLogged", "recorded", liftBody("function forgetIfMissed"),
) as (ref: Ref, recorded: boolean) => boolean;
const forgetFor = (ref: Ref): Forget => (recorded) => forgetRaw(ref, recorded);

// ───────────────────────────────── the server ─────────────────────────────────

/** How a refusal arrives. All three come back to the page as the same `false`. */
const MODES = ["readFails", "insertFails", "readRejects"] as const;
type Mode = (typeof MODES)[number];

/**
 * A `study_sessions` table that refuses the first `fails` attempts and then —
 * unless `permanent` — starts working.
 *
 * `attempts` counts every attempt that reached it, which is the number the rule
 * is about: too few means a failure was never retried, too many means a write
 * went out while one was already in flight. It is counted at the read, because
 * `recordStudyDay` opens every attempt with one and only some attempts go on to
 * insert — and it stays put for the length of an attempt, which is what lets
 * the insert below read the same verdict the select did.
 */
function fakeDb(fails: number, mode: Mode, permanent: boolean) {
  const state = { rows: 0, attempts: 0 };
  const slow = <T>(value: T) => new Promise<T>((r) => setTimeout(() => r(value), 4));
  const refused = () => state.attempts <= fails || permanent;
  const client = {
    from: () => ({
      select() {
        state.attempts++;
        const chain = {
          eq: () => chain,
          then(resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) {
            if (refused() && mode === "readRejects") {
              return slow(null)
                .then(() => { throw new Error("the connection went away"); })
                .then(resolve, reject);
            }
            return slow(
              refused() && mode === "readFails"
                ? { data: null, error: { message: "unreachable" } }
                : { data: state.rows > 0 ? [{ id: 1 }] : [], error: null },
            ).then(resolve);
          },
        };
        return chain;
      },
      insert() {
        if (refused()) return slow({ error: { message: "denied" } });
        return slow(null).then(() => {
          state.rows++;
          return { error: null };
        });
      },
    }),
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

/**
 * One moment in a run at which the student has studied.
 *
 * `paced` is a student who reads the explanation before pressing on, so the
 * write from the previous moment has come back by the time the next one starts.
 * `burst` is two answers inside one round trip — a fast reader on a slow
 * connection, which is precisely the pairing this whole file is about.
 */
type Moment = "paced" | "burst";

type Shape = {
  questions: number;
  /** The answers given in this sitting. The rest, if any, were resumed. */
  moments: Moment[];
  fails: number;
  mode: Mode;
  permanent: boolean;
};

function corpus(): Shape[] {
  const random = rng(20260818);
  const shapes: Shape[] = [];
  for (let i = 0; i < 84; i++) {
    const questions = 1 + Math.floor(random() * 12);
    // A fifth of the runs are resumed past their last answer: nothing in this
    // sitting is an answer, and the results screen is the only moment there is.
    const answered = random() < 0.2 ? 0 : 1 + Math.floor(random() * questions);
    const moments: Moment[] = [];
    for (let m = 0; m < answered; m++) moments.push(random() < 0.3 ? "burst" : "paced");
    shapes.push({
      questions,
      moments,
      fails: Math.floor(random() * 4),
      mode: MODES[i % MODES.length],
      permanent: random() < 0.25,
    });
  }
  return shapes;
}

// ────────────────────────────────── the rule ──────────────────────────────────

/**
 * The rule, as a machine: one slot, emptied by a refusal and closed by a row.
 *
 * A moment issues a write only when the slot is empty. A refusal empties it
 * again, which is the arrow the shipped page was missing; a success closes it
 * for good, which is what stops the next answer writing a second row. The
 * results screen is a moment like any other, and it always waits for its own
 * answer, so it is the last chance a run gets.
 */
function asTheRuleSaysItGoes(
  shape: Shape,
  { throughResults = true }: { throughResults?: boolean } = {},
): { attempts: number; recorded: boolean } {
  let inFlight = false;
  let recorded = false;
  let refusalsLeft = shape.fails;
  let attempts = 0;

  const start = () => {
    if (recorded || inFlight) return;
    attempts++;
    inFlight = true;
  };
  const settle = () => {
    if (!inFlight) return;
    inFlight = false;
    if (refusalsLeft > 0) refusalsLeft--;
    else if (!shape.permanent) recorded = true;
  };

  for (const moment of shape.moments) {
    start();
    if (moment === "paced") settle();
  }
  // The results screen: `showStreak` starts a write if there isn't one and
  // awaits whatever it ends up holding. Left out when the question is what the
  // run had managed before it got there.
  if (throughResults) {
    start();
    settle();
  }
  return { attempts, recorded };
}

type Outcome = {
  attempts: number;
  /** Times the page reached for the logger at all — the ref guard, observed. */
  calls: number;
  rows: number;
  recorded: boolean;
  claimed: boolean | null;
};

async function run(shape: Shape): Promise<Outcome> {
  const { db, state } = fakeDb(shape.fails, shape.mode, shape.permanent);
  const uid = someone();
  const ref: Ref = { current: null };
  const forget = forgetFor(ref);
  let calls = 0;
  const log: Logger = (client, userId) => {
    calls++;
    return logStudySession(client, userId, DAY);
  };

  for (const moment of shape.moments) {
    answerLog(db, uid, ref, log, forget);
    if (moment === "paced" && ref.current) await ref.current;
  }

  let claimed: boolean | null = null;
  await showStreak(
    db, uid, ref,
    (recorded) => { claimed = recorded; },
    () => {},
    log,
    async () => 12,
    forget,
  );
  return { attempts: state.attempts, calls, rows: state.rows, recorded: state.rows > 0, claimed };
}

test("a refused write is tried again by the next thing that counts as studying", async () => {
  await quiet(async () => {
    for (const shape of corpus()) {
      const expected = asTheRuleSaysItGoes(shape);
      const out = await run(shape);
      const where =
        `${shape.moments.length}/${shape.questions} answered [${shape.moments.join(",")}], ` +
        `${shape.fails} refusals${shape.permanent ? " and never works" : ""}, ${shape.mode}`;

      // Too few attempts is a run that gave up; too many is a run writing over
      // itself. The rule pins the number exactly, from both sides at once.
      assert.equal(out.attempts, expected.attempts, `wrong number of writes went out — ${where}`);
      // And the page asked for each of them. Counting only what reached the
      // database would let the ref guard go while `logStudySession`'s own memo
      // quietly covered for it.
      assert.equal(out.calls, expected.attempts, `the page asked the wrong number of times — ${where}`);

      assert.equal(out.recorded, expected.recorded, `the day ended up in the wrong state — ${where}`);
      assert.equal(out.claimed, expected.recorded, `the badge disagreed with the server — ${where}`);
      // One day, one row. The unique index in db/one-row-per-key.sql is a
      // backstop, not the plan.
      assert.ok(out.rows <= 1, `${out.rows} rows for one day — ${where}`);
    }
  });
});

test("a day lost at question one is on record by the time the quiz is over", async () => {
  await quiet(async () => {
    for (const shape of corpus()) {
      if (shape.permanent || shape.fails === 0) continue;
      // Every run whose server comes back to life gets its day, provided the
      // run had that many chances — and the results screen is always one of
      // them, so even the one-question quiz gets two.
      const chances = asTheRuleSaysItGoes(shape).attempts;
      const out = await run(shape);
      if (chances > shape.fails) {
        assert.equal(out.recorded, true,
          `the day was lost to ${shape.fails} refusals across ${chances} attempts`);
        assert.equal(out.claimed, true, "the day was written and the badge doubted it");
      }
    }
  });
});

test("a run that never stops failing never stops trying", async () => {
  await quiet(async () => {
    for (const shape of corpus()) {
      if (!shape.permanent) continue;
      // The mirror of the test above, and the reason "retry" is the rule rather
      // than "retry once": every settled moment in the run is an attempt, right
      // up to the results screen, and the sentence at the end is still honest.
      const out = await run(shape);
      const settled = shape.moments.filter((m) => m === "paced").length + 1;
      assert.equal(out.attempts, settled, `${out.attempts} attempts over ${settled} settled moments`);
      assert.equal(out.recorded, false);
      assert.equal(out.claimed, false, "a day nothing ever wrote was claimed anyway");
    }
  });
});

test("a day already on record is not written a second time", async () => {
  await quiet(async () => {
    for (const shape of corpus()) {
      if (shape.fails !== 0 || shape.permanent) continue;
      // The other half of the rule. The ref exists to stop question two writing
      // the day again, and dropping a *failed* attempt must not turn into
      // dropping the one that worked: whatever the quiz's length, one write.
      const out = await run(shape);
      assert.equal(out.attempts, 1, `${out.attempts} writes for one recorded day`);
      assert.equal(out.rows, 1);
      assert.equal(out.claimed, true);
    }
  });
});

test("answers inside one round trip write the day once between them", async () => {
  await quiet(async () => {
    // Pulled out of the corpus and stated on its own, because it is the case
    // the ref is for: a student who answers three questions faster than the
    // first write comes back must not put three rows in the table, and must not
    // put three requests on a connection that is evidently already struggling.
    for (const fails of [0, 1, 2]) {
      for (const mode of MODES) {
        const shape: Shape = {
          questions: 3, moments: ["burst", "burst", "burst"], fails, mode, permanent: false,
        };
        const out = await run(shape);
        assert.equal(out.attempts, asTheRuleSaysItGoes(shape).attempts,
          `three answers in one tick, ${fails} refusals, ${mode}`);
        assert.ok(out.rows <= 1);
      }
    }
  });
});

test("dropping a failed write is all it drops", async () => {
  // `forgetIfMissed` on its own: it empties the slot on a refusal, leaves a
  // recorded day alone, and hands back what it was given either way — the page
  // chains it onto the promise the ref holds, so a callback that swallowed the
  // answer would turn every write into "not recorded" at the badge.
  const missed: Ref = { current: Promise.resolve(false) };
  assert.equal(forgetRaw(missed, false), false, "the answer was not passed through");
  assert.equal(missed.current, null, "a refused write stayed pinned in the ref");

  const kept: Ref = { current: Promise.resolve(true) };
  const held = kept.current;
  assert.equal(forgetRaw(kept, true), true, "the answer was not passed through");
  assert.equal(kept.current, held, "a recorded day was dropped, so the next answer writes it again");
});

// ──────────────────────── the corpus exercises the shapes ────────────────────────

test("the corpus contains the runs this rule is about", () => {
  const shapes = corpus();
  assert.ok(shapes.length >= 60, `only ${shapes.length} runs generated`);

  // The shape the page was wrong about: the server refuses, then works, and the
  // run has somewhere to put the retry.
  const recoverable = shapes.filter(
    (s) => !s.permanent && s.fails > 0 && asTheRuleSaysItGoes(s).attempts > s.fails,
  );
  assert.ok(recoverable.length >= 12, `only ${recoverable.length} runs can recover a lost day`);

  // Of those, the ones where the retry has to come from an answer rather than
  // from the results screen — otherwise the corpus could pass on a page that
  // only ever retries at the end.
  const retriedMidQuiz = recoverable.filter(
    (s) => asTheRuleSaysItGoes(s, { throughResults: false }).recorded,
  );
  assert.ok(retriedMidQuiz.length >= 6, `only ${retriedMidQuiz.length} runs retry mid-quiz`);

  // …and the ones where it can only come from the results screen: every answer
  // this run settled was refused, so the last chance is the last screen.
  const retriedAtTheEnd = recoverable.filter(
    (s) => !asTheRuleSaysItGoes(s, { throughResults: false }).recorded,
  );
  assert.ok(retriedAtTheEnd.length >= 3, `only ${retriedAtTheEnd.length} runs retry at the results screen`);

  // The ordinary run, which must stay at one write.
  assert.ok(shapes.filter((s) => s.fails === 0 && !s.permanent).length >= 15, "no run simply works");
  // The run that never works, so "keeps trying" can be told from "keeps lying".
  assert.ok(shapes.filter((s) => s.permanent).length >= 10, "no run stays broken");
  // Answers fired inside one round trip, which is what the ref is for.
  assert.ok(shapes.filter((s) => s.moments.includes("burst")).length >= 15, "no run answers in a burst");
  // Runs resumed past their last answer: the results screen is the only moment.
  assert.ok(shapes.filter((s) => s.moments.length === 0).length >= 8, "no run finishes without answering");
  // Every way a refusal can arrive, on both kinds of run.
  for (const mode of MODES) {
    const runs = shapes.filter((s) => s.mode === mode);
    assert.ok(runs.length >= 20, `${mode} appears ${runs.length} times`);
    assert.ok(runs.some((s) => s.fails > 0), `${mode} never refuses anything`);
  }
});

test("what these cases run is the page's own text", () => {
  // The lift is the load-bearing part. Both call sites have to chain the drop
  // onto the promise the ref keeps — a `forgetIfMissed` the ref never sees is
  // the defect with a function around it.
  const forget = liftBody("function forgetIfMissed");
  assert.match(forget, /studyLogged\.current = null/, "nothing ever empties the ref");
  assert.match(forget, /return recorded/, "the answer is swallowed on its way to the badge");

  const answer = liftStatement("if (userId && !studyLogged.current)");
  assert.match(answer, /logStudySession\(supabase, userId\)[\s\S]*\.then\(forgetIfMissed\)/,
    "an answer pins its write in the ref whatever it comes back as");

  const results = liftBody("async function showStreak");
  assert.match(results, /logStudySession\(supabase, uid\)[\s\S]*\.then\(forgetIfMissed\)/,
    "the results screen pins its write in the ref whatever it comes back as");
  // And it is still the `??=`: the results screen may only write when nothing
  // else has, or the run that answered a question a moment ago writes twice.
  assert.match(results, /studyLogged\.current \?\?= logStudySession/);
});
