/**
 * /upload brings the first flashcard on screen, once, unless the student has
 * taken the page themselves.
 *
 * Measured at 390×844 before this: the first card was in the page 40 seconds
 * after Generate and on the screen never — the Flashcards heading sat at
 * y≈2100, scrollY stayed 0, and the next thing the student saw move was
 * "Start studying" 72 seconds in. The rule is in lib/reveal-cards.ts and tested
 * as a function; the page asking it at the first card, once, is held below.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { MOVED_BY_HAND, revealsCards } from "../lib/reveal-cards";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PHONE = 844;

// ── The rule ───────────────────────────────────────────────────────────────

test("cards two screens down, nobody has scrolled: they come on screen", () => {
  assert.equal(revealsCards({ movedByHand: false, top: 2108, viewport: PHONE }), true);
  // Just below the middle is still below the middle.
  assert.equal(revealsCards({ movedByHand: false, top: PHONE / 2 + 1, viewport: PHONE }), true);
});

test("a student who has scrolled, swiped or pressed a key keeps the page", () => {
  assert.equal(revealsCards({ movedByHand: true, top: 2108, viewport: PHONE }), false);
});

test("cards already in the top half of the screen are not scrolled to", () => {
  // A wide screen with a short study guide: the first card is visible without
  // moving anything, and a jump would only shake the page.
  for (const top of [0, 120, PHONE / 2]) {
    assert.equal(revealsCards({ movedByHand: false, top, viewport: PHONE }), false, `jumped from ${top}`);
  }
  // Scrolled past them already: the section's top is above the viewport.
  assert.equal(revealsCards({ movedByHand: false, top: -400, viewport: PHONE }), false);
});

test("scrolling, swiping and the keyboard are all read as the student's hand", () => {
  assert.deepEqual([...MOVED_BY_HAND].sort(), ["keydown", "touchmove", "wheel"]);
});

// ── The page ───────────────────────────────────────────────────────────────

const PAGE = withoutComments(src("app/upload/page.tsx"));

test("the cards section is what gets scrolled to", () => {
  assert.match(
    PAGE,
    /<section ref=\{cardsRef\}[^>]*>\s*<h2[^>]*>\{t\("upload\.flashcardsHeading"\)\}<\/h2>/,
    "cardsRef is not on the Flashcards section",
  );
});

test("asked at the first card, once per run, whatever the answer", () => {
  const effect = /useEffect\(\(\) => \{\s*if \(!streaming \|\| flashcards\.length === 0 \|\| cardsAsked\.current\) return;([\s\S]*?)\}, \[streaming, flashcards\.length\]\);/.exec(PAGE);
  assert.ok(effect, "the first-card effect moved or asks at some other moment");
  const body = effect[1];
  const once = body.indexOf("cardsAsked.current = true;");
  const ask = body.indexOf("revealsCards(");
  const scroll = body.indexOf("scrollIntoView(");
  assert.ok(once !== -1, "nothing stops the question being asked again at card two, three, …");
  assert.ok(once < ask, "the once is only set when the answer is yes — a no gets asked again every card");
  assert.ok(ask !== -1 && ask < scroll, "the scroll does not ask the rule first");
  assert.match(body, /revealsCards\(\{ movedByHand: movedByHand\.current, top, viewport: window\.innerHeight \}\)/);
  assert.match(body, /\.scrollIntoView\(\{ behavior: scrollBehavior\(\), block: "start" \}\)/);
});

test("each run starts with the question unasked and the page untouched", () => {
  assert.match(
    PAGE,
    /const abandoned = \(\) => run !== runSeq\.current;\s*cardsAsked\.current = false;\s*movedByHand\.current = false;/,
    "a second run inherits the first run's answer or its scroll",
  );
});

test("the student's hand is only listened for while a pack is streaming in", () => {
  const effect = /useEffect\(\(\) => \{\s*if \(!streaming\) return;\s*const moved = \(\) => \{ movedByHand\.current = true; \};([\s\S]*?)\}, \[streaming\]\);/.exec(PAGE);
  assert.ok(effect, "nothing sets movedByHand");
  assert.match(effect[1], /for \(const kind of MOVED_BY_HAND\) window\.addEventListener\(kind, moved, \{ passive: true \}\);/);
  assert.match(effect[1], /return \(\) => \{ for \(const kind of MOVED_BY_HAND\) window\.removeEventListener\(kind, moved\); \};/);
});
