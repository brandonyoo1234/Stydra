/**
 * The quiz results keep the "why" a student was shown.
 *
 * A wrong answer buys an explanation, a second metered model call, and draws
 * it in a panel under the question. The page held one string for it and Next
 * emptied that string, so the results list, where a student stops after every
 * quiz, named the right answer for each miss and had none of the reasons.
 * Walked in Chrome at 390x844 with four misses: every reason was on screen
 * during the quiz and none was in the results, before or after a reload.
 *
 * What is guarded:
 *
 *   - the list of reasons (lib/quiz-reasons.ts) keeps a reason in the slot of
 *     the question it was asked about and nowhere else;
 *   - the page puts a reply there only when the route answered with text, by
 *     the turn's own question and after the turn was checked, and never from
 *     the failure paths, whose sentences are about the request;
 *   - the results row draws the kept reason under the panel's own label, with
 *     the panel's line breaks, and asks for nothing;
 *   - the run on disk carries the list (tests/quiz-run-store.test.ts has the
 *     storage half), a run picked back up on a missed question gets its
 *     reason back, and Retake forgets them;
 *   - the second wrong-answer line no longer says the pick was near. It is
 *     chosen by the question's number, not by what was picked.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { coerceReasons, keepReason, noReasons, reasonAt } from "../lib/quiz-reasons";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";

const PAGE = withoutComments(src("app/quiz/[id]/page.tsx"));

// ── The list ────────────────────────────────────────────────────────────────

test("a reason is kept in the slot of the question it was asked about", () => {
  const none = noReasons(4);
  assert.deepEqual(none, [null, null, null, null]);
  const one = keepReason(none, 2, "Because of the gradient.");
  assert.deepEqual(one, [null, null, "Because of the gradient.", null]);
  assert.deepEqual(none, [null, null, null, null], "the list it was given is not written to");
  assert.notEqual(one, none, "a new array, so React sees the change and the run is saved");
  const two = keepReason(one, 0, "Line one.\n    indented code");
  assert.deepEqual(two, ["Line one.\n    indented code", null, "Because of the gradient.", null]);
  assert.equal(reasonAt(two, 0), "Line one.\n    indented code", "kept to the character: breaks and indent");
  assert.equal(reasonAt(two, 1), null);
  assert.equal(reasonAt(two, 2), "Because of the gradient.");
});

test("a reply for a question this quiz does not have, or with nothing in it, changes nothing", () => {
  const kept = keepReason(noReasons(3), 1, "Why.");
  for (const index of [-1, 3, 99, 1.5, Number.NaN]) {
    assert.equal(keepReason(kept, index, "Late."), kept, `index ${index}`);
  }
  // A quiz that was replaced: Retake empties the list, and nothing lands in it.
  assert.deepEqual(keepReason([], 0, "Late."), []);
  for (const blank of ["", "   ", "\n\t"]) assert.equal(keepReason(kept, 0, blank), kept);
  assert.equal(reasonAt(undefined, 0), null);
  assert.equal(reasonAt([], 0), null);
  assert.equal(reasonAt(["  "], 0), null, "a blank slot is not a reason to draw a label over");
  assert.equal(reasonAt(kept, 7), null);
});

test("a stored list is this quiz's or it is nothing", () => {
  assert.deepEqual(coerceReasons(["a", null, "b"], 3), ["a", null, "b"]);
  assert.deepEqual(coerceReasons(["a", " ", null], 3), ["a", null, null]);
  assert.equal(coerceReasons(["a", null], 3), null, "one short");
  assert.equal(coerceReasons(["a", null, null, null], 3), null, "one long");
  assert.equal(coerceReasons(["a", 1, null], 3), null, "not text");
  assert.equal(coerceReasons([null, null, null], 3), null, "nothing kept is no list");
  for (const not of [undefined, null, "a", 3, {}, true]) assert.equal(coerceReasons(not, 3), null);
});

// ── The reply ───────────────────────────────────────────────────────────────

const EXPLAIN_AT = PAGE.indexOf("async function explain(turnOf: number,");
const EXPLAIN = PAGE.slice(EXPLAIN_AT, PAGE.indexOf("function leaveQuestion()", EXPLAIN_AT));
const CATCH_AT = EXPLAIN.indexOf("} catch (err) {");

test("the request for a reason is where this file thinks it is", () => {
  assert.ok(EXPLAIN_AT >= 0, "explain(turnOf, …) is gone or renamed");
  assert.ok(EXPLAIN.length > 500 && EXPLAIN.length < 4000, "the slice is not one function");
  assert.ok(CATCH_AT > 0, "the request lost its catch");
  assert.match(EXPLAIN, /"\/api\/quiz-explain"/);
});

test("only the route's own text is a reason, and it is kept under the question the turn was asked about", () => {
  const ok = EXPLAIN.slice(0, CATCH_AT);
  // What counts: an ok reply with text in it. `apiTextOr(…, "")` is empty for
  // a 200 with nothing to say, and a failed reply never reaches it.
  assert.match(ok, /const reason = r\.ok \? apiTextOr\(r\.data\.explanation, ""\) : "";/);
  const keeps = [...EXPLAIN.matchAll(/setExplanations\(/g)];
  assert.equal(keeps.length, 1, "one place keeps a reason");
  assert.ok(keeps[0].index! < CATCH_AT, "and it is on the reply, not in the catch");
  // By `turnOf`, the question the request was made about. `current` is the
  // question on screen when the reply lands, which Next may have changed.
  // Reached only with a reason: a reply without one has returned, as a failure.
  assert.match(ok, /if \(!reason\) \{\s*failed\([^;]*\);\s*return;\s*\}\s*setExplanation\(reason\);[^;]*?setExplanations\(\(kept\) => keepReason\(kept, turnOf, reason\)\);/);
  assert.doesNotMatch(EXPLAIN, /keepReason\([^)]*\bcurrent\b/);
  // After the turn was checked: a reply for a question that has left the
  // screen is dropped whole, as it was.
  const guard = ok.indexOf("if (!replyApplies(turns, turn)) return;");
  assert.ok(guard >= 0 && guard < keeps[0].index!, "kept before the turn was asked about");
});

test("a failed explanation is said under the question and kept nowhere", () => {
  const failed = EXPLAIN.slice(CATCH_AT);
  // Said as a failure, in the failure's own state (tests/quiz-explain-panel.test.ts).
  assert.match(failed, /failed\(userMessage\(err, t\("quiz\.explainFailed"\)\), explainRetryable\(null\)\)/, "the catch still says so");
  assert.doesNotMatch(failed, /setExplanations|keepReason/);
  // The two sentences an answered request can end in are painted and not kept:
  // the only thing ever handed to `keepReason` is `reason`.
  const ok = EXPLAIN.slice(0, CATCH_AT);
  assert.match(ok, /r\.ok \? t\("quiz\.explainFailed"\) : apiErrorMessage\(r, t, "quiz\.explainFailed"\)/);
  for (const call of PAGE.matchAll(/keepReason\(([^)]*)\)/g)) {
    assert.equal(call[1], "kept, turnOf, reason");
  }
  assert.doesNotMatch(PAGE, /setExplanations\([^)]*(explainFailed|apiErrorMessage|userMessage)/);
});

test("every write to the list is one of the five this file knows", () => {
  const writes = [...PAGE.matchAll(/setExplanations\(([^;]*)\);/g)].map((m) => m[1]).sort();
  assert.deepEqual(writes, [
    "(kept) => keepReason(kept, turnOf, reason)",
    "[]",
    // The reasons Retake cleared, put back whole when the start it cleared them
    // for failed. Bought once, with the run. See tests/quiz-failed-start.test.ts.
    "kept.explanations",
    "noReasons(r.data.questions.length)",
    "reasons",
  ]);
});

// ── The results ─────────────────────────────────────────────────────────────

const RESULTS = PAGE.slice(PAGE.indexOf("{finished && ("));
const ROWS = RESULTS.slice(RESULTS.indexOf("{questions.map((q, i) => {"), RESULTS.indexOf('t("quiz.retakeQuiz")'));

test("a missed row draws the reason that was kept for it", () => {
  assert.ok(ROWS.length > 200, "the results list is gone");
  assert.match(ROWS, /const reason = isCorrect \? null : reasonAt\(explanations, i\);/);
  const at = ROWS.indexOf("{reason && (");
  assert.ok(at >= 0, "the row no longer draws the reason");
  assert.ok(at > ROWS.indexOf('t("quiz.correctLabel"'), "the reason goes under the Correct line");
  const drawn = ROWS.slice(at, ROWS.indexOf("</div>", at));
  // The label the panel uses during the quiz, so it is the same thing twice.
  assert.match(drawn, /\{t\("quiz\.why"\)\}/);
  // And printed as the panel prints it. pre-wrap keeps the line breaks and a
  // code block's indent; pre-line folds the indent away.
  const para = drawn.match(/<p className="([^"]*)"[^>]*>\s*\{reason\}\s*<\/p>/);
  assert.ok(para, "the reason is not printed as its own paragraph");
  const cls = para[1].split(/\s+/);
  for (const want of ["whitespace-pre-wrap", "wrap-anywhere", "max-w-[var(--measure)]", "text-sm"]) {
    assert.ok(cls.includes(want), `the reason's paragraph lost ${want}`);
  }
  assert.doesNotMatch(drawn, /dangerouslySetInnerHTML/);
});

test("a row with no reason is the two lines it was, and the results ask for nothing", () => {
  // Nothing but the kept reason opens the block, so a miss whose Next was
  // pressed before the reply, and a miss whose request failed, draw no label.
  assert.equal([...ROWS.matchAll(/t\("quiz\.why"\)/g)].length, 1);
  assert.doesNotMatch(ROWS, /explainFailed|loadingExplanation|skeleton/);
  assert.doesNotMatch(RESULTS, /quiz-explain|\bexplain\(|fetchWithDeadline\(/);
});

// ── The run ─────────────────────────────────────────────────────────────────

test("the reasons are written with the run and written again when one arrives", () => {
  const save = PAGE.match(/saveQuizRun\(userId, packId, \{[\s\S]*?\}\);\s*\}, \[([^\]]*)\]\);/);
  assert.ok(save, "found the save effect");
  assert.match(save[0], /\bexplanations,\s*\}\);/);
  assert.ok(save[1].split(",").map((s) => s.trim()).includes("explanations"), "a reason that arrives does not trigger the save");
});

test("a run picked back up gets its reasons back, and a new one is not bought", () => {
  const load = PAGE.match(/const resumed = [^\n]*readQuizRun\([\s\S]*?\n      \}\n/);
  assert.ok(load, "found the restore");
  assert.match(load[0], /const reasons = resumed\.explanations \?\? noReasons\(resumed\.questions\.length\);/);
  assert.match(load[0], /setExplanations\(reasons\);/);
  // Under the answer of the question still being taken, which is what makes
  // the panel and the "reason is below" line true again on a resumed miss.
  assert.match(load[0], /setExplanation\(resumed\.finished \? null : reasonAt\(reasons, resumed\.current\)\);/);
  assert.doesNotMatch(load[0], /quiz-explain|\bexplain\(/);
});

test("Retake forgets the reasons with the questions they were about", () => {
  const retake = PAGE.match(/onClick=\{\(\) => \{ setQuestions\(\[\]\);[^\n]*clearQuizRun\(userId, packId\); \}\}/);
  assert.ok(retake, "found Retake");
  assert.match(retake[0], /setExplanations\(\[\]\);/);
});

// ── The line that said "Close." ─────────────────────────────────────────────

const DICTS = { en, si, es, fr, pt, de, hi, zh, ja, ko };
/** What each language said for "nearly": the claim the rotation cannot back. */
const NEAR: Record<string, RegExp> = {
  en: /\bclose\b|\bnearly\b|\balmost\b/i,
  de: /\bfast\b|\bbeinahe\b|\bknapp\b/i,
  es: /\bcasi\b/i,
  fr: /\bpresque\b/i,
  pt: /\bquase\b/i,
  ja: /惜しい|おしい/,
  zh: /差一点|差一點/,
  hi: /लगभग|करीब/,
  si: /ආසන්න/,
};

test("no wrong-answer line says the pick was near", () => {
  // lib/quiz-progress.ts picks the line by the question's number. Questions 2,
  // 6 and 10 said "Close." to whatever was picked, the furthest option included.
  for (const [code, near] of Object.entries(NEAR)) {
    const quiz = (DICTS as Record<string, { quiz: unknown }>)[code].quiz as Record<string, string>;
    for (const n of [1, 2, 3, 4]) {
      assert.doesNotMatch(quiz[`wrong${n}`], near, `${code}: quiz.wrong${n} says the pick was near`);
    }
  }
  assert.equal(en.quiz.wrong2, "Not that one. The reason is below.");
});

test("the second line is still its own line, still points down and still fits", () => {
  for (const [code, dict] of Object.entries(DICTS)) {
    const quiz = dict.quiz as unknown as Record<string, string>;
    const line = quiz.wrong2;
    assert.ok(typeof line === "string" && line.trim().length > 0, `${code}: quiz.wrong2 is missing`);
    for (const n of [1, 3, 4]) assert.notEqual(line, quiz[`wrong${n}`], `${code}: wrong2 is wrong${n} again`);
    assert.notEqual(line, quiz.answerWrong, `${code}: wrong2 is the line for a miss with no panel`);
    // One 24 px line, truncated past its end: the longest of the other three
    // plus a few characters is the room it has been shown to fit.
    const room = Math.max(...[1, 3, 4].map((n) => [...quiz[`wrong${n}`]].length)) + 10;
    assert.ok([...line].length <= room, `${code}: "${line}" is much longer than the lines beside it`);
    // Two sentences, like the lines beside it: what happened, then where to look.
    assert.match(line.trim(), /^[^.。।]+[.。।]\s*[^.。।]+[.。।]?$/u, `${code}: "${line}" is not two short sentences`);
  }
});
