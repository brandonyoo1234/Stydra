/**
 * The end of a pack's own study session says the day counted.
 *
 * Signup, onboarding, upload, the pack: this overlay is the first finish a new
 * account ever sees, and it said "Session complete", how many cards, and
 * nothing about the day. Measured on main at 390x844 in English and 320x568 in
 * Korean, twelve cards rated and today's `study_sessions` row written: no
 * `[data-streak-line]` on the screen at all. The streak was on the daily
 * review's finish alone, which a new account does not reach until tomorrow.
 *
 * It is the same sentence the review says, off the same decision
 * (`finishStreak`, lib/study-fx.ts) and the same read (`readFinishStreak`,
 * lib/finish-streak.ts), in the three keys every locale already has. What is
 * this screen's own is when: only on a finished pass, only once a rating's
 * write of the day has answered that it landed, and never on the paused panel.
 * The decision is run here; where the screen asks it is pinned against the
 * source, as tests/pack-study-finish.test.ts does, because this suite has no
 * DOM.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { finishStreak } from "../lib/study-fx";
import { blockEnd, src, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));

/** StudyMode, from its declaration to the next top-level function. */
const STUDY = (() => {
  const at = PACK.indexOf("function StudyMode(");
  assert.ok(at >= 0, "StudyMode is gone");
  const next = PACK.indexOf("\nfunction ", at + 1);
  return PACK.slice(at, next < 0 ? PACK.length : next);
})();

/** The page component, which owns the rating and the day's write. */
const SCREEN = PACK.slice(PACK.indexOf("\nfunction ", PACK.indexOf("function RecallMode(") + 1));

test("what the line says, for each thing the screen can know", () => {
  // The screen hands the decision `known` only once the day's write said yes
  // and the read of the days has answered, and `recorded: true` with it.
  const said = (known: boolean, streak: number | null, returning = false) => finishStreak({ known, recorded: true }, streak, returning);
  assert.deepEqual(said(true, 5), { line: "days", count: 5 });
  assert.deepEqual(said(true, 1), { line: "days", count: 1 }, "the first day is a streak, and the one a new account sees");
  assert.deepEqual(said(true, 1, true), { line: "back" });
  // A read that failed: the day is on record all the same.
  assert.deepEqual(said(true, null), { line: "safe" });
  // Not known yet, or never: nothing, whatever number is lying around.
  for (const streak of [null, 0, 5]) assert.deepEqual(said(false, streak), { line: "none" });
});

test("the rating keeps the answer of the day's write, and only a yes sets it", () => {
  // It was `logStudySession(supabase, userId);`, the promise dropped: the one
  // caller that could say whether today counted did not listen.
  assert.match(
    SCREEN,
    /logStudySession\(supabase, userId\)\.then\(\(recorded\) => \{ if \(recorded\) setDayRecorded\(true\); \}\)/,
    "the pack screen does not keep whether the day's write landed",
  );
  assert.match(SCREEN, /const \[dayRecorded, setDayRecorded\] = useState\(false\);/, "the day is not unknown until a write says otherwise");
  // Nothing else may say the day counted: not the load, not a guess.
  assert.equal(SCREEN.split("setDayRecorded(").length - 1, 1, "something other than the day's own write says the day is on record");
});

test("every study session on the pack is told whose streak and whether the day counted", () => {
  const uses = [...SCREEN.matchAll(/<StudyMode\b/g)];
  assert.ok(uses.length >= 3, `the pack screen opens StudyMode from ${uses.length} places`);
  for (const use of uses) {
    const tag = SCREEN.slice(use.index, tagEnd(SCREEN, use.index));
    assert.match(tag, /streakFor=\{userId\}/, "a study session is not told whose streak to read");
    assert.match(tag, /dayRecorded=\{dayRecorded\}/, "a study session is not told whether today counted");
  }
});

test("the streak is read once, on a finished pass with a rating in it, after the day is known recorded", () => {
  assert.match(STUDY, /const streakRoom = showSummary && passDone && deck\.done > 0 && !!streakFor;/,
    "the line's room is not tied to a finished pass with a rating in it");
  assert.match(STUDY, /const streakDue = streakRoom && dayRecorded === true;/, "the streak is read for a day nobody said was recorded");

  const read = STUDY.indexOf("readFinishStreak(supabase, streakFor)");
  assert.ok(read >= 0, "the pack's finish never reads the streak");
  assert.equal(STUDY.indexOf("readFinishStreak(", read + 1), -1, "the streak is read from two places");
  const effectAt = STUDY.lastIndexOf("useEffect(() => {", read);
  const effect = STUDY.slice(effectAt, blockEnd(STUDY, STUDY.indexOf("{", effectAt)));
  assert.match(effect, /if \(!streakDue \|\| !streakFor \|\| streakAsked\.current\) return;\s*streakAsked\.current = true;/,
    "the read is not held to once, or runs before the day is known recorded");
  // Hooks sit above the screen's early return, or React throws on the summary.
  assert.ok(effectAt < STUDY.indexOf("if (!card) return null;"), "the streak's hooks are below an early return");

  // `undefined` is "not answered"; `null` is a read that failed. Only the
  // first draws nothing.
  assert.match(STUDY, /useState<FinishStreakRead \| null \| undefined>\(undefined\)/);
  assert.match(
    STUDY,
    /finishStreak\(\s*\{ known: streakDue && streak !== undefined, recorded: true \},\s*streak\?\.streak \?\? null,\s*streak\?\.returning \?\? false,?\s*\)/,
    "the sentence is not decided by finishStreak, off the read and the day",
  );
});

test("the line sits under the sub-heading, in room that was already there, in copy every locale has", () => {
  const at = STUDY.indexOf("<p data-streak-line");
  assert.ok(at >= 0, "the pack's finish has no streak line");
  assert.equal(STUDY.indexOf("<p data-streak-line", at + 1), -1);
  const line = STUDY.slice(at, STUDY.indexOf("</p>", at));

  // Under the sub-heading and above the tally, on the summary.
  const sub = STUDY.indexOf('t("pack.reviewedAll"');
  const tally = STUDY.indexOf('<div className="rows mt-6');
  assert.ok(sub >= 0 && sub < at && at < tally, "the streak line is not between the sub-heading and the tally");
  // Drawn only when there is a finish: the paused panel has neither the line
  // nor a gap where it would be.
  assert.match(STUDY.slice(STUDY.lastIndexOf("{", at) - 20, at), /\{streakRoom && \(\s*$/, "the line's room is on the paused panel too");

  // Three invisible sizers in one grid cell hold the row's height from the
  // first frame, so the count arriving moves nothing under it.
  assert.match(line.slice(0, line.indexOf(">")), /className="[^"]*\bgrid\b/);
  const sizers = [...line.matchAll(/<span aria-hidden className="invisible col-start-1 row-start-1">\{t\("(review\.\w+)"(?:, \{ count: STREAK_ROOM \})?\)\}<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(sizers.sort(), ["review.streakBack", "review.streakDays", "review.streakSafe"]);
  assert.match(PACK, /const STREAK_ROOM = \d{3};/, "the sizer's count is narrower than a streak can be");

  // What is said: the same three keys, each in the sizers' cell.
  const said = [...line.matchAll(/<span key="\w+" data-streak-said className="col-start-1 row-start-1">\{t\("(review\.\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(said.sort(), ["review.streakBack", "review.streakDays", "review.streakSafe"]);
  assert.match(line, /t\("review\.streakDays", \{ count: streakLine\.count \}\)/);
  // And nothing for a day that did not record: this screen has no sentence for
  // it, and "locked in" over a failed write is the lie the review stopped telling.
  assert.match(line, /streakLine\.line === "safe" \? \([^:]*\) : null\}/);
  assert.doesNotMatch(line, /dayNotSaved|streakMilestone/);
  const keys = [...line.matchAll(/t\("([\w.]+)"/g)].map((m) => m[1]);
  assert.ok(keys.every((k) => k.startsWith("review.streak")), `the line says something the review's finish does not: ${keys.join(", ")}`);
});
