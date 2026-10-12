/**
 * A quiz that arrives after the student stepped away, and a plan that is read
 * after the screen stopped waiting for it.
 *
 * Starting a quiz takes ten to twenty-five seconds. The start request was cut
 * off the moment the student tapped anywhere else in the app, with the route
 * usually past the point where the attempt is counted, so the questions were
 * thrown away and the quiz page said Start quiz again. And a free account
 * whose plan took longer than three seconds to read was shown the month limit
 * with no link to the plans, and never got one.
 *
 * The rules are in lib/quiz-late-arrival.ts; the page is pinned by its source,
 * with its comments removed so a sentence about a call is never read as one.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keepLateQuiz, lateQuizRun, planInTime, type RunStore, type StartPress } from "../lib/quiz-late-arrival";
import { readQuizRun, saveQuizRun, type StoredQuiz } from "../lib/quiz-run-store";
import type { QuizQuestion } from "../lib/quiz-shape";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const PAGE = withoutComments(readFileSync(join(ROOT, "app/quiz/[id]/page.tsx"), "utf8"));

const USER = "3f2a1c94-77b1-4e0a-9d3c-2b8e1f6a4d05";
const OTHER = "c8e5d0b2-19af-4c76-8a11-5d3e7b0f9c62";
const PACK = 4240;
/** Fixed rather than `Date.now()`: the press, and the answer twenty seconds after it. */
const PRESSED = Date.UTC(2026, 9, 12, 9, 30);
const LANDED = PRESSED + 20_000;
const ASKED: StartPress = { userId: USER, packId: PACK, at: PRESSED };

const QUESTIONS: QuizQuestion[] = [
  { question: "What does glycolysis net?", options: ["1 ATP", "2 ATP", "3 ATP", "4 ATP"], correct: 1 },
  { question: "Where does it happen?", options: ["Cytosol", "Matrix", "Nucleus", "Golgi"], correct: 0 },
  { question: "What is spent first?", options: ["NADH", "ATP", "Pyruvate", "Oxygen"], correct: 1 },
];
const OTHERS: QuizQuestion[] = [
  { question: "What carries electrons?", options: ["NADH", "ATP", "Water", "Glucose"], correct: 0 },
];

/** Node has no Web Storage. */
function installStorage(): Map<string, string> {
  const store = new Map<string, string>();
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return store;
}

let storage = installStorage();
beforeEach(() => {
  storage = installStorage();
});

/** A store that only remembers what it was asked. */
function recorder(stored: Pick<StoredQuiz, "at"> | null = null) {
  const saves: { userId: string | null; packId: number | null; run: StoredQuiz }[] = [];
  const reads: { userId: string | null; packId: number | null }[] = [];
  const store: RunStore = {
    read: (userId, packId) => {
      reads.push({ userId, packId });
      return stored;
    },
    save: (userId, packId, run) => void saves.push({ userId, packId, run }),
  };
  return { store, saves, reads };
}

/** The body of a function declared in the page, from its head to the closing brace at its own indent. */
function body(head: string): string {
  const from = PAGE.indexOf(head);
  assert.ok(from > 0, `${head} is not in the quiz page`);
  const indent = /^ */.exec(PAGE.slice(PAGE.lastIndexOf("\n", from) + 1))![0];
  const end = PAGE.indexOf(`\n${indent}}\n`, from);
  assert.ok(end > from, `${head} has no end`);
  return PAGE.slice(from, end);
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

// ── the quiz that lands with nobody there ────────────────────────────────────

test("a quiz that lands after the screen has gone is a run not yet begun", () => {
  assert.deepEqual(lateQuizRun(ASKED, false, QUESTIONS, null, LANDED), {
    questions: QUESTIONS,
    answers: [null, null, null],
    current: 0,
    at: LANDED,
  });
});

test("nothing is written while the screen is up: it holds the quiz and saves it itself", () => {
  assert.equal(lateQuizRun(ASKED, true, QUESTIONS, null, LANDED), null);
  const { store, saves, reads } = recorder();
  assert.equal(keepLateQuiz(ASKED, true, QUESTIONS, LANDED, store), false);
  assert.deepEqual(saves, []);
  assert.deepEqual(reads, [], "the store was read, and reading it sweeps");
});

test("nothing is written for a reply that carried no questions", () => {
  for (const none of [undefined, null, [] as QuizQuestion[], "ten questions" as never, {} as never]) {
    assert.equal(lateQuizRun(ASKED, false, none, null, LANDED), null, JSON.stringify(none));
    const { store, saves } = recorder();
    assert.equal(keepLateQuiz(ASKED, false, none, LANDED, store), false);
    assert.deepEqual(saves, []);
  }
});

test("nothing is written without an account or a pack to file it under", () => {
  assert.equal(lateQuizRun({ ...ASKED, userId: null }, false, QUESTIONS, null, LANDED), null);
  assert.equal(lateQuizRun({ ...ASKED, userId: "" }, false, QUESTIONS, null, LANDED), null);
  assert.equal(lateQuizRun({ ...ASKED, packId: null }, false, QUESTIONS, null, LANDED), null);
});

test("it is filed under the account and the pack of the press, and no other", () => {
  const { store, saves, reads } = recorder();
  assert.equal(keepLateQuiz(ASKED, false, QUESTIONS, LANDED, store), true);
  assert.deepEqual(reads, [{ userId: USER, packId: PACK }]);
  assert.equal(saves.length, 1);
  assert.equal(saves[0].userId, USER);
  assert.equal(saves[0].packId, PACK);
  assert.deepEqual(saves[0].run.questions, QUESTIONS);
});

test("in the real store the next visit finds it, and another account or pack does not", () => {
  assert.equal(keepLateQuiz(ASKED, false, QUESTIONS, LANDED), true);
  assert.equal(storage.size, 1);
  const run = readQuizRun(USER, PACK, LANDED + 60_000);
  assert.ok(run, "the run is not there to resume");
  assert.deepEqual(run.questions, QUESTIONS);
  assert.deepEqual(run.answers, [null, null, null]);
  assert.equal(run.current, 0);
  assert.equal(run.at, LANDED);
  assert.equal(run.finished, undefined);
  assert.equal(readQuizRun(OTHER, PACK, LANDED + 60_000), null);
  assert.equal(readQuizRun(USER, PACK + 1, LANDED + 60_000), null);
});

test("a failed reply leaves the real store as it was", () => {
  assert.equal(keepLateQuiz(ASKED, false, undefined, LANDED), false);
  assert.equal(keepLateQuiz(ASKED, true, QUESTIONS, LANDED), false);
  assert.equal(keepLateQuiz({ ...ASKED, userId: null }, false, QUESTIONS, LANDED), false);
  assert.equal(storage.size, 0);
});

test("a run begun since the press is not replaced by questions the student never saw", () => {
  // They came back, asked again, and have answered a question of that one.
  const theirs: StoredQuiz = { questions: OTHERS, answers: [0], current: 0, at: PRESSED + 15_000 };
  saveQuizRun(USER, PACK, theirs);
  assert.equal(keepLateQuiz(ASKED, false, QUESTIONS, LANDED), false);
  assert.deepEqual(readQuizRun(USER, PACK, LANDED)?.questions, OTHERS);
  assert.deepEqual(readQuizRun(USER, PACK, LANDED)?.answers, [0]);
  assert.equal(lateQuizRun(ASKED, false, QUESTIONS, { at: PRESSED + 1 }, LANDED), null);
});

test("a run from before the press is the one this quiz was asked to replace", () => {
  saveQuizRun(USER, PACK, { questions: OTHERS, answers: [0], current: 0, at: PRESSED - 60_000, finished: true });
  assert.equal(keepLateQuiz(ASKED, false, QUESTIONS, LANDED), true);
  const run = readQuizRun(USER, PACK, LANDED);
  assert.deepEqual(run?.questions, QUESTIONS);
  assert.equal(run?.finished, undefined);
  assert.ok(lateQuizRun(ASKED, false, QUESTIONS, { at: PRESSED }, LANDED));
});

// ── the page ─────────────────────────────────────────────────────────────────

test("the start request is no longer cut off when the screen goes", () => {
  const start = body("async function runStartQuiz(");
  const from = start.indexOf('fetchWithDeadline("/api/quiz"');
  assert.ok(from > 0, "the start no longer asks /api/quiz");
  const call = start.slice(from, start.indexOf("const r = await readApi", from));
  assert.doesNotMatch(call, /\bsignal\b/, "the start request carries a signal again");
  assert.match(call, /ms: AI_REQUEST_DEADLINE_MS/, "nothing ends a start that never answers");
  // The two requests that are only for the screen still stop with it.
  assert.equal(PAGE.split("signal: leaveSignal()").length - 1, 1);
  assert.match(PAGE, /const signal = explainSignal\(turns, turn, leaveSignal\(\)\);/);
});

test("the press is taken down before anything is awaited", () => {
  const start = body("async function runStartQuiz(");
  const asked = start.indexOf("const asked: StartPress = { userId, packId, at: Date.now() };");
  assert.ok(asked > 0, "the account and pack are not captured at the press");
  assert.ok(asked < start.indexOf("await "), "captured after the first await, when either may have changed");
});

test("an answer to a screen that has gone is kept if it is a quiz, and sets no state", () => {
  const start = body("async function runStartQuiz(");
  const gone = /if \(!mounted\.current\) \{\s*if \(r\.ok\) keepLateQuiz\(asked, mounted\.current, r\.data\.questions\);\s*return;\s*\}/.exec(start);
  assert.ok(gone, "nothing is done with an answer nobody is there for");
  assert.ok(gone.index > start.indexOf("const r = await readApi"));
  // Every state this function sets after the reply comes after that return, or
  // is behind the same question.
  const after = start.slice(start.indexOf("const r = await readApi"));
  const first = /\bset[A-Z]\w*\(/.exec(after);
  assert.ok(first && first.index > after.indexOf(gone[0]), `${first?.[0]} runs before the screen is asked for`);
  assert.match(start, /catch \(err\) \{\s*if \(mounted\.current\) setGenError\(/);
  assert.match(start, /finally \{\s*if \(mounted\.current\) setGenerating\(false\);\s*\}/);
  // The page does not write the late run itself: one rule, in one place.
  assert.equal(PAGE.split("saveQuizRun(").length - 1, 1, "a second writer of the run");
  assert.equal(PAGE.split("keepLateQuiz(").length - 1, 1);
});

test("the screen says when it is up and when it has gone", () => {
  assert.match(
    PAGE,
    /const mounted = useRef\(true\);\s*useEffect\(\(\) => \{\s*mounted\.current = true;\s*return \(\) => \{ mounted\.current = false; \};\s*\}, \[\]\);/,
  );
});

// ── the plan that is read late ───────────────────────────────────────────────

test("a plan read in time is the answer, and is not said a second time", async () => {
  const late: string[] = [];
  assert.equal(await planInTime(Promise.resolve("free"), 50, (p) => late.push(p)), "free");
  await tick(80);
  assert.deepEqual(late, []);
});

test("a plan read after the wait is over is handed on when it lands", async () => {
  const late: string[] = [];
  const read = new Promise<string | null>((resolve) => setTimeout(() => resolve("free"), 60));
  assert.equal(await planInTime(read, 10, (p) => late.push(p)), null, "the alert waited for the slow read");
  assert.deepEqual(late, [], "said before it was known");
  await tick(90);
  assert.deepEqual(late, ["free"]);
});

test("a late read that failed says nothing, so nobody is taken for free", async () => {
  const late: string[] = [];
  const empty = new Promise<string | null>((resolve) => setTimeout(() => resolve(null), 30));
  const broken = new Promise<string | null>((_, reject) => setTimeout(() => reject(new Error("offline")), 30));
  assert.equal(await planInTime(empty, 5, (p) => late.push(p)), null);
  assert.equal(await planInTime(broken, 5, (p) => late.push(p)), null);
  await tick(60);
  assert.deepEqual(late, []);
  // And one that fails in time is null, not a rejection the start has to catch.
  const said: string[] = [];
  assert.equal(await planInTime(Promise.reject<string | null>(new Error("offline")), 50, (p) => said.push(p)), null);
  assert.equal(said.length, 0);
});

test("the late plan is set on the page, only while the refusal it was read for is on screen", () => {
  const plan = body("function planFor(");
  assert.match(
    plan,
    /return planInTime\(readPlan\(supabase, uid\), PLAN_READ_MS, \(late\) => \{\s*if \(mounted\.current && startTurn\.current === turn\) setPlan\(late\);\s*\}\);/,
  );
  assert.ok(plan.indexOf("const turn = startTurn.current;") > 0);
  assert.ok(plan.indexOf("const turn = startTurn.current;") < plan.indexOf("planInTime("), "the turn is read when the plan lands, not when it was asked");
  // A new start, and going back to the kept results, each end the turn.
  const start = body("async function runStartQuiz(");
  assert.ok(start.indexOf("startTurn.current += 1;") > 0);
  assert.ok(start.indexOf("startTurn.current += 1;") < start.indexOf("await "));
  assert.ok(body("function backToResults()").includes("startTurn.current += 1;"));
  assert.match(PAGE, /const PLAN_READ_MS = 3000;/);
});
