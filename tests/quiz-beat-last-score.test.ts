/**
 * A retake that beats the last score says so, on the quiz's results screen.
 *
 * The arithmetic is in tests/study-fx.test.ts and the stored score in
 * tests/quiz-run-store.test.ts. These are the promises the screen itself
 * makes, read off its source: the score is written down by the press that
 * ends a run and by nothing else, a reopened run only reads, and the line has
 * a row of its own that is there whether or not it has anything to say.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOCALES } from "../lib/i18n/config";

const ROOT = join(import.meta.dirname, "..");
const PAGE = readFileSync(join(ROOT, "app/quiz/[id]/page.tsx"), "utf8");

/** One function declared in the page, from its head to the closing brace at its own indent. */
function body(head: string): string {
  const from = PAGE.indexOf(head);
  assert.ok(from > 0, `${head} is not in the quiz page`);
  const indent = /^ */.exec(PAGE.slice(PAGE.lastIndexOf("\n", from) + 1))![0];
  const to = PAGE.indexOf(`\n${indent}}\n`, from);
  assert.ok(to > from, `${head} has no end`);
  return PAGE.slice(from, to);
}

test("the score is written once, by the press that ends a run", () => {
  assert.equal(PAGE.split("recordQuizScore(").length - 1, 1, "one call in the whole page");
  const next = body("function handleNext()");
  const finish = next.indexOf("setFinished(true)");
  const write = next.indexOf("recordQuizScore(");
  assert.ok(finish > 0 && write > finish, "after the run is marked finished, in handleNext");
  // Past the early return that moves to the next question: only the last Next reaches it.
  const moveOn = next.indexOf("setCurrent(current + 1)");
  assert.ok(moveOn > 0 && moveOn < write);
  // The answer goes into state in the same batch as `finished`, which is what
  // lets the celebration read both on the one render that matters.
  assert.match(
    next,
    /setLastScore\(recordQuizScore\(userId, packId, \{ score: done\.score, total: done\.total, run: generatedAt \}\)\)/,
  );
});

test("a reopened run reads what it beat and writes nothing", () => {
  const load = body("async function loadPack()");
  assert.doesNotMatch(load, /recordQuizScore/);
  assert.match(load, /if \(resumed\.finished\) \{[\s\S]*?readQuizScore\(userData\.user\?\.id, packId\)/);
  // Only the record of this very run speaks for the results on screen.
  assert.match(load, /setLastScore\(kept && kept\.run === resumed\.at \? kept\.prev : null\)/);
});

test("Retake drops what the old run beat and keeps the stored score", () => {
  const retake = /<button onClick=\{\(\) => \{([^\n]*)clearQuizRun\(userId, packId\); \}\}/.exec(PAGE)?.[1] ?? "";
  assert.match(retake, /setLastScore\(null\)/);
  assert.doesNotMatch(PAGE, /clearQuizScore|removeQuizScore/);
});

test("the line has a row that holds its height on every results screen", () => {
  const row = /<p data-quiz-up-from className="([^"]*)"[^>]*>\s*\{([^\n]*)\}\s*<\/p>/.exec(PAGE);
  assert.ok(row, "the row is drawn unconditionally, as an element of its own");
  const classes = row[1].split(" ");
  assert.ok(classes.includes("min-h-5"), "one line of room when it is empty");
  assert.ok(classes.includes("leading-5"), "and a line that is exactly that tall when it is not");
  assert.ok(classes.includes("text-sm"));
  // The condition is inside the row, not around it.
  assert.equal(row[2], 'beaten !== null && t("quiz.upFrom", { prev: beaten, total: result.total })');
  assert.match(PAGE, /const beaten = finished \? upFrom\(result\.score, lastScore\) : null;/);
  // Directly under the percent, above the band sentence.
  const percent = PAGE.indexOf('t("quiz.percentCorrect"');
  const band = PAGE.indexOf("t(`quiz.${bandKey(result.band)}`)");
  const at = PAGE.indexOf("data-quiz-up-from");
  assert.ok(percent > 0 && percent < at && at < band);
});

test("every language says the line with the score it went up from", () => {
  for (const locale of LOCALES) {
    const source = readFileSync(join(ROOT, `lib/i18n/dictionaries/${locale}.ts`), "utf8");
    const found = /\n( *)percentCorrect: [^\n]*\n\1upFrom: "([^"\n]*)",\n/.exec(source);
    assert.ok(found, `${locale} has no quiz.upFrom directly after quiz.percentCorrect`);
    const line = found[2];
    assert.match(line, /\{prev\}\/\{total\}/, `${locale} writes the old score as a score`);
    assert.ok(line.length <= 44, `${locale} is ${line.length} characters, more than a line of a small phone`);
    assert.doesNotMatch(line, /—/, `${locale} has an em dash`);
  }
});
