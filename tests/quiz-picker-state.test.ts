/**
 * The Quiz tab's rows say what pressing them does.
 *
 * Every row with cards said "Start quiz". Walked on the local build before
 * this file existed: a pack with a run stopped at question 4 of 10 read
 * "8 cards | Start quiz" and opened on question 4; a pack whose quiz was
 * finished read the same and opened on the old results; and the score to
 * beat, which the results screen celebrates, was not on the screen where a
 * student picks what to be quizzed on.
 *
 * What is held here:
 *
 *   - the choice itself (lib/quiz-picker-label.ts), on runs and scores written
 *     by the store's own `saveQuizRun` and `recordQuizScore`, never hand-made
 *     JSON: an unfinished run is "resume" with the question the quiz opens on,
 *     a finished run or a score on its own is the score, nothing is "start",
 *     and so is another account and a browser that refuses the read;
 *   - that the picker reads it inside its load effect and draws all three,
 *     with "Start quiz" as the last branch and not the only one;
 *   - that both sentences exist in ten languages with the same holes.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { quizPickerLabel, readQuizPickerLabel } from "../lib/quiz-picker-label";
import { clearQuizRun, readQuizRun, recordQuizScore, saveQuizRun, type StoredQuiz } from "../lib/quiz-run-store";
import type { QuizQuestion } from "../lib/quiz-shape";
import { LOCALES, translate } from "../lib/i18n";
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

const USER = "3f2a1c94-77b1-4e0a-9d3c-2b8e1f6a4d05";
const OTHER = "c8e5d0b2-19af-4c76-8a11-5d3e7b0f9c62";
const PACK = 42;
const NOW = Date.UTC(2026, 9, 12, 9, 30);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Node has no Web Storage; `refuse` is a browser that throws on every touch. */
function installStorage(): { store: Map<string, string>; refuse: () => void } {
  const store = new Map<string, string>();
  let refused = false;
  const guard = () => {
    if (refused) throw new DOMException("The operation is insecure.", "SecurityError");
  };
  const fake = {
    getItem: (k: string) => (guard(), store.get(k) ?? null),
    setItem: (k: string, v: string) => (guard(), void store.set(k, String(v))),
    removeItem: (k: string) => (guard(), void store.delete(k)),
    clear: () => store.clear(),
    key: (i: number) => (guard(), [...store.keys()][i] ?? null),
    get length() {
      guard();
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true, writable: true });
  return { store, refuse: () => { refused = true; } };
}

let storage = installStorage();
beforeEach(() => {
  storage = installStorage();
});

const questions = (n: number): QuizQuestion[] =>
  Array.from({ length: n }, (_, i) => ({
    question: `Question ${i + 1}?`,
    options: ["Right", "Wrong A", "Wrong B", "Wrong C"],
    correct: 0,
    explanation: "Because.",
  }));

/** Stopped on question 4 of 10 with three answered, an hour ago. */
const stopped = (): StoredQuiz => ({
  questions: questions(10),
  answers: [0, 1, 0, null, null, null, null, null, null, null],
  current: 3,
  at: NOW - HOUR,
});

/** Finished, 3 right of 5. */
const finished = (): StoredQuiz => ({
  questions: questions(5),
  answers: [0, 0, 1, 0, 2],
  current: 4,
  at: NOW - 2 * HOUR,
  finished: true,
});

// ── The choice ─────────────────────────────────────────────────────────────

test("a quiz left part-way is Resume, at the question the quiz opens on", () => {
  saveQuizRun(USER, PACK, stopped());
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW), { kind: "resume", n: 4, total: 10 });
});

test("the question named is the one the quiz page restores, counted from 1", () => {
  // app/quiz/[id]/page.tsx does `setCurrent(resumed.current)` and draws
  // "Question {current + 1} of {total}". The row has to name the same one.
  for (const current of [0, 3, 9]) {
    saveQuizRun(USER, PACK, { ...stopped(), current });
    const run = readQuizRun(USER, PACK, NOW)!;
    assert.deepEqual(quizPickerLabel(run, null), { kind: "resume", n: run.current + 1, total: run.questions.length });
    assert.equal(readQuizPickerLabel(USER, PACK, NOW).kind, "resume");
  }
  const quiz = withoutComments(src("app/quiz/[id]/page.tsx"));
  assert.match(quiz, /setCurrent\(resumed\.current\)/);
  assert.match(quiz, /t\("quiz\.questionOf",\s*\{\s*current:\s*current \+ 1/);
});

test("a finished quiz is its score, counted from its own answers", () => {
  saveQuizRun(USER, PACK, finished());
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW), { kind: "score", score: 3, total: 5 });
});

test("a score on its own, after Retake removed the run, is still the score", () => {
  saveQuizRun(USER, PACK, finished());
  recordQuizScore(USER, PACK, { score: 3, total: 5, run: finished().at }, NOW - HOUR);
  clearQuizRun(USER, PACK);
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW), { kind: "score", score: 3, total: 5 });
});

test("a run comes before an older score: the row says what it opens", () => {
  recordQuizScore(USER, PACK, { score: 7, total: 10, run: NOW - 3 * DAY }, NOW - 3 * DAY);
  saveQuizRun(USER, PACK, stopped());
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW), { kind: "resume", n: 4, total: 10 });
});

test("a pack never quizzed is Start", () => {
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW), { kind: "start" });
  assert.deepEqual(quizPickerLabel(null, null), { kind: "start" });
});

test("a run past its week and a score past its three months are Start again", () => {
  saveQuizRun(USER, PACK, stopped());
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW + 8 * DAY), { kind: "start" });
  recordQuizScore(USER, PACK, { score: 7, total: 10, run: NOW }, NOW);
  assert.equal(readQuizPickerLabel(USER, PACK, NOW + 89 * DAY).kind, "score");
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW + 91 * DAY), { kind: "start" });
});

test("another account on the same browser, and another pack, read Start", () => {
  saveQuizRun(USER, PACK, stopped());
  recordQuizScore(USER, PACK + 1, { score: 7, total: 10, run: NOW }, NOW);
  assert.deepEqual(readQuizPickerLabel(OTHER, PACK, NOW), { kind: "start" });
  assert.deepEqual(readQuizPickerLabel(OTHER, PACK + 1, NOW), { kind: "start" });
  assert.deepEqual(readQuizPickerLabel(USER, PACK + 2, NOW), { kind: "start" });
  assert.deepEqual(readQuizPickerLabel(null, PACK, NOW), { kind: "start" });
  // And the first account still has both.
  assert.equal(readQuizPickerLabel(USER, PACK, NOW).kind, "resume");
  assert.equal(readQuizPickerLabel(USER, PACK + 1, NOW).kind, "score");
});

test("a browser that refuses the read is Start, not a crash", () => {
  saveQuizRun(USER, PACK, stopped());
  storage.refuse();
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW), { kind: "start" });
});

test("no localStorage at all is Start, not a crash", () => {
  Object.defineProperty(globalThis, "localStorage", {
    get() {
      throw new DOMException("denied", "SecurityError");
    },
    configurable: true,
  });
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW), { kind: "start" });
});

test("a store read that throws is Start for that row, not a failed screen", () => {
  // The store catches a refused browser itself today (the two tests above).
  // This is the picker's own net, for a read that one day does not: it runs
  // once per row inside the load of the whole screen.
  const boom = () => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  };
  saveQuizRun(USER, PACK, stopped());
  const real = { run: readQuizRun, score: () => null };
  assert.equal(readQuizPickerLabel(USER, PACK, NOW, real).kind, "resume");
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW, { ...real, run: boom }), { kind: "start" });
  assert.deepEqual(readQuizPickerLabel(USER, PACK, NOW, { ...real, score: boom }), { kind: "start" });
});

test("reading the row changes nothing a quiz would resume from", () => {
  saveQuizRun(USER, PACK, stopped());
  recordQuizScore(USER, PACK + 1, { score: 7, total: 10, run: NOW }, NOW);
  const before = JSON.stringify([...storage.store]);
  readQuizPickerLabel(USER, PACK, NOW);
  readQuizPickerLabel(USER, PACK + 1, NOW);
  assert.equal(JSON.stringify([...storage.store]), before);
});

// ── The picker ─────────────────────────────────────────────────────────────

const HELPER = withoutComments(src("lib/quiz-picker-label.ts"));
const PICKER = withoutComments(src("app/quiz/page.tsx"));

test("the helper reads the run and the score from the store, and nothing else", () => {
  assert.match(HELPER, /= \{ run: readQuizRun, score: readQuizScore \}/, "the store's own two reads, unless a test says otherwise");
  assert.match(HELPER, /store\.run\(userId, packId, now\), store\.score\(userId, packId, now\)/);
  assert.doesNotMatch(HELPER, /\bfetch\(|supabase|localStorage/, "the row's label is two reads of the store, not a request or a key of its own");
});

test("the picker reads each row's label inside its load effect, never while rendering", () => {
  const effect = PICKER.slice(PICKER.indexOf("useEffect(() => {"), PICKER.indexOf("}, [reloadKey]);"));
  assert.ok(effect.length > 0, "the load effect is where it was");
  assert.match(effect, /readQuizPickerLabel\(userId, pack\.id\)/, "the label is read with the signed-in account's id");
  assert.equal(PICKER.split("readQuizPickerLabel(").length - 1, 1, "and read in that one place");
  assert.match(effect, /if \(cardCount\(pack\) > 0\) read\[pack\.id\]/, "an empty pack is not a link and is not read");
  // After the rows arrive and before the spinner goes, so no row is drawn as
  // Start and then corrected.
  const rows = effect.indexOf("setPacks(rows)");
  const labels = effect.indexOf("setLabels(read)");
  const shown = effect.indexOf("setLoading(false)", rows);
  assert.ok(rows > 0 && labels > rows && shown > labels, "rows, then labels, then the screen");
  assert.doesNotMatch(PICKER, /useState<[^>]*>\(\s*\(\)\s*=>[^)]*readQuiz/, "not read in a state initialiser, which runs on the server");
});

test("the row draws Resume and the last score, and Start quiz only when there is neither", () => {
  assert.match(PICKER, /label\?\.kind === "resume"\s*\?\s*t\("quiz\.resumeAt", \{ n: label\.n, total: label\.total \}\)/);
  assert.match(PICKER, /label\?\.kind === "score"\s*\?\s*t\("quiz\.lastScore", \{ score: label\.score, total: label\.total \}\)/);
  assert.equal(PICKER.split('t("quiz.startQuiz")').length - 1, 1);
  assert.match(PICKER, /:\s*t\("quiz\.startQuiz"\)\}/, "Start quiz is the last branch of the choice");
  assert.doesNotMatch(PICKER, /<span[^>]*>\s*\{t\("quiz\.startQuiz"\)\}/, "and is no longer the row's only label");
});

test("a longer label cannot take the row past a 320 px screen", () => {
  const choice = PICKER.indexOf('label?.kind === "resume"');
  const outer = PICKER.slice(PICKER.lastIndexOf('<span className="inline-flex', choice), choice);
  const inner = outer.slice(outer.lastIndexOf("<span"));
  assert.match(outer, /^<span className="[^"]*\bmax-w-\[55%\][^"]*"/, "the label is capped to part of the row");
  assert.match(inner, /^<span className="[^"]*\bmin-w-0\b[^"]*">/, "and its words may wrap inside the cap");
  assert.doesNotMatch(outer, /whitespace-nowrap|truncate/, "a cut-off score is not a score");
});

test("a row draws one arrow: Start quiz carries its own in every language", () => {
  for (const [locale, d] of Object.entries(DICTS)) assert.match(d.quiz.startQuiz, / →$/, locale);
  assert.match(PICKER, /label && label\.kind !== "start" && <Icon name="arrowRight"/);
});

test("the empty-pack row is still not a link", () => {
  assert.match(PICKER, /return count === 0 \? \(\s*<li key=\{pack\.id\} className="py-4">\s*\{card\}\s*<\/li>/);
});

// ── The words ──────────────────────────────────────────────────────────────

const DICTS = { en, es, fr, pt, de, hi, zh, ja, ko, si };
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

test("both sentences are in all ten languages with the same holes and no dash", () => {
  assert.deepEqual(Object.keys(DICTS).sort(), [...LOCALES].sort());
  assert.equal(en.quiz.resumeAt, "Resume · question {n} of {total}");
  assert.equal(en.quiz.lastScore, "Last score {score}/{total}");
  for (const [locale, d] of Object.entries(DICTS)) {
    assert.equal(holes(d.quiz.resumeAt), "n,total", `${locale} resumeAt`);
    assert.equal(holes(d.quiz.lastScore), "score,total", `${locale} lastScore`);
    for (const s of [d.quiz.resumeAt, d.quiz.lastScore]) {
      assert.doesNotMatch(s, /[—–→]/, `${locale}: no dash, and the arrow is the row's icon`);
      assert.ok(s.trim() === s && s.length > 0 && s.length <= 48, `${locale}: "${s}" fits a phone row`);
    }
    if (locale !== "en") {
      assert.notEqual(d.quiz.resumeAt, en.quiz.resumeAt, `${locale} resumeAt is translated`);
      assert.notEqual(d.quiz.lastScore, en.quiz.lastScore, `${locale} lastScore is translated`);
    }
  }
});

test("the row reads as a sentence with the numbers in it", () => {
  assert.equal(translate("en", "quiz.resumeAt", { n: 4, total: 10 }), "Resume · question 4 of 10");
  assert.equal(translate("en", "quiz.lastScore", { score: 7, total: 10 }), "Last score 7/10");
});
