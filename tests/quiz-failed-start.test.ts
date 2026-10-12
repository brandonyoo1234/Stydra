/**
 * A quiz start that fails, and what the student is left holding.
 *
 * Three things went wrong on one screen. Retake cleared the stored run and then
 * asked for new questions, so a request that failed left the student with no
 * new quiz and no old results. A month limit drew Try again, a button that
 * cannot work until the 1st. And an outage read like a dropped connection.
 *
 * The rules are in lib/quiz-failed-start.ts; the page is pinned by its source,
 * with its comments removed so a sentence about a call is never read as one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOCALES } from "../lib/i18n/config";
import { failedStartOffers, keptRun } from "../lib/quiz-failed-start";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const PAGE = withoutComments(readFileSync(join(ROOT, "app/quiz/[id]/page.tsx"), "utf8"));

const QUESTIONS = [{ question: "What does glycolysis net?", options: ["1", "2", "3", "4"], correct: 1 }];
const FINISHED = {
  finished: true,
  questions: QUESTIONS,
  answers: [0],
  explanations: { 0: "Two ATP are spent first." },
  current: 0,
  generatedAt: 1_760_000_000_000,
  lastScore: 60,
};

/** The body of a function declared in the page, from its head to the closing brace at its own indent. */
function body(head: string): string {
  const from = PAGE.indexOf(head);
  assert.ok(from > 0, `${head} is not in the quiz page`);
  const indent = /^ */.exec(PAGE.slice(PAGE.lastIndexOf("\n", from) + 1))![0];
  const end = PAGE.indexOf(`\n${indent}}\n`, from);
  assert.ok(end > from, `${head} has no end`);
  return PAGE.slice(from, end);
}

test("a finished run is kept whole, stamp and all", () => {
  const kept = keptRun(FINISHED as never);
  assert.ok(kept);
  assert.deepEqual(kept.questions, QUESTIONS);
  assert.deepEqual(kept.answers, [0]);
  assert.deepEqual(kept.explanations, { 0: "Two ATP are spent first." });
  assert.equal(kept.generatedAt, FINISHED.generatedAt);
  assert.equal(kept.lastScore, 60);
});

test("nothing is kept of a run that was not finished, was never stamped, or has no questions", () => {
  assert.equal(keptRun({ ...FINISHED, finished: false } as never), null);
  assert.equal(keptRun({ ...FINISHED, generatedAt: null } as never), null);
  assert.equal(keptRun({ ...FINISHED, questions: [] } as never), null);
});

test("the month limit takes Try again away, and offers the plans to a free account only", () => {
  assert.deepEqual(failedStartOffers("rate_month", "free"), { retry: false, plans: true });
  assert.deepEqual(failedStartOffers("rate_month", "pro"), { retry: false, plans: false });
  assert.deepEqual(failedStartOffers("rate_month", "max"), { retry: false, plans: false });
  // A plan nobody could read is not taken as free.
  assert.deepEqual(failedStartOffers("rate_month", null), { retry: false, plans: false });
});

test("every other failure, and no failure at all, keeps the button that asks", () => {
  for (const code of ["rate_burst", "ai_unavailable", "ai_busy", "something_new", null, undefined]) {
    assert.deepEqual(failedStartOffers(code, "free"), { retry: true, plans: false }, String(code));
  }
});

test("Retake holds the finished run before it clears the stored one", () => {
  assert.match(
    PAGE,
    /setKept\(keptRun\(\{ finished, questions, answers, explanations, current, generatedAt, lastScore \}\)\); clearQuizRun\(userId, packId\); \}\}/,
  );
  assert.equal(PAGE.split("clearQuizRun(").length - 1, 1, "Retake is still the only thing that clears a run");
});

test("a new quiz arriving drops the kept run, and a failed one does not", () => {
  const start = body("async function runStartQuiz(");
  const dropped = start.indexOf("setKept(null)");
  assert.ok(dropped > 0, "the kept run is never dropped");
  assert.ok(dropped > start.indexOf("if (!r.ok)"), "dropped before the reply is known to be a quiz");
  assert.ok(dropped < start.indexOf("setQuestions(r.data.questions)"));
  assert.equal(start.split("setKept(").length - 1, 1);
});

test("the failed start offers the way back to the results, only while there are results to go back to", () => {
  assert.match(
    PAGE,
    /\{kept && genError !== null && \(\s*<button onClick=\{backToResults\}[^>]*>\s*\{t\("quiz\.backToResults"\)\}\s*<\/button>\s*\)\}/,
  );
});

test("going back puts the finished run on screen and finishes nothing a second time", () => {
  const back = body("function backToResults()");
  for (const call of [
    "setQuestions(kept.questions)",
    "setAnswers(kept.answers)",
    "setExplanations(kept.explanations)",
    "setGeneratedAt(kept.generatedAt)",
    "setLastScore(kept.lastScore)",
    "setFinished(true)",
    "setGenError(null)",
    "setKept(null)",
  ]) {
    assert.ok(back.includes(call), `backToResults does not ${call}`);
  }
  for (const again of ["recordQuizScore", "showStreak", "setStreakDue", "handleNext", "saveQuizRun", "startQuiz"]) {
    assert.ok(!back.includes(again), `backToResults reaches ${again}`);
  }
});

test("the failed reply's code is kept, and cleared when the next start begins", () => {
  const start = body("async function runStartQuiz(");
  assert.match(start, /setFailCode\(r\.code \?\? null\);\s*setGenError\(/);
  assert.ok(start.indexOf("setFailCode(null)") > 0);
  assert.ok(start.indexOf("setFailCode(null)") < start.indexOf("readApi"), "the old code outlives the new request");
});

test("Try again is drawn only where the rule says asking again can work", () => {
  assert.match(PAGE, /const offers = failedStartOffers\(genError \? failCode : null, plan\);/);
  assert.match(
    PAGE,
    /\{offers\.retry && <button onClick=\{startQuiz\}[^>]*>\{genError \? t\("common\.retry"\) : t\("quiz\.startQuiz"\)\}<\/button>\}/,
  );
  // The other Try again on the page re-reads a pack that failed to load; only
  // this one asks for a quiz.
  assert.equal(PAGE.split("onClick={startQuiz}").length - 1, 1, "a second start button is drawn outside the rule");
});

test("the plans link goes to /upgrade and is a full thumb tall on any pointer", () => {
  const link = /\{offers\.plans && \(\s*<Link href="\/upgrade"([^>]*)>\s*\{t\("quiz\.seePlans"\)\}\s*<\/Link>\s*\)\}/.exec(PAGE);
  assert.ok(link, "no plans link under offers.plans");
  assert.match(link[1], /\bmin-h-11\b/);
});

test("the plan is read only when the month limit is the refusal", () => {
  const start = body("async function runStartQuiz(");
  assert.match(start, /if \(r\.code === "rate_month"\) setPlan\(await planFor\(userId\)\);/);
  assert.equal(PAGE.split("planFor(").length - 1, 2, "the plan is read somewhere else too");
});

test("an outage is asked about only once it is the failure on screen, and said under the alert", () => {
  assert.match(PAGE, /const aiDown = useAiDown\(isAiOutageCode\(failCode\) && genError !== null\);/);
  assert.match(PAGE, /\{aiDown && <AiDownNote [^>]*text=\{t\("quiz\.aiDownNote"\)\} \/>\}/);
  assert.equal(PAGE.split("<AiDownNote").length - 1, 1);
  assert.ok(!PAGE.includes("/api/health/ai"), "the page asks the health route itself");
});

test("all ten dictionaries carry the three lines, in the quiz section, without an em dash", () => {
  const en = new Map<string, string>();
  for (const locale of LOCALES) {
    const source = readFileSync(join(ROOT, `lib/i18n/dictionaries/${locale}.ts`), "utf8");
    const from = source.indexOf("\n  quiz: {\n");
    assert.ok(from > 0, `${locale} has no quiz section`);
    const section = source.slice(from, source.indexOf("\n  },\n", from) + 1);
    for (const key of ["backToResults", "seePlans", "aiDownNote"]) {
      const found = new RegExp(`\\n    ${key}: "([^"\\n]+)",\\n`).exec(section);
      assert.ok(found, `${locale} has no quiz.${key}`);
      assert.ok(!/[—–]/.test(found[1]), `${locale} quiz.${key} has a dash`);
      assert.ok(!/\{\w+\}/.test(found[1]), `${locale} quiz.${key} has a placeholder nobody fills`);
      if (locale === "en") en.set(key, found[1]);
      else assert.notEqual(found[1], en.get(key), `${locale} quiz.${key} is the English line`);
    }
  }
  assert.equal(en.get("backToResults"), "Back to your results");
  assert.equal(en.get("seePlans"), "See plans");
  assert.equal(
    en.get("aiDownNote"),
    "This is on our side, not your connection. It was not counted against your plan, and your saved cards still work.",
  );
});
