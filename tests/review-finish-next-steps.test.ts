/**
 * The daily review's finish offers more than the door.
 *
 * A student who had just rated fourteen cards, five of them Forgot, with an
 * exam nine days off, reached "Daily review complete" and one button: "Back
 * to dashboard". The caught-up screen of the same route already offered a
 * quiz and the weak spots; the finish, the moment with more will behind it,
 * offered neither.
 *
 * Three things are held here. Which pack the quiz is on and whether a card
 * was left on Forgot are pure (lib/review-next-steps.ts) and are run. That a
 * next step waits for the ratings in flight and then opens its own address,
 * not the dashboard's, is run through `holdExit` with a location that only
 * records. The screens are read, as every screen in this suite is.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { exitTo, leftOnForgot, quizPackFor } from "../lib/review-next-steps";
import { START, flipCard, rateCard, type SessionState } from "../lib/review-session";
import { holdExit, type ExitClick } from "../lib/pending-saves";
import type { Ease } from "../lib/spaced-repetition";
import { blockEnd, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const CODE = withoutComments(src("components/ReviewSession.tsx"));
const REVIEW = withoutComments(src("app/review/page.tsx"));
const WEAK = withoutComments(src("app/weak-spots/page.tsx"));

const TODAY = "2026-10-12";
const dealt = (...packIds: number[]) => packIds.map((packId) => ({ packId }));

// ── which pack the quiz is on ─────────────────────────────────────────

test("the quiz is on the pack with an exam ahead, over a pack with more cards", () => {
  const cards = dealt(1, 1, 1, 1, 1, 2);
  assert.equal(quizPackFor(cards, new Map([[2, "2026-10-21"]]), TODAY), 2);
});

test("the nearest exam wins between two packs that both have one", () => {
  const cards = dealt(1, 1, 1, 2, 3);
  const exams = new Map([[1, "2026-11-30"], [2, "2026-10-20"], [3, "2026-10-14"]]);
  assert.equal(quizPackFor(cards, exams, TODAY), 3);
  // Today's exam is still ahead.
  assert.equal(quizPackFor(cards, new Map([[1, "2026-10-13"], [2, TODAY]]), TODAY), 2);
});

test("an exam that is over decides nothing", () => {
  const cards = dealt(1, 1, 1, 2);
  assert.equal(quizPackFor(cards, new Map([[2, "2026-10-11"]]), TODAY), 1);
  // And a past one does not beat one still to come.
  assert.equal(quizPackFor(cards, new Map([[1, "2026-10-01"], [2, "2026-12-01"]]), TODAY), 2);
});

test("with no exam, the pack most of the session came from", () => {
  assert.equal(quizPackFor(dealt(1, 2, 2, 3, 2, 1), new Map(), TODAY), 2);
  assert.equal(quizPackFor(dealt(1, 2, 2, 3, 2, 1), undefined, TODAY), 2);
  // An exam on a pack that was not dealt is not this session's.
  assert.equal(quizPackFor(dealt(1, 2, 2), new Map([[9, "2026-10-20"]]), TODAY), 2);
});

test("a tie goes to the pack dealt first, and two packs with one exam day to the larger", () => {
  assert.equal(quizPackFor(dealt(5, 4, 4, 5), new Map(), TODAY), 5);
  const sameDay = new Map([[4, "2026-10-20"], [5, "2026-10-20"]]);
  assert.equal(quizPackFor(dealt(5, 4, 4), sameDay, TODAY), 4);
});

test("a session with no cards has no pack to quiz on", () => {
  assert.equal(quizPackFor([], new Map([[1, "2026-10-20"]]), TODAY), null);
  assert.equal(quizPackFor([], undefined, TODAY), null);
});

// ── whether a card was left on Forgot ─────────────────────────────────

/**
 * A whole session through the reducer, with `rescued` gathered by the rule
 * the component's `rate` uses: a second look answered with anything but Forgot.
 */
function run(first: Ease[], second: Ease[]): { session: SessionState; rescued: number[] } {
  let s = START;
  const rescued: number[] = [];
  const presses = [...first, ...second];
  for (const ease of presses) {
    if (s.finished) break;
    const lap = s.lap;
    const at = s.current;
    const next = rateCard(flipCard(s), ease, first.length);
    assert.ok(next, "a turned card takes a rating");
    if (lap && ease !== "hard") rescued.push(at);
    s = next;
  }
  assert.ok(s.finished, "the session ran to its end");
  return { session: s, rescued };
}

test("a card left on Forgot at its second look is a weak spot", () => {
  const { session, rescued } = run(["hard", "easy", "hard", "medium"], ["medium", "hard"]);
  assert.deepEqual(session.again, [0, 2]);
  assert.deepEqual(rescued, [0]);
  assert.equal(leftOnForgot(session.again, rescued), true);
});

test("every Forgot rescued on its second look leaves none", () => {
  const { session, rescued } = run(["hard", "easy", "hard", "medium"], ["medium", "easy"]);
  assert.deepEqual(rescued, [0, 2]);
  assert.equal(leftOnForgot(session.again, rescued), false);
});

test("a session with no Forgot leaves none", () => {
  const { session, rescued } = run(["easy", "medium", "easy"], []);
  assert.deepEqual(session.again, []);
  assert.equal(leftOnForgot(session.again, rescued), false);
});

test("a Forgot whose second look never came still counts", () => {
  assert.equal(leftOnForgot([3], []), true);
  assert.equal(leftOnForgot([3, 5], [5]), true);
});

// ── a next step leaves for its own address ────────────────────────────

const click = (over: Partial<ExitClick> = {}): ExitClick & { stopped: number } => {
  const c = {
    defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false,
    stopped: 0,
    preventDefault() { c.stopped++; c.defaultPrevented = true; },
    ...over,
  };
  return c;
};
const recorder = () => {
  const went: string[] = [];
  return { went, assign: (url: string) => { went.push(`assign ${url}`); }, replace: (url: string) => { went.push(`replace ${url}`); } };
};

test("with a rating in flight, Take a quiz waits and then opens the quiz, not the dashboard", async () => {
  let land!: () => void;
  const save = new Promise<void>((r) => { land = r; });
  const loc = recorder();
  const c = click();
  const exit = holdExit(c, new Set([save]), { leaving: false, go: exitTo("/quiz/4240", "assign", loc), capMs: 2000 });
  assert.equal(exit, "waiting");
  assert.equal(c.stopped, 1, "the link was not followed under the write");
  assert.deepEqual(loc.went, [], "nowhere yet: the rating has not landed");
  land();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(loc.went, ["assign /quiz/4240"]);
});

test("off the Back guard a next step takes the guard's place in history", () => {
  const loc = recorder();
  exitTo("/weak-spots", "replace", loc)();
  assert.deepEqual(loc.went, ["replace /weak-spots"]);
});

test("the screen's next steps leave through the link's own address", () => {
  const at = CODE.indexOf("const onward = useCallback(");
  assert.ok(at >= 0, "the review has no handler for a next step");
  const body = CODE.slice(at, CODE.indexOf("[leaving, flushOutbox]", at));
  assert.match(body, /const href = e\.currentTarget\.getAttribute\("href"\);/);
  assert.match(body, /const by = leaveBy\(window\.history\.state\);/);
  assert.match(body, /trackSave\(saves\.current, flushOutbox\(\)\);/);
  assert.match(body, /const go = exitTo\(href, by, window\.location\);\s*const exit = holdExit\(e, saves\.current, \{ leaving, go \}\);\s*if \(exit === "waiting"\) setLeaving\(true\);/);
  assert.doesNotMatch(body, /\/dashboard/, "a next step that ends its wait in the dashboard");
});

// ── the finish, read ──────────────────────────────────────────────────

function completion(): string {
  const at = CODE.indexOf("if (finished) {");
  assert.ok(at >= 0, "the review no longer has a completion branch");
  const open = CODE.indexOf("{", at);
  return CODE.slice(open, blockEnd(CODE, open));
}

/** The opening `<a>` whose href starts at `needle`, and what guards it. */
function link(needle: string): { tag: string; guard: string; key: string } {
  const body = completion();
  const at = body.indexOf(needle);
  assert.ok(at >= 0, `the finish has no link to ${needle}`);
  const start = body.lastIndexOf("<a", at);
  const opening = tag(body, start);
  const guard = body.slice(body.lastIndexOf("{", start), start);
  const key = body.slice(start + opening.length, body.indexOf("</a>", start));
  return { tag: opening, guard, key };
}

test("the finish links to the quiz for the session's pack and waits for the ratings", () => {
  const quiz = link("href={`/quiz/${quizPack}`}");
  assert.match(quiz.guard, /^\{quizPack !== null && \(\s*$/);
  assert.match(quiz.tag, /onClick=\{onward\}/);
  assert.match(quiz.tag, /btn-ghost/);
  assert.match(quiz.tag, /min-h-11/);
  assert.match(quiz.key, /^\s*\{t\("review\.emptyQuiz"\)\}\s*$/);
});

test("the finish links to the weak spots only when a card was left on Forgot", () => {
  const weak = link('href="/weak-spots"');
  assert.match(weak.guard, /^\{weakSpots && \(\s*$/);
  assert.match(weak.tag, /onClick=\{onward\}/);
  assert.match(weak.tag, /btn-ghost/);
  assert.match(weak.tag, /min-h-11/);
  assert.match(weak.key, /^\s*\{t\("review\.emptyWeakSpots"\)\}\s*$/);
});

test("both are decided by the page's prop, the session's own end and the two rules", () => {
  assert.match(CODE, /const stepsOffered = nextSteps && ended;/);
  assert.match(CODE, /const quizPack = stepsOffered \? quizPackFor\(cards, examDates, localDateKey\(\)\) : null;/);
  assert.match(CODE, /const weakSpots = stepsOffered && leftOnForgot\(session\.again, rescued\);/);
  // Off unless a page asks.
  assert.match(CODE, /nextSteps = false,/);
});

test("a second look answered with anything but Forgot is what rescues a card", () => {
  assert.match(
    CODE,
    /if \(secondLook && ease !== "hard"\) setRescued\(\(seen\) => \[\.\.\.seen, current\]\);\s*if \(secondLook\) return;/,
  );
});

test("Back to dashboard keeps its glow, its text and the last place", () => {
  const body = completion();
  const at = body.indexOf('href="/dashboard"');
  assert.ok(at >= 0);
  const start = body.lastIndexOf("<a", at);
  const opening = tag(body, start);
  assert.match(opening, /onClick=\{leave\}/);
  assert.match(opening, /btn-glow/);
  assert.match(body.slice(start, body.indexOf("</a>", start)), /\{t\("review\.backToDashboardArrow"\)\}/);
  assert.ok(body.indexOf("/quiz/") < at && body.indexOf('href="/weak-spots"') < at, "the way out is no longer last");
  // One row that wraps on a narrow phone, holding all three.
  const row = body.lastIndexOf("<div", body.indexOf("/quiz/"));
  const rowTag = tag(body, row);
  assert.match(rowTag, /flex flex-wrap/);
  assert.match(rowTag, /justify-center/);
  assert.ok(body.indexOf("</div>", at) > at);
});

test("the daily review asks for the next steps and the weak-spots session does not", () => {
  const at = REVIEW.indexOf("<ReviewSession");
  assert.ok(at >= 0);
  assert.match(tag(REVIEW, at), /\n\s*nextSteps\n/);
  const weakAt = WEAK.indexOf("<ReviewSession");
  assert.ok(weakAt >= 0);
  assert.doesNotMatch(tag(WEAK, weakAt), /nextSteps/);
  assert.doesNotMatch(WEAK, /nextSteps/);
});
