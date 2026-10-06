/**
 * The study screen's controls, as a thumb meets them, and its keyboard hints,
 * shown only where there is a keyboard.
 *
 * Measured in Chrome with Instagram's user agent at 390 wide before this: the
 * pack page's Prev and Next drew 39px, the three ratings 42 (62 at 320, where
 * the shortcut numeral wrapped each label onto a second line), and the × on
 * the "open this in your browser" strip 32 × 32. Both phone platforms ask for
 * 44. The region grows to meet it, with globals.css's `.tap` and its
 * variants: the sums below are those classes' insets added to the boxes the
 * classes draw.
 *
 * The boxes have changed since, and the sums follow them. The ratings are
 * stored as hard / medium / easy and read Forgot / Got it / Easy on screen.
 * Each is a 44px box now (`min-h-11`), the height of the Prev and Next it
 * takes the place of, because at 42 the card above moved a pixel on every
 * flip (tests/pack-study-finish.test.ts); `tap-y` still grows the tap past
 * the box, up and down only.
 *
 * "Press 1 · 2 · 3 to rate" and "← → to navigate · Space to flip" are a line
 * nobody on a phone can act on, and the numerals in the rating buttons are
 * the same instruction again. `.key-hint` hides them unless the pointer can
 * hover and is fine.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, tag } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { insetOf, tapRegion, VARIANTS } from "./tap-area";

const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
const REVIEW = withoutComments(src("components/ReviewSession.tsx"));
const HINT = withoutComments(src("components/BrowserHint.tsx"));
const CSS = withoutCssComments(src("app/globals.css"));

// Tailwind's `text-sm` is 14px on a 20px line; `.btn-glow` and `.btn-ghost`
// set their own line-height, pinned below, which is why a `text-sm` ghost
// button is 36.8px inside its border and not 40.
const TEXT_SM = { size: 14, line: 20 };
const PY_2_5 = 10;
const MIN_H_11 = 44;
const H_8 = 32;

/** The literal className on the tag that opens at `at`. */
function classAt(source: string, at: number): string {
  assert.ok(at >= 0, "the element is gone");
  const cls = /className="([^"]*)"/.exec(tag(source, at))?.[1];
  assert.ok(cls !== undefined, `no literal className: ${tag(source, at)}`);
  return cls;
}

/** The `<button …>` whose opening tag holds `marker`, and what it wraps. */
function button(source: string, marker: string): { open: string; cls: string; body: string } {
  const at = source.indexOf(marker);
  assert.ok(at >= 0, `${marker} is gone`);
  const start = source.lastIndexOf("<button", at);
  const open = tag(source, start);
  const body = source.slice(start + open.length, source.indexOf("</button>", start));
  return { open, cls: classAt(source, start), body };
}

const has = (cls: string, name: string) => cls.split(/\s+/).includes(name);
/** The variant a `.tap` control carries, or `tap` itself. */
const variantOf = (cls: string) => cls.split(/\s+/).find((c) => VARIANTS.includes(c)) ?? "tap";

const RATINGS = ["hard", "medium", "easy"] as const;

test("Hard, Medium and Easy answer 44px up and down and none of them reaches its neighbour", () => {
  const buttons = RATINGS.map((r) => button(PACK, `onClick={() => handleRate("${r}")}`));
  for (const { open, cls } of buttons) {
    // The box: 10px of padding each side of a 20px line, inside a 1px border,
    // which is 42 — and `min-h-11` lifts it to the 44 of the Prev and Next it
    // takes the place of, so the card above does not move on a flip
    // (tests/pack-study-finish.test.ts). A btn-* class or a leading-* would
    // change the line; any other stated height would change the box.
    for (const c of ["py-2.5", "text-sm", "min-h-11"]) assert.ok(has(cls, c), `a rating button lost ${c}: ${cls}`);
    assert.doesNotMatch(cls, /(?:^|\s)(?:btn-|leading-|min-h-(?!11(?:\s|$))|h-\d)/, `a rating button's box changed: ${cls}`);
    assert.match(open, /border: [`"]1px solid /, "a rating button's border is no longer 1px");
    const region = tapRegion(cls, Math.max(2 * PY_2_5 + TEXT_SM.line, MIN_H_11 - 2), 0);
    assert.ok(region.h >= 44, `a rating button answers ${region.h}px high: ${cls}`);
  }

  // Sideways, the three sit `gap-2` apart below `sm`, and the gap answers
  // nothing. A region reaches its inset past the padding box, which is 1px
  // inside the border, so any inset past 0 puts one rating's tap in the space
  // beside the next: with `.tap`'s 8 on both, 7px each way across an 8px gap,
  // they overlap and the one painted later takes the other's; with 8 on one
  // alone, a thumb 1px short of Medium rates the card Hard. Three answers to
  // one question are the controls where a near miss must not count.
  const row = classAt(PACK, PACK.lastIndexOf("<div", PACK.indexOf('handleRate("hard")')));
  assert.match(row, /(?<![\w:-])gap-2\b/, `the rating row's gap changed: ${row}`);
  for (const [i, { cls }] of buttons.entries()) {
    const { left, right } = insetOf(variantOf(cls));
    assert.ok(left - 1 <= 0 && right - 1 <= 0, `${RATINGS[i]} reaches ${left - 1}px left and ${right - 1}px right into the gap beside it: ${cls}`);
  }
});

test("Prev and Next answer 44px both ways", () => {
  assert.match(CSS, /\.btn-ghost\s*\{[^}]*line-height:\s*1\.2\s*;/, ".btn-ghost's line-height changed, and the box below with it");
  for (const marker of ["onClick={goPrev}", "onClick={goNext}"]) {
    const { cls } = button(PACK, marker);
    for (const c of ["btn-ghost", "py-2.5", "text-sm", "px-5"]) assert.ok(has(cls, c), `${marker} lost ${c}: ${cls}`);
    // 36.8 inside the border; 40 of side padding is the least it can be wide.
    const region = tapRegion(cls, 2 * PY_2_5 + TEXT_SM.size * 1.2, 2 * 20);
    assert.ok(region.h >= 44, `${marker} answers ${region.h}px high`);
    assert.ok(region.w >= 44, `${marker} answers ${region.w}px wide`);
  }
  // Apart by `gap-6` at the least (with "Last: …" between them, more).
  const row = classAt(PACK, PACK.lastIndexOf("<div", PACK.indexOf("onClick={goPrev}")));
  assert.match(row, /(?<![\w:-])gap-6\b/, `the Prev/Next row's gap changed: ${row}`);
  const reach = insetOf(variantOf(button(PACK, "onClick={goPrev}").cls)).right - 1
    + insetOf(variantOf(button(PACK, "onClick={goNext}").cls)).left - 1;
  assert.ok(reach <= 24, `Prev and Next reach ${reach}px into the 24px between them`);
});

test("the browser strip's × answers 44px both ways, and the copy button under it keeps its own taps", () => {
  const xs: string[] = [];
  for (let at = HINT.indexOf("onClick={dismiss}"); at >= 0; at = HINT.indexOf("onClick={dismiss}", at + 1)) {
    xs.push(classAt(HINT, HINT.lastIndexOf("<button", at)));
  }
  const copies: string[] = [];
  for (let at = HINT.indexOf("onClick={() => void copyLink()}"); at >= 0; at = HINT.indexOf("onClick={() => void copyLink()}", at + 1)) {
    copies.push(classAt(HINT, HINT.lastIndexOf("<button", at)));
  }
  assert.equal(xs.length, 2, `BrowserHint draws ${xs.length} × buttons; both of its shapes have one`);
  assert.equal(copies.length, 2, `BrowserHint draws ${copies.length} copy buttons; both of its shapes have one`);

  for (const [i, cls] of xs.entries()) {
    for (const c of ["btn-ghost", "h-8", "w-8", "p-0"]) assert.ok(has(cls, c), `the × lost ${c}: ${cls}`);
    // 32 drawn, 30 inside the 1px border, which is where the region grows from.
    const region = tapRegion(cls, H_8 - 2, H_8 - 2);
    assert.ok(region.h >= 44, `the × answers ${region.h}px high: ${cls}`);
    assert.ok(region.w >= 44, `the × answers ${region.w}px wide: ${cls}`);

    // The copy button sits under the × row by its top margin, and the row is
    // no taller than the × when the sentence beside it is short. Where the ×'s
    // region reaches further down than that margin, the button has to be
    // positioned: a positioned element later in the tree is painted over the
    // region, and an unpositioned one is painted under it and loses the taps.
    const copy = copies[i];
    const margin = { "mt-2": 8, "mt-3": 12 }[copy.split(/\s+/).find((c) => /^mt-[23]$/.test(c)) ?? ""];
    assert.ok(margin !== undefined, `the copy button's top margin changed: ${copy}`);
    const below = insetOf(variantOf(cls)).bottom - 1;
    if (below > margin) {
      assert.ok(has(copy, "relative"), `the ×'s region reaches ${below}px down over a copy button ${margin}px under it: ${copy}`);
    }
  }
});

test("the shortcut numerals and the key line carry .key-hint, and the shortcuts stay announced", () => {
  for (const [name, source, call] of [
    ["the pack page", PACK, "handleRate"],
    ["the review session", REVIEW, "rate"],
  ] as const) {
    for (const [i, r] of RATINGS.entries()) {
      const { open, body } = button(source, `onClick={() => ${call}("${r}")}`);
      assert.match(open, new RegExp(`aria-keyshortcuts="${i + 1}"`), `${name}: ${r} no longer announces its key`);
      const numeral = /<span className="([^"]*)" aria-hidden>(\d)<\/span>/.exec(body);
      assert.ok(numeral, `${name}: ${r}'s numeral is gone or reshaped: ${body.trim()}`);
      assert.equal(numeral[2], String(i + 1));
      assert.ok(has(numeral[1], "key-hint"), `${name}: ${r}'s numeral is drawn on a phone: ${numeral[1]}`);
    }
  }
  const at = PACK.indexOf('t("pack.rateKeys")');
  assert.ok(at >= 0, "the pack page's key line is gone");
  const line = PACK.lastIndexOf("<p", at);
  assert.ok(PACK.indexOf("</p>", line) > PACK.indexOf('t("pack.navKeys")', line), "the rate and nav key lines are no longer one <p>");
  assert.ok(has(classAt(PACK, line), "key-hint"), `the key line is drawn on a phone: ${classAt(PACK, line)}`);
});

/**
 * Every rule whose selector is exactly `selector`, with the at-rules around
 * it and its declarations.
 */
function rulesFor(css: string, selector: string): { context: string[]; body: string }[] {
  const out: { context: string[]; body: string }[] = [];
  const stack: string[] = [];
  const open: { at: number; mine: boolean }[] = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") {
      const prelude = css.slice(start, i).trim().replace(/\s+/g, " ");
      const mine = prelude === selector;
      if (mine) out.push({ context: [...stack], body: "" });
      open.push({ at: i, mine });
      stack.push(prelude);
      start = i + 1;
    } else if (css[i] === "}") {
      const o = open.pop();
      stack.pop();
      if (o?.mine) out[out.length - 1].body = css.slice(o.at + 1, i);
      start = i + 1;
    } else if (css[i] === ";") {
      start = i + 1;
    }
  }
  return out;
}

test(".key-hint is hidden unless the pointer hovers and is fine", () => {
  // Every mention is one of the two rules below: no other rule reaches it.
  assert.equal(CSS.split("key-hint").length - 1, 2, "a third rule names .key-hint");
  const rules = rulesFor(CSS, ".key-hint");
  assert.equal(rules.length, 2, `${rules.length} rules for .key-hint`);
  const [base, shown] = rules;
  assert.deepEqual(base.context, [], ".key-hint's default moved inside an at-rule");
  assert.match(base.body, /^\s*display:\s*none\s*;?\s*$/, `.key-hint's default is not hidden: ${base.body}`);
  // Shown under the query, not hidden under its opposite: a browser that
  // cannot answer the query keeps the phone's reading.
  assert.deepEqual(shown.context, ["@media (hover: hover) and (pointer: fine)"], `.key-hint is shown under ${shown.context.join(" > ")}`);
  assert.match(shown.body, /^\s*display:\s*revert\s*;?\s*$/, `.key-hint under the query: ${shown.body}`);
});
