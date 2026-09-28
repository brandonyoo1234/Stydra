/**
 * "Start studying" is on the screen when a streamed pack is saved, wherever
 * the student has scrolled.
 *
 * Measured at 390×844 and 320×568 before this: the pack saved 71 s in and
 * "Start studying" was in the page at once and on the screen never — the ready
 * banner's copy was five screens above the card being read, and the only other
 * copy was below the last card. The rule for when the bar at the foot rides the
 * bottom of the screen, and when it steps aside, is lib/study-bar.ts, tested
 * here; the page rendering it after the save and nowhere else is held below.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { barHides, isStuck, isTyping, navCovers } from "../lib/study-bar";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── The rule ───────────────────────────────────────────────────────────────

test("riding the bottom of the screen is told apart from sitting under the last card", () => {
  // Five screens above the foot of the page: stuck.
  assert.equal(isStuck(700, 4900), true);
  // At the foot, where it would be anyway: not stuck, and within a pixel of rounding.
  assert.equal(isStuck(637, 637), false);
  assert.equal(isStuck(636.5, 637), false);
});

test("while riding, it is on the screen unless its twin is, or a field has focus", () => {
  assert.equal(barHides({ stuck: true, twinOnScreen: false, typing: false }), false, "the bar hid with nothing to step aside for");
  assert.equal(barHides({ stuck: true, twinOnScreen: true, typing: false }), true, "two Start studying buttons in one glance");
  assert.equal(barHides({ stuck: true, twinOnScreen: false, typing: true }), true, "the bar sat on the keyboard");
});

test("at the foot of the page it is the last thing on it, and never hides", () => {
  for (const twinOnScreen of [false, true]) {
    for (const typing of [false, true]) {
      assert.equal(barHides({ stuck: false, twinOnScreen, typing }), false);
    }
  }
});

test("a keyboard is a field that types, not a button that happens to be an input", () => {
  assert.equal(isTyping(null), false);
  assert.equal(isTyping({ tagName: "TEXTAREA" }), true);
  assert.equal(isTyping({ tagName: "input", type: "text" }), true);
  assert.equal(isTyping({ tagName: "INPUT" }), true, "an input with no type is a text field");
  assert.equal(isTyping({ tagName: "INPUT", type: "date" }), true);
  assert.equal(isTyping({ tagName: "SELECT" }), true);
  assert.equal(isTyping({ tagName: "DIV", isContentEditable: true }), true);
  for (const type of ["button", "submit", "checkbox", "radio", "file"]) {
    assert.equal(isTyping({ tagName: "INPUT", type }), false, type);
  }
  assert.equal(isTyping({ tagName: "A" }), false);
  assert.equal(isTyping({ tagName: "BUTTON" }), false);
});

test("it rides above the tab bar and the consent strip, by what they measure", () => {
  // The tab bar measured 65 px at 390×844 — more than the 4rem its links take.
  assert.equal(navCovers(779, 844), 65);
  assert.equal(navCovers(null, 844), 0);
  assert.equal(navCovers(900, 844), 0, "a tab bar below the screen covers nothing");
});

// ── The component and the page ─────────────────────────────────────────────

const BAR = withoutComments(src("components/StartStudyingBar.tsx"));
const PAGE = withoutComments(src("app/upload/page.tsx"));

test("the bar is sticky to the bottom, above what is fixed there, and hides only by the rule", () => {
  assert.match(BAR, /className="sticky [^"]*"/, "the bar no longer rides the screen");
  assert.match(BAR, /bottom: `\$\{look\.below\}px`/);
  // Above the consent strip too, by the reserve the strip holds.
  assert.match(BAR, /\+ bottomReserved\(\);/);
  assert.match(BAR, /visibility: look\.hidden \? "hidden" : undefined/);
  assert.match(BAR, /const hidden = barHides\(\{ stuck, twinOnScreen, typing: isTyping\(document\.activeElement as HTMLElement \| null\) \}\);/);
  // Measured before paint, and again when the screen, keyboard or focus changes.
  assert.match(BAR, /useLayoutEffect\(/);
  for (const on of [/window\.addEventListener\("scroll", update/, /window\.visualViewport\?\.addEventListener\("resize", update\)/, /document\.addEventListener\("focusin", update\)/, /document\.addEventListener\("focusout", later\)/]) {
    assert.match(BAR, on);
  }
});

test("/upload puts the bar after the last card, only once the pack is saved", () => {
  assert.match(
    PAGE,
    /\{packId && !streaming && \(\s*<StartStudyingBar href=\{`\/pack\/\$\{packId\}\?study=1`\} label=\{t\("pack\.startStudying"\)\} twin=\{startStudying\} \/>\s*\)\}\s*<\/>\s*\)\}\s*<\/main>/,
    "the Start studying bar is not the last thing on the page, or shows before the save",
  );
  assert.match(PAGE, /<Link ref=\{startStudying\} href=\{`\/pack\/\$\{packId\}\?study=1`\}/, "the bar cannot see the ready banner's own button");
  // One bottom copy, not the old static row as well.
  assert.equal(PAGE.match(/\?study=1`\}/g)?.length, 2);
});
