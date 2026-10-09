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
 * margin, short of the Terms and Privacy links that close the form above it.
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
