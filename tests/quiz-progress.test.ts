/**
 * The quiz that paid in a currency the app doesn't have.
 *
 * The results screen announced "+{score × 15} XP earned" and no account
 * anywhere received it. Every level in the app is derived, not banked: the
 * home, the dashboard, the leaderboard, the profile and the knowledge map all
 * compute XP as `xpFromCards(totalCards)` — ten per flashcard in the library.
 * Nothing read `xpEarned` beyond the pill that rendered it. A student who
 * scored 10/10 was told they had earned 150 XP, went to their profile, and
 * found the same number they left with. The start screen sold it too: "See
 * your score and earn XP at the end."
 *
 * The quiz also never logged the study day, which is the thing it genuinely
 * does earn. The pack screen logs one when it loads, so pack → quiz was
 * covered by accident — but /upload links straight to the quiz from its
 * success screen, and a student who uploaded their notes and went to test
 * themselves lost the day, and with it the streak the entire retention loop is
 * built on. So: the day is logged from the first answer, and the results
 * screen shows the streak it kept instead of XP it does not grant.
 *
 * The score and the verdict get one home while they're being moved. The score
 * was computed twice, and the trophy and the sentence under it came off two
 * separate copies of the same two thresholds.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { quizScore, quizResult, answeredCount, quizProgress, bandKey, verdictKey, quizMilestone, VERDICT_LINES } from "../lib/quiz-progress";
import type { QuizQuestion } from "../lib/quiz-shape";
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
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

function read(rel: string): string {
  return withoutComments(readFileSync(join(ROOT, rel), "utf8"));
}

const QUIZ = read("app/quiz/[id]/page.tsx");
const PACK = read("app/pack/[id]/page.tsx");
const UPLOAD = read("app/upload/page.tsx");

const DICTS = { en, si, es, fr, pt, de, hi, zh, ja, ko };

/** `n` questions whose right answer is always option 0. */
function questions(n: number): QuizQuestion[] {
  return Array.from({ length: n }, (_, i) => ({
    question: `Q${i}`,
    options: ["a", "b", "c", "d"],
    correct: 0,
  }));
}

/** A quiz of `total` questions with `right` of them answered correctly. */
function answers(total: number, right: number): (number | null)[] {
  return Array.from({ length: total }, (_, i) => (i < right ? 0 : 1));
}

// ── the score ─────────────────────────────────────────────────────────

test("a quiz is marked out of every question it asked, not every answer given", () => {
  // The two arrays are separate pieces of state. Walking the answers meant a
  // quiz that ended early was marked out of the part the student reached.
  assert.equal(quizResult([0, 0], questions(10)).total, 10);
  assert.equal(quizResult([0, 0], questions(10)).score, 2);
});

test("an unanswered question is a wrong one, not a right one", () => {
  assert.equal(quizScore([null, null, null], questions(3)), 0);
  assert.equal(quizScore([0, null, 0], questions(3)), 2);
});

test("an answer left over from a longer quiz is ignored, not read off the end", () => {
  // Retake resets both arrays, but they are separate state and only one of
  // them is sized from the other. Walking the answers would reach for a
  // question that isn't there and throw on `.correct`.
  assert.equal(quizScore([0, 0, 0], questions(1)), 1);
  assert.equal(quizResult([0, 0, 0], questions(1)).total, 1);
});

test("an answer is marked against its own question", () => {
  const qs: QuizQuestion[] = [
    { question: "a", options: ["1", "2", "3", "4"], correct: 0 },
    { question: "b", options: ["1", "2", "3", "4"], correct: 1 },
  ];
  // Both right, in their own slots.
  assert.equal(quizScore([0, 1], qs), 2);
  // The same two answers, swapped: neither belongs to the question it landed on.
  assert.equal(quizScore([1, 0], qs), 0);
});

test("a perfect quiz is every question, and 100%", () => {
  const r = quizResult(answers(10, 10), questions(10));
  assert.equal(r.score, 10);
  assert.equal(r.percent, 100);
});

test("a quiz with no questions is 0%, not NaN", () => {
  const r = quizResult([], []);
  assert.equal(r.percent, 0);
  assert.equal(r.score, 0);
  assert.equal(r.total, 0);
  assert.ok(Number.isFinite(r.percent));
});

test("the percentage is rounded, so 2 of 3 is 67", () => {
  assert.equal(quizResult(answers(3, 2), questions(3)).percent, 67);
});

// ── the verdict, which used to be two ladders ─────────────────────────

test("the trophy and the sentence under it come off the same ladder", () => {
  // The bug this module exists to make impossible: moving one threshold and
  // not the other hands a student a trophy over "Keep going — try again".
  for (let right = 0; right <= 100; right++) {
    const r = quizResult(answers(100, right), questions(100));
    const expected =
      r.percent >= 80 ? "excellent" : r.percent >= 60 ? "good" : "keep";
    assert.equal(r.band, expected, `${right}%`);
    const icon = { excellent: "trophy", good: "check", keep: "book" }[r.band];
    assert.equal(r.icon, icon, `${right}%`);
  }
});

test("80% earns the trophy and 79% does not", () => {
  assert.equal(quizResult(answers(100, 80), questions(100)).band, "excellent");
  assert.equal(quizResult(answers(100, 79), questions(100)).band, "good");
});

test("60% earns the middle band and 59% does not", () => {
  assert.equal(quizResult(answers(100, 60), questions(100)).band, "good");
  assert.equal(quizResult(answers(100, 59), questions(100)).band, "keep");
});

test("a quiz nobody answered lands in the bottom band rather than off the end", () => {
  const r = quizResult(answers(10, 0), questions(10));
  assert.equal(r.band, "keep");
  assert.equal(r.icon, "book");
});

test("every band has a sentence in every language the app ships", () => {
  for (const band of ["excellent", "good", "keep"] as const) {
    const key = bandKey(band);
    for (const [locale, dict] of Object.entries(DICTS)) {
      const quiz = dict.quiz as unknown as Record<string, string>;
      assert.equal(typeof quiz[key], "string", `${locale}.quiz.${key}`);
      assert.ok(quiz[key].length > 0, `${locale}.quiz.${key} is empty`);
    }
  }
});

test("answeredCount counts what was answered, not what was right", () => {
  assert.equal(answeredCount([0, 1, 2]), 3);
  assert.equal(answeredCount([0, null, 2]), 2);
  assert.equal(answeredCount([null, null]), 0);
  assert.equal(answeredCount([]), 0);
});

// ── the bar over the question ─────────────────────────────────────────

/** A sheet of `total` questions with the first `answered` of them filled in. */
function answersAfter(answered: number, total: number): (number | null)[] {
  return Array.from({ length: total }, (_, i) => (i < answered ? 0 : null));
}

test("the bar counts the questions answered, not the one on screen", () => {
  const totals = [1, 4, 10];
  assert.ok(totals.includes(1), "a one-question quiz is the boundary case");
  assert.ok(totals.some((n) => n > 1), "and it needs a longer one beside it");
  let empty = 0;
  let full = 0;
  for (const total of totals) {
    for (let answered = 0; answered <= total; answered++) {
      const p = quizProgress(answersAfter(answered, total), total);
      assert.equal(p.answered, answered, `${answered} of ${total}`);
      assert.equal(p.percent, (answered / total) * 100, `${answered} of ${total}`);
      // Full only when there is nothing left to answer, which is the whole
      // point: the bar and the label beside it are one number.
      assert.equal(p.percent === 100, answered === total, `${answered} of ${total}`);
      if (p.percent === 0) empty++;
      if (p.percent === 100) full++;
    }
  }
  assert.ok(empty > 0 && full > 0, `${empty} empty bars, ${full} full ones`);
});

test("the last question does not fill the bar before it is answered", () => {
  // The state this is all about: standing on question 10 of 10 with nothing
  // picked, beside a label on the same line that reads "9 answered".
  const p = quizProgress(answersAfter(9, 10), 10);
  assert.equal(p.answered, 9);
  assert.equal(p.percent, 90);
});

test("a quiz with no questions divides by nothing", () => {
  assert.deepEqual(quizProgress([], 0), { answered: 0, percent: 0 });
});

test("a gap in the answers is a gap in the bar", () => {
  // `answers` is sized up front and filled in place, so a quiz picked back up
  // is a sparse array — the bar is what was answered, not how far it reached.
  assert.deepEqual(quizProgress([0, null, 1, null], 4), { answered: 2, percent: 50 });
});

// ── the wiring, which has no DOM here to check it through ─────────────

test("the quiz no longer promises XP that no account receives", () => {
  assert.doesNotMatch(QUIZ, /xpEarned/);
  assert.doesNotMatch(QUIZ, /\* 15/);
  // And the promise is gone from the start screen's pitch too, in all nine.
  for (const [locale, dict] of Object.entries(DICTS)) {
    const quiz = dict.quiz as unknown as Record<string, string>;
    assert.equal(quiz.xpEarned, undefined, locale);
    assert.doesNotMatch(quiz.hiw3, /\bXP\b/, `${locale}.quiz.hiw3`);
  }
});

test("answering a question logs the study day the quiz used to lose", () => {
  assert.match(QUIZ, /logStudySession\(supabase, userId\)/);
  // In the answer handler, not on load — opening a quiz and closing it is not
  // studying, and the load path is exactly what the pack screen already does.
  const handler = QUIZ.slice(
    QUIZ.indexOf("async function runHandleAnswer"),
    QUIZ.indexOf("function handleNext")
  );
  assert.ok(handler.length > 100, "couldn't find runHandleAnswer()");
  assert.match(handler, /logStudySession\(supabase, userId\)/);
  // And it knows whose day it is: this screen never read the session before.
  assert.match(QUIZ, /setUserId\(userData\.user\?\.id \?\? null\)/);
});

test("the day is logged once per quiz, not once per question", () => {
  assert.match(QUIZ, /if \(userId && !studyLogged\.current\)/);
  // What the promise resolves to is not this test's business — it carries the
  // day's write result now, and pinning `Promise<void>` here is what made
  // reporting that result look like a test failure. What matters is that the
  // ref holds the promise at all.
  assert.match(QUIZ, /const studyLogged = useRef<Promise<\w+> \| null>\(null\);/);
  // The guard only holds if the promise is kept — dropping it leaves the ref
  // null forever and every answer writes again.
  assert.match(QUIZ, /studyLogged\.current = logStudySession\(supabase, userId\)/);
});

test("the results screen waits for that write before reading the streak back", () => {
  const show = QUIZ.slice(
    QUIZ.indexOf("async function showStreak"),
    QUIZ.indexOf("const result = quizResult")
  );
  assert.ok(show.length > 60, "couldn't find showStreak()");
  assert.match(show, /await studyLogged\.current/);
  assert.match(show, /setStreak\(await getStreak\(supabase, uid\)\);/);
  // A four-question quiz outruns the write easily, and reading first shows the
  // streak the student had before today on the screen that says today counted.
  assert.ok(
    show.indexOf("await studyLogged.current") < show.indexOf("getStreak(supabase, uid)"),
    "the read has to wait for the write"
  );
});

test("a streak we don't know gets no badge, and neither does a streak of zero", () => {
  // The badge reads "your N-day streak is safe". `null` is a read that failed
  // and `0` is a student who has no streak; that sentence is a claim, and
  // neither state can support it.
  assert.match(QUIZ, /const \[streak, setStreak\] = useState<number \| null>\(0\);/);
  assert.match(QUIZ, /\{streak !== null && streak > 0 && \(/);
  assert.match(QUIZ, /t\("quiz\.streakSafe", \{ count: streak \}\)/);
});

test("the quiz does not pour its questions into the daily card ring", () => {
  // The ring's denominator is today's due queue. Quiz questions are not cards
  // in it, so counting them there fills the ring with work that left the queue
  // exactly as long as it was.
  assert.doesNotMatch(QUIZ, /incrementReviewedToday/);
});

test("the bar and the number beside it come from the same place", () => {
  assert.match(QUIZ, /const progress = quizProgress\(answers, questions\.length\);/);
  assert.match(QUIZ, /t\("quiz\.answered", \{ count: progress\.answered \}\)/);
  assert.match(QUIZ, /width: `\$\{progress\.percent\}%`/);
});

// ── A line of words back, and the two landmarks ────────────────────────────
// A quiz answered right said nothing a sighted student could read: a border
// changed colour. The line is one of four each way, by the question's place,
// so four right answers in a row read as four different lines.

test("the line under an answer is one of four each way, by the question's place", () => {
  const right = Array.from({ length: 10 }, (_, i) => verdictKey(true, i));
  const wrong = Array.from({ length: 10 }, (_, i) => verdictKey(false, i));
  assert.deepEqual(right, ["right1", "right2", "right3", "right4", "right1", "right2", "right3", "right4", "right1", "right2"]);
  assert.deepEqual(wrong, ["wrong1", "wrong2", "wrong3", "wrong4", "wrong1", "wrong2", "wrong3", "wrong4", "wrong1", "wrong2"]);
  assert.equal(VERDICT_LINES, 4);
  // An index that is not one is the first line, not `rightNaN`.
  for (const odd of [-1, NaN, Infinity, 2.7]) {
    assert.match(verdictKey(true, odd), /^right[1-4]$/, String(odd));
    assert.match(verdictKey(false, odd), /^wrong[1-4]$/, String(odd));
  }
  assert.equal(verdictKey(true, 2.7), "right3");
});

test("every line and both landmarks exist in every language, and no two lines of a kind are the same", () => {
  for (const [code, dict] of Object.entries(DICTS)) {
    const quiz = dict.quiz as unknown as Record<string, string>;
    for (const kind of ["right", "wrong"]) {
      const lines = [1, 2, 3, 4].map((n) => quiz[`${kind}${n}`]);
      for (const line of lines) assert.ok(typeof line === "string" && line.trim().length > 0, `${code}: a ${kind} line is missing`);
      assert.equal(new Set(lines).size, 4, `${code}: two ${kind} lines read the same`);
      // One line at 320 px: these are a glance, not a sentence to read twice.
      for (const line of lines) assert.ok([...line].length <= 36, `${code}: "${line}" is ${[...line].length} characters`);
    }
    for (const key of ["halfway", "lastQuestion"]) {
      assert.ok(typeof quiz[key] === "string" && quiz[key].trim().length > 0, `${code}: quiz.${key} is missing`);
      assert.ok([...quiz[key]].length <= 18, `${code}: "${quiz[key]}" will not fit the header's slot`);
    }
    // Nothing a right line says is a wrong line, in any order.
    assert.equal(new Set([1, 2, 3, 4].flatMap((n) => [quiz[`right${n}`], quiz[`wrong${n}`]])).size, 8, code);
  }
});

test("the header names the halfway question and the last one, and no other", () => {
  const named = (total: number) => Array.from({ length: total }, (_, i) => quizMilestone(i, total));
  assert.deepEqual(named(1), ["lastQuestion"]);
  // Two questions: the first is not "halfway" before anything is answered.
  assert.deepEqual(named(2), [null, "lastQuestion"]);
  assert.deepEqual(named(5), [null, null, "halfway", null, "lastQuestion"]);
  assert.deepEqual(named(10), [null, null, null, null, "halfway", null, null, null, null, "lastQuestion"]);
  assert.deepEqual(named(3), [null, "halfway", "lastQuestion"]);
  // Exactly one of each for any quiz long enough to have a middle.
  for (let total = 3; total <= 40; total++) {
    const all = named(total);
    assert.equal(all.filter((m) => m === "halfway").length, 1, `${total} questions`);
    assert.equal(all.filter((m) => m === "lastQuestion").length, 1, `${total} questions`);
    assert.equal(all.indexOf("halfway"), Math.ceil(total / 2) - 1, `${total} questions`);
    assert.equal(all[0], null, `${total} questions open on a landmark`);
  }
  // Off either end, or no quiz at all: nothing, rather than a wrong name.
  for (const [current, total] of [[-1, 5], [5, 5], [0, 0], [NaN, 5], [2, NaN]]) assert.equal(quizMilestone(current, total), null);
});

test("the quiz draws the line and the landmark from those two, and keeps one announced verdict", () => {
  assert.match(QUIZ, /const milestone = quizMilestone\(current, questions\.length\);/);
  assert.match(QUIZ, /milestone \? t\(`quiz\.\$\{milestone\}`\) : t\("quiz\.answered", \{ count: progress\.answered \}\)/);
  // Through `verdictLineKey`, which is `verdictKey` except for a wrong answer
  // with no panel under it (tests/quiz-verdict-seen.test.ts).
  assert.match(QUIZ, /t\(`quiz\.\$\{verdictLineKey\(selected === questions\[current\]\.correct, current, loadingExplanation \|\| !!explanation\)\}`\)/);

  // The line is for the eye. What is announced is still the one sentence in
  // the status region, so a screen reader does not hear the verdict twice.
  const code = withoutComments(QUIZ);
  const at = code.indexOf("data-quiz-verdict");
  assert.notEqual(at, -1);
  const open = code.lastIndexOf("<p", at);
  const p = code.slice(open, code.indexOf(">", at) + 1);
  assert.match(p, /aria-hidden="true"/, "the line is read out as well as the verdict");
  // A slot of one line's height whether or not there is a line in it, so the
  // answer panel and Next do not move when it arrives.
  assert.match(p, /className="h-6 truncate [^"]*leading-6"/, "the line has no reserved height, or can wrap");
  const status = code.indexOf('role="status"');
  assert.notEqual(status, -1);
  const statusOpen = code.lastIndexOf("<", status);
  const statusTag = /^<(\w+)/.exec(code.slice(statusOpen))![1];
  const statusEnd = code.indexOf(`</${statusTag}>`, status);
  assert.ok(at < statusOpen || at > statusEnd, "the line sits inside the live region");
  // The slot is filled only once there is an answer.
  assert.match(code.slice(at, at + 400), /\{selected !== null && \(/);
  // The motion is the shared class, which globals.css already stills under
  // reduced motion, and only for an answer given here, not one reloaded.
  assert.match(code.slice(at, at + 600), /answeredHere \? "study-fx-reveal /);
});

test("recall mode on the pack screen counts the same way", () => {
  // The other sheet of questions in the app, and the one this was measured
  // against: it has always waited for the answer before filling. If the two
  // ever disagree again, it should be here rather than in a bug report.
  assert.match(PACK, /width: `\$\{\(\(current \+ \(result \? 1 : 0\)\) \/ total\) \* 100\}%`/);
});

test("the score is computed once, where it can be tested", () => {
  assert.match(QUIZ, /const result = quizResult\(answers, questions\);/);
  assert.doesNotMatch(QUIZ, /answers\.filter\(\(a, i\)/);
  assert.doesNotMatch(QUIZ, /percentage >= 80/);
});

test("the upload screen still sends students straight here, skipping the pack", () => {
  // This is why the quiz has to log the day itself: the path that made the bug
  // reachable is a link on the success screen, and it never touches the screen
  // that used to be the only thing logging a study day.
  assert.match(UPLOAD, /href=\{`\/quiz\/\$\{packId\}`\}/);
  assert.doesNotMatch(UPLOAD, /logStudySession/);
});
