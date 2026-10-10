/**
 * /upload's Generate answers the press at once, and an offline press names the
 * connection.
 *
 * Measured on a production build at 390×844 with every Supabase reply held
 * 12 s: Generate tapped twice, and two frames later, at +2 s and at +6 s the
 * screen was the untouched form with an enabled button and no status line.
 * "Reading your material…" first appeared after the 12 s. The run reads the
 * session and this month's count before `setStreaming(true)`, and nothing on
 * screen moved in between, so the tap looked missed and the second one was
 * dropped in silence by the single-flight guard.
 *
 * Offline it was worse: nothing for seconds, then "Something went wrong.
 * Please try again." with no word about the connection, in every language.
 *
 * So the run has a `starting` flag set ahead of its first await, every control
 * that starts a run reads it, the stream's first line is drawn while it is
 * true, and a run the network never carried says "You look offline" or "That
 * took too long to answer. Check your connection" (the sentence a deadline on
 * this screen already uses) instead of the generic line.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { nothingArrivedKey, pressedOffline } from "../lib/upload-press";
import { UserFacingError, userMessage } from "../lib/user-error";
import { RequestTimeoutError } from "../lib/fetch-deadline";
import { LOCALES } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";
import ko from "../lib/i18n/dictionaries/ko";

const PAGE = withoutComments(src("app/upload/page.tsx"));

/** The body of `runGenerate`, from its first line to the stream's `try`. */
function runStart(): string {
  const from = PAGE.indexOf("async function runGenerate()");
  assert.ok(from > 0, "runGenerate is gone from /upload");
  const to = PAGE.indexOf('fetchWithDeadline("/api/generate"', from);
  assert.ok(to > from, "runGenerate no longer posts to /api/generate");
  return PAGE.slice(from, to);
}

// ---- the press is answered before the first await --------------------------

test("the run raises `starting` before its first await", () => {
  const run = runStart();
  const raised = run.indexOf("setStarting(true)");
  const firstAwait = run.search(/\bawait\b/);
  assert.ok(raised > 0, "runGenerate never sets starting: the form sits idle while the session and the month are read");
  assert.ok(firstAwait > 0, "runGenerate has no await before the request, so this test is reading the wrong stretch");
  assert.ok(raised < firstAwait, "starting is set after an await: the press goes unanswered for as long as that read takes");
});

test("every way out of the reads lowers `starting`, the refusals and a throw included", () => {
  const run = runStart();
  const raised = run.indexOf("setStarting(true)");
  const streamOn = run.indexOf("setStreaming(true)");
  assert.ok(streamOn > raised, "setStreaming(true) no longer follows the reads");
  const stretch = run.slice(raised, streamOn);
  // One `try` holding every await of the stretch, with a `finally` that lowers
  // the flag: a `return` for the quota wall or the sample's hand-off and a
  // thrown read both pass through it.
  const opened = stretch.indexOf("try {");
  const lowered = stretch.search(/finally \{\s*setStarting\(false\);\s*\}/);
  assert.ok(opened > 0 && lowered > opened, "the reads are not inside a try whose finally lowers starting");
  const awaits = [...stretch.matchAll(/\bawait\b/g)].map((m) => m.index);
  assert.ok(awaits.length >= 3, "the session read, the sample's hand-off and the allowance read are expected in this stretch");
  for (const at of awaits) {
    assert.ok(at > opened && at < lowered, "an await of the run's start sits outside the try that lowers starting");
  }
  for (const m of stretch.matchAll(/\breturn;/g)) {
    assert.ok(m.index > opened && m.index < lowered, "an early return of the run's start leaves starting raised, and Generate disabled for good");
  }
  // The walls this stretch must still be able to end on.
  assert.match(stretch, /setError\(t\("upload\.errQuotaFree", \{ quota: allowance\.quota \}\), "free"\);\s*return;/);
  assert.match(stretch, /router\.push\(samplePackHref\(sampleId\)\);\s*return;/);
  // Nothing between the finally and the stream's flag can wait, so the button
  // is never enabled between the two.
  assert.doesNotMatch(stretch.slice(lowered), /\bawait\b/, "something awaits between lowering starting and raising streaming");
});

test("both Generate buttons, the topic offer and Retry are disabled while the run is starting", () => {
  const presses = [...PAGE.matchAll(/<button\b[^>]*onClick=\{handleGenerate\}[^>]*>/g)].map((m) => m[0]);
  assert.equal(presses.length, 2, "the notes form and the topic form each have one Generate button");
  for (const button of presses) {
    assert.match(button, /disabled=\{starting \|\| streaming \|\| /, `a Generate button does not read starting: ${button}`);
  }
  const offer = PAGE.slice(PAGE.lastIndexOf("<button", PAGE.indexOf("topicOfferStart.current = true;")), PAGE.indexOf("topicOfferStart.current = true;"));
  assert.match(offer, /disabled=\{starting \|\| streaming\}/, "the topic offer under a short paste can start a second run while one is starting");
  const retryAt = PAGE.indexOf("void handleGenerate();", PAGE.indexOf("if (!confirmRegen) { setConfirmRegen(true); return; }"));
  const retry = PAGE.slice(retryAt, PAGE.indexOf("className=", retryAt));
  assert.match(retry, /disabled=\{starting \|\| retrying \|\| /, "Retry over a stopped pack does not read starting");
});

test("while starting, the stream's own first line is on screen in a status element", () => {
  const at = PAGE.indexOf("const startingLine = starting ?");
  assert.ok(at > 0, "the starting line is gone");
  const line = PAGE.slice(at, PAGE.indexOf(": null;", at));
  assert.match(line, /<p role="status"/, "the starting line is not announced");
  // The same two sentences the streaming banner opens with, so the words do
  // not change when the stream takes over.
  assert.match(line, /t\(topicOpen \? "growth\.try\.stepTopic" : "upload\.streamReading"\)/);
  assert.match(PAGE, /runIsTopic\s*\? t\("growth\.try\.stepTopic"\)\s*: t\("upload\.streamReading"\)/, "the streaming banner's first line changed and the starting line no longer matches it");
  assert.ok(PAGE.split("{startingLine}").length - 1 >= 2, "the starting line is drawn on the form and beside Retry");
});

// ---- a run the network never carried names the connection ------------------

test("a rejected fetch with nothing arrived is the connection, by name when the browser is offline", () => {
  const rejected = new TypeError("Failed to fetch");
  assert.equal(nothingArrivedKey(rejected, { onLine: false }), "errors.offline");
  assert.equal(nothingArrivedKey(rejected, { onLine: true }), "common.timedOut");
  // No navigator to ask (a server render): not known to be offline.
  assert.equal(nothingArrivedKey(rejected, {}), "common.timedOut");
});

test("anything that is not a rejected fetch keeps the generic line, online or off", () => {
  for (const nav of [{ onLine: true }, { onLine: false }]) {
    assert.equal(nothingArrivedKey(new Error("200 with no body to read"), nav), "common.error");
    assert.equal(nothingArrivedKey("a string", nav), "common.error");
    assert.equal(nothingArrivedKey(null, nav), "common.error");
    assert.equal(nothingArrivedKey(new DOMException("Aborted", "AbortError"), nav), "common.error");
  }
});

test("a sentence we worded is still the one shown, whatever the network says", () => {
  const ours = new UserFacingError("You’ve used this month’s packs.");
  assert.equal(userMessage(ours, nothingArrivedKey(ours, { onLine: false })), "You’ve used this month’s packs.");
  const late = new RequestTimeoutError("That took too long to answer.");
  assert.equal(userMessage(late, nothingArrivedKey(late, { onLine: false })), "That took too long to answer.");
});

test("pressedOffline is only ever a definite no", () => {
  assert.equal(pressedOffline({ onLine: false }), true);
  assert.equal(pressedOffline({ onLine: true }), false);
  assert.equal(pressedOffline({}), false);
  assert.equal(pressedOffline(undefined), false);
});

test("the page's catch asks nothingArrivedKey for a run that brought nothing, and keeps the partway sentence", () => {
  const at = PAGE.indexOf("const partway = acc.steps.length > 0");
  assert.ok(at > 0, "the catch no longer works out whether part of a pack arrived");
  const rest = PAGE.slice(at, PAGE.indexOf("setGenFailed(true)", at));
  assert.match(
    rest,
    /setError\(userMessage\(err, partway \? t\("upload\.genStoppedBody"\) : t\(nothingArrivedKey\(err\)\)\)\);/,
    "a run that brought nothing is back to one generic sentence for a dropped connection",
  );
  assert.doesNotMatch(rest, /common\.error/, "the catch falls back to common.error without asking what was thrown");
});

test("an offline press is refused at once, before the form is cleared and before any read", () => {
  const run = runStart();
  const refused = run.search(/if \(pressedOffline\(\)\) \{ setError\(t\("errors\.offline"\)\); return; \}/);
  assert.ok(refused > 0, "an offline press waits out the reads before it is told anything");
  assert.ok(refused < run.indexOf("setError(null)"), "the offline refusal comes after the form's notices were cleared");
  assert.ok(refused < run.search(/\bawait\b/), "the offline refusal comes after an await");
  assert.ok(refused < run.indexOf("setStarting(true)"), "the offline refusal comes after the busy flag");
  // After the input checks: an empty box is still told it is empty.
  assert.ok(refused > run.indexOf('setError(t("upload.errNoContent"))'), "the offline refusal comes before the input checks");
  // The notes are the student's: nothing on this path writes them.
  assert.doesNotMatch(run.slice(0, run.indexOf("setStarting(true)")), /setNotes\(|setTopic\(/);
});

test("both sentences exist in every language and name the connection in en and ko", async () => {
  for (const locale of LOCALES) {
    // tsx hands a default export back wrapped once more when the importer is
    // loaded as CommonJS; either shape is the same dictionary.
    const mod = (await import(`../lib/i18n/dictionaries/${locale}`)) as { default: typeof en | { default: typeof en } };
    const d = "default" in mod.default ? mod.default.default : mod.default;
    assert.ok(d.errors.offline.trim().length > 0, `${locale} has no errors.offline`);
    assert.ok(d.common.timedOut.trim().length > 0, `${locale} has no common.timedOut`);
    assert.notEqual(d.errors.offline, d.common.error, `${locale}: the offline line is the generic one`);
    assert.notEqual(d.common.timedOut, d.common.error, `${locale}: the timeout line is the generic one`);
  }
  assert.match(en.errors.offline, /offline/i);
  assert.match(en.common.timedOut, /connection/i);
  assert.match(ko.errors.offline, /오프라인/);
  assert.match(ko.common.timedOut, /연결/);
});
