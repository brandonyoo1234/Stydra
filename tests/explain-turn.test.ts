/**
 * Next is pressable while the explanation loads, and a late reply stays off
 * the question it was not written for.
 *
 * A wrong answer on the quiz asks a second, slow call why. Next was disabled
 * for as long as that call took. It is not any more, which is only safe
 * because of the rule in lib/explain-turn.ts: a student who presses Next at
 * one second and misses the next question has two requests out, and the older
 * reply must not paint under the newer question, must not switch off the newer
 * question's loading line, and must not write behind the results screen.
 *
 * The rule is run here; the page's use of it is pinned from its source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { beginExplain, endExplain, explainSignal, explainTurns, replyApplies } from "../lib/explain-turn";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

test("a reply for the question on screen is accepted", () => {
  const turns = explainTurns();
  const turn = beginExplain(turns, 0);
  assert.notEqual(turn, null);
  assert.equal(replyApplies(turns, turn!), true);
});

test("a reply for an earlier question is refused once the student has moved on", () => {
  const turns = explainTurns();
  const first = beginExplain(turns, 0)!;
  endExplain(turns); // Next, at one second
  assert.equal(replyApplies(turns, first), false, "question 1's reply would land on a bare question 2");

  const second = beginExplain(turns, 1)!; // question 2, missed as well
  assert.equal(replyApplies(turns, first), false, "question 1's reply would paint under question 2 and end its loading line");
  assert.equal(replyApplies(turns, second), true, "question 2's own reply was refused");
});

test("a reply that lands after the last question is refused on the results screen", () => {
  const turns = explainTurns();
  const last = beginExplain(turns, 9)!;
  endExplain(turns); // See results
  assert.equal(replyApplies(turns, last), false);
});

test("the same question is not explained twice, and an id is never handed out twice", () => {
  const turns = explainTurns();
  const seen = new Set<number>();
  for (let q = 0; q < 25; q++) {
    const turn = beginExplain(turns, q)!;
    assert.equal(beginExplain(turns, q), null, "a second tap in the same frame bought a second explanation");
    assert.equal(replyApplies(turns, turn), true, "the refused second tap closed the first one's turn");
    assert.equal(seen.has(turn), false, `id ${turn} was reused`);
    seen.add(turn);
    endExplain(turns);
    for (const old of seen) assert.equal(replyApplies(turns, old), false);
  }
});

test("a retaken quiz's first question is not answered by the old quiz's reply to its first question", () => {
  const turns = explainTurns();
  const old = beginExplain(turns, 0)!;
  endExplain(turns);
  const again = beginExplain(turns, 0)!;
  assert.notEqual(again, old);
  assert.equal(replyApplies(turns, old), false);
  assert.equal(replyApplies(turns, again), true);
});

const PAGE = withoutComments(src("app/quiz/[id]/page.tsx"));

test("Next carries no disabled, so it can be pressed while the explanation loads", () => {
  const at = PAGE.indexOf("<button ref={nextRef}");
  assert.ok(at >= 0, "the Next button moved");
  const tagSrc = PAGE.slice(at, PAGE.indexOf(">", at) + 1);
  assert.match(tagSrc, /onClick=\{handleNext\}/);
  assert.doesNotMatch(tagSrc, /disabled/, "Next is switched off again");
  assert.doesNotMatch(PAGE, /disabled=\{loadingExplanation\}/);
  // And focus is sent to it at the press, not when the reply arrives.
  assert.doesNotMatch(PAGE.slice(PAGE.indexOf("useFocusRescue<HTMLButtonElement>("), PAGE.indexOf("useFocusRescue<HTMLButtonElement>(") + 200).split("\n")[0], /loadingExplanation/);
});

test("the page asks the rule before every write a reply makes, and ends the turn when the question leaves", () => {
  const open = PAGE.indexOf("async function explain(");
  assert.ok(open >= 0, "explain() is gone");
  const body = PAGE.slice(open, PAGE.indexOf("function leaveQuestion()"));
  assert.match(body, /const turn = beginExplain\(turns, turnOf\);\s*if \(turn === null\) return;/);
  // The success path stops before its writes.
  assert.match(body, /await readApi<[^\n]*\n\s*if \(!replyApplies\(turns, turn\)\) return;\s*const reason = /);
  // The failure line and the end of the loading line are each behind it too.
  // A failure is written by `failed`, into its own state and never into the
  // reason's (tests/quiz-explain-panel.test.ts).
  assert.match(body, /catch \(err\) \{\s*if \(replyApplies\(turns, turn\)\) failed\(/);
  assert.match(body, /finally \{\s*if \(replyApplies\(turns, turn\)\) setLoadingExplanation\(false\);\s*\}/);
  // No write to the panel's state in a reply that is not behind the rule: the
  // reason, its "stops early" note and the end of the loading line, and the
  // two ways it can fail.
  const afterAwait = body.slice(body.indexOf("await readApi"));
  const writes = afterAwait.match(/set(Explanation|ExplainError|ExplanationTruncated|LoadingExplanation)\(/g) ?? [];
  assert.equal(writes.length, 3, "a write was added to the reply; put it behind replyApplies and count it here");
  assert.equal((afterAwait.match(/\bfailed\(/g) ?? []).length, 2, "a third way to fail; put it behind replyApplies and count it here");

  assert.match(PAGE, /function leaveQuestion\(\) \{\s*endExplain\(explaining\.current\);\s*failedTurn\.current = null;\s*setExplanation\(null\);\s*setExplainError\(null\);\s*setExplanationTruncated\(false\);\s*setLoadingExplanation\(false\);\s*\}/);
  // Behind the press rule and nothing else (tests/next-press.test.ts).
  assert.match(PAGE, /function handleNext\(\) \{\s*if \(!nextPressTaken\([^\n]*\) return;\s*nextShownAt\.current = null;\s*setAnsweredHere\(false\);\s*leaveQuestion\(\);/);
});

// ── Hanging up ─────────────────────────────────────────────────────────────
//
// Ten wrong answers pressed through in ten seconds were ten model calls running
// to their end for replies the rule above refuses. Ending a turn now cancels
// its request; the route voids or refunds a call whose caller has gone.

test("ending a turn hangs up on its request, and not before", () => {
  const turns = explainTurns();
  const turn = beginExplain(turns, 0)!;
  const signal = explainSignal(turns, turn);
  assert.equal(signal.aborted, false, "the request for the question on screen was cancelled as it was sent");
  let heard = 0;
  signal.addEventListener("abort", () => {
    heard += 1;
    // What the page's catch asks when the cancel throws inside it.
    assert.equal(replyApplies(turns, turn), false, "the hang-up fired with its turn still open, so it would paint a failure line");
  });
  endExplain(turns); // Next
  assert.equal(signal.aborted, true, "Next left the explanation request running");
  assert.equal(heard, 1);
});

test("a hang-up reaches only its own question's request", () => {
  const turns = explainTurns();
  const first = beginExplain(turns, 0)!;
  const firstSignal = explainSignal(turns, first);
  endExplain(turns);
  const second = beginExplain(turns, 1)!;
  const secondSignal = explainSignal(turns, second);
  assert.equal(firstSignal.aborted, true);
  assert.equal(secondSignal.aborted, false, "opening question 2's turn inherited question 1's hang-up");
  assert.notEqual(firstSignal, secondSignal);
  assert.equal(replyApplies(turns, second), true);

  // The refused same-frame second tap must leave the open request alone.
  assert.equal(beginExplain(turns, 1), null);
  assert.equal(secondSignal.aborted, false, "a refused second tap cancelled the first one's request");

  // And the last question's request is still out until something ends it.
  endExplain(turns);
  assert.equal(secondSignal.aborted, true);
  // Ending with nothing open is Retake on the results screen: nothing to do.
  assert.doesNotThrow(() => endExplain(turns));
});

test("a turn replaced without being ended is hung up on too, and its reply never applies", () => {
  const turns = explainTurns();
  const old = beginExplain(turns, 3)!;
  const oldSignal = explainSignal(turns, old);
  const next = beginExplain(turns, 4)!;
  assert.equal(oldSignal.aborted, true);
  assert.equal(replyApplies(turns, old), false);
  assert.equal(explainSignal(turns, next).aborted, false);
});

test("a request built for a turn that has already ended is never sent", () => {
  const turns = explainTurns();
  const turn = beginExplain(turns, 0)!;
  endExplain(turns);
  assert.equal(explainSignal(turns, turn).aborted, true);
  const later = beginExplain(turns, 1)!;
  assert.equal(explainSignal(turns, turn).aborted, true, "a stale id was handed the open turn's signal");
  assert.equal(explainSignal(turns, later).aborted, false, "asking for a stale turn's signal cancelled the open one");
});

test("leaving the page still stops the request, forwarded by hand", () => {
  const turns = explainTurns();
  const leave = new AbortController();
  const turn = beginExplain(turns, 0)!;
  const signal = explainSignal(turns, turn, leave.signal);
  assert.equal(signal.aborted, false);
  leave.abort(); // unmount
  assert.equal(signal.aborted, true, "a navigation away no longer stops the explanation");

  // A screen already gone hands out a fired signal (lib/leave-signal.ts).
  endExplain(turns);
  const after = beginExplain(turns, 1)!;
  assert.equal(explainSignal(turns, after, leave.signal).aborted, true);

  assert.doesNotMatch(withoutComments(src("lib/explain-turn.ts")), /AbortSignal\.any/, "Safari before 17.4 throws on this for every wrong answer");
});

test("the explanation is sent with its turn's signal, which carries the page's", () => {
  const body = PAGE.slice(PAGE.indexOf("async function explain("), PAGE.indexOf("function leaveQuestion()"));
  assert.match(body, /if \(turn === null\) return;\s*const signal = explainSignal\(turns, turn, leaveSignal\(\)\);/);
  assert.match(body, /fetchWithDeadline\("\/api\/quiz-explain", \{\s*method: "POST",\s*signal,/);
  assert.equal((body.match(/\bsignal\b/g) ?? []).length, 2, "a second signal in explain(); the request must carry the turn's");
  assert.doesNotMatch(body, /\.abort\(/, "the page cancels by ending the turn, so the reply is refused before the cancel throws");
});
