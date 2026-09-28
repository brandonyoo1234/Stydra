/**
 * The row a student is reading on /upload stays on its pixel while the pack is
 * written above it.
 *
 * Measured at 390×844 with scroll anchoring off (WebKit and the Instagram
 * webview have none) before this: at stream end the "writing…" banner was
 * swapped for the taller "ready" banner and the card being read dropped 268 px;
 * with the cards streamed before the steps, every step pushed the card being
 * read another ~320 px down until it was gone. The rule is in
 * lib/hold-place.ts and tested here against a model page; the page and the hook
 * asking it at every commit are held below.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { driftOf, HOLD_ATTR, HOLD_CARD, HOLD_ROW, pickPlace, SETTLE_MS, type Holdable, type View } from "../lib/hold-place";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── A model page: rows at document positions, a screen over them ───────────

type Row = Holdable & { name: string; docTop: number; height: number };

function page(innerHeight = 844) {
  const view: View = { scrollY: 0, innerHeight };
  const rows: Row[] = [];
  const add = (name: string, docTop: number, height: number): Row => {
    const row: Row = {
      name, docTop, height, isConnected: true,
      getBoundingClientRect() {
        const top = row.docTop - view.scrollY;
        return { top, bottom: top + row.height, height: row.height };
      },
    };
    rows.push(row);
    return row;
  };
  /** Everything at or below `from` in the document moves down by `by`. */
  const grow = (from: number, by: number) => { for (const r of rows) if (r.docTop >= from) r.docTop += by; };
  /** What the page does after a commit: put the held row back. */
  const hold = (held: ReturnType<typeof pickPlace<Row>>) => { view.scrollY += driftOf(held, view.scrollY); };
  return { view, add, grow, hold };
}

const screenTop = (r: Row, view: View) => r.docTop - view.scrollY;

// ── The rule ───────────────────────────────────────────────────────────────

test("the banner swap at stream end: the card being read does not move", () => {
  const p = page();
  // Main, measured: the reader is on card 0 at y=460 after w23 brought it on screen.
  const steps = [0, 1, 2, 3, 4].map((i) => p.add(`step${i}`, 700 + i * 300, 280));
  const cards = [0, 1, 2, 3].map((i) => p.add(`card${i}`, 5854 + i * 190, 180));
  p.view.scrollY = 5394;
  const before = screenTop(cards[0], p.view);
  const held = pickPlace(cards, steps, p.view, false);
  assert.equal(held?.el, cards[0]);
  // The ready banner is 268 px taller than the writing one, at the top of the page.
  p.grow(0, 268);
  assert.equal(screenTop(cards[0], p.view) - before, 268, "the model does not reproduce the jump");
  p.hold(held);
  assert.equal(screenTop(cards[0], p.view), before, "the card moved when the banner swapped");
});

test("cards first, then steps written above them: the card stays on screen", () => {
  const p = page();
  const steps: Row[] = [];
  const cards = [0, 1, 2].map((i) => p.add(`card${i}`, 471 + i * 190, 180));
  let stepsEnd = 300;
  for (let i = 0; i < 5; i++) {
    const held = pickPlace(cards, steps, p.view, false);
    assert.ok(held, `no card held before step ${i}`);
    const before = screenTop(held.el, p.view);
    p.grow(stepsEnd, 318);
    steps.push(p.add(`step${i}`, stepsEnd, 318));
    stepsEnd += 318;
    p.hold(held);
    assert.equal(screenTop(held.el, p.view), before, `step ${i} pushed the card being read`);
  }
  assert.ok(screenTop(cards[0], p.view) < 844, "the card left the screen");
});

test("the student's own scroll is never undone", () => {
  const p = page();
  const cards = [0, 1, 2, 3, 4, 5].map((i) => p.add(`card${i}`, 3000 + i * 190, 180));
  p.view.scrollY = 2600;
  const held = pickPlace(cards, [], p.view, false);
  // Up 700 by hand, before the next commit: that is not drift.
  p.view.scrollY -= 700;
  assert.equal(driftOf(held, p.view.scrollY), 0);
  p.view.scrollY += 1500;
  assert.equal(driftOf(held, p.view.scrollY), 0);
});

test("a card on screen is held before a step or concept", () => {
  const p = page();
  const step = p.add("step", 900, 300);
  const card = p.add("card", 1300, 180);
  p.view.scrollY = 800;
  assert.equal(pickPlace([card], [step], p.view, false)?.el, card);
});

test("a student who scrolled up to read a step keeps it, with a card on screen below it", () => {
  // Arm B at 390×844, measured: cards first, then the steps; at 34 s the reader
  // wheels up so step 0 sits at y=120 and card 0 is still on screen below it,
  // and the concepts then land between them. Held on the card, step 0 went
  // 120 → −199 in one commit and on up to −4,285 while the pack finished.
  const p = page();
  const steps = [0, 1].map((i) => p.add(`step${i}`, 400 + i * 318, 300));
  const cards = [0, 1, 2].map((i) => p.add(`card${i}`, 1100 + i * 190, 180));
  p.view.scrollY = 280;
  const step = steps[0];
  assert.equal(screenTop(step, p.view), 120);
  assert.ok(screenTop(cards[0], p.view) > 120 && screenTop(cards[0], p.view) < 844, "card 0 is not on screen below the step");
  // Not by hand, the card is what w23 brought on screen, and it is held.
  assert.equal(pickPlace(cards, steps, p.view, false)?.el, cards[0]);
  // By hand, what they steered to is.
  let concepts = 1040;
  for (let i = 0; i < 6; i++) {
    const held = pickPlace(cards, steps, p.view, true);
    assert.equal(held?.el, step, `the step being read was not the row held before concept ${i}`);
    p.grow(concepts, 319);
    concepts += 319;
    p.hold(held);
    assert.equal(screenTop(step, p.view), 120, `concept ${i} slid the step being read`);
  }
  assert.equal(p.view.scrollY, 280, "the page scrolled with no hand on it");
});

test("by hand, the row highest on the screen is held, card or step", () => {
  const p = page();
  const step = p.add("step", 900, 300);
  const card = p.add("card", 1300, 180);
  p.view.scrollY = 1000;
  // The step is cut by the top of the screen and still the one being read.
  assert.equal(pickPlace([card], [step], p.view, true)?.el, step);
  p.view.scrollY = 1250;
  assert.equal(pickPlace([card], [step], p.view, true)?.el, card, "a step scrolled off the top was held");
  // At the very top, by hand or not, the banner is read and no step is held.
  const q = page();
  const s0 = q.add("step", 400, 300);
  const c0 = q.add("card", 800, 180);
  assert.equal(pickPlace([c0], [s0], q.view, true)?.el, c0);
  assert.equal(pickPlace([], [s0], q.view, true), null);
});

test("no card on screen and scrolled: the step being read is held", () => {
  const p = page();
  const step = p.add("step", 1000, 300);
  const card = p.add("card", 4000, 180);
  p.view.scrollY = 900;
  const held = pickPlace([card], [step], p.view, false);
  assert.equal(held?.el, step);
  p.grow(0, 268);
  p.hold(held);
  assert.equal(screenTop(step, p.view), 100);
});

test("at the very top with no card on screen, nothing is held and the page grows below the banner", () => {
  const p = page();
  const step = p.add("step", 400, 300);
  const card = p.add("card", 4000, 180);
  assert.equal(pickPlace([card], [step], p.view, false), null);
  assert.equal(driftOf(null, 0), 0);
});

test("a row that left the page, or moved under a pixel, is not scrolled for", () => {
  const p = page();
  const card = p.add("card", 1000, 180);
  p.view.scrollY = 700;
  const held = pickPlace([card], [], p.view, false);
  card.docTop += 0.6;
  assert.equal(driftOf(held, p.view.scrollY), 0);
  card.docTop += 50;
  card.isConnected = false;
  assert.equal(driftOf(held, p.view.scrollY), 0);
});

test("the hold outlasts the stream long enough for the ready banner, and no longer", () => {
  assert.ok(SETTLE_MS >= 1000 && SETTLE_MS <= 5000, `SETTLE_MS ${SETTLE_MS}`);
});

// ── The hook and the page ──────────────────────────────────────────────────

const HOOK = withoutComments(src("lib/use-hold-place.ts"));
const PAGE = withoutComments(src("app/upload/page.tsx"));

test("every commit while holding puts the held row back, before paint", () => {
  const effect = /useLayoutEffect\(\(\) => \{([\s\S]*?)\}\);/.exec(HOOK);
  assert.ok(effect, "the hold no longer runs in a layout effect after every commit");
  const body = effect[1];
  const drift = body.indexOf("const dy = driftOf(held.current, window.scrollY);");
  const scroll = body.indexOf("if (dy !== 0) scrollNow(dy);");
  const pick = body.indexOf("held.current = place(byHand.current);");
  assert.ok(drift !== -1 && scroll > drift, "the drift is measured but never scrolled for");
  assert.ok(pick > scroll, "the row is re-picked before it is put back");
  assert.match(HOOK, /html\.style\.scrollBehavior = "auto";\s*window\.scrollTo\(0, window\.scrollY \+ dy\);/, "the correction glides under the page's smooth scrolling");
});

test("the hook reads a hand on the page the way w23 does, from the stream's start", () => {
  assert.match(HOOK, /import \{ MOVED_BY_HAND \} from "\.\/reveal-cards";/);
  assert.match(HOOK, /const hand = \(\) => \{ byHand\.current = true; \};/);
  assert.match(HOOK, /for \(const kind of MOVED_BY_HAND\) window\.addEventListener\(kind, hand, \{ passive: true \}\);/);
  assert.match(HOOK, /if \(!was\.current\.streaming && streaming\) byHand\.current = false;/, "a hand from the last run carries into this one");
  assert.match(HOOK, /return pickPlace\(cards, rows, window, byHand\);/);
  assert.equal(HOOK.match(/held\.current = place\(byHand\.current\);/g)?.length, 2, "a pick ignores the hand");
});

test("the hook is the only thing holding while it holds, so Chrome's anchoring does not double it", () => {
  assert.match(HOOK, /html\.style\.overflowAnchor = "none";/);
  assert.match(HOOK, /html\.style\.overflowAnchor = "";/);
});

test("/upload holds while the results show, and marks what may be held", () => {
  assert.match(PAGE, /useHoldPlace\(\{ showing: hasContent \|\| streaming, streaming, saved \}\);/);
  assert.equal(HOLD_ATTR, "data-hold");
  const cards = /\{flashcards\.map\(\(card, i\) => \(\s*<div key=\{i\} className="py-3" \{\.\.\.\{ \[HOLD_ATTR\]: HOLD_CARD \}\}>/;
  const steps = /\{studyGuide\.map\(\(step, i\) => \(\s*<div key=\{i\} className="py-4" \{\.\.\.\{ \[HOLD_ATTR\]: HOLD_ROW \}\}>/;
  const concepts = /\{keyConcepts\.map\(\(concept, i\) => \(\s*<div key=\{i\} className="py-3" \{\.\.\.\{ \[HOLD_ATTR\]: HOLD_ROW \}\}>/;
  assert.match(PAGE, cards, "the card rows are not marked as cards");
  assert.match(PAGE, steps, "the step rows are not marked");
  assert.match(PAGE, concepts, "the concept rows are not marked");
  assert.notEqual(HOLD_CARD, HOLD_ROW);
});
