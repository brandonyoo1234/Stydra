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
import { barHides, barLook, isStuck, isTyping, navCovers, type BarScene } from "../lib/study-bar";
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

// ── Everything the bar decides, from what it measures ─────────────────────

/** Arm A at 390×844, en, measured mid-pack after the save: the bar riding the tab bar. */
function scene(over: Partial<BarScene> = {}): BarScene {
  return {
    bar: { top: 709, bottom: 779, height: 70 },
    foot: { top: 5379, bottom: 5379, height: 0 },
    twin: { top: -7284, bottom: -7244, height: 40 },
    nav: { top: 779, bottom: 844, height: 65 },
    viewport: 844,
    reserve: 0,
    focused: { tagName: "BODY" },
    ...over,
  };
}

test("mid-pack after the save, with the ready banner screens above, Start studying is on the screen", () => {
  const look = barLook(scene());
  assert.equal(look.stuck, true, "the bar is not riding the screen");
  assert.equal(look.hidden, false, "the bar hid for a twin seven thousand pixels above the screen");
});

test("it steps aside only for a twin the student can see above it", () => {
  // The ready banner's button on the screen, above the bar: one of the two.
  assert.equal(barLook(scene({ twin: { top: 200, bottom: 240, height: 40 } })).hidden, true);
  // Cut by the top of the screen, still seen.
  assert.equal(barLook(scene({ twin: { top: -20, bottom: 20, height: 40 } })).hidden, true);
  // Gone off the top by a pixel: not seen.
  assert.equal(barLook(scene({ twin: { top: -40, bottom: 0, height: 40 } })).hidden, false);
  // Under the bar or below the screen, where the bar would be the one seen.
  assert.equal(barLook(scene({ twin: { top: 720, bottom: 760, height: 40 } })).hidden, false);
  assert.equal(barLook(scene({ twin: { top: 1200, bottom: 1240, height: 40 } })).hidden, false);
  // No twin, or one not drawn.
  assert.equal(barLook(scene({ twin: null })).hidden, false);
  assert.equal(barLook(scene({ twin: { top: 200, bottom: 200, height: 0 } })).hidden, false);
});

test("a sliver of the twin is not the twin: the bar stays until half of it can be seen", () => {
  // One pixel left under the top of the screen.
  assert.equal(barLook(scene({ twin: { top: -39, bottom: 1, height: 40 } })).hidden, false, "a 1 px sliver at the top hid the bar");
  // One pixel peeking over the bar's top edge (the bar's top is 709).
  assert.equal(barLook(scene({ twin: { top: 708, bottom: 748, height: 40 } })).hidden, false, "a 1 px sliver above the bar hid it");
  // Just short of half, at either edge: still the bar.
  assert.equal(barLook(scene({ twin: { top: -21, bottom: 19, height: 40 } })).hidden, false);
  assert.equal(barLook(scene({ twin: { top: 690, bottom: 730, height: 40 } })).hidden, false);
  // Half, at either edge: the twin is the one seen.
  assert.equal(barLook(scene({ twin: { top: -20, bottom: 20, height: 40 } })).hidden, true);
  assert.equal(barLook(scene({ twin: { top: 689, bottom: 729, height: 40 } })).hidden, true);
});

test("a field with focus takes it off the screen while it rides, and only then", () => {
  assert.equal(barLook(scene({ focused: { tagName: "TEXTAREA" } })).hidden, true);
  assert.equal(barLook(scene({ focused: { tagName: "BUTTON" } })).hidden, false);
  assert.equal(barLook(scene({ focused: null })).hidden, false);
});

test("it rides above the tab bar and the reserve the fixed bars hold, by what they measure", () => {
  assert.equal(barLook(scene()).below, 65, "the bar rides under the tab bar");
  assert.equal(barLook(scene({ reserve: 48 })).below, 113, "the bar rides under the consent strip");
  assert.equal(barLook(scene({ nav: null, reserve: 48 })).below, 48);
  assert.equal(barLook(scene({ nav: null })).below, 0);
  // 320×568, the tab bar measured the same 65 px.
  assert.equal(barLook(scene({ viewport: 568, nav: { top: 503, bottom: 568, height: 65 } })).below, 65);
});

test("at the foot of the page it sits under the last card, whatever else is true", () => {
  const foot = { bar: { top: 637, bottom: 707, height: 70 }, foot: { top: 707, bottom: 707, height: 0 } };
  for (const over of [{}, { twin: { top: 200, bottom: 240, height: 40 } }, { focused: { tagName: "TEXTAREA" } }]) {
    const look = barLook(scene({ ...foot, ...over }));
    assert.equal(look.stuck, false);
    assert.equal(look.hidden, false);
  }
});

// ── The component and the page ─────────────────────────────────────────────

const BAR = withoutComments(src("components/StartStudyingBar.tsx"));
const PAGE = withoutComments(src("app/upload/page.tsx"));

test("the bar is sticky to the bottom, above what is fixed there, and hides only by the rule", () => {
  assert.match(BAR, /className="sticky [^"]*"/, "the bar no longer rides the screen");
  assert.match(BAR, /bottom: `\$\{look\.below\}px`/);
  assert.match(BAR, /visibility: look\.hidden \? "hidden" : undefined/);
  // What it decides is barLook's, above; what it hands barLook is the real thing.
  const gather = /const \{ stuck, hidden, below \} = barLook\(\{([\s\S]*?)\}\);/.exec(BAR);
  assert.ok(gather, "the bar decides something outside barLook");
  for (const line of [
    "bar: el.getBoundingClientRect(),",
    "foot: end.getBoundingClientRect(),",
    "twin: twin.current?.getBoundingClientRect() ?? null,",
    'nav: nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null,',
    "viewport: window.innerHeight,",
    "reserve: bottomReserved(),",
    "focused: document.activeElement as HTMLElement | null,",
  ]) {
    assert.ok(gather[1].includes(line), `the bar no longer measures ${line}`);
  }
  assert.match(BAR, /const nav = document\.querySelector<HTMLElement>\("nav\.bottom-nav"\);/);
  assert.match(BAR, /setLook\(\(was\) => \(was\.stuck === stuck && was\.hidden === hidden && was\.below === below \? was : \{ stuck, hidden, below \}\)\);/);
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
  // One bottom copy, not the old static row as well: the ready banner's button
  // and the bar are the two for the pack on screen.
  assert.equal(PAGE.match(/href=\{`\/pack\/\$\{packId\}\?study=1`\}/g)?.length, 2);
  // The third is the saved-pack row over the EMPTY form after a reload or Back
  // (tests/last-saved-pack.test.ts) — never on screen with the other two.
  assert.equal(PAGE.match(/\?study=1`\}/g)?.length, 3);
  assert.match(PAGE, /href=\{`\/pack\/\$\{lastSaved\.packId\}\?study=1`\}/);
});
