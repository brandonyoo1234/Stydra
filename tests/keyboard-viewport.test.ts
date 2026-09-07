/**
 * The one surface a soft keyboard covers, and the two viewports it is measured
 * against.
 *
 * `position: fixed`, `bottom-0` and `dvh` are all resolved against the *layout*
 * viewport. On iOS WKWebView the soft keyboard does not touch the layout
 * viewport at all — it shrinks only the visual one — so a panel pinned to the
 * bottom of the window stays pinned under the keyboard, and the text box on its
 * bottom edge is exactly what the keyboard lands on top of. That panel is the
 * tutor's mobile sheet, that browser is the one Instagram opens links in, and
 * the tutor is the feature Pro is sold on: the ad audience is the population
 * this breaks for, more or less entirely.
 *
 * Two halves, and neither is sufficient alone. `interactiveWidget:
 * "resizes-content"` in the root layout's `viewport` export is the half a meta
 * tag can do, and it is the fix on Android Chrome and no fix at all on iOS,
 * which ignores it. `window.visualViewport` is the half that works on iOS, and
 * it is a subscription rather than a value, so it has to be added and removed
 * in one effect — the sheet is mounted on every route, so a listener left
 * behind is a listener on every screen for the rest of the session.
 *
 * None of this can be checked by running the app here: no gate in this repo can
 * raise a keyboard. So what is held is the shape — that the measurement is
 * read from the visual viewport, that it is torn down where it was set up, and
 * that a browser which cannot answer falls back to the exact values the sheet
 * had before any of this existed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, block, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const CHROME = "app/ai-tutor-chrome.tsx";

/**
 * The body of the named function in `s`, braces included.
 *
 * The brace after the parameter list is not always the body's: a declared
 * return type can open one first, and `useVisibleViewport` has exactly that
 * shape — `(open: boolean): { inset: number; height: number } | null {`. So the
 * body is the first `{` past the parameters that a newline follows, which is
 * true of every function body in this file and of no object type written on one
 * line. It fails loudly rather than quietly returning the wrong span.
 */
function bodyOf(s: string, name: string): string {
  const at = s.indexOf(`function ${name}(`);
  assert.notEqual(at, -1, `${name} is gone from ${CHROME} — this walk has drifted`);
  let from = closeParen(s, at + `function ${name}`.length);
  for (;;) {
    const open = s.indexOf("{", from);
    assert.notEqual(open, -1, `${name}'s body brace is not where this walk looks for it`);
    if (s[open + 1] === "\n") return block(s, open);
    from = open + block(s, open).length;
  }
}

test("the mobile sheet is measured against the viewport the keyboard shrinks", () => {
  const s = withoutComments(src(CHROME));
  const sheet = bodyOf(s, "MobileAISheet");
  assert.match(
    sheet,
    /useVisibleViewport\(open\)/,
    "the sheet no longer asks where the visible part of the window is",
  );
  // And spends the answer. A hook whose result is never read is the state this
  // was found in: written, documented, and wired to nothing.
  assert.match(sheet, /bottom:\s*`\$\{[^`]*\.inset\}px`/, "nothing lifts the sheet off the keyboard");
  assert.match(sheet, /height:\s*`min\(70dvh,\s*\$\{[^`]*\.height\}px\)`/, "the sheet is not clamped to the visible height");
});

test("a browser that cannot tell gets exactly what it got before", () => {
  const s = withoutComments(src(CHROME));
  const sheet = bodyOf(s, "MobileAISheet");
  // The fallback is the whole safety of this change: `bottom-0` stays on the
  // class (no inline `bottom` to override it), the height stays the literal
  // 70dvh, and the safe-area padding is untouched. Half-applying it would break
  // the composer on every desktop and Android session to fix one on iOS.
  assert.match(sheet, /className="fixed bottom-0 /, "bottom-0 left the sheet's class list");
  assert.match(sheet, /height:\s*"70dvh"/, "the fallback height is no longer the literal it is replacing");
  assert.match(sheet, /paddingBottom:\s*"var\(--safe-bottom\)"/, "the safe-area padding moved or was spelled twice");

  const hook = bodyOf(s, "useVisibleViewport");
  assert.match(hook, /window\.visualViewport/, "the hook reads something other than the visual viewport");
  // `null`, not 0: "there is no keyboard" and "this browser cannot say" must
  // draw the same sheet, and only one of them may write an inline override.
  assert.match(hook, /if \(!open \|\| !vv\) return;/, "the hook no longer bails out where it cannot measure");
});

test("the visual-viewport listeners are torn down where they were added", () => {
  const hook = bodyOf(withoutComments(src(CHROME)), "useVisibleViewport");
  const added = [...hook.matchAll(/vv\.addEventListener\("(\w+)"/g)].map((m) => m[1]).sort();
  const removed = [...hook.matchAll(/vv\.removeEventListener\("(\w+)"/g)].map((m) => m[1]).sort();
  assert.ok(added.length > 0, "the hook subscribes to nothing — it cannot see a keyboard open");
  assert.deepEqual(
    removed,
    added,
    "the sheet is mounted on every route, so a listener it does not remove is one on every screen",
  );
});

test("the root layout tells the keyboard to resize the page", () => {
  // The Android half. Stated here rather than beside the other viewport metas
  // because it exists for the sheet above and for nothing else in the app.
  assert.match(
    withoutComments(src("app/layout.tsx")),
    /export const viewport: Viewport = \{[^}]*interactiveWidget: "resizes-content"/,
    "the viewport export stopped asking the keyboard to shrink the layout viewport",
  );
});
