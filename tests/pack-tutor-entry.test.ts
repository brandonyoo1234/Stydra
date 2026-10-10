/**
 * On a pack, "Study with Tutor" is something to press in every browser.
 *
 * The toolbar had two shapes for it. Where the browser can transcribe speech,
 * a link to /voice-tutor. Where it cannot — Instagram's, Facebook's and
 * TikTok's in-app browsers, which is where the adverts land, and Firefox — a
 * grey `<span>` with a pill reading "Needs Safari or Chrome". That sentence is
 * true of the microphone and false of the tutor: the typed tutor answers in
 * every browser, its sheet is mounted on every signed-in screen, and nothing
 * on the pack opened it. Measured at 390x844 with both recogniser globals
 * removed: a SPAN, 319x40, and a press that opened nothing.
 *
 * So the students most likely to be on this page were shown a dead label over
 * the feature they were sold, and never spent one of the free replies that
 * lead to the wall.
 *
 * There is no DOM in this suite, so the branch is read as text; the press and
 * the sheet were measured in a browser and are in the session notes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

/** The JSX drawn where the browser has no recogniser. */
function noSpeechBranch(): string {
  const from = PAGE.indexOf("flashcards.length > 0 && !speechSupported && (");
  assert.notEqual(from, -1, "the pack toolbar no longer has a branch for a browser without speech recognition");
  const to = PAGE.indexOf("flashcards.length > 0 && speechSupported && (", from);
  assert.ok(to > from, "the speech branch no longer follows the no-speech one — this scan has lost its end");
  return PAGE.slice(from, to);
}

/** The JSX drawn where it has one. */
function speechBranch(): string {
  const from = PAGE.indexOf("flashcards.length > 0 && speechSupported && (");
  return PAGE.slice(from, from + 1200);
}

test("without a recogniser the tutor entry is a real button", () => {
  const jsx = noSpeechBranch();
  const open = jsx.indexOf("<", jsx.indexOf("&& ("));
  const first = tag(jsx, open);
  assert.match(first, /^<button\b/, `the control is drawn as ${first.slice(0, 20)}… — a span takes no tap, no focus and no key`);
  assert.match(first, /\btype="button"/);
  assert.match(jsx, /<\/button>/);
});

test("pressing it opens the typed tutor", () => {
  const first = tag(noSpeechBranch(), noSpeechBranch().indexOf("<button"));
  assert.match(
    first,
    /onClick=\{\(\) => window\.dispatchEvent\(new CustomEvent\("open-ai-tutor"\)\)\}/,
    "the button does not send the event the tutor's sheet opens on",
  );
  // The other end of that event. If the listener is renamed the button above
  // goes on passing and opens nothing.
  const shell = withoutComments(src("app/loading-wrapper.tsx"));
  assert.match(shell, /window\.addEventListener\("open-ai-tutor",/, "nothing listens for open-ai-tutor any more");
});

test("it is drawn as something to press, at a height a thumb can hit", () => {
  const first = tag(noSpeechBranch(), noSpeechBranch().indexOf("<button"));
  assert.match(first, /\bmin-h-11\b/, "the button is not held to 44 px");
  assert.doesNotMatch(noSpeechBranch(), /S\.muted/, "the control still wears the muted colours of a label");
  assert.match(first, /color: S\.primary/);
});

test("the pill says what the button does, not which browser to go and find", () => {
  const jsx = noSpeechBranch();
  assert.match(jsx, /t\("pack\.tutorTyped"\)/);
  assert.doesNotMatch(jsx, /tutorNeedsBrowser/, "the pack still tells a student their browser is the wrong one");
});

test("with a recogniser it is still the link to the spoken tutor", () => {
  const jsx = speechBranch();
  assert.match(jsx, /<Link href=\{`\/voice-tutor\?pack=\$\{id\}&mode=lecture`\}/);
  assert.doesNotMatch(jsx.slice(0, jsx.indexOf("</Link>")), /open-ai-tutor/);
});

test("every language has the pill, and none of them names a browser", () => {
  for (const locale of LOCALES) {
    const dict = src(`lib/i18n/dictionaries/${locale}.ts`);
    const m = dict.match(/^\s*tutorTyped: "([^"]+)",$/m);
    assert.ok(m, `${locale} has no pack.tutorTyped`);
    assert.doesNotMatch(m[1], /Safari|Chrome/, `${locale}: the pill names a browser`);
    // A pill, on one line inside a 320 px phone: the longest that was measured
    // doing so is Sinhala's, at 23 characters.
    assert.ok(m[1].length <= 30, `${locale}: "${m[1]}" is ${m[1].length} characters, long for a pill`);
  }
});
