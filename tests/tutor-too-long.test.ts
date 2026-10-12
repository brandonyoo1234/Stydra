/**
 * A question longer than the tutor reads is stopped before it is sent.
 *
 * /api/chat refuses a message over MAX_MESSAGE_CHARS with 413 `text_too_long`.
 * The tutor used to find that out from the route: the box was emptied first,
 * the sentence drawn was the upload screen's ("split it into a few smaller
 * uploads and you'll get better packs"), and Try again under it sent the same
 * 4,600 characters to the same refusal, each press on the burst limiter.
 *
 * The decision is lib/tutor-turn.ts and is tested as a function; what the
 * component does with it is pinned in its source, comments stripped.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { retryableFailure, questionTooLong, TUTOR_QUESTION_MAX_CHARS } from "../lib/tutor-turn";
import { MAX_MESSAGE_CHARS } from "../lib/input-limits";
import { LOCALES, translate, loadDictionary } from "../lib/i18n";

const chrome = withoutComments(src("app/ai-tutor-chrome.tsx"));

test("the tutor's limit is the route's limit", () => {
  // Two numbers because lib/input-limits.ts imports next/server and the tutor
  // is on every signed-in screen. This is what keeps them one number.
  assert.equal(TUTOR_QUESTION_MAX_CHARS, MAX_MESSAGE_CHARS);
  assert.match(withoutComments(src("app/api/chat/route.ts")), /checkText\(message, MAX_MESSAGE_CHARS, "message"\)/,
    "and the route still measures the message against it");
  assert.doesNotMatch(chrome, /from "@\/lib\/input-limits"/, "the tutor does not import the route's module");
});

test("a question is too long one character past the limit, and not at it", () => {
  assert.equal(questionTooLong("a".repeat(MAX_MESSAGE_CHARS)), null);
  assert.equal(questionTooLong("a".repeat(MAX_MESSAGE_CHARS + 1)), MAX_MESSAGE_CHARS + 1);
  assert.equal(questionTooLong("word ".repeat(920)), 4_600, "the length is what the note says");
  assert.equal(questionTooLong(""), null);
  assert.equal(questionTooLong("abcdef", 5), 6);
});

test("a refusal of the text itself is not offered a Try again", () => {
  assert.equal(retryableFailure("text_too_long"), false, "the same text is refused again");
  assert.equal(retryableFailure("text_missing"), false);
  // What a second press can still fix.
  assert.equal(retryableFailure("rate_burst"), true);
  assert.equal(retryableFailure(undefined), true);
  assert.equal(retryableFailure("ai_unavailable"), true);
  assert.equal(retryableFailure("server_error"), true);
  // And the walls stay walls.
  assert.equal(retryableFailure("quota_chat_free"), false);
  assert.equal(retryableFailure("rate_month"), false);
  // Anchored: only the two codes, not anything that starts like them.
  assert.equal(retryableFailure("text_too_long_ish"), true);
});

test("the length is checked before the box is emptied and before anything is sent", () => {
  const at = chrome.indexOf("async function runSendMessageText(");
  assert.ok(at >= 0);
  const send = chrome.slice(at, chrome.indexOf("const retryText", at));
  const check = send.indexOf("const over = questionTooLong(text);");
  const stop = send.indexOf("if (over !== null) return;");
  const clear = send.indexOf('if (!retry) setInput("");');
  const append = send.indexOf("setMessages(");
  const request = send.indexOf('fetchWithDeadline("/api/chat"');
  for (const [name, i] of Object.entries({ check, stop, clear, append, request })) assert.ok(i >= 0, `${name} is in the send path`);
  assert.ok(check < stop, "measured, then stopped");
  assert.ok(stop < clear, "before the box is emptied");
  assert.ok(stop < append, "before the question goes on the transcript");
  assert.ok(stop < request, "before the request");
  // The note is set from the same measurement, so a question that fits also
  // takes down the note a longer one left.
  assert.match(send.slice(check, stop), /setTooLong\(over\);/);
  // tests/ai-down-screens.test.ts reads these two lines as a pair.
  assert.match(send, /if \(!text\.trim\(\) \|\| loading\) return;\s*setFailCode\(null\);\s*const over = questionTooLong\(text\);/);
});

test("the note is gone at the next change to the box", () => {
  assert.match(chrome, /const setInput = useCallback\(\(value: string\) => \{\s*setTooLong\(null\);\s*setInputText\(value\);\s*\}, \[\]\);/);
  // Both boxes, and the suggestion chips, go through it: nothing in either
  // surface writes the box any other way.
  assert.equal((chrome.match(/onChange=\{\(e\) => setInput\(e\.target\.value\)\}/g) ?? []).length, 2);
  assert.equal((chrome.match(/\bsetInputText\(/g) ?? []).length, 1, "only the wrapper writes the box");
});

test("the note is a status region above each composer, mounted before it has words", () => {
  assert.equal((chrome.match(/<TooLongNote tutor=\{tutor\} \/>\s*<div className="flex gap-2">/g) ?? []).length, 2,
    "directly above the box, in the rail and in the sheet");
  const at = chrome.indexOf("function TooLongNote(");
  const note = chrome.slice(at, chrome.indexOf("\nexport function AISidebar", at));
  assert.match(note, /<div role="status" aria-atomic="true">\s*\{tooLong !== null && \(/, "the region is there empty, and filled when a question is stopped");
  assert.match(note, /t\("tutor\.tooLong", \{ size: tooLong, limit: TUTOR_QUESTION_MAX_CHARS \}\)/,
    "both numbers as numbers, so t() groups their digits for the locale");
});

test("tutor.tooLong says both numbers in all ten languages", async () => {
  assert.equal(LOCALES.length, 10);
  for (const locale of LOCALES) {
    const dict = (await import(`../lib/i18n/dictionaries/${locale}`)).default as { tutor: { tooLong?: string } };
    const line = dict.tutor.tooLong;
    assert.equal(typeof line, "string", `${locale} has the key`);
    assert.match(line!, /\{size\}/, `${locale} keeps {size}`);
    assert.match(line!, /\{limit\}/, `${locale} keeps {limit}`);
    assert.doesNotMatch(line!, /upload|pack/i, `${locale}: this is about a question, not an upload`);
    assert.ok(line!.length <= 130, `${locale}: one line's worth, not a paragraph (${line!.length})`);
  }
});

test("the English and Korean sentences carry grouped digits", async () => {
  await loadDictionary("ko");
  const en = translate("en", "tutor.tooLong", { size: 4600, limit: MAX_MESSAGE_CHARS });
  assert.equal(en, "That question is 4,600 characters and the tutor reads up to 4,000. Trim it and send again.");
  const ko = translate("ko", "tutor.tooLong", { size: 4600, limit: MAX_MESSAGE_CHARS });
  assert.match(ko, /4,600자/);
  assert.match(ko, /4,000자/);
});
