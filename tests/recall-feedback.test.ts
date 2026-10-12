/**
 * Write mode gives the feedback the quiz and the study screen give.
 *
 * It was the one study surface with none: a typed answer graded Correct drew
 * a static panel, the bar jumped, the next card cut in, and five right in a
 * row was said nowhere. The arithmetic of the run is in tests/study-fx.test.ts.
 * These are the mounts, read from the screen's own source because there is no
 * DOM here to type an answer into: each class is on the element that has to
 * carry it, the badge is fed the verdicts in order and sits outside the keyed
 * card, and none of it is something Next waits for.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { recallMilestone } from "../lib/study-deck";

const PAGE = withoutComments(readFileSync(join(import.meta.dirname, "../app/pack/[id]/page.tsx"), "utf8"));
const CSS = withoutCssComments(readFileSync(join(import.meta.dirname, "../app/globals.css"), "utf8"));

/** One top-level component of the study screen, from its `function` to the next. */
function component(name: string): string {
  const at = PAGE.indexOf(`\nfunction ${name}(`);
  assert.ok(at > 0, `${name} is gone from the study screen`);
  const end = PAGE.indexOf("\nfunction ", at + 1);
  assert.ok(end > at, `${name} is the last function in the file: this slice would run to its end`);
  return PAGE.slice(at, end);
}

const RECALL = component("RecallMode");

/** The opening tag that contains `needle`, whole. */
function tagWith(source: string, needle: string): string {
  const at = source.indexOf(needle);
  assert.ok(at > 0, `nothing in the source reads ${needle}`);
  const open = source.lastIndexOf("<", at);
  // An arrow's `>` and one inside braces are not the tag's end.
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0 && source[i - 1] !== "=") return source.slice(open, i + 1);
  }
  throw new Error(`the tag holding ${needle} never closes`);
}

test("Write mode's progress bar eases to its new width", () => {
  // The width itself is tests/quiz-progress.test.ts's: a card counts the
  // moment it has a verdict. This is only that the bar travels there.
  const bar = tagWith(RECALL, "((current + (result ? 1 : 0)) / total) * 100");
  assert.match(bar, /className="[^"]*\bstudy-fx-fill\b/, "the bar jumps: it has no study-fx-fill");
});

test("each Write-mode card rises in, on the wrapper keyed by the card", () => {
  const card = tagWith(RECALL, "key={current}");
  assert.match(card, /className="[^"]*\bstudy-fx-card-in\b/);
});

test("the run badge is in Write mode, fed the verdicts in order, and outside the keyed card", () => {
  const badge = tagWith(RECALL, "<StreakBadge");
  assert.match(badge, /run=\{verdictRun\(marks\)\}/);
  assert.match(badge, /labelKey="review\.inARow"/);
  assert.match(badge, /\blive=\{runLive\}/);
  // Every graded answer joins the list where it is recorded, and an ungraded
  // one joins as null when the student walks past it.
  const record = RECALL.slice(RECALL.indexOf("function record(v: Verdict) {"), RECALL.indexOf("const check = useSingleFlight"));
  assert.match(record, /setMarks\(\(m\) => \[\.\.\.m, v\]\);\s*setRunLive\(true\);/);
  assert.match(RECALL, /function next\(\) \{\s*if \(result && result\.verdict === null\) setMarks\(\(m\) => \[\.\.\.m, null\]\)/);
  const restart = RECALL.slice(RECALL.indexOf("function restart() {"), RECALL.indexOf("if (!card) return null;"));
  assert.match(restart, /setMarks\(\[\]\);/);
  // The badge is positioned by the card's box, and is not remounted by Next.
  const keyed = RECALL.indexOf("key={current}");
  const at = RECALL.indexOf("<StreakBadge");
  const box = RECALL.lastIndexOf('<div className="relative w-full max-w-xl">', keyed);
  assert.ok(box > 0 && box < keyed && keyed < at, "the badge needs a positioned, unkeyed box around the keyed card");
  // A pause resumed has no press of this moment to act out.
  assert.match(RECALL, /setPaused\(false\); setRunLive\(false\);/);
});

test("the verdict rises in whatever it is, and pops or shakes on a box of its own", () => {
  const panel = tagWith(RECALL, "verdictFx(result.verdict)");
  assert.doesNotMatch(panel, /study-fx-reveal/, "one element carries one animation: the reveal would replace the pop");
  const before = RECALL.slice(0, RECALL.indexOf(panel)).trimEnd();
  assert.ok(before.endsWith('<div className="study-fx-reveal mt-4">'), "the verdict panel's parent is the box that rises in");
  const tick = tagWith(RECALL, "name={vs.icon}");
  assert.match(tick, /className="study-fx-check"/, "the tick is drawn, as the quiz's is");
  // The tick only draws under a Correct panel, so Not quite's cross is still.
  assert.match(CSS, /\.study-fx-correct \.study-fx-check path\s*\{\s*animation:/);
  assert.doesNotMatch(CSS, /\.study-fx-wrong \.study-fx-check/);
});

test("the verdict is still one live region, and the feedback is inside it", () => {
  assert.equal(RECALL.split('role="status"').length - 1, 1);
  assert.ok(RECALL.indexOf('role="status"') < RECALL.indexOf("verdictFx(result.verdict)"));
});

test("Write mode's finish icon lands as the study screen's does", () => {
  assert.match(tagWith(RECALL, 'name={done ? "brain" : "clock"}'), /className="[^"]*\bstudy-fx-land\b/);
});

test("halfway and the last card are said in the tally's slot, which is sized for all three", () => {
  assert.match(RECALL, /const milestone = showSummary \? null : recallMilestone\(current, total\);/, "the lines are read off the card on screen");
  assert.doesNotMatch(RECALL, /deckMilestone\(/, "Write mode counts a graded card as passed while it is still on screen");
  const slot = RECALL.slice(RECALL.indexOf('<span className="tnum grid'), RECALL.indexOf("study-fx-fill"));
  assert.equal(slot.split('aria-hidden="true" className="invisible col-start-1 row-start-1"').length - 1, 3, "three sizers share the cell");
  assert.match(slot, /milestone \? \(\s*<span key=\{milestone\} className="study-fx-reveal col-start-1 row-start-1">/);
  assert.match(slot, /\{tally\.correct\} <Icon name="check"/, "the tally stays, and is what the slot reads between the two lines");
  assert.match(slot, /<span className="sr-only">\{t\("pack\.correct"\)\}<\/span>/);
});

/**
 * "Last card" was said over the second-to-last one. Write mode keeps a graded
 * card on screen, and the header counted it as passed the moment it had a
 * verdict: "21 / 22" beside "Last card", above a button reading Next card, and
 * on a deck of two the moment card 1 was graded. Whether the card is graded is
 * not an input any more, so every card reads the same before and after it.
 */
test("Last card is said on the last card and on no other, graded or not", () => {
  for (const total of [2, 3, 5, 6, 7, 22, 40]) {
    const said = Array.from({ length: total }, (_, current) => recallMilestone(current, total));
    assert.equal(said[total - 1], "last", `${total} cards: the last one is not called the last`);
    assert.deepEqual(said.flatMap((m, i) => (m === "last" ? [i] : [])), [total - 1], `${total} cards: Last card is said somewhere else`);
    assert.notEqual(said[total - 2], "last", `${total} cards: said over the second-to-last card`);
  }
  assert.equal(recallMilestone(0, 1), null, "a deck of one has no last card to announce");
});

test("Halfway there is said on the first card past the middle, from six cards up", () => {
  const at = (total: number) => Array.from({ length: total }, (_, current) => recallMilestone(current, total)).indexOf("halfway");
  // 22 cards: eleven behind, on arriving at the twelfth.
  assert.equal(at(22), 11);
  assert.equal(at(7), 4);
  assert.equal(at(6), 3);
  assert.equal(at(5), -1);
  assert.equal(recallMilestone(0, 22), null, "the first card opens on the tally");
});

/**
 * Both session headers on a 320px phone. The row had no gap and nothing in it
 * was allowed to give, so French's Exit broke onto two lines, 52px tall, with
 * the mode label touching it. Measured in a browser for the commit; pinned
 * here so the four classes that fixed it are not tidied away on one row.
 */
for (const [name, source] of [["StudyMode", component("StudyMode")], ["RecallMode", RECALL]] as const) {
  test(`${name}'s header keeps Exit on one line and a gap either side of the mode label`, () => {
    const exit = tagWith(source, 'onClick={exit} className="btn-ghost');
    assert.match(exit, /\bwhitespace-nowrap\b/, "Exit wraps in the longer languages");
    assert.match(exit, /\bshrink-0\b/, "Exit is squeezed by the label beside it");
    assert.match(exit, /\bpx-3\b.*\bsm:px-4\b/, "Exit pays for the gap on a phone and is as it was from sm up");

    const row = source.slice(0, source.indexOf(exit)).trimEnd();
    const rowTag = row.slice(row.lastIndexOf("<div"));
    assert.match(rowTag, /className="flex items-center justify-between gap-3 px-6 py-4"/, "the row's gap is its own, 12px");

    const after = source.slice(source.indexOf(exit) + exit.length);
    const middle = after.slice(after.indexOf("<div"), after.indexOf(">", after.indexOf("<div")) + 1);
    assert.match(middle, /\bmin-w-0\b/, "the middle column is the part that gives");
    assert.match(middle, /\btext-center\b/, "and stays centred when its label wraps");

    const slot = tagWith(after, 'className="tnum grid');
    assert.match(slot, /\bshrink-0\b/);
    assert.match(slot, /\bwhitespace-nowrap\b/);
    assert.match(slot, /\bjustify-items-end\b/, "the sizer grid is as it was");
  });
}

test("none of the feedback is something Next waits for", () => {
  const next = RECALL.slice(RECALL.indexOf("function next() {"), RECALL.indexOf("function restart() {"));
  assert.ok(next.length > 0);
  assert.doesNotMatch(next, /await|setTimeout|requestAnimationFrame|animationend/);
  assert.doesNotMatch(RECALL, /onAnimationEnd|onTransitionEnd/);
});
