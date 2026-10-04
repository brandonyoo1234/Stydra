/**
 * "Your streak is safe. 🔥", printed before anything had said so.
 *
 * The review summary read the claim off `!raised.dayMissed`. That flag starts
 * down and is raised only when the study-day write comes back unrecorded, so
 * the sentence was true by default — which collapses two different states into
 * one. "The write landed" and "the write has not answered yet" are exactly what
 * the line is choosing between, and the second was being drawn as the first.
 *
 * The window is not theoretical. `setSession` marks the session finished in the
 * same tick the rating is made, so a one-card session — the ordinary shape of a
 * day when three cards are due and two were done at lunch — renders the summary
 * while `logStudySession` is still in flight. And the only control on that
 * panel is "Back to dashboard", a plain `<a>`: a full navigation, which kills
 * the pending request, so the correction the student was owed never arrives at
 * all. They leave having been told the opposite of what happened.
 *
 * The other half is the same defect pointed backwards. `logStudySession` drops
 * its memo for an attempt that failed, so the next card retries — and it often
 * succeeds. With only `dayMissed` to read, the summary went on warning about a
 * streak that was never in danger, over a row that is on record. A warning that
 * survives the retry that fixed it teaches a student to ignore the warning.
 *
 * So the write raises on both arms, and the line is drawn only once one of them
 * is up. Nothing at all is the honest thing to show for the half-second in
 * between: this is doctrine, and the whole app is held to it — a screen must
 * not state what it does not know.
 *
 * The quiz results screen is the contrast worth keeping in view. It uses
 * `useState(true)`, which tests/study-day-claim.test.ts endorses in as many
 * words, and that is safe there for a reason this screen cannot borrow: the
 * quiz badge is drawn after an `await` on the same write. This one is drawn on
 * a keypress.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_WARNINGS, raiseWarning, type SessionWarnings } from "../lib/session-warnings";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const SESSION = withoutComments(src("components/ReviewSession.tsx"));

/**
 * What the summary would draw, given what the session has been told.
 *
 * Written here as one function so the rule is testable without a DOM, and
 * asserted against the component's own derivation by the source checks at the
 * bottom. `"silent"` is a state the panel could not previously be in.
 */
function streakLine(w: SessionWarnings): "safe" | "missed" | "silent" {
  if (w.dayRecorded) return "safe";
  if (w.dayMissed) return "missed";
  return "silent";
}

/** The old derivation, kept as the thing the tests below have to fail against. */
function asItShipped(w: SessionWarnings): "safe" | "missed" {
  return !w.dayMissed ? "safe" : "missed";
}

/**
 * A session, as far as the study-day write is concerned.
 *
 * `logStudySession` is memoised per user and drops the memo when the attempt
 * failed, so a session issues one write and then one more after each failure.
 * `answers` is what those attempts come back with, in order; `settled` is how
 * many of them have resolved by the time the student is looking at the summary.
 */
function afterSession(answers: readonly boolean[], settled: number): SessionWarnings {
  let w = NO_WARNINGS;
  for (const recorded of answers.slice(0, settled)) {
    w = raiseWarning(w, recorded ? "dayRecorded" : "dayMissed");
  }
  return w;
}

test("a session that hasn't heard back says nothing about the streak", () => {
  // One card, rated, summary on screen, write still out. This is the case the
  // sentence was wrong about every single time.
  const inFlight = afterSession([true], 0);
  assert.equal(streakLine(inFlight), "silent");
  assert.equal(asItShipped(inFlight), "safe", "the old derivation would not have been wrong here");
});

test("the claim appears once the write has answered", () => {
  assert.equal(streakLine(afterSession([true], 1)), "safe");
  assert.equal(streakLine(afterSession([false], 1)), "missed");
});

test("a day recorded on the retry stops being warned about", () => {
  // First card's write failed, second card's succeeded. The row is there.
  const recovered = afterSession([false, true], 2);
  assert.equal(streakLine(recovered), "safe");
  assert.equal(asItShipped(recovered), "missed",
    "the old derivation would have warned about a day that is on record");
});

test("a retry that hasn't answered doesn't withdraw the warning early", () => {
  // The first attempt failed and the second is still out. The screen knows one
  // thing and only one: an attempt failed. Saying "safe" here would be the
  // original defect committed on the way to fixing it.
  assert.equal(streakLine(afterSession([false, true], 1)), "missed");
});

test("nothing lowers either flag on the way through a session", () => {
  // The sticky rule, exercised over a whole session rather than one call: no
  // ordering of answers can leave the summary knowing less than it did.
  for (const answers of [[false, true], [true], [false, false, true], [false]]) {
    let known = false;
    for (let settled = 0; settled <= answers.length; settled++) {
      const now = streakLine(afterSession(answers, settled)) !== "silent";
      assert.ok(!known || now, `[${answers}] at ${settled}: the summary went quiet again`);
      known = now;
    }
  }
});

test("the component derives the line the same way", () => {
  // The function above is a model. These are what make it a model *of* this
  // screen: recorded wins over missed, and the line is gated on knowing.
  assert.match(SESSION, /const dayKnown = raised\.dayRecorded \|\| raised\.dayMissed;/);
  assert.match(SESSION, /const dayRecorded = raised\.dayRecorded;/);
  assert.doesNotMatch(SESSION, /!raised\.dayMissed/,
    "the summary is reading an unanswered write as a recorded day again");

  const summary = SESSION.slice(SESSION.indexOf("if (finished) {"));
  assert.match(summary, /\{userId && dayKnown && \(/,
    "the streak line is drawn without waiting to know which sentence is true");
});

test("both arms of the write raise, from the one place that hears back", () => {
  assert.match(SESSION, /raise\(recorded \? "dayRecorded" : "dayMissed"\);/);
  // A `raise("dayRecorded")` anywhere else would be a screen deciding the day
  // is safe from something other than the answer — which is the defect.
  //
  // One exception, and it is an answer too: the outbox's flush reports the days
  // it wrote to `study_sessions`, and today among them is the row existing
  // (lib/outbox-flush.ts). Pinned to that shape so it can't become a guess.
  const elsewhere = [...SESSION.matchAll(/^.*raise\("dayRecorded"\).*$/gm)].map((m) => m[0].trim());
  assert.deepEqual(elsewhere, ['if (result.daysRecorded.includes(localDateKey())) raise("dayRecorded");']);
  assert.equal([...SESSION.matchAll(/raise\("dayMissed"\)/g)].length, 0);
});

test("no screen claims a study day off a write it didn't wait for", () => {
  // The general form, so the next screen to congratulate a student is in scope
  // the day somebody writes it. A `.then` on `logStudySession` that only
  // handles one arm is a screen that has decided the other arm in advance.
  const offenders: string[] = [];
  for (const [path, body] of sources()) {
    const code = withoutComments(body);
    for (const m of code.matchAll(/logStudySession\([^)]*\)\s*\.then\(\(([\w]+)\)\s*=>\s*\{/g)) {
      const arm = code.slice(m.index, m.index + 260);
      if (/\bif \(!\w+\)/.test(arm) && !/\?/.test(arm)) {
        offenders.push(`${path} acts on a failed study-day write and assumes the other outcome`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});
