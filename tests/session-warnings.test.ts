/**
 * The Retry that quietly withdrew a different warning.
 *
 * `/review` and `/weak-spots` both draw a "we couldn't load all of this" banner
 * with a Retry beside it, and — because a partial load still yields a queue —
 * it sits above the card for the whole session. Pressing it is the ordinary
 * thing to do; the banner asks for it. It sets `loading` back to `true`, the
 * page returns its spinner, and React destroys everything below: the session,
 * and with it the two warnings the session had raised.
 *
 * Those two are the ones the component's own docblock calls sticky, and it says
 * why: "a warning that is withdrawn without being answered reads as the app
 * having sorted it out". A rating that didn't save still didn't save after the
 * queue reloads, and today's missing `study_sessions` row is still missing. The
 * student pressed a button about one problem and the app stopped mentioning
 * another.
 *
 * So the flags belong to the page, which is the thing that survives its own
 * retry, and the session reads them as a prop. They are booleans rather than
 * the sentences, so the message is translated where it is drawn rather than
 * frozen in whatever language it was raised in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import * as warnings from "../lib/session-warnings";
import { NO_WARNINGS, raiseWarning } from "../lib/session-warnings";

const SESSION = withoutComments(src("components/ReviewSession.tsx"));

test("nothing lowers a warning", () => {
  // The absence is the contract. A `clear` beside `raiseWarning` would be
  // reached for by the next screen that wanted a tidier summary, and the
  // failure it tidied away would be the one nobody was told about.
  assert.deepEqual(
    Object.keys(warnings).sort(),
    ["NO_WARNINGS", "raiseWarning"],
    "lib/session-warnings.ts has grown a way to take a warning back",
  );
  // All three start down, `dayRecorded` included. It is the flag that says the
  // study day is on record, and starting it up would be the defect it was added
  // to fix written a second way: a claim the screen makes before it has heard.
  assert.deepEqual(NO_WARNINGS, { writeFailed: false, dayMissed: false, dayRecorded: false, writeRefused: false });
});

test("raising one leaves the others alone", () => {
  // Separate writes, separate consequences: a lost rating costs one card's
  // schedule, a lost study day costs the streak. A single flag would have the
  // summary reporting the wrong one.
  assert.deepEqual(raiseWarning(NO_WARNINGS, "writeFailed"),
    { writeFailed: true, dayMissed: false, dayRecorded: false, writeRefused: false });
  assert.deepEqual(raiseWarning(NO_WARNINGS, "dayMissed"),
    { writeFailed: false, dayMissed: true, dayRecorded: false, writeRefused: false });
  assert.deepEqual(raiseWarning(NO_WARNINGS, "dayRecorded"),
    { writeFailed: false, dayMissed: false, dayRecorded: true, writeRefused: false });
  const both = raiseWarning(raiseWarning(NO_WARNINGS, "writeFailed"), "dayMissed");
  assert.deepEqual(both, { writeFailed: true, dayMissed: true, dayRecorded: false, writeRefused: false });
});

test("a day recorded after a failed attempt keeps both flags", () => {
  // `logStudySession` drops its memo when an attempt failed, so the next card
  // tries again — and the second card of a session routinely records the day
  // the first one couldn't. Neither flag is a lie afterwards: an attempt did
  // fail, and the row is there. Which one the summary reads is the component's
  // decision, and it takes `dayRecorded`, because the row existing is a fact
  // about the database and the failed attempt is only history.
  const after = raiseWarning(raiseWarning(NO_WARNINGS, "dayMissed"), "dayRecorded");
  assert.deepEqual(after, { writeFailed: false, dayMissed: true, dayRecorded: true, writeRefused: false });
});

test("raising doesn't disturb what it was given", () => {
  const before = { writeFailed: false, dayMissed: false, dayRecorded: false, writeRefused: false };
  raiseWarning(before, "writeFailed");
  assert.deepEqual(before, { writeFailed: false, dayMissed: false, dayRecorded: false, writeRefused: false },
    "the caller's warnings were mutated");
});

test("the same warning twice doesn't move the screen", () => {
  // Every failed rating calls this, and a new object each time re-renders the
  // session — mid-card, under the student's hand.
  const once = raiseWarning(NO_WARNINGS, "writeFailed");
  assert.equal(raiseWarning(once, "writeFailed"), once);
});

test("the session reads the flags rather than holding them", () => {
  assert.match(SESSION, /const \{ raised, raise \} = warnings;/,
    "ReviewSession no longer takes its warnings from the page");
  assert.match(SESSION, /const dayKnown = raised\.dayRecorded \|\| raised\.dayMissed;/,
    "the summary is back to reading an unanswered write as an answer");
  assert.match(SESSION, /const dayRecorded = raised\.dayRecorded;/);
  assert.match(SESSION, /const notice = raised\.writeFailed && \(/);
  assert.match(SESSION, /const failed = \(\) => raise\("writeFailed"\);/);
  assert.match(SESSION, /raise\(recorded \? "dayRecorded" : "dayMissed"\);/);
  // The one `useState` for them is inside the hook the page calls, and the
  // sweep below is what keeps that hook from being called in here instead.
  assert.equal([...SESSION.matchAll(/useState\(NO_WARNINGS\)/g)].length, 1);
  assert.doesNotMatch(SESSION, /setWriteError|setDayRecorded/,
    "the session has taken the flags back into its own state");
});

test("the warning is translated where it is drawn", () => {
  // Not stored as a sentence: `app/leaderboard/page.tsx` documents that same
  // fix. A message raised in Sinhala and read after a switch to English is a
  // second thing the screen is wrong about.
  assert.match(SESSION, /\{t\("pack\.progressNotSaved"\)\}\s*\n\s*<\/p>/,
    "the failed-write message is no longer translated at the moment it is shown");
});

test("the flags are required of every screen that runs a session", () => {
  // Optional, they would default back to component state one new screen at a
  // time — and the screen that forgot would be the one that swallowed it.
  assert.match(SESSION, /\n {2}warnings: SessionWarningsControl;/,
    "the warnings prop has become optional");

  const mounts = sources().filter(([, body]) => /<ReviewSession\b/.test(withoutComments(body)));
  assert.ok(mounts.length >= 2, `only ${mounts.length} screens mount a session`);
  for (const [path, body] of mounts) {
    const text = withoutComments(body);
    assert.match(text, /warnings=\{warnings\}/, `${path} mounts a session with nowhere to put a failed write`);
    // Above the early return, which is the whole point: the hook has to belong
    // to the component that isn't destroyed when the spinner goes back up.
    const hook = text.indexOf("useSessionWarnings()");
    const spinner = text.indexOf("if (loading) {");
    assert.ok(hook !== -1, `${path} doesn't own its warnings`);
    assert.ok(spinner === -1 || hook < spinner, `${path} raises its warnings below the return that discards them`);
  }
});
