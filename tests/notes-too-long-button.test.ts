/**
 * A lecture over the limit gets a one-press "Use the first 80,000 characters".
 *
 * Over 80,000 characters Live Notes drew "That's 11,547 characters too many.
 * Trim the transcript above, then generate." in red, disabled Generate, and
 * offered nothing else: the only way on was deleting eleven thousand
 * characters by hand in a textarea on a phone. Measured in headless Chrome on
 * main with a 91,547-character final result: Generate disabled, no shortening
 * control, in English at 390 px and Sinhala at 320 px. It starts near ninety
 * minutes of speech, so it is rare, and every case is a whole lecture.
 *
 * /upload has had the button since w35 (`cutAtBoundary`, the first part that
 * fits, ending where a paragraph or sentence does). This is the same button
 * in the same words on /notes. The cut itself is tested in
 * tests/notes-limits.test.ts; what is pinned here is that the screen offers
 * it where the dead end was, that it writes the screen, the ref and the kept
 * draft together, and that the lecture's tail can be put back.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, block } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { cutAtBoundary, MAX_NOTES_CHARS, notesHint, canGenerate } from "../lib/notes-limits";
import { LOCALES } from "../lib/i18n/config";

const NOTES = withoutComments(src("app/notes/page.tsx"));

function fn(name: string): string {
  const at = NOTES.indexOf(`function ${name}(`);
  assert.notEqual(at, -1, `the notes page declares ${name}`);
  return block(NOTES, NOTES.indexOf("{", NOTES.indexOf(")", at)));
}

/** The opening tag of the button that carries `marker`, from `<button` on. */
function buttonAround(marker: string): string {
  const at = NOTES.indexOf(marker);
  assert.notEqual(at, -1, `the notes page has ${marker}`);
  const open = NOTES.lastIndexOf("<button", at);
  const close = NOTES.indexOf("</button>", at);
  assert.ok(open !== -1 && close !== -1);
  return NOTES.slice(open, close);
}

/** The JSX condition the button at `marker` is drawn under. */
function guardBefore(marker: string): string {
  const open = NOTES.lastIndexOf("<button", NOTES.indexOf(marker));
  const brace = NOTES.lastIndexOf("{", open);
  return NOTES.slice(brace, open);
}

test("the over-limit hint is followed by the same button /upload has", () => {
  const button = buttonAround('t("upload.useFirstChars", { count: MAX_NOTES_CHARS })');
  assert.match(button, /onClick=\{keepFirstPart\}/);
  assert.match(button, /type="button"/);
  // A 44 px tap area: the line is `text-sm`, 20 px tall, and `.tap-tall`
  // grows the region that answers a thumb by 12 px each way without moving
  // anything. Plain `.tap` would leave it at 32.
  assert.match(button, /className="tap tap-tall relative [^"]*\btext-sm\b/);
  const css = withoutCssComments(src("app/globals.css"));
  assert.match(css, /\.tap-tall::after\s*\{\s*inset:\s*-12px -8px;\s*\}/);
  assert.ok(css.indexOf(".tap::after") < css.indexOf(".tap-tall::after"), "tap-tall wins by coming after tap");
  // Drawn exactly when the red line is: stopped, and over.
  assert.match(guardBefore('t("upload.useFirstChars"'), /\{!recording && hint\?\.kind === "long" && \(\s*$/);
  // Under the hint, so it reads as the answer to it.
  assert.ok(NOTES.indexOf('id="notes-transcript-hint"') < NOTES.indexOf('t("upload.useFirstChars"'));
  // No new copy: the key /upload already draws.
  const upload = withoutComments(src("app/upload/page.tsx"));
  assert.ok(upload.includes('t("upload.useFirstChars", { count: MAX_NOTES_CHARS })'));
});

test("the press cuts at a boundary and writes the screen, the ref and the draft together", () => {
  const keep = fn("keepFirstPart");
  assert.match(keep, /cutAtBoundary\(whole, MAX_NOTES_CHARS\)/);
  assert.match(keep, /const whole = transcriptRef\.current;/);
  // Through the one writer that sets all three, never `setTranscript` alone:
  // a cut left only on screen would come back over the limit after a reload.
  assert.match(keep, /editTranscript\(kept\);/);
  assert.doesNotMatch(keep, /setTranscript\(/);
  const edit = fn("editTranscript");
  for (const write of ["transcriptRef.current = text;", "setTranscript(text);", "keepDraft(text);"]) {
    assert.ok(edit.includes(write), `editTranscript still does: ${write}`);
  }
});

test("what the cut removed can be put back while the box still holds the cut", () => {
  const keep = fn("keepFirstPart");
  assert.match(keep, /setCutFrom\(\{ whole, kept \}\);/);
  const button = buttonAround('t("upload.restoreNotes")');
  assert.match(button, /editTranscript\(cutFrom\.whole\); setCutFrom\(null\);/);
  assert.match(button, /className="tap tap-tall relative /);
  // Not while recording, and not once the student has edited the cut text:
  // "back" would then throw away what they typed or said since.
  assert.match(guardBefore('t("upload.restoreNotes")'), /\{!recording && cutFrom !== null && transcript === cutFrom\.kept && \(\s*$/);
});

test("one press of that cut is enough: the result is under the limit and Generate is on", () => {
  // What the button does to a 91,000-character lecture, run on the real rule.
  let lecture = "";
  for (let i = 1; lecture.length < 91_000; i++) {
    lecture += `In part ${i} the professor explains which enzyme is regulated by the energy state of the cell.` + (i % 7 === 0 ? "\n\n" : " ");
  }
  assert.equal(notesHint(lecture)?.kind, "long");
  assert.equal(canGenerate(lecture), false);
  const kept = cutAtBoundary(lecture, MAX_NOTES_CHARS);
  assert.ok(kept.length <= MAX_NOTES_CHARS && kept.length > MAX_NOTES_CHARS / 2);
  assert.ok(lecture.startsWith(kept), "the first part, unchanged");
  assert.match(kept, /cell\.$/, "ending where a sentence does");
  assert.equal(notesHint(kept), null, "the red line goes");
  assert.equal(canGenerate(kept), true, "and Generate comes on");
});

test("every locale has the two lines the buttons draw", () => {
  for (const locale of LOCALES) {
    const dictionary = src(`lib/i18n/dictionaries/${locale}.ts`);
    assert.match(dictionary, /^\s+useFirstChars: /m, `${locale} has upload.useFirstChars`);
    assert.match(dictionary, /^\s+restoreNotes: "/m, `${locale} has upload.restoreNotes`);
  }
});
