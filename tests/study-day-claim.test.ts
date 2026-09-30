/**
 * "Today is locked in", over the day that wasn't written.
 *
 * `recordStudyDay` has always known whether the day ended up on record — it
 * returns a boolean, false for a read it couldn't trust and false for an insert
 * that failed. `logStudySession` used that boolean once, to decide whether to
 * forget the memo, and then resolved `Promise<void>`. So the answer existed for
 * the length of one `.then` and reached nobody.
 *
 * Two screens congratulate a student on their streak, and neither could check.
 * The quiz results screen is the sharp one: it holds the write's promise
 * deliberately, awaits it so the number is read back afterwards, and then
 * prints "🔥 40 day streak — today is locked in". `streakFromDays` anchors on
 * yesterday as well as today, so a student who studied yesterday still scores
 * 40 with today's row missing — the badge is confident, the number is real, and
 * the run it names breaks tomorrow. The daily review's summary said the same
 * thing in fewer words at the end of every session.
 *
 * So the boolean comes back, and the sentence is picked from it. The number
 * stays either way: it was read from the server and it is true. What changes is
 * the clause around it, which is the part that was never checked.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logStudySession } from "../lib/streak";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";

const QUIZ = withoutComments(src("app/quiz/[id]/page.tsx"));
const SESSION = withoutComments(src("components/ReviewSession.tsx"));

/**
 * A fresh student per test. `logStudySession` remembers who it recorded today,
 * so two tests sharing an id would share the first one's answer.
 */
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

/** Answers the one read and the one insert `logStudySession` makes. */
function fakeDb(answers: { read?: { data?: unknown[] | null; error?: unknown }; insert?: { error?: unknown } } = {}) {
  const inserts: unknown[] = [];
  const client = {
    from() {
      return {
        select() {
          const chain = {
            eq: () => chain,
            then(resolve: (v: unknown) => unknown) {
              const r = answers.read ?? {};
              return Promise.resolve({ data: "data" in r ? r.data : [], error: r.error ?? null })
                .then(resolve);
            },
          };
          return chain;
        },
        insert(row: unknown) {
          inserts.push(row);
          return Promise.resolve({ error: answers.insert?.error ?? null });
        },
      };
    },
  } as unknown as SupabaseClient;
  return { db: client, inserts };
}

// ───────────────────────────── the answer exists ─────────────────────────────

test("a day that was written comes back written", async () => {
  const { db, inserts } = fakeDb({ read: { data: [] } });
  assert.equal(await logStudySession(db, someone()), true);
  assert.equal(inserts.length, 1);
});

test("a day already on record needs no writing to be true", async () => {
  const { db, inserts } = fakeDb({ read: { data: [{ id: 1 }] } });
  assert.equal(await logStudySession(db, someone()), true);
  assert.equal(inserts.length, 0, "the row was there and this wrote a second one");
});

test("a second tab winning the race is still the day being recorded", async () => {
  // 23505 is the unique index answering, which means somebody wrote the row.
  const { db } = fakeDb({ read: { data: [] }, insert: { error: { code: "23505" } } });
  assert.equal(await logStudySession(db, someone()), true);
});

test("a read we couldn't make is not a day we recorded", async () => {
  const { db, inserts } = fakeDb({ read: { error: { message: "network" } } });
  assert.equal(await quiet(() => logStudySession(db, someone())), false);
  assert.equal(inserts.length, 0, "a read we don't trust is not a reason to write");
});

test("an insert that failed is not a day we recorded", async () => {
  const { db } = fakeDb({ read: { data: [] }, insert: { error: { code: "42501" } } });
  assert.equal(await quiet(() => logStudySession(db, someone())), false);
});

test("a client that comes apart answers, rather than rejecting", async () => {
  // The callers that fire and forget depend on this not throwing; the callers
  // that ask depend on it saying no.
  const throwing = {
    from() {
      throw new Error("the client itself came apart");
    },
  } as unknown as SupabaseClient;
  assert.equal(await quiet(() => logStudySession(throwing, someone())), false);
});

test("every card in the session gets the same answer, off one read", async () => {
  // The memo is what stops a fifty-card review issuing fifty reads. It has to
  // hand the later cards the answer, not `undefined`.
  const user = someone();
  const { db, inserts } = fakeDb({ read: { data: [] } });
  const answers = await Promise.all([
    logStudySession(db, user),
    logStudySession(db, user),
    logStudySession(db, user),
  ]);
  assert.deepEqual(answers, [true, true, true]);
  assert.equal(inserts.length, 1);
});

// ──────────────────────── and the screens ask for it ────────────────────────

test("the quiz badge picks its sentence off the write, not off the number", () => {
  // The order is the point and is asserted in tests/quiz-progress.test.ts: the
  // streak is read after the write lands. This is what the wait is now for.
  const show = QUIZ.slice(QUIZ.indexOf("async function showStreak"), QUIZ.indexOf("const result = quizResult"));
  assert.ok(show.length > 60, "couldn't find showStreak()");
  assert.match(show, /setDayRecorded\(\(await studyLogged\.current\) !== false\)/);

  // Both sentences, and the claim on the right side of the branch. A badge that
  // reached for `quiz.streakSafe` in either arm would be the original defect.
  const badge = QUIZ.slice(QUIZ.indexOf("{streak !== null && streak > 0 && ("));
  assert.match(badge, /dayRecorded\s*\n?\s*\? t\("quiz\.streakSafe", \{ count: streak \}\)\s*\n?\s*: t\("quiz\.streakDayNotSaved", \{ count: streak \}\)/);
});

test("the quiz assumes the day is kept until told otherwise, and only then", () => {
  // `useState(true)` is deliberate: the badge is drawn once, at the end, after
  // the await above has settled. Starting at false would flash a warning at a
  // student whose day saved perfectly well.
  assert.match(QUIZ, /const \[dayRecorded, setDayRecorded\] = useState\(true\);/);
  const writes = [...QUIZ.matchAll(/setDayRecorded\(/g)];
  assert.equal(writes.length, 1, `the quiz decides the day is recorded in ${writes.length} places`);
});

test("the session summary asks the same question of the same write", () => {
  // Fired and forgotten for as long as this component has existed, under a
  // summary that told the student their streak was safe.
  assert.match(
    SESSION,
    // Held in the session's in-flight set on the way (`trackSave`), so "Back to
    // dashboard" waits for it — tests/review-screen.test.ts.
    /trackSave\(saves\.current, logStudySession\(supabase, userId\)\)\.then\(\(recorded\) => \{\s*raise\(recorded \? "dayRecorded" : "dayMissed"\);/,
    "the review session logs the day without waiting to hear whether it took",
  );
  // Both arms, and each from one place. The success arm is what makes "we have
  // not heard" distinguishable from "it saved", and the quiz's `useState(true)`
  // is safe only because that screen awaits the write before drawing anything.
  // This one draws the moment the last card is rated.
  assert.equal([...SESSION.matchAll(/raise\("dayMissed"\)/g)].length, 0,
    "the day flags are set from somewhere other than the one place that hears back");
  assert.equal([...SESSION.matchAll(/raise\(recorded \?/g)].length, 1);
  // The flags themselves are the page's now, because the Retry above the card
  // destroys this component — see tests/session-warnings.test.ts.
  assert.match(SESSION, /const dayRecorded = raised\.dayRecorded;/);
});

test("the summary's streak line is the one that branches", () => {
  const summary = SESSION.slice(SESSION.indexOf("if (finished) {"));
  assert.match(
    summary,
    /\{dayRecorded \? t\("review\.streakSafe"\) : t\("review\.dayNotSaved"\)\}/,
    "the summary claims a safe streak without asking whether today was written",
  );
  // And not for a session with nobody to record it for — the dev-only preview
  // has no account, so it has no day to have lost — nor for one that hasn't
  // heard back yet, which is every one-card session at the instant it ends.
  assert.match(summary, /\{userId && dayKnown && \(/);
});

test("no screen still prints the claim as part of the subtitle", () => {
  // The sentence used to be the tail of `review.completeSub`, which the pages
  // pass down as a finished string — nothing downstream could take half of it
  // back. Any screen reassembling that is reassembling the defect.
  for (const [path, body] of sources()) {
    if (path.includes("dictionaries/")) continue;
    assert.doesNotMatch(
      withoutComments(body),
      /t\("review\.completeSub"[^)]*\)\s*\+/,
      `${path} glues the streak claim back onto the subtitle`,
    );
  }
});

test("the fire is in the sentence that was earned, in every language", () => {
  // The one content check that works across ten languages: 🔥 is the streak
  // claim's signature, and a locale that left it in `completeSub` left the
  // claim in `completeSub` too — where nothing can decline to print it.
  for (const loc of LOCALES) {
    const dict = src(`lib/i18n/dictionaries/${loc}.ts`);
    // The three review keys sit together, so match them as one block — a
    // `streakSafe` found anywhere in the file would be the quiz's, which has
    // its own fire and would answer for a subtitle that quietly kept the claim.
    const review = /\n {4}completeSub: "([^"]*)",\n {4}streakSafe: "([^"]*)",\n {4}dayNotSaved: "([^"]+)",/.exec(dict);
    assert.ok(review, `${loc} has lost the review block: completeSub, streakSafe, dayNotSaved in that order`);
    const [, completeSub, streakSafe] = review;
    assert.doesNotMatch(completeSub, /🔥/, `${loc} still promises the streak in the subtitle`);
    assert.match(streakSafe, /🔥/, `${loc} lost the sentence the subtitle gave up`);
    assert.match(dict, /\n {4}streakDayNotSaved: "[^"]*\{count\}[^"]*",/, `${loc} has no badge for a day that didn't save`);
  }
});
