/**
 * The upgrade nudge's X closes the nudge when it is pressed.
 *
 * It did not. The X is `absolute` in the card's corner and the row holding the
 * heading, the body and the buy button came after it in the markup and is
 * `relative`. Two positioned boxes with no z-index are painted in the order
 * they are written, so the row lay on top of the button, and the `pr-6` that
 * keeps the heading out from under the X is padding of that row's own column:
 * the clear space around the glyph was the box that covered it. Measured on
 * main in headless Chrome (free plan, 32 packs): the button is 27x36, and
 * `document.elementFromPoint` at its centre answered `div.flex-1.min-w-0.pr-6`;
 * 105 of 234 points inside the button belonged to it at 390 wide and 145 at
 * 1280, the ones the column's padding did not reach. A touch at the centre left
 * the card up and wrote no dismissal. Tab and Enter worked, which is why
 * nothing that walks the keyboard ever saw it.
 *
 * This is the one card on the home screen that asks for money, and the control
 * a student reaches for when the answer is "not now".
 *
 * There is no DOM in this suite, so the three things that made it true in the
 * browser are read from the source: the button is layered above the row (or
 * written after it), nothing in the row is layered back over it, and the
 * region that answers a press adds up to 44px each way without reaching past
 * the card's edge or over the heading's column.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const REL = "components/UpgradeNudge.tsx";
const SOURCE = withoutComments(src(REL));

/** Tailwind's spacing unit, in px. */
const SP = 4;
/** What both phone platforms ask of a control. */
const THUMB = 44;

/** The opening tag of the first `<name` at or after `from`, and where it starts. */
function open(name: string, from: number): { at: number; text: string } {
  const at = SOURCE.indexOf(`<${name}`, from);
  assert.ok(at >= 0, `${REL}: no <${name}> after index ${from}`);
  return { at, text: tag(SOURCE, at) };
}

const classOf = (text: string) => /className="([^"]*)"/.exec(text)?.[1] ?? "";
const has = (cls: string, name: string) => cls.split(/\s+/).includes(name);

/** `z-10` → 10, `z-[5]` → 5; 0 when the class sets none. */
function layer(cls: string): number {
  const m = /(?<![\w:-])z-\[?(\d+)\]?(?![\w-])/.exec(cls);
  return m ? Number(m[1]) : 0;
}

/** A spacing utility's px: `p-1.5` → 6, `right-3` → 12. */
function space(cls: string, prefix: string): number | null {
  const m = new RegExp(`(?<![\\w:-])${prefix}-([\\d.]+)(?![\\w-])`).exec(cls);
  return m ? SP * parseFloat(m[1]) : null;
}

/** How far the `::after` region reaches past the box on one side, in px. */
function reach(cls: string, side: "left" | "right" | "top" | "bottom"): number {
  const axis = side === "left" || side === "right" ? "x" : "y";
  for (const name of [side, `inset-${axis}`, "inset"]) {
    const m = new RegExp(`(?<![\\w-])after:-${name}-\\[([\\d.]+)px\\](?![\\w-])`).exec(cls);
    if (m) return parseFloat(m[1]);
  }
  return 0;
}

// The card, and inside it the X: the button that carries the dismiss label.
const LABEL = 'aria-label={t("common.dismiss")}';
const labelAt = SOURCE.indexOf(LABEL);
assert.ok(labelAt >= 0, `${REL}: no control labelled common.dismiss`);
const xAt = SOURCE.lastIndexOf("<button", labelAt);
const x = { at: xAt, text: tag(SOURCE, xAt) };
assert.ok(x.text.includes(LABEL), `${REL}: the dismiss label is not on a <button>`);
const X = classOf(x.text);

const cardAt = SOURCE.lastIndexOf("<div", xAt);
const CARD = classOf(tag(SOURCE, cardAt));

// The content row: the `relative` div that holds the heading.
const headingAt = SOURCE.indexOf('t("nudge.heading"');
assert.ok(headingAt >= 0, `${REL}: no nudge.heading`);
const column = (() => {
  const at = SOURCE.lastIndexOf("<div", headingAt);
  return { at, cls: classOf(tag(SOURCE, at)) };
})();
const row = (() => {
  const at = SOURCE.lastIndexOf("<div", column.at - 1);
  return { at, cls: classOf(tag(SOURCE, at)) };
})();

test("the nudge's X is painted above the row that holds its heading", () => {
  assert.ok(has(X, "absolute"), `the X is no longer absolute, so this file's arithmetic is about another layout: ${X}`);
  assert.ok(has(CARD, "relative"), `the card is not positioned, so the X is placed against something else: ${CARD}`);

  const after = x.at > row.at;
  if (has(row.cls, "relative") || layer(row.cls) > 0) {
    assert.ok(
      after || layer(X) > layer(row.cls),
      "The content row is positioned and written after the X, so it is painted over the X and takes " +
        `every press its column's padding reaches. Give the X a z-index above the row's, or write it after the row.\n` +
        `  X:   ${X}\n  row: ${row.cls}`,
    );
  }
});

test("nothing inside the nudge is layered back over its X", () => {
  // A z-index anywhere in the card at or above the X's puts that box over it
  // again wherever the two meet. The X's own tag is the one exception.
  const end = SOURCE.indexOf("\n  );\n}", cardAt);
  assert.ok(end > cardAt, `${REL}: could not find the end of the card's markup`);
  const body = SOURCE.slice(cardAt, x.at) + SOURCE.slice(x.at + x.text.length, end);
  const mine = layer(X);
  for (const m of body.matchAll(/className="([^"]*)"/g)) {
    const theirs = layer(m[1]);
    assert.ok(
      x.at > row.at ? theirs === 0 : theirs < mine,
      `A box in the nudge carries z-${theirs}, which is not under the X's z-${mine}: ${m[1]}`,
    );
  }
});

test("the X answers a 44px press and its region stays on the card and off the heading", () => {
  const glyph = Number(/size=\{(\d+)\}/.exec(SOURCE.slice(x.at, SOURCE.indexOf("</button>", x.at)))?.[1] ?? NaN);
  const pad = space(X, "p");
  assert.ok(Number.isFinite(glyph) && pad !== null, `the X is no longer a padded icon: ${X}`);
  const box = glyph + 2 * pad;

  const left = reach(X, "left"), right = reach(X, "right"), up = reach(X, "top"), down = reach(X, "bottom");
  if (left + right + up + down > 0) {
    assert.ok(has(X, "after:absolute"), `the X's region is inset from nothing without after:absolute: ${X}`);
    assert.ok(/(?<![\w-])after:content-\[''\](?![\w-])/.test(X), `the X's ::after has no content, so it has no box: ${X}`);
  }

  assert.ok(left + box + right >= THUMB, `the X answers ${left + box + right}px across (${left} + ${box} + ${right}): ${X}`);
  // The button's height is its line box, not the glyph's: 36px in Chrome at
  // every width measured, which is at least the glyph and its padding.
  assert.ok(up + box + down + 9 >= THUMB, `the X answers about ${up + 36 + down}px down: ${X}`);

  // Right and up: `overflow-hidden` on the card ends the region at its edge,
  // so anything claimed past it is not there to press.
  assert.ok(has(CARD, "overflow-hidden"), `the card no longer clips, so the X's region can leave it: ${CARD}`);
  const fromRight = space(X, "right"), fromTop = space(X, "top");
  assert.ok(fromRight !== null && fromTop !== null, `the X is not placed from the top right: ${X}`);
  assert.ok(right <= fromRight, `the X's region reaches ${right}px right and the card ends ${fromRight}px away: ${X}`);
  assert.ok(up <= fromTop, `the X's region reaches ${up}px up and the card ends ${fromTop}px away: ${X}`);

  // Left: the heading's column ends `pr` inside the card's padding. The X and
  // its region have to fit in what that leaves, at the narrowest padding the
  // card has (`p-5`; `sm:p-6` is roomier), or a press on the end of the
  // heading's line closes the card.
  const cardPad = space(CARD, "p"), keep = space(column.cls, "pr");
  assert.ok(cardPad !== null && keep !== null, `the card's padding or the column's pr is gone: ${CARD} / ${column.cls}`);
  const room = cardPad + keep;
  assert.ok(
    fromRight + box + left <= room,
    `the X's region ends ${fromRight + box + left}px from the card's edge and the heading's column ends ${room}px from it: ${X}`,
  );
  // The glyph itself stays out of the column too, which is what `pr-6` is for.
  assert.ok(fromRight + pad + glyph <= room, `the glyph ends ${fromRight + pad + glyph}px in and the heading's column ${room}px in`);
});

test("the X still closes through the one dismiss the nudge has", () => {
  assert.ok(/onClick=\{dismiss\}/.test(x.text), `the X no longer calls dismiss: ${x.text}`);
  const later = open("button", SOURCE.indexOf("</button>", x.at));
  assert.ok(/onClick=\{dismiss\}/.test(later.text), `"Maybe later" no longer calls dismiss: ${later.text}`);
});
