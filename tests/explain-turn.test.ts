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
import { beginExplain, endExplain, explainTurns, replyApplies } from "../lib/explain-turn";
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
  assert.match(body, /await readApi<[^\n]*\n\s*if \(!replyApplies\(turns, turn\)\) return;\s*setExplanation\(/);
  // The failure line and the end of the loading line are each behind it too.
  assert.match(body, /catch \(err\) \{\s*if \(replyApplies\(turns, turn\)\) setExplanation\(/);
  assert.match(body, /finally \{\s*if \(replyApplies\(turns, turn\)\) setLoadingExplanation\(false\);\s*\}/);
  // No write to the panel's state in a reply that is not behind the rule.
  const afterAwait = body.slice(body.indexOf("await readApi"));
  const writes = afterAwait.match(/set(Explanation|ExplanationTruncated|LoadingExplanation)\(/g) ?? [];
  assert.equal(writes.length, 4, "a write was added to the reply; put it behind replyApplies and count it here");

  assert.match(PAGE, /function leaveQuestion\(\) \{\s*endExplain\(explaining\.current\);\s*setExplanation\(null\);\s*setExplanationTruncated\(false\);\s*setLoadingExplanation\(false\);\s*\}/);
  assert.match(PAGE, /function handleNext\(\) \{\s*setAnsweredHere\(false\);\s*leaveQuestion\(\);/);
});

test("the request is still the one leaving the page stops, and nothing else stops it", () => {
  const body = PAGE.slice(PAGE.indexOf("async function explain("), PAGE.indexOf("function leaveQuestion()"));
  assert.match(body, /fetchWithDeadline\("\/api\/quiz-explain", \{\s*method: "POST",\s*signal: leaveSignal\(\),/);
  assert.doesNotMatch(body, /AbortController|\.abort\(/, "moving on now cancels a call the route meters; that is a billing change");
});
