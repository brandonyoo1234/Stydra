/**
 * The next action sits under the score on the quiz results screen.
 *
 * It used to be the last thing on the screen, under the list of reviewed
 * questions: on a 7/10 at 390x844 the "Study the 3 you missed" button began
 * about 1380 px down a screen 844 px tall. It is now directly under the score
 * and its one sentence, above the streak pill (which arrives a second late and
 * would push it down) and above the Review list.
 *
 * Read from the source, in order; the measured positions are in the wave's
 * notes, not here.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/quiz/[id]/page.tsx"));
const START = PAGE.indexOf("{finished && (");
const RESULTS = PAGE.slice(START);

const at = (needle: string, from = 0) => {
  const i = RESULTS.indexOf(needle, from);
  assert.ok(i >= 0, `the results screen no longer has ${needle}`);
  return i;
};

const MISSED = at('t("quiz.studyMissed"');
const START_FIRST = at('t("pack.startStudying")');
const PILL = at("{streak !== null && streak > 0 && (");
const REVIEW = at('t("quiz.review")');
const RETAKE = at('t("quiz.retakeQuiz")');
const SHARE = at("onClick={shareResult}");

test("the results block is where this file thinks it is", () => {
  assert.ok(START >= 0);
  assert.equal(PAGE.indexOf("{finished && (", START + 1), -1, "a second finished block; say which one this file reads");
});

test("the primary action comes before the streak pill and before the Review list", () => {
  assert.ok(MISSED < PILL, "the missed-cards button is under the pill, which lands late and moves it");
  assert.ok(START_FIRST < PILL, "Start studying is under the pill, which lands late and moves it");
  assert.ok(MISSED < REVIEW, "the missed-cards button is back under the list of reviewed questions");
  assert.ok(START_FIRST < REVIEW, "Start studying is back under the list of reviewed questions");
});

test("it is one button: the missed cards when there is a miss, Start studying when there is none", () => {
  const block = RESULTS.slice(RESULTS.lastIndexOf("<div", MISSED), PILL);
  assert.match(block,
    /^<div className="mt-6">\s*\{missed\.length > 0 \? \(\s*<Link href=\{missedStudyHref\(id, missed\)\}\s*className="([^"]*)">\s*\{t\("quiz\.studyMissed", \{ count: missed\.length \}\)\}\s*<\/Link>\s*\) : \(\s*<Link href=\{`\/pack\/\$\{id\}\?study=1`\}\s*className="([^"]*)">\s*\{t\("pack\.startStudying"\)\}\s*<\/Link>\s*\)\}\s*<\/div>/);
  const classes = [...block.matchAll(/className="([^"]*)"/g)].map((m) => m[1].split(/\s+/));
  assert.equal(classes.length, 3);
  for (const cls of classes.slice(1)) {
    for (const want of ["btn-glow", "min-h-11", "w-full", "inline-flex", "items-center", "justify-center"]) {
      assert.ok(cls.includes(want), `the primary action lost ${want}`);
    }
  }
  assert.deepEqual(classes[1], classes[2], "the two arms are not the same button, so the screen differs by score");
});

test("the primary action is not drawn a second time under the list", () => {
  assert.equal(RESULTS.split('t("quiz.studyMissed"').length - 1, 1, "the missed-cards button is drawn twice");
  assert.equal(RESULTS.split("missedStudyHref(id, missed)").length - 1, 1);
  // Start studying appears twice in the source and once on any one screen: as
  // the bright button with no miss, as the ghost in the bottom row with one.
  assert.equal(RESULTS.split('t("pack.startStudying")').length - 1, 2);
  const second = at('t("pack.startStudying")', START_FIRST + 1);
  const guard = RESULTS.lastIndexOf("{missed.length > 0 && (", second);
  assert.ok(guard > REVIEW, "the bottom-row Start studying is no longer behind `missed.length > 0`");
  assert.match(RESULTS.slice(guard, second),
    /^\{missed\.length > 0 && \(\s*<Link href=\{`\/pack\/\$\{id\}\?study=1`\}\s*className="btn-ghost [^"]*min-h-11[^"]*">\s*\{$/);
});

test("Retake and Share stay in the row under the list", () => {
  assert.ok(RETAKE > REVIEW, "Retake moved above the list");
  assert.ok(SHARE > REVIEW, "Share moved above the list");
  const row = RESULTS.lastIndexOf('<div className="mt-8 flex flex-wrap gap-3 justify-center">', RETAKE);
  assert.ok(row > REVIEW, "the bottom row is gone");
  assert.equal(RESULTS.slice(row, RETAKE).split("<div").length - 1, 1, "Retake left the bottom row");
});
