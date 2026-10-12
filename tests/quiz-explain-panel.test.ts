/**
 * A reason that could not be had is drawn as a failure, with Try again, and
 * never as the reason.
 *
 * Walked in Chrome before this file existed, at 390x844 with /api/quiz-explain
 * answering 502 `ai_unavailable`: the line over the panel read "Not this one.
 * Here's why.", the panel read "Why / Couldn't reach the AI just now. Try
 * again in a moment.", and the only button on the screen was Next. One request
 * was made. On the results the missed row had no Why, and no way to get one.
 * The page wrote the failure's sentence into the state the model's text uses.
 *
 * What is guarded:
 *
 *   - `explainRetryable` (lib/explain-failure.ts) says yes to a dropped
 *     connection, a deadline, a 5xx, an AI outage, an empty reply and a burst
 *     limit, and no to the month's allowance, a plan wall, a refusal of the
 *     request itself and a session that has ended;
 *   - the panel draws `error` in place of the reason, muted, inside the room
 *     it reserves, with a 44 px Try again only when it is handed `onRetry`;
 *   - the page never hands a failure's sentence to `setExplanation`, offers
 *     Try again only when the helper said so, asks again through `explain`
 *     for the same question, pick and cards, once per failed turn, and clears
 *     the failure wherever the reason is cleared;
 *   - the line of words over the panel is not asked with the failure, so it
 *     does not promise a reason.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { explainRetryable } from "../lib/explain-failure";
import { verdictLineKey } from "../lib/quiz-verdict";
import { ExplainPanel } from "../components/study-fx/ExplainPanel";
import { S } from "../lib/theme-tokens";
import { LOCALES } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";

const PAGE = withoutComments(src("app/quiz/[id]/page.tsx"));
const PANEL = withoutComments(src("components/study-fx/ExplainPanel.tsx"));
const EXPLAIN = PAGE.slice(PAGE.indexOf("async function explain("), PAGE.indexOf("function leaveQuestion()"));

// ── Which failures get a button ────────────────────────────────────────────

test("a failure that asking again could fix is retryable", () => {
  // No reply at all: the connection dropped, or the deadline passed.
  assert.equal(explainRetryable(null), true);
  const again: [number, string | undefined][] = [
    [502, "ai_unavailable"],
    [503, "ai_busy"],
    [504, "ai_timeout"],
    [502, "ai_empty"],
    [503, "usage_unavailable"],
    [500, "server_error"],
    [502, undefined],
    [504, undefined],
    [408, undefined],
    // "Slow down" is true for a minute.
    [429, "rate_burst"],
    [429, undefined],
    // A 200 with no explanation in it.
    [200, undefined],
    // A code nobody has written yet, on a server failure.
    [500, "something_new"],
  ];
  for (const [status, code] of again) {
    assert.equal(explainRetryable({ status, code }), true, `${status} ${code ?? "(no code)"}`);
  }
});

test("a refusal that is the student's own gets its sentence and no button", () => {
  const refused: [number, string | undefined][] = [
    // The month's allowance, on the same status as the burst limit.
    [429, "rate_month"],
    [429, "rate_month_free"],
    [403, "quota_chat_free"],
    [403, "quota_solve_plan"],
    [403, "pro_required"],
    [403, "max_required"],
    // About what was sent, and Try again sends the same thing.
    [413, "text_too_long"],
    [400, "text_missing"],
    [413, "payload_too_large"],
    [400, "bad_request"],
    // The session ended.
    [401, "unauthenticated"],
    [400, undefined],
    [401, undefined],
    [403, undefined],
    [404, undefined],
    [413, undefined],
  ];
  for (const [status, code] of refused) {
    assert.equal(explainRetryable({ status, code }), false, `${status} ${code ?? "(no code)"}`);
  }
  // The code decides before the status does: a plan wall on a 5xx is a wall.
  assert.equal(explainRetryable({ status: 503, code: "rate_month" }), false);
});

// ── The panel ──────────────────────────────────────────────────────────────

const draw = (props: { loading?: boolean; explanation?: string | null; error?: string | null; onRetry?: () => void }) =>
  renderToStaticMarkup(createElement(ExplainPanel, { answer: "Hexokinase", loading: false, explanation: null, ...props }));

test("the panel draws a failure as a failure, under the same label, with Try again", () => {
  const html = draw({ error: "Could not reach the AI just now.", onRetry: () => {} });
  assert.match(html, /Hexokinase/, "the right answer is still said first");
  // Outside a provider `t` answers with the key it was asked for.
  assert.ok(html.includes("quiz.why"), "the label stays");
  assert.equal(en.quiz.why, "Why");
  assert.match(html, /Could not reach the AI just now\./);
  // Muted: the reason's own ink is the text colour.
  const line = /<p class="([^"]*)" style="([^"]*)">Could not reach the AI just now\.<\/p>/.exec(html);
  assert.ok(line, "the failure line is its own paragraph");
  assert.ok(line[2].includes(S.muted), "the failure is drawn in the reason's ink");
  assert.match(line[1], /\bwrap-anywhere\b/);
  const button = /<button type="button"[^>]*class="([^"]*)"[^>]*>([^<]*)<\/button>/.exec(html);
  assert.ok(button, "no Try again");
  assert.equal(button[2], "common.retry");
  assert.equal(en.common.retry, "Try again");
  assert.match(button[1], /\bbtn-ghost\b/);
  assert.match(button[1], /\bmin-h-11\b/, "under 44 px");
  assert.doesNotMatch(html, /skeleton/);
});

test("without onRetry the sentence stands alone", () => {
  const html = draw({ error: "Monthly limit reached." });
  assert.match(html, /Monthly limit reached\./);
  assert.doesNotMatch(html, /<button/);
});

test("loading and a reason each come before a failure, and no failure draws nothing new", () => {
  const loading = draw({ loading: true, error: "Failed.", onRetry: () => {} });
  assert.match(loading, /skeleton/);
  assert.doesNotMatch(loading, /Failed\.|<button/);
  const reason = draw({ explanation: "Because.", error: "Failed.", onRetry: () => {} });
  assert.match(reason, /Because\./);
  assert.doesNotMatch(reason, /Failed\.|<button/);
  assert.doesNotMatch(draw({}), /<button|data-explain-failed/);
});

test("the failure sits inside the room the panel reserves, so Next does not move", () => {
  const reserve = PANEL.indexOf("min-h-[12rem]");
  const failed = PANEL.indexOf("data-explain-failed");
  const close = PANEL.lastIndexOf("</div>\n    </div>");
  assert.ok(reserve > 0 && failed > reserve && close > failed, "the failure is drawn outside the reserved block");
  assert.match(PANEL, /\{loading \? t\("quiz\.explaining"\) : t\("quiz\.why"\)\}/);
  assert.match(PANEL, /\{onRetry && \(\s*<button type="button" onClick=\{onRetry\} data-explain-retry [^>]*>\s*\{t\("common\.retry"\)\}\s*<\/button>\s*\)\}/);
});

test("Try again is a sentence every language has", async () => {
  for (const code of LOCALES) {
    const dict = (await import(`../lib/i18n/dictionaries/${code}`)).default as typeof en;
    assert.ok(dict.common.retry.trim().length > 0, code);
  }
});

// ── The page ───────────────────────────────────────────────────────────────

test("explain() hands setExplanation the model's text and nothing else", () => {
  assert.ok(EXPLAIN.length > 200, "explain() is gone");
  const handed = [...EXPLAIN.matchAll(/setExplanation\(([^;]*)\);/g)].map((m) => m[1]);
  assert.deepEqual(handed, ["null", "reason"]);
  assert.match(EXPLAIN, /const reason = r\.ok \? apiTextOr\(r\.data\.explanation, ""\) : "";/);
  // No sentence about the request anywhere near the reason's state.
  assert.doesNotMatch(PAGE, /setExplanation\([^;]*(explainFailed|apiErrorMessage|userMessage)/);
});

test("both ways a request can fail end in the failure's own state, with the helper's answer", () => {
  assert.match(PAGE, /import \{ explainRetryable, type ExplainFailure \} from "@\/lib\/explain-failure";/);
  assert.match(PAGE, /const \[explainError, setExplainError\] = useState<ExplainFailure \| null>\(null\);/);
  assert.match(
    EXPLAIN,
    /const failed = \(text: string, retry: boolean\) => \{\s*failedTurn\.current = retry \? turn : null;\s*setExplainError\(\{ text, retry \}\);\s*\};/,
  );
  // Answered, with a refusal or with nothing in it. Behind the turn's check.
  assert.match(
    EXPLAIN,
    /if \(!replyApplies\(turns, turn\)\) return;\s*const reason = [^\n]*\n\s*if \(!reason\) \{\s*failed\(\s*r\.ok \? t\("quiz\.explainFailed"\) : apiErrorMessage\(r, t, "quiz\.explainFailed"\),\s*explainRetryable\(r\.ok \? \{ status: res\.status \} : r\),\s*\);\s*return;\s*\}/,
  );
  // Never answered.
  assert.match(
    EXPLAIN,
    /catch \(err\) \{\s*if \(replyApplies\(turns, turn\)\) failed\(userMessage\(err, t\("quiz\.explainFailed"\)\), explainRetryable\(null\)\);\s*\}/,
  );
  // The only writes to the failure: cleared at the start, set by `failed`,
  // cleared when the question leaves.
  const writes = [...PAGE.matchAll(/setExplainError\(([^;]*)\);/g)].map((m) => m[1]);
  assert.deepEqual(writes, ["null", "{ text, retry }", "null"]);
  assert.match(EXPLAIN, /setExplanation\(null\);\s*setExplainError\(null\);\s*setExplanationTruncated\(false\);\s*setLoadingExplanation\(true\);/);
});

test("the button is offered only when the helper said asking again could work", () => {
  assert.match(
    PAGE,
    /<ExplainPanel answer=\{[^\n]*\} loading=\{loadingExplanation\} explanation=\{explanation\}\s*error=\{explainError\?\.text \?\? null\} onRetry=\{explainError\?\.retry \? retryExplain : undefined\}>/,
  );
});

test("Try again asks once, for the failed turn, through explain() and with what is on screen", () => {
  const at = PAGE.indexOf("function retryExplain()");
  assert.ok(at > 0, "retryExplain is gone");
  const body = PAGE.slice(at, PAGE.indexOf("function handleNext()"));
  // Only the turn that failed, while it is still the open one: not a second
  // tap in the same frame, and not after Next.
  assert.match(body, /const was = failedTurn\.current;\s*if \(was === null \|\| !replyApplies\(turns, was\)\) return;/);
  const taken = body.indexOf("failedTurn.current = null;");
  const ended = body.indexOf("endExplain(turns);");
  const asked = body.indexOf("void explain(current, questions[current], selected, pack.flashcards);");
  assert.ok(taken > 0 && ended > taken && asked > ended, "the press is taken, the failed turn ended, then the same question asked");
  // No request of its own: one place posts to the route.
  assert.equal(PAGE.split('"/api/quiz-explain"').length - 1, 1);
  assert.doesNotMatch(body, /fetch|setExplanation\(/);
});

test("the failure leaves with the question", () => {
  assert.match(
    PAGE,
    /function leaveQuestion\(\) \{\s*endExplain\(explaining\.current\);\s*failedTurn\.current = null;\s*setExplanation\(null\);\s*setExplainError\(null\);\s*setExplanationTruncated\(false\);\s*setLoadingExplanation\(false\);\s*\}/,
  );
});

test("the panel is drawn for a failure, and the line over it does not promise a reason", () => {
  assert.match(
    PAGE,
    /selected !== questions\[current\]\.correct && \(loadingExplanation \|\| explanation \|\| explainError\) && \(\s*<div ref=\{explainBox\}/,
  );
  const asked = /verdictLineKey\(selected === questions\[current\]\.correct, current, ([^)]*)\)/.exec(PAGE);
  assert.ok(asked, "the line is not chosen by verdictLineKey");
  assert.equal(asked[1], "loadingExplanation || !!explanation");
  // Which, with a failure and no reason, is the one word that is true alone.
  assert.equal(verdictLineKey(false, 0, false), "answerWrong");
  assert.doesNotMatch(en.quiz.answerWrong, /below|why|reason/i);
});

test("Next is never held for a retry", () => {
  const next = /<button ref=\{nextRef\} onClick=\{handleNext\}[^>]*>/.exec(PAGE);
  assert.ok(next, "Next is where it was");
  assert.doesNotMatch(next[0], /disabled/);
});
