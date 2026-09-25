/**
 * The end of the daily review, inside Instagram's browser.
 *
 * /review's completion panel says when the next session is — "Next review:
 * Sun, Sep 27 (6 cards)" — and then offered one button, "Back to dashboard".
 * Inside an app's browser that is the same browser, with a sign-in that lives
 * in its cookie jar and is gone the next time the student taps a link from
 * somewhere else. The pack's own summary tells them the way back straight under
 * that same date line (components/SessionNextSteps.tsx); the review, which is
 * the session a returning student actually does, was the one that didn't.
 *
 * The rule: the completion panel draws the compact return strip, once,
 * unconditionally, under the next-review date and above the push ask and the
 * way to the dashboard — and in nothing that outside an app's browser takes
 * up room.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { blockEnd, guardsAt, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const CODE = withoutComments(src("components/ReviewSession.tsx"));

/** The `if (finished) { … }` branch: the completion panel, and only that. */
function completion(): { body: string; start: number } {
  const at = CODE.indexOf("if (finished) {");
  assert.ok(at >= 0, "the review no longer has a completion branch");
  const open = CODE.indexOf("{", at);
  return { body: CODE.slice(open, blockEnd(CODE, open)), start: open };
}

test("the review's completion panel tells an app's browser the way back", () => {
  assert.match(CODE, /import \{ BrowserHint \} from "@\/components\/BrowserHint";/);
  const { body } = completion();
  const at = body.indexOf("<BrowserHint");
  assert.ok(at >= 0, "a review finished inside Instagram ends on nothing but Back to dashboard");
  assert.equal(CODE.split("<BrowserHint").length, 2, "the way back is drawn more than once");
  const hint = tag(body, at);
  assert.match(hint, /\bvariant="return"/, "the strip for somebody with an account is the one this panel needs");
  // One sentence and the button: the date above it is the reason.
  assert.match(hint, /\scompact(?:=\{true\})?(?=\s|\/?>)/, `the way back is the whole panel: ${hint}`);
  assert.match(hint, /\bembedded\b/, "the strip draws a second panel inside this one");
});

test("the strip is drawn unconditionally, and in nothing that takes room without it", () => {
  const { body } = completion();
  const at = body.indexOf("<BrowserHint");
  // It returns null outside an app's browser by itself; a condition in front
  // of it can only disagree with that.
  assert.deepEqual(guardsAt(body, at), [], "the way back is drawn behind a condition");
  // Its wrapper exists only to give the strip a left edge in a centred panel.
  // A margin or padding on it would move the push ask and the dashboard link
  // down in every browser, where the strip is empty.
  const wrapper = tag(body, body.lastIndexOf("<div", at));
  const classes = /className="([^"]*)"/.exec(wrapper)?.[1] ?? "";
  // Vertical room only: `mx-auto` centres a box of no height, which is none.
  for (const cls of classes.split(/\s+/)) {
    assert.doesNotMatch(cls, /^-?[mp][tby]?-|^(?:min-)?h-|^border/, `the strip's wrapper takes up room when it is empty: ${cls}`);
  }
  assert.doesNotMatch(wrapper, /style=/, "the strip's wrapper is styled");
});

test("under the next-review date, above the push ask and the way to the dashboard", () => {
  const { body } = completion();
  const at = body.indexOf("<BrowserHint");
  const date = body.indexOf('t("pack.nextReviewCards"');
  assert.ok(date >= 0 && date < at, "the way back sits above the day it is the way back to");
  for (const later of ["<PushAsk", 'href="/dashboard"']) {
    const there = body.indexOf(later);
    assert.ok(there >= 0, `${later} is gone from the completion panel`);
    assert.ok(at < there, `the way back sits under ${later}`);
  }
});
