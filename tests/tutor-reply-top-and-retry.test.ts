/**
 * Two rules for the tutor's transcript, in the sidebar and in the phone sheet.
 *
 * A long answer opens at its first line. /api/chat is not streamed, so the
 * whole reply arrives at once; following the end of the transcript put a
 * thirty-paragraph answer on screen at paragraph 24 (390x844), with its top
 * 1,297 px above the log.
 *
 * A failed turn can be sent again. The question is cleared from the box before
 * the request goes out, so a 500 used to leave "try again in a moment" and
 * nothing to press: the way forward was typing the question a second time.
 *
 * The decisions are lib/tutor-turn.ts and are tested as functions; what the
 * component does with them is pinned in its source, comments stripped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { tutorAnchor, retryableFailure, retryQuestion, withoutFailedTurn, type Turn } from "../lib/tutor-turn";
import { recentHistory } from "../lib/tutor-history";

const chrome = withoutComments(src("app/ai-tutor-chrome.tsx"));

const ask = (content: string): Turn => ({ role: "user", content });
const answer = (content: string): Turn => ({ role: "assistant", content });
const failure = (content: string, retryable = true): Turn =>
  ({ role: "assistant", content, failed: true, ...(retryable && { retryable: true as const }) });

test("an answer is anchored at its top, everything else at the end", () => {
  assert.equal(tutorAnchor([]), "end", "an empty transcript has nothing to open");
  assert.equal(tutorAnchor([ask("q")]), "end", "the student's own message is followed, and the dots under it");
  assert.equal(tutorAnchor([ask("q"), answer("a")]), "reply");
  assert.equal(tutorAnchor([ask("q"), answer("a"), ask("q2")]), "end");
  assert.equal(tutorAnchor([ask("q"), failure("sorry")]), "reply", "a failure is a short bubble: its top is its end");
});

test("a failure is worth a second press unless it is a plan wall", () => {
  // No code at all: a thrown fetch, a deadline, a proxy's HTML page, an empty 200.
  assert.equal(retryableFailure(undefined), true);
  assert.equal(retryableFailure(""), true);
  for (const code of ["server_error", "rate_burst", "ai_busy", "ai_unavailable", "ai_empty", "ai_timeout", "answer_truncated", "usage_unavailable", "something_new"]) {
    assert.equal(retryableFailure(code), true, `${code} can pass on a second press`);
  }
  for (const code of ["quota_chat_free", "quota_solve_free", "quota_anything", "rate_month", "rate_month_chat", "pro_required", "max_required"]) {
    assert.equal(retryableFailure(code), false, `${code} answers a second press with the same wall`);
  }
  // `rate_month` is a whole word here, not a prefix of some other limit.
  assert.equal(retryableFailure("rate_monthly_digest_busy"), true);
});

test("every monthly wall the server can send is one the tutor does not offer to retry", () => {
  // Read from the limiter, so a wall added there is covered the day it lands.
  const limiter = withoutComments(src("lib/rate-limit.ts"));
  const walls = [...limiter.matchAll(/code:\s*"((?:quota_|rate_month|(?:pro|max)_required)[a-z_]*)"/g)].map((m) => m[1]);
  assert.ok(walls.includes("quota_chat_free"), "the scan lost the tutor's own wall");
  assert.ok(walls.length >= 5, `only ${walls.length} walls found: the scan has narrowed`);
  for (const code of walls) assert.equal(retryableFailure(code), false, code);
});

test("Try again resends the question of the last failed turn, and only that one", () => {
  assert.equal(retryQuestion([]), null);
  assert.equal(retryQuestion([ask("q")]), null, "still being answered");
  assert.equal(retryQuestion([ask("q"), answer("a")]), null, "it worked");
  assert.equal(retryQuestion([ask("What is glycolysis?"), failure("sorry")]), "What is glycolysis?");
  assert.equal(retryQuestion([ask("q"), failure("you have used all 10", false)]), null, "a plan wall");
  // An old failure further up a conversation that carried on never grows a button.
  assert.equal(retryQuestion([ask("q1"), failure("sorry"), ask("q2"), answer("a2")]), null);
  assert.equal(retryQuestion([ask("q1"), failure("sorry"), ask("q2")]), null);
  // A failure with no question in front of it has nothing to resend.
  assert.equal(retryQuestion([failure("sorry")]), null);
  assert.equal(retryQuestion([answer("a"), failure("sorry")]), null);
  assert.equal(retryQuestion([ask("   "), failure("sorry")]), null);
  // The second failure in a row is as retryable as the first.
  assert.equal(retryQuestion([ask("q1"), answer("a1"), ask("q2"), failure("sorry")]), "q2");
});

test("a retry leaves one question bubble and sends a history with no apology in it", () => {
  const before = [ask("q1"), answer("a1"), ask("q2"), failure("Stydra couldn't be reached just then.")];
  const kept = withoutFailedTurn(before);
  assert.deepEqual(kept, [ask("q1"), answer("a1")]);
  assert.equal(before.length, 4, "the transcript handed in is not edited in place");
  // What the component builds: the transcript without the failed pair, then the question again.
  const after = [...kept, ask(retryQuestion(before)!)];
  assert.equal(after.filter((m) => m.role === "user" && m.content === "q2").length, 1);
  // Nothing to take off: the list comes back as it was, as a copy.
  const fine = [ask("q1"), answer("a1")];
  assert.deepEqual(withoutFailedTurn(fine), fine);
  assert.notEqual(withoutFailedTurn(fine), fine);
  assert.deepEqual(withoutFailedTurn([ask("q"), failure("wall", false)]).length, 2, "a wall stays in the transcript");
  // The history the retry goes out with is the one its first attempt had.
  assert.deepEqual(recentHistory(before), [{ role: "user", content: "q1" }, { role: "assistant", content: "a1" }]);
  assert.deepEqual(recentHistory(before), recentHistory(kept));
});

test("the anchor hook is fed the last assistant row and opens it at its top", () => {
  const at = chrome.indexOf("function useScrollAnchor(");
  assert.ok(at > 0, "useScrollAnchor was renamed");
  const body = chrome.slice(at, chrome.indexOf("\n}", at));
  assert.match(body, /const reply = tutorAnchor\(dep\) === "reply" \? replyRef\.current : null;/);
  assert.match(body, /const el = reply \?\? bottomRef\.current;/);
  assert.match(body, /el\.scrollIntoView\(\{ behavior: scrollBehavior\(\), block: "start" \}\)/);
  assert.match(body, /return \{ bottomRef, replyRef \};/);
  // One row per surface carries the ref: the last one, while it is the tutor's.
  const rows = chrome.match(/ref=\{i === messages\.length - 1 && msg\.role === "assistant" \? replyRef : undefined\}/g) ?? [];
  assert.equal(rows.length, 2, "the sidebar's list and the sheet's");
  assert.equal((chrome.match(/const \{ bottomRef, replyRef \} = useScrollAnchor\(messages, /g) ?? []).length, 2);
  // Reopening the sheet lands where the conversation was left, not at the last line of a long answer.
  assert.match(chrome, /\(replyRef\.current \?\? bottomRef\.current\)\?\.scrollIntoView\(\);/);
});

test("only the log moves: nothing inside it is positioned against the sheet", () => {
  // The thinking label is `sr-only`, which is position:absolute. In a log that
  // is not a containing block it is laid out against the fixed sheet, 2,000 px
  // down a long transcript, and scrollIntoView then scrolled the sheet itself:
  // the composer rode up to y=325 on an 844 px phone while the tutor thought.
  let from = 0;
  let logs = 0;
  for (;;) {
    const at = chrome.indexOf('<div role="log"', from);
    if (at === -1) break;
    logs++;
    const open = tag(chrome, at);
    assert.match(open, /className="[^"]*\boverflow-y-auto\b[^"]*"/, "the log is the scroller");
    assert.match(open, /className="(?:[^"]* )?relative(?: [^"]*)?"/, "a log that is not `relative` lets its hidden label escape");
    from = at + 1;
  }
  assert.equal(logs, 2, "the sidebar's log and the sheet's");
});

test("both lists draw Try again once, under the transcript, and only when the last turn can be retried", () => {
  let from = 0;
  let lists = 0;
  for (;;) {
    const map = chrome.indexOf("{messages.map((msg, i) => (", from);
    if (map === -1) break;
    lists++;
    const dots = chrome.indexOf("{loading && (", map);
    const between = chrome.slice(map, dots);
    assert.equal((between.match(/\{canRetry && \(/g) ?? []).length, 1, "one control per list, after the rows and before the dots");
    const button = between.slice(between.indexOf("{canRetry && ("));
    assert.match(button, /<button type="button" onClick=\{retryLast\} disabled=\{loading\}/);
    assert.match(button, /className="[^"]*\bmin-h-11\b[^"]*"/, "44 px under a thumb");
    assert.match(button, /\{t\("common\.retry"\)\}/);
    // Not inside the row map: a button per failed bubble would offer to resend
    // questions the conversation has long since moved past.
    assert.ok(between.indexOf("))}") < between.indexOf("{canRetry && ("), "the control moved inside the row map");
    from = dots;
  }
  assert.equal(lists, 2, "the sidebar's list and the sheet's");
  assert.equal((chrome.match(/onClick=\{retryLast\}/g) ?? []).length, 2);
});

test("the send path records whether a failure is retryable and resends through the single flight", () => {
  const at = chrome.indexOf("async function runSendMessageText(text: string, retry = false)");
  assert.ok(at > 0, "the send path no longer takes a retry");
  const body = chrome.slice(at, chrome.indexOf("function sendMessage()", at));
  // A thrown fetch never reaches the line that reads the code, so it starts true.
  assert.ok(body.indexOf("let retryable = true;") > 0 && body.indexOf("let retryable = true;") < body.indexOf("try {"));
  assert.match(body, /failed = !answer;\s*retryable = r\.ok \|\| retryableFailure\(r\.code\);/);
  assert.match(body, /\.\.\.\(failed && retryable && \{ retryable: true as const \}\)/);
  // The failed pair comes off as the question goes back on, in one update.
  assert.match(body, /setMessages\(\(prev\) => \[\.\.\.\(retry \? withoutFailedTurn\(prev\) : prev\), \{ role: "user", content: text \}\]\);/);
  // What the student has typed since is not what is being sent, so it stays.
  assert.match(body, /if \(!retry\) setInput\(""\);/);
  // One request per press pair: the same single flight as Send, and never while one is out.
  assert.match(body, /const retryText = retryQuestion\(messages\);/);
  assert.match(body, /function retryLast\(\) \{\s*if \(retryText === null \|\| loading\) return;\s*sendMessageText\(retryText, true\);\s*\}/);
  assert.match(chrome, /const sendMessageText = useSingleFlight\(runSendMessageText\);/);
  assert.match(chrome, /canRetry: retryText !== null, retryLast,/);
  // Spoken exactly as before: once, with the reply, at the end of the turn.
  assert.equal((body.match(/speak\(reply\);/g) ?? []).length, 1);
});
