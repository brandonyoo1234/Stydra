/**
 * The quiz a student paid for, and the answers they gave it.
 *
 * A quiz is one metered model call — app/api/quiz/route.ts counts it against
 * the student's month before it spends anything — and the questions lived in
 * React state and nowhere else. So did the answers. A notification, a phone
 * call, or a tab the browser evicted threw away both, and what came back was
 * the start screen, whose only button buys another quiz.
 *
 * So the contract here is not "a value round-trips through localStorage". It is
 * that a restored run is the same run: the same questions in the same order,
 * each answer still against the question it was given to, and the question on
 * screen still one of them. Every rejection below is a case where restoring
 * something almost-right would mark a student wrong on work they got right.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  clearQuizRun,
  readQuizRun,
  saveQuizRun,
  type StoredQuiz,
} from "../lib/quiz-run-store";
import type { QuizQuestion } from "../lib/quiz-shape";
import { scopedKey } from "../lib/user-scope";

const USER = "3f2a1c94-77b1-4e0a-9d3c-2b8e1f6a4d05";
const OTHER = "c8e5d0b2-19af-4c76-8a11-5d3e7b0f9c62";
const PACK = 42;
const KEY = scopedKey(`stydra-quiz-run-${PACK}`, USER)!;

/** Fixed rather than `Date.now()`: every age below is counted from here. */
const NOW = Date.UTC(2026, 8, 7, 9, 30);
const DAY = 24 * 60 * 60 * 1000;

/**
 * The week the module gives an unfinished quiz, spelled again here.
 *
 * Deliberately a second copy rather than an export: the two assertions either
 * side of it are the ones that would fail if the module's week quietly became
 * a fortnight, and a shared constant would move with it and prove nothing.
 */
const MAX_AGE_MS = 7 * DAY;

/** Node has no Web Storage, and `fail` is how a full disk is spelled. */
function installStorage(): { store: Map<string, string>; fail: (on: RegExp | null) => void } {
  const store = new Map<string, string>();
  let failOn: RegExp | null = null;
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failOn?.test(k)) throw new DOMException("quota", "QuotaExceededError");
      store.set(k, String(v));
    },
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return { store, fail: (on) => void (failOn = on) };
}

let storage = installStorage();
beforeEach(() => {
  storage = installStorage();
});

function q(n: number): QuizQuestion {
  return { question: `Question ${n}?`, options: ["A", "B", "C", "D"], correct: n % 4 };
}
const QUESTIONS = [q(0), q(1), q(2)];

/** A quiz generated at NOW, one answer given, on the second question. */
function run(over: Partial<StoredQuiz> = {}): StoredQuiz {
  return { questions: QUESTIONS, answers: [2, null, null], current: 1, at: NOW, ...over };
}

/** Put a value in the store by hand, the way a previous version might have. */
function stored(value: unknown): void {
  storage.store.set(KEY, JSON.stringify(value));
}

/** Where some other pack's run lives. One key per pack is the point of it. */
function runKey(pack: number, userId: string): string {
  return scopedKey(`stydra-quiz-run-${pack}`, userId)!;
}

test("the quiz and the answers come back the way they were left", () => {
  saveQuizRun(USER, PACK, run());
  assert.deepEqual(readQuizRun(USER, PACK, NOW), run());
});

test("and a run that is still good is left where it is", () => {
  saveQuizRun(USER, PACK, run());
  readQuizRun(USER, PACK, NOW + DAY);
  assert.equal(storage.store.has(KEY), true);
});

test("a week is still worth resuming; a moment more is not", () => {
  saveQuizRun(USER, PACK, run());
  assert.ok(readQuizRun(USER, PACK, NOW + MAX_AGE_MS), "on the last day");

  saveQuizRun(USER, PACK, run());
  assert.equal(readQuizRun(USER, PACK, NOW + MAX_AGE_MS + 1), null, "a moment past it");
  // Deleted rather than left to be re-read: nothing else in the app knows the
  // key of a pack the student isn't looking at, so this is the only sweep the
  // run will ever get.
  assert.equal(storage.store.has(KEY), false);
});

test("opening one pack takes back the room the dead runs on the others sit in", () => {
  // This screen is the only thing in the app that ever learns one of these keys
  // is there — and it learns them all at once. Without that second half, the
  // week above is the life of the offer rather than the life of the bytes: a
  // pack quizzed in March and never opened again keeps its questions, and the
  // student's own answers to them, until the browser is wiped — in the 5 MB the
  // lecture autosave in lib/notes-draft.ts is competing for.
  const dead = JSON.stringify(run({ at: NOW - MAX_AGE_MS - 1 }));
  for (const pack of [7, 8]) storage.store.set(runKey(pack, USER), dead);
  const unreadable = runKey(9, USER);
  storage.store.set(unreadable, "half a run, from a version that wrote them differently");
  const live = runKey(11, USER);
  storage.store.set(live, JSON.stringify(run({ at: NOW - DAY })));
  const theirs = runKey(7, OTHER);
  storage.store.set(theirs, dead);

  saveQuizRun(USER, PACK, run());
  assert.deepEqual(readQuizRun(USER, PACK, NOW), run(), "the pack being opened is unaffected");

  // The other student's dead run is as dead as this one's. It is still not ours
  // to take, and on the shared computer that is the more destructive half of
  // the same bug as reading it.
  assert.deepEqual([...storage.store.keys()].sort(), [KEY, live, theirs].sort());
});

test("a clock that went backwards reads as old, not as new", () => {
  // A device correcting its time, or a machine that keeps local time in the
  // RTC crossing a timezone. `at` is then in the future, and a plain
  // `now - at` is negative — which is under any ceiling, so a run from a year
  // ago would read as fresh forever.
  saveQuizRun(USER, PACK, run());
  assert.equal(readQuizRun(USER, PACK, NOW - MAX_AGE_MS - 1), null);
  assert.equal(storage.store.has(KEY), false);
});

test("one unreadable question rejects the run rather than renumbering it", () => {
  // The one place this is stricter than `coerceQuizQuestions`, which drops the
  // broken question and keeps the rest — the right call for model output and
  // the wrong one here. The answers are paired with the questions by position,
  // so dropping the middle question moves the answer given to it onto the
  // question after, and marks the student wrong on work they got right.
  const broken = [q(0), { question: "Missing its options" }, q(2)];

  // Two answers against three stated questions first, because that is the case
  // only this check catches: drop the middle question and the two numbers fit
  // the two survivors exactly, so every later check passes and a run whose
  // answers have all moved along one comes back looking whole.
  stored({ questions: broken, answers: [2, 1], current: 1, at: NOW });
  assert.equal(readQuizRun(USER, PACK, NOW), null, "counts that happen to line up");
  assert.equal(storage.store.has(KEY), false);

  stored({ questions: broken, answers: [2, null, 1], current: 2, at: NOW });
  assert.equal(readQuizRun(USER, PACK, NOW), null, "one answer per stated question");
  assert.equal(storage.store.has(KEY), false);
});

test("an answer list that isn't one per question is not this quiz's", () => {
  for (const answers of [[2, null], [2, null, null, 1], []]) {
    stored({ ...run(), answers });
    assert.equal(readQuizRun(USER, PACK, NOW), null, JSON.stringify(answers));
  }
});

test("an answer that points at no option is not an answer", () => {
  // `correct` is checked by the coercion; this is the same worry on the number
  // the student chose. Out of range, it renders as nothing — or as `undefined`
  // where the option text goes — and it is compared against `correct` either
  // way, so the results screen scores a question nobody answered.
  for (const answer of [4, 99, -1, 1.5, "2", true, null] as unknown[]) {
    stored({ ...run(), answers: [answer, null, null] });
    const got = readQuizRun(USER, PACK, NOW);
    if (answer === null) assert.deepEqual(got?.answers, [null, null, null], "an unanswered slot");
    else assert.equal(got, null, String(answer));
  }
});

test("the question on screen has to be one of the questions", () => {
  for (const current of [3, 99, -1, 1.5, "1", null, undefined] as unknown[]) {
    stored({ ...run(), current });
    assert.equal(readQuizRun(USER, PACK, NOW), null, String(current));
  }
});

test("a run with no usable timestamp has no age to check", () => {
  // Without this the age test below compares against `undefined` and comes out
  // NaN, and `NaN <= MAX_AGE_MS` is false — so it happens to be rejected today.
  // Caught here instead, because that is an accident of one comparison and the
  // day somebody reads `at` for anything else it stops holding.
  // No `Infinity` here: `JSON.stringify` writes it as `null`, so it would be
  // testing the line above twice. The way one actually arrives is in the junk
  // list below, spelled the way JSON can spell it.
  for (const at of ["1757237400000", null, undefined, {}, [], true] as unknown[]) {
    stored({ ...run(), at });
    assert.equal(readQuizRun(USER, PACK, NOW), null, String(at));
  }
});

test("a stored value that isn't a run is dropped rather than rendered", () => {
  const junk = [
    "",
    "not json at all",
    "null",
    '"a string"',
    "42",
    "[]",
    "{}",
    // Rejected by the bound on `current` rather than by the emptiness check
    // above it — there is no question number that is at once at least zero
    // and below zero. Both stay: the emptiness check is what makes the
    // reason legible, and the day `current` is allowed to be one past the
    // end it is the only one left.
    JSON.stringify({ questions: [], answers: [], current: 0, at: NOW }),
    JSON.stringify({ questions: "three of them", answers: [], current: 0, at: NOW }),
    JSON.stringify({ ...run(), answers: "none" }),
    // JSON has no literal for infinity, which is why it is easy to assume a
    // parsed number is a usable one. It has `1e999`, and that parses to
    // `Infinity`. Caught at the boundary rather than downstream: an infinite
    // `at` is an infinite age too, and falls outside the week on its own — so
    // the finiteness check earns nothing today and everything the day somebody
    // reads `at` for something other than a subtraction.
    `{"questions":${JSON.stringify(QUESTIONS)},"answers":[2,null,null],"current":1,"at":1e999}`,
  ];
  for (const raw of junk) {
    storage.store.set(KEY, raw);
    assert.equal(readQuizRun(USER, PACK, NOW), null, raw.slice(0, 40));
    assert.equal(storage.store.has(KEY), false, `${raw.slice(0, 40)}: and cleared`);
  }
});

test("one student's quiz is not the next student's on the same browser", () => {
  saveQuizRun(USER, PACK, run());
  assert.equal(readQuizRun(OTHER, PACK, NOW), null);
  // And reading as somebody else does not throw away the run that isn't theirs:
  // a shared school computer would otherwise cost the first student their quiz
  // every time the second one opened the pack.
  assert.equal(storage.store.has(KEY), true);
  assert.ok(readQuizRun(USER, PACK, NOW));
});

test("and one pack's quiz is not another pack's", () => {
  saveQuizRun(USER, PACK, run());
  assert.equal(readQuizRun(USER, PACK + 1, NOW), null);
  assert.ok(readQuizRun(USER, PACK, NOW));
});

test("with no account there is nothing to key a run to", () => {
  for (const who of [null, undefined, ""]) {
    saveQuizRun(who, PACK, run());
    assert.equal(readQuizRun(who, PACK, NOW), null);
  }
  assert.equal(storage.store.size, 0);
});

test("with no pack there is nothing to key a run to either", () => {
  // Null for the moment between mount and the route's `id` being read. A save
  // then would write one key for every pack the student opens.
  saveQuizRun(USER, null, run());
  assert.equal(readQuizRun(USER, null, NOW), null);
  clearQuizRun(USER, null);
  assert.equal(storage.store.size, 0);
});

test("an empty quiz is not written down as one", () => {
  saveQuizRun(USER, PACK, run({ questions: [], answers: [] }));
  assert.equal(storage.store.size, 0);
});

test("a run too big for the shared store is not written", () => {
  // The room this is protecting belongs to the lecture autosave: fifty minutes
  // of transcript that cannot be recorded again, against a quiz that can be
  // generated for the price of one request.
  const huge = [{ ...q(0), options: ["A", "B", "C", "x".repeat(100_000)] }];
  saveQuizRun(USER, PACK, run({ questions: huge, answers: [null], current: 0 }));
  assert.equal(storage.store.size, 0);
});

test("only the four fields it names are written down", () => {
  // The caller is a component holding a whole pack. The day somebody hands
  // this the object the request body was built from, the deck goes into the
  // shared store with the quiz — and stays, because nothing reads it back.
  const leaky = { ...run(), flashcards: ["a whole deck"], packTitle: "Biology" };
  saveQuizRun(USER, PACK, leaky);
  assert.deepEqual(Object.keys(JSON.parse(storage.store.get(KEY)!)).sort(), [
    "answers",
    "at",
    "current",
    "questions",
  ]);
});

test("a finished quiz comes back finished", () => {
  // The results screen is the one a student leaves to look something up, and
  // it used to be the one screen a reload could not bring back: the run was
  // removed the moment the score appeared, so what returned was Start — whose
  // only button buys ten different questions.
  const done = run({ answers: [0, 1, 3], current: 2, finished: true });
  saveQuizRun(USER, PACK, done);
  assert.equal(JSON.parse(storage.store.get(KEY)!).finished, true, "written down");
  assert.deepEqual(readQuizRun(USER, PACK, NOW), done);
  assert.equal(readQuizRun(USER, PACK, NOW)?.finished, true);
});

test("a run written before there was such a thing still reads, as unfinished", () => {
  // Every run in every browser today has the four fields and no fifth.
  stored({ questions: QUESTIONS, answers: [2, null, null], current: 1, at: NOW });
  const back = readQuizRun(USER, PACK, NOW);
  assert.deepEqual(back, run());
  assert.equal(back && "finished" in back, false);
});

test("and an unfinished run is still written as the four fields it was", () => {
  saveQuizRun(USER, PACK, run());
  assert.equal("finished" in JSON.parse(storage.store.get(KEY)!), false);
});

test("only `true` finishes a quiz", () => {
  // A results screen over a quiz with questions unanswered marks them wrong.
  // So anything that is not the one value this module writes reads as a quiz
  // still in progress, which costs a press on Next and nothing else.
  for (const finished of [false, "true", 1, null, {}, "yes"]) {
    stored({ questions: QUESTIONS, answers: [0, 1, 3], current: 2, at: NOW, finished });
    const back = readQuizRun(USER, PACK, NOW);
    assert.ok(back, `${JSON.stringify(finished)}: still a run`);
    assert.equal("finished" in back, false, `${JSON.stringify(finished)}: not finished`);
  }
});

test("a finished quiz gets the same week and the same room as any other", () => {
  const done = run({ answers: [0, 1, 3], current: 2, finished: true });
  saveQuizRun(USER, PACK, done);
  assert.ok(readQuizRun(USER, PACK, NOW + MAX_AGE_MS), "on the last day");
  assert.equal(readQuizRun(USER, PACK, NOW + MAX_AGE_MS + 1), null, "a moment past it");
  assert.equal(storage.store.has(KEY), false);

  const huge = [{ ...q(0), options: ["A", "B", "C", "x".repeat(100_000)] }];
  saveQuizRun(USER, PACK, { questions: huge, answers: [0], current: 0, at: NOW, finished: true });
  assert.equal(storage.store.size, 0);
});

test("Retake forgets the run", () => {
  saveQuizRun(USER, PACK, run({ finished: true }));
  clearQuizRun(USER, PACK);
  assert.equal(storage.store.has(KEY), false);
  assert.equal(readQuizRun(USER, PACK, NOW), null);
});

test("a store that refuses to be written to is not an error the student sees", () => {
  storage.fail(/quiz-run/);
  assert.doesNotThrow(() => saveQuizRun(USER, PACK, run()));
  assert.equal(storage.store.size, 0);
});

test("and neither is one that refuses to be read", () => {
  // Private mode in some browsers, and storage disabled by policy in others:
  // the property is there and every call on it throws.
  const dead = {
    getItem: () => {
      throw new DOMException("denied", "SecurityError");
    },
    setItem: () => {
      throw new DOMException("denied", "SecurityError");
    },
    removeItem: () => {
      throw new DOMException("denied", "SecurityError");
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: dead, configurable: true });

  assert.equal(readQuizRun(USER, PACK, NOW), null);
  assert.doesNotThrow(() => saveQuizRun(USER, PACK, run()));
  assert.doesNotThrow(() => clearQuizRun(USER, PACK));
});

const QUIZ_PAGE = readFileSync(
  join(import.meta.dirname, "..", "app/quiz/[id]/page.tsx"),
  "utf8",
);

test("the screen goes through this module rather than spelling a key itself", () => {
  // Two copies of a key is how the scoping in lib/user-scope.ts gets bypassed
  // — the second one is written by hand, without the account in it.
  assert.doesNotMatch(QUIZ_PAGE, /localStorage/);
  assert.match(QUIZ_PAGE, /from "@\/lib\/quiz-run-store"/);
});

test("the moment a run stops being one takes the stored copy with it", () => {
  // Derived rather than named: a run is replaced when the questions are
  // emptied, which is Retake. Leaving the old one behind restores it over the
  // start screen on the next visit. (This used to count `setFinished(true)`
  // too. Finishing no longer ends a run — see the two tests below.)
  const overs = [...QUIZ_PAGE.matchAll(/setQuestions\(\[\]\)/g)];
  assert.ok(overs.length >= 1, "found the moments a run ends");
  let cleared = 0;
  for (const over of overs) {
    const after = QUIZ_PAGE.slice(over.index, over.index + 500);
    assert.match(after, /clearQuizRun\(/, `${over[0]}: and clears the stored run`);
    cleared++;
  }
  // Counted, because the loop above cannot fail over a site it never found.
  assert.equal(cleared, overs.length, "checked every one of them");
});

test("a resumed answer is not given a paid explanation nobody asked for", () => {
  // The answer comes back with the run; the explanation of it does not, because
  // buying one the student didn't ask for is the charge this whole module
  // exists to stop. So the box that holds it has to be able to be absent —
  // without this the student returns to an empty red panel under their answer.
  // Anchored on the panel's own opening div, not on the guard shape alone:
  // that shape now also fits the `sr-only` line naming the right answer, which
  // sits above this in the same live region and has nothing to wait for.
  const box = QUIZ_PAGE.match(/selected !== questions\[current\]\.correct &&[^\n]*\n\s*<div ref=\{explainBox\} className="mb-4 scroll-mb-36 rounded-xl p-4"/);
  assert.ok(box, "found the wrong-answer panel");
  assert.match(box[0], /loadingExplanation \|\| explanation/);
});

test("finishing keeps the run, marked finished, instead of removing it", () => {
  const next = QUIZ_PAGE.match(/function handleNext\(\) \{[\s\S]*?\n  \}\n/);
  assert.ok(next, "found handleNext");
  assert.match(next[0], /setFinished\(true\)/);
  assert.doesNotMatch(next[0], /clearQuizRun\(/, "the results are not thrown away as they appear");

  // And the write that keeps it: the save effect no longer stands down once
  // the quiz is finished, and says so in what it writes.
  const save = QUIZ_PAGE.match(/saveQuizRun\(userId, packId, \{[\s\S]*?\}\);/);
  assert.ok(save, "found the save");
  assert.match(save[0], /finished \? \{ finished: true/);
  const effect = QUIZ_PAGE.slice(QUIZ_PAGE.lastIndexOf("useEffect(", save.index), save.index);
  assert.doesNotMatch(effect, /if \(finished/, "nothing skips the save at the end");

  // Exactly one thing removes it.
  assert.equal([...QUIZ_PAGE.matchAll(/clearQuizRun\(/g)].length, 1);
});

test("a finished run is restored as its results, and buys nothing on the way", () => {
  const load = QUIZ_PAGE.match(/const resumed = [^\n]*readQuizRun\([\s\S]*?\n      \}\n/);
  assert.ok(load, "found the restore");
  assert.match(load[0], /if \(resumed\.finished\) setFinished\(true\)/);
  // The study day went in with the answers, the streak belongs to the visit
  // that earned it, and an explanation is a metered call.
  assert.doesNotMatch(load[0], /showStreak|study_sessions|logStudy|fetchExplanation|quiz-explain/);
});
