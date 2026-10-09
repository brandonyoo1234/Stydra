/**
 * The finish of "Study the N cards you missed".
 *
 * A quiz ends on a score and a button that deals the cards behind the wrong
 * answers on the pack page (tests/quiz-missed-cards.test.ts). That pass used
 * to end the way any session does: "Session complete", Study again, Done.
 * Measured in a browser: quiz, two misses, both rated, and nothing on the
 * summary said the misses were the point or led back to the quiz.
 *
 * Now the finished summary of that deal is headed "Quiz misses fixed" (the
 * plain heading if any card was rated Forgot, which is a card not fixed), says
 * how many cards it went over, and its first button is a link back to the
 * quiz. Study again is gone in this mode only.
 *
 * And the link is a retake, which a link to /quiz/<id> alone is not: the quiz
 * keeps a finished run for a week and redraws its results on every visit, so
 * a student who pressed "Retake the quiz" read the score they had just left,
 * one press from the same misses a third time. The press forgets that
 * finished run first (lib/quiz-retake.ts), and the quiz opens on its start.
 *
 * There is no DOM in this suite, so the wiring is pinned against the source
 * and the words are asked of every dictionary.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { forgetFinishedQuiz } from "../lib/quiz-retake";
import { readQuizRun, saveQuizRun, type StoredQuiz } from "../lib/quiz-run-store";
import { scopedKey } from "../lib/user-scope";
import { LOCALES, loadDictionary, translate } from "../lib/i18n";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));

/** StudyMode, from its signature to RecallMode's. */
function studyMode(): string {
  const from = PACK.indexOf("function StudyMode(");
  const to = PACK.indexOf("function RecallMode(");
  assert.ok(from !== -1 && to > from, "StudyMode or RecallMode has moved");
  return PACK.slice(from, to);
}

test("the missed deal tells StudyMode what it is and which quiz it came from", () => {
  const at = PACK.indexOf("{studyDeal && studyDeal.pairs.length > 0 && (");
  assert.notEqual(at, -1);
  const call = PACK.slice(at, PACK.indexOf("/>", at));
  assert.match(call, /missedFromQuiz=\{studyDeal\.kind === "missed"\}/);
  assert.match(call, /quizHref=\{`\/quiz\/\$\{id\}`\}/);
  assert.equal(PACK.split("missedFromQuiz=").length - 1, 1, "only the deal the quiz asked for ends on a retake");
});

test("the press forgets the finished quiz this account left on this pack", () => {
  const at = PACK.indexOf("{studyDeal && studyDeal.pairs.length > 0 && (");
  const call = PACK.slice(at, PACK.indexOf("/>", at));
  assert.match(call, /onRetake=\{\(\) => \{ forgetFinishedQuiz\(userId, packId\); \}\}/);
  // The same two things the quiz page keys its run on, so it is that run.
  const quiz = withoutComments(src("app/quiz/[id]/page.tsx"));
  assert.match(quiz, /const packId = packIdFrom\(id\);/);
  assert.match(PACK, /const packId = packIdFrom\(id\);/);
  assert.match(quiz, /readQuizRun\(userData\.user\?\.id, packId\)/);
  assert.match(PACK, /setUserId\(userData\.user\.id\);/);
});

/* The store under the press. Node has no Web Storage. */
const USER = "3f2a1c94-77b1-4e0a-9d3c-2b8e1f6a4d05";
const OTHER = "c8e5d0b2-19af-4c76-8a11-5d3e7b0f9c62";
const QUIZZED = 101;
const NOW = Date.UTC(2026, 9, 7, 9, 30);
const keyOf = (pack: number, user: string): string => scopedKey(`stydra-quiz-run-${pack}`, user)!;
let store = new Map<string, string>();
beforeEach(() => {
  store = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() { return store.size; },
    },
  });
});
/** Three of five right, results seen: the run the missed deal came from. */
function quizRun(over: Partial<StoredQuiz> = {}): StoredQuiz {
  const questions = [0, 1, 2, 3, 4].map((n) => ({ question: `Question ${n}?`, options: ["A", "B", "C", "D"], correct: 0 }));
  return { questions, answers: [0, 1, 0, 1, 0], current: 4, at: NOW - 60_000, finished: true, ...over };
}

test("after the press the quiz has no old results to open on", () => {
  saveQuizRun(USER, QUIZZED, quizRun());
  // What the quiz page did with a plain link: read the run and draw its score.
  assert.equal(readQuizRun(USER, QUIZZED, NOW)?.finished, true);
  assert.equal(forgetFinishedQuiz(USER, QUIZZED, NOW), true);
  assert.equal(readQuizRun(USER, QUIZZED, NOW), null, "the quiz would redraw the score the student left");
  assert.equal(store.has(keyOf(QUIZZED, USER)), false);
});

test("a quiz still being answered is not thrown away by it", () => {
  const { finished: _seen, ...open } = quizRun({ answers: [0, 1, null, null, null], current: 2 });
  void _seen;
  saveQuizRun(USER, QUIZZED, open);
  assert.equal(forgetFinishedQuiz(USER, QUIZZED, NOW), false);
  assert.deepEqual(readQuizRun(USER, QUIZZED, NOW), open, "a paid quiz and two answers were dropped by a link");
});

test("nor is another pack's result, or another account's on this one", () => {
  saveQuizRun(USER, QUIZZED, quizRun());
  saveQuizRun(USER, 7, quizRun());
  saveQuizRun(OTHER, QUIZZED, quizRun());
  forgetFinishedQuiz(USER, QUIZZED, NOW);
  assert.equal(store.has(keyOf(7, USER)), true);
  assert.equal(store.has(keyOf(QUIZZED, OTHER)), true);
  // And with nobody signed in, or no pack, there is nothing to forget.
  assert.equal(forgetFinishedQuiz(null, QUIZZED, NOW), false);
  assert.equal(forgetFinishedQuiz(USER, null, NOW), false);
  assert.equal(store.size, 2);
});

test("the retake is offered once the pass is done, and never on a paused summary", () => {
  assert.match(studyMode(), /const retake = missedFromQuiz && quizHref && passDone \? quizHref : null;/);
});

/** The same source with every run of whitespace one space, for JSX that wraps. */
const flat = (text: string): string => text.replace(/\s+/g, " ");

test("the heading claims the misses are fixed only when none was rated Forgot", () => {
  assert.match(flat(studyMode()),
    /\{retake && tally\.hard === 0 \? t\("pack\.missedFixed"\) : \( <>\{passDone \? t\("pack\.sessionComplete"\) : t\("pack\.sessionPaused"\)\}<\/> \)\}/);
});

test("the line under it counts the cards the quiz caught", () => {
  assert.match(flat(studyMode()),
    /\{retake \? t\("pack\.missedFixedSub", \{ count: total \}\) : \( <>\{passDone \? t\("pack\.reviewedAll", \{ total \}\) : t\("pack\.ratedSoFar", \{ done: deck\.done, total \}\)\}<\/> \)\}/);
});

/** The finished missed deal's own row of buttons, and every other session's after it. */
function rows(): { missed: string; rest: string } {
  const body = flat(studyMode());
  const at = body.indexOf("{allDone && retake ? (");
  assert.notEqual(at, -1, "the finished missed deal has no row of its own");
  // Between the two sits the perfect pass's row (tests/pack-finish-quiz.test.ts),
  // which is neither: the missed row ends where that one is asked for.
  const end = body.indexOf(": quizNext ? (", at);
  assert.notEqual(end, -1, "the perfect pass's row no longer follows the missed deal's");
  const split = body.indexOf('<div className="mt-7 flex gap-3 justify-center">', end);
  assert.notEqual(split, -1, "every other session's row has moved");
  return { missed: body.slice(at, end), rest: body.slice(split) };
}

test("the first button is a 44 px link to the quiz, and Study again is not in that row", () => {
  const { missed, rest } = rows();
  const link = missed.slice(missed.indexOf("<Link"), missed.indexOf("</Link>"));
  // `onRetake` first: by the time the overlay is gone the quiz must already
  // have nothing finished to redraw.
  assert.match(link, /^<Link href=\{retake\} onClick=\{\(\) => \{ onRetake\?\.\(\); onExit\(\); \}\} prefetch=\{false\}/);
  assert.match(link, /className="btn-glow inline-flex min-h-11 items-center justify-center [^"]*"/,
    "an anchor has no button's box: without min-h-11 the press is as tall as its text");
  assert.match(link, /\{t\("pack\.retakeQuiz"\)\}$/);
  assert.ok(!missed.includes("pack.studyAgain") && !missed.includes("restart"), "Study again is drawn beside the retake");
  assert.equal(missed.split("<Link").length - 1, 1);
  // Every other finish still opens on Study again.
  assert.match(rest, /^<div [^>]*> \{allDone \? \( <button onClick=\{restart\} [^>]*>\{t\("pack\.studyAgain"\)\}<\/button> \) : \(/);
});

test("Done still stands beside it and still leaves through the Back guard", () => {
  const { missed } = rows();
  assert.match(missed, /<\/Link> <button onClick=\{leave\} className="btn-ghost px-5 py-2\.5 text-sm">\{t\("pack\.done"\)\}<\/button> <\/div> \) $/);
});

test("every locale can say the three lines, with the count in the second", async () => {
  assert.equal(translate("en", "pack.missedFixed"), "Quiz misses fixed");
  assert.equal(translate("en", "pack.missedFixedSub", { count: 2 }), "You went back over the 2 cards the quiz caught.");
  assert.equal(translate("en", "pack.missedFixedSub", { count: 1 }), "You went back over the 1 card the quiz caught.");
  assert.equal(translate("en", "pack.retakeQuiz"), "Retake the quiz");
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of ["pack.missedFixed", "pack.retakeQuiz"]) {
      const said = translate(locale, key);
      assert.notEqual(said, key, `${locale} has no ${key}`);
      assert.ok(!/[—–]/.test(said), `${locale}'s ${key} has a dash in it`);
    }
    for (const count of [1, 3]) {
      const said = translate(locale, "pack.missedFixedSub", { count });
      assert.notEqual(said, "pack.missedFixedSub", `${locale} has no pack.missedFixedSub`);
      assert.ok(said.includes(String(count)) && !said.includes("{count}"), `${locale}'s line drops the count`);
      assert.ok(!/[—–]/.test(said), `${locale}'s line has a dash in it`);
    }
  }
});
