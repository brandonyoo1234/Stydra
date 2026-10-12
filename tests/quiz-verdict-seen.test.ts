/**
 * The quiz's line of words, where a student on a short phone can read it, and
 * true when a quiz is picked back up on a missed question.
 *
 * Measured in Chrome before this file existed, at 320x568 and 360x620: the
 * press that answers a question also draws Next, pinned above the tab bar, and
 * the 24 px line under the options ("Got it.") was left under that row unless
 * the page already stood at its end. A right answer on option A put the line
 * 78 to 87 px below the top of the row in Korean and 9 px in English. And a
 * run left on a missed question came back reading "Close. The reason is
 * below." over nothing: the panel that holds the reason is drawn only while an
 * explanation is loading or has arrived, and a resumed run buys none.
 *
 * What is guarded:
 *
 *   - `verdictLineKey` gives a wrong answer with no panel `answerWrong`, a
 *     wrong answer with a panel its `wrongN` line, and a right answer its
 *     `rightN` line either way;
 *   - the page asks it with the same two values that decide whether the panel
 *     is drawn;
 *   - the line carries a scroll margin as tall as the tab bar and the Next row
 *     and is scrolled into view at the press, only for an answer given on this
 *     visit, never when the panel is there to be scrolled instead, and without
 *     naming a `behavior`, so reduced motion is the stylesheet's to decide.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { verdictLineKey } from "../lib/quiz-verdict";
import { verdictKey } from "../lib/quiz-progress";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";

const DICTS = { en, si, es, fr, pt, de, hi, zh, ja, ko };
const QUIZ = withoutComments(src("app/quiz/[id]/page.tsx"));

// ── The line that points at a panel only when there is one ─────────────────

test("a wrong answer with no panel under it reads Incorrect, and with one reads its own line", () => {
  for (let i = 0; i < 10; i++) {
    assert.equal(verdictLineKey(false, i, false), "answerWrong", `question ${i + 1}`);
    assert.equal(verdictLineKey(false, i, true), verdictKey(false, i), `question ${i + 1}`);
    assert.match(verdictLineKey(false, i, true), /^wrong[1-4]$/);
  }
});

test("a right answer reads the same line whether or not anything is under it", () => {
  for (let i = 0; i < 10; i++) {
    assert.equal(verdictLineKey(true, i, false), verdictKey(true, i));
    assert.equal(verdictLineKey(true, i, true), verdictKey(true, i));
    assert.match(verdictLineKey(true, i, false), /^right[1-4]$/);
  }
});

test("the word it falls back to is in every language, fits the line and is not one of the lines that point down", () => {
  for (const [code, dict] of Object.entries(DICTS)) {
    const quiz = dict.quiz as unknown as Record<string, string>;
    const word = quiz.answerWrong;
    assert.ok(typeof word === "string" && word.trim().length > 0, `${code}: quiz.answerWrong is missing`);
    assert.ok([...word].length <= 36, `${code}: "${word}" will not fit one line at 320 px`);
    for (const n of [1, 2, 3, 4]) assert.notEqual(word, quiz[`wrong${n}`], `${code}: the fallback is wrong${n}`);
  }
  assert.doesNotMatch(en.quiz.answerWrong, /below|why|reason/i);
});

test("the page asks with the two values that decide whether the panel is drawn", () => {
  assert.match(QUIZ, /import \{ verdictLineKey \} from "@\/lib\/quiz-verdict";/);
  const asked = /t\(`quiz\.\$\{verdictLineKey\(selected === questions\[current\]\.correct, current, ([^)]*)\)\}`\)/.exec(QUIZ);
  assert.ok(asked, "the line is not chosen by verdictLineKey");
  assert.equal(asked[1], "loadingExplanation || !!explanation");
  // The panel's own guard, so the two cannot drift apart unnoticed. The guard
  // has one more term than the line is asked with: a reason that could not be
  // had still draws the panel, for the right answer and for Try again, and the
  // line over it must not say a reason is below.
  assert.match(QUIZ, /selected !== questions\[current\]\.correct && \(loadingExplanation \|\| explanation \|\| explainError\) && \(\s*<div ref=\{explainBox\}/);
  // And nothing prints a wrongN line past the helper.
  assert.doesNotMatch(QUIZ, /\bverdictKey\(/, "the page picks a line without asking whether the panel is there");
});

// ── The line above the pinned Next ─────────────────────────────────────────

/** The `<p … data-quiz-verdict …>` opening tag. */
function verdictTag(): string {
  const at = QUIZ.indexOf("data-quiz-verdict");
  assert.notEqual(at, -1, "the line of words is gone");
  return QUIZ.slice(QUIZ.lastIndexOf("<p", at), QUIZ.indexOf(">", at) + 1);
}

test("the line carries a scroll margin as tall as the tab bar and the Next row", () => {
  const p = verdictTag();
  assert.match(p, /ref=\{verdictRow\}/, "the page has no hold on the line to scroll it");
  const margin = /\bscroll-mb-\[calc\((\d+)rem\+var\(--safe-bottom\)\)\]/.exec(p);
  assert.ok(margin, "the line is scrolled flush to the bottom of the screen, under Next and the tab bar");
  // Next's row: pinned `4rem + 1px + safe area` above the bottom, 12 px of
  // padding each way round a button of 0.625rem padding and a 14 px/20 px line
  // with a 1 px border. The margin has to clear all of it.
  const row = /max-md:sticky max-md:bottom-\[calc\((\d+)rem\+(\d+)px\+var\(--safe-bottom\)\)\][^"]*max-md:py-3/.exec(QUIZ);
  assert.ok(row, "Next is no longer pinned where this margin was measured against");
  const rowBottom = Number(row[1]) * 16 + Number(row[2]);
  const rowHeight = 2 * 12 + 2 * 10 + 20 + 2;
  assert.ok(Number(margin[1]) * 16 >= rowBottom + rowHeight, `a ${margin[1]}rem margin leaves the line under a row that ends ${rowBottom + rowHeight} px up`);
  // A margin for scrolling takes no room: the slot is still one line tall.
  assert.match(p, /className="h-6 truncate [^"]*leading-6"/);
  assert.doesNotMatch(p, /(?<![\w-])(?:mb|pb|my|py|min-h)-/, "room was added under the line, which moves Next");
});

test("the line is scrolled clear at the press, once, and never instead of the panel", () => {
  assert.match(QUIZ, /const verdictRow = useRef<HTMLParagraphElement>\(null\);/);
  // Only an answer given on this visit, while a question is up.
  assert.match(QUIZ, /const answeredLive = answeredHere && asking && selected !== null;/);
  const m = /useEffect\(\(\) => \{\s*if \(answeredLive && !explainBox\.current\) verdictRow\.current\?\.scrollIntoView\(\{ block: "nearest" \}\);\s*\}, \[answeredLive, current\]\);/.exec(QUIZ);
  assert.ok(m, "the line is not scrolled into view after an answer, or is scrolled while the panel is, or names its own motion");
  assert.equal(QUIZ.split("verdictRow.current").length - 1, 1, "something else moves the line, or focuses it");
  // The panel's own scroll is as it was.
  assert.match(QUIZ, /useEffect\(\(\) => \{\s*if \(missedHere\) explainBox\.current\?\.scrollIntoView\(\{ block: "nearest" \}\);\s*\}, \[missedHere, current\]\);/);
  // No scroll on this screen names a behaviour: globals.css turns smooth
  // scrolling off under prefers-reduced-motion, and an inline one would not ask.
  assert.doesNotMatch(QUIZ, /scrollIntoView\(\{[^}]*behavior/);
});
