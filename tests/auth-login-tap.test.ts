/**
 * "Already have an account? Log in" under /auth's signup form, as a thumb
 * meets it.
 *
 * Both adverts open /auth?mode=signup, and this line is a returning student's
 * only way across to the login form. Measured with headless Chrome at 390 and
 * 320 wide, in English and Korean, before this: the line answered on 20px of
 * height, its own text and nothing else, and a point 12px above or below its
 * middle was the paragraph. Both phone platforms ask for 44. After: 44, with
 * the page drawn pixel for pixel as it was.
 *
 * The sums here are that box from the classes in app/auth/page.tsx: the 20px
 * line Tailwind pairs with `text-sm`, and `.tap-tall`'s inset read out of
 * globals.css by tests/tap-area. The region is not drawn, so the layout cannot
 * say where it ends; the second test holds it inside the paragraph's own top
 * margin, short of the Terms and Privacy links that close the form above it,
 * and the third inside the margins of whatever is drawn below.
 *
 * "Forgot password?" on the login form is the other bare line on the page,
 * and its sums are further down.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { insetOf, tapRegion, VARIANTS } from "./tap-area";

const PAGE = withoutComments(src("app/auth/page.tsx"));

/** The line Tailwind pairs with `text-sm`: 14px type on 20px. */
const TEXT_SM_LINE = 20;
const MIN = 44;
/** Tailwind's spacing step, with no `--spacing` override in globals.css. */
const STEP = 4;

/** The literal className on the tag that opens at `at`. */
function classAt(source: string, at: number): string {
  assert.ok(at >= 0, "the element is gone");
  const cls = /className="([^"]*)"/.exec(tag(source, at))?.[1];
  assert.ok(cls !== undefined, `no literal className: ${tag(source, at)}`);
  return cls;
}

/** The line's `<button>` and the `<p>` it is the only child of. */
function line(): { button: string; paragraph: string } {
  const key = PAGE.indexOf('t("auth.haveAccount")');
  assert.ok(key >= 0, "the line no longer says auth.haveAccount");
  const button = PAGE.lastIndexOf("<button", key);
  const paragraph = PAGE.lastIndexOf("<p", button);
  // Nothing between the two tags: the button is the paragraph's first child,
  // so the paragraph's text size and margin are the ones around it.
  assert.equal(PAGE.slice(paragraph + tag(PAGE, paragraph).length, button).trim(), "", "the line is no longer the button's own paragraph");
  return { button: classAt(PAGE, button), paragraph: classAt(PAGE, paragraph) };
}

test("the log-in line under the signup form answers a 44px tap", () => {
  const { button, paragraph } = line();
  // The box is one line of the paragraph's text: `text-sm`, with nothing on
  // the button that would size it differently.
  assert.match(paragraph, /(?<![\w:-])text-sm\b/, "the paragraph changed its text size, so the 20px line did");
  const own = button.split(/\s+/).filter((c) => /^(text-(xs|sm|base|lg|xl|\dxl|\[)|leading-|p[xytb]?-|h-|min-h-|border\b|block\b|flex\b)/.test(c));
  assert.deepEqual(own, [], `the button sizes its own box now, so the 20px line is not its height: ${own.join(" ")}`);

  const region = tapRegion(button, TEXT_SM_LINE, 0);
  assert.ok(region.h >= MIN, `"Already have an account? Log in" answers on ${region.h}px, under ${MIN}`);
});

test("the region stops short of the form above it", () => {
  const { button, paragraph } = line();
  const variant = button.split(/\s+/).find((c) => VARIANTS.includes(c)) ?? "tap";
  const up = insetOf(variant).top;
  const margin = /(?<![\w:-])mt-(\d+(?:\.\d+)?)\b/.exec(paragraph);
  assert.ok(margin, `the paragraph has no top margin for the region to grow into: ${paragraph}`);
  const gap = Number(margin[1]) * STEP;
  // The form ends in the Terms and Privacy links. A region that reached them
  // would be painted over them and take their taps.
  assert.ok(up < gap, `the region grows ${up}px up into a ${gap}px margin and meets the form`);
});

test("the region stops short of whatever is drawn under the line", () => {
  const { button } = line();
  const variant = button.split(/\s+/).find((c) => VARIANTS.includes(c)) ?? "tap";
  const down = insetOf(variant).bottom;
  // Half of what the 20px line is short of 44. The first test adds the two
  // sides together, so a variant that reached further up and less far down
  // would pass it with the line's lower edge 8px from the end of the region.
  assert.ok(down >= (MIN - TEXT_SM_LINE) / 2, `the region reaches ${down}px under the line, and a thumb a little low misses it`);

  // What can stand under the paragraph: the error, the message, and the
  // browser line. Each starts a top margin below it, and the region has to
  // end inside that margin: the browser line has a button of its own.
  const paragraph = PAGE.lastIndexOf("<p", PAGE.indexOf('t("auth.haveAccount")'));
  const rest = PAGE.slice(PAGE.indexOf("</p>", paragraph), PAGE.indexOf('sessionState === "failed"'));
  const under = [...rest.matchAll(/<p\b[^>]*?role="(?:alert|status)"[^>]*?className="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(under.length, 2, "the error and the message are no longer the two paragraphs under the line");
  for (const cls of under) {
    const margin = /(?<![\w:-])mt-(\d+(?:\.\d+)?)\b/.exec(cls);
    assert.ok(margin && down < Number(margin[1]) * STEP, `the region reaches ${down}px down, into a paragraph set ${cls}`);
  }
  assert.ok(rest.includes('<BrowserHint variant="line"'), "the browser line is no longer what ends the page");
  const hint = /panel mx-auto \$\{detailed \? "[^"]*" : "([^"]*)"\}/.exec(withoutComments(src("components/BrowserHint.tsx")))?.[1];
  assert.ok(hint, "components/BrowserHint.tsx no longer sets the line variant's margin where this reads it");
  const top = /(?<![\w:-])mt-(\d+(?:\.\d+)?)\b/.exec(hint);
  assert.ok(top && down < Number(top[1]) * STEP, `the region reaches ${down}px down, into the browser line (${hint})`);
});

/**
 * "Forgot password?" under the login form's password box.
 *
 * Measured the same way, on the login form: one 16px line of `text-xs` that
 * `.tap` made 28, with the password box 8px above it and the buttons 26px
 * below. A press 15px under the middle of the words was the form, which does
 * nothing. Now 44: 8px up, to the edge of the password box, and 20 down.
 *
 * This button spells its region out in utilities, so the sums read them
 * rather than globals.css.
 */
const TEXT_XS_LINE = 16;

/** The Forgot password button's className, and the two boxes around it. */
function forgot(): { button: string; form: string; row: string } {
  const key = PAGE.indexOf('loginWord("auth.forgotPassword")');
  assert.ok(key >= 0, "the button no longer says auth.forgotPassword");
  const submit = PAGE.indexOf('type="submit"');
  assert.ok(submit > key, "the submit button is no longer under Forgot password");
  const row = PAGE.lastIndexOf("<div", submit);
  assert.ok(row > key, "the submit button's row now holds Forgot password too");
  // Not classAt: the form's className is one of two strings, by whether the
  // Google button is drawn above it.
  return { button: classAt(PAGE, PAGE.lastIndexOf("<button", key)), form: tag(PAGE, PAGE.lastIndexOf("<form", key)), row: classAt(PAGE, row) };
}

/** `-top-[8px]` and its kind, on `::after`: the px it reaches past each edge. */
function spelled(cls: string): { top: number; right: number; bottom: number; left: number } {
  const reach = { top: 0, right: 0, bottom: 0, left: 0 };
  const sides: Record<string, Array<keyof typeof reach>> = {
    inset: ["top", "right", "bottom", "left"],
    "inset-x": ["left", "right"],
    "inset-y": ["top", "bottom"],
    top: ["top"],
    right: ["right"],
    bottom: ["bottom"],
    left: ["left"],
  };
  for (const c of cls.split(/\s+/)) {
    const m = /^after:-(inset(?:-[xy])?|top|right|bottom|left)-\[(\d+(?:\.\d+)?)px\]$/.exec(c);
    if (m) for (const side of sides[m[1]]) reach[side] = Number(m[2]);
    // Anything else that places the pseudo-element is a sum this cannot do.
    else assert.doesNotMatch(c, /after:.*(inset|top|right|bottom|left|translate|[wh]-)/, `a class this test cannot add up: ${c}`);
  }
  return reach;
}

/** The px of a spacing class, `mt-2` or `mt-[8px]`. */
function spacing(cls: string, name: string): number[] {
  return [...cls.matchAll(new RegExp(`(?<![\\w:-])${name}-(?:(\\d+(?:\\.\\d+)?)|\\[(\\d+(?:\\.\\d+)?)px\\])(?![\\w.])`, "g"))].map((m) => (m[1] !== undefined ? Number(m[1]) * STEP : Number(m[2])));
}

test("Forgot password answers a 44px tap", () => {
  const { button } = forgot();
  const list = button.split(/\s+/);
  // The box is one line of `text-xs`, with nothing else sizing it.
  assert.ok(list.includes("text-xs"), "the button changed its text size, so the 16px line did");
  const own = list.filter((c) => /^(leading-|p[xytb]?-|h-|min-h-|border\b|block\b|flex\b)/.test(c));
  assert.deepEqual(own, [], `the button sizes its own box now, so the 16px line is not its height: ${own.join(" ")}`);

  // `.tap::after` is written outside every layer, and a rule outside a layer
  // beats a utility whatever their order: beside `tap`, these insets are 6px.
  const tap = list.filter((c) => c === "tap" || VARIANTS.includes(c));
  const reach = tap.length ? insetOf(tap.find((c) => c !== "tap") ?? "tap") : spelled(button);
  const h = TEXT_XS_LINE + reach.top + reach.bottom;
  assert.ok(h >= MIN, `"Forgot password?" answers on ${h}px, under ${MIN}`);
  assert.deepEqual(tap, [], "`tap` beside the spelled-out region: globals.css wins and the region is 28px");

  // What makes the utilities a region at all: a pseudo-element with content,
  // placed against this button.
  for (const needed of ["relative", "after:absolute", "after:content-['']"]) {
    assert.ok(list.includes(needed), `no \`${needed}\`, so there is no region where the sums put one: ${button}`);
  }
  assert.ok(reach.left >= 8 && reach.right >= 8, "the region is narrower than `.tap` made it");
});

test("Forgot password's region takes nothing from the password box or the buttons", () => {
  const { button, form, row } = forgot();
  const reach = spelled(button);

  // Up: the button's own top margin is all there is between it and the box.
  const [above, ...more] = spacing(button, "mt");
  assert.ok(above !== undefined && more.length === 0, `the button has no one top margin to grow into: ${button}`);
  assert.ok(reach.top <= above, `the region grows ${reach.top}px up into a ${above}px margin, over the password box, and is painted after it`);
  // And all of that margin, or the strip between the two answers nothing.
  assert.equal(reach.top, above, "a strip between the password box and the region answers nothing");

  // Down: the form's gap between its rows, and the padding the buttons' row
  // starts with. The line box adds a pixel or two that is the font's to give.
  const gaps = spacing(form, "space-y");
  assert.ok(gaps.length > 0, "the form no longer spaces its rows with space-y");
  const pad = spacing(row, "pt");
  assert.equal(pad.length, 1, `the buttons' row has no one top padding: ${row}`);
  const below = Math.min(...gaps) + pad[0];
  assert.ok(reach.bottom < below, `the region grows ${reach.bottom}px down and the buttons start ${below}px under the line`);
});

test("every way across to the other mode is a button or a grown line", () => {
  // Login's way across is the outlined button beside Login. A third one added
  // as bare text would be this defect again.
  const found: string[] = [];
  for (let at = PAGE.indexOf("onClick={handleOtherClick}"); at >= 0; at = PAGE.indexOf("onClick={handleOtherClick}", at + 1)) {
    found.push(classAt(PAGE, PAGE.lastIndexOf("<button", at)));
  }
  assert.equal(found.length, 2, "the page has a different number of mode switches than this test was written for");
  for (const cls of found) {
    const list = cls.split(/\s+/);
    if (list.includes("btn-ghost") || list.includes("btn-glow")) {
      assert.ok(list.includes("py-3"), `a mode-switch button lost its padding: ${cls}`);
      continue;
    }
    assert.ok(tapRegion(cls, TEXT_SM_LINE, 0).h >= MIN, `a bare-text mode switch answers under ${MIN}px: ${cls}`);
  }
});
