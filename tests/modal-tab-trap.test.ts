/**
 * A panel that says it is a modal has to behave like one for a keyboard too.
 *
 * `aria-modal="true"` is a promise to assistive technology: everything outside
 * this element is not there. A screen reader honours it. The tab order does
 * not — the overlays in this app are ordinary siblings of the page they cover,
 * so Tab walks straight out of the panel and into the nav, the bottom bar and
 * the screen underneath, all of them behind an opaque surface and a black
 * backdrop. Focus is then somewhere the student cannot see, on a control they
 * cannot read, and the only way back is a pointer — which is the one thing a
 * keyboard user was not using.
 *
 * The tutor's mobile sheet shipped exactly that: `role="dialog"`,
 * `aria-modal="true"`, its own Escape handler and its own focus restore, and
 * nothing at all about Tab. Its audience is not only phones, either — the sheet
 * is the tutor surface below the `md` breakpoint, and a desktop browser at 200%
 * zoom is below it, which is a low-vision reader on a keyboard by definition.
 *
 * So the rule is checked over every `aria-modal` in the tree rather than over
 * the four that exist today: the next dialog someone adds inherits it without
 * anyone remembering to come back here. Two ways to keep it, because the tree
 * has both — `useFullscreenDialog`, which is the whole contract for an overlay
 * that unmounts when it closes, and a hand-rolled handler over `wrapTabStop`
 * for the one surface that stays mounted and slides out of view instead.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { sources, tagEnd, skipString } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Every `{…}` in `source`, paired open-to-close, quotes stepped over. */
function braces(source: string): [number, number][] {
  const pairs: [number, number][] = [];
  const open: number[] = [];
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "{") open.push(i);
    else if (c === "}") {
      const at = open.pop();
      if (at !== undefined) pairs.push([at, i + 1]);
    }
  }
  return pairs;
}

/**
 * The opening tag `at` sits inside.
 *
 * Every `<Name` before it is tried and the innermost one whose tag still hasn't
 * closed wins. Through `tagEnd` rather than a `[^>]*`, because the dialogs here
 * carry handlers — `onClick={(e) => e.stopPropagation()}` — and a regex stops
 * at the `>` of the arrow, handing back a tag with the ref attribute cut off.
 */
function enclosingTag(source: string, at: number): { start: number; text: string } | null {
  let best: { start: number; text: string } | null = null;
  for (const m of source.matchAll(/<[A-Za-z][\w.]*/g)) {
    if (m.index > at) break;
    const end = tagEnd(source, m.index);
    if (end > at) best = { start: m.index, text: source.slice(m.index, end) };
  }
  return best;
}

/**
 * The component the tag at `at` is rendered by: the outermost block containing
 * it, which in a module of top-level functions is the function body.
 *
 * Outermost rather than nearest, deliberately. The ref a dialog is trapped by
 * is declared where the hooks are, at the top of the component, while the tag
 * that carries it is several `{…}` deep inside the returned JSX — a `.map`, a
 * ternary, a style object. Reading only the nearest block finds the tag and
 * none of the wiring.
 */
function renderingComponent(source: string, at: number): string {
  const chain = braces(source)
    .filter(([o, c]) => o < at && at < c)
    .sort((a, b) => a[0] - b[0]);
  const outer = chain[0];
  return outer ? source.slice(outer[0], outer[1]) : source;
}

/** Every element in the app that claims to be a modal. */
function modals(): { rel: string; source: string; start: number; text: string }[] {
  const out: { rel: string; source: string; start: number; text: string }[] = [];
  for (const [rel, raw] of sources()) {
    const source = withoutComments(raw);
    for (const m of source.matchAll(/\baria-modal\s*=/g)) {
      const tag = enclosingTag(source, m.index);
      assert.ok(tag, `${rel}: an aria-modal outside any tag — the scan is lost`);
      out.push({ rel, source, start: tag.start, text: tag.text });
    }
  }
  return out;
}

test("every modal in the app keeps Tab inside itself", () => {
  const found = modals();
  // A floor, so a scan that has quietly stopped matching fails instead of
  // passing over an empty list. There are four dialogs in the tree today.
  assert.ok(found.length >= 4, `expected the app's dialogs, found ${found.length}`);

  for (const { rel, source, start, text } of found) {
    // A panel nothing holds a handle on is a panel nothing can gather the tab
    // stops of, so this is the same failure one step earlier.
    const ref = /\bref=\{([\w$]+)\}/.exec(text)?.[1];
    assert.ok(
      ref,
      `${rel}: this says aria-modal but nothing refers to it, so nothing can ` +
      `keep Tab inside it:\n${text.slice(0, 200)}`,
    );

    const body = renderingComponent(source, start);
    const viaHook = new RegExp(`\\b(?:const|let)\\s+${ref}\\s*=\\s*useFullscreenDialog\\b`).test(body);
    const viaWrap = /\bwrapTabStop\s*\(/.test(body) && new RegExp(`\\b${ref}\\.current\\b`).test(body);
    assert.ok(
      viaHook || viaWrap,
      `${rel}: this element says aria-modal="true", which tells a screen reader ` +
      `the rest of the page is not there, and then lets Tab walk out of it into ` +
      `the page it covers — where a sighted keyboard user cannot see what has ` +
      `focus. Give \`${ref}\` useFullscreenDialog, or wrap Tab over it with ` +
      `wrapTabStop.`,
    );
  }
});

test("there is one answer in the tree to what counts as a tab stop", () => {
  // Two traps built on two selectors is two lists of controls, and the one that
  // is missing an element cycles focus past the control the student was
  // reaching for — silently, because both still "trap".
  const owners = sources()
    .filter(([, raw]) => /a\[href\]/.test(withoutComments(raw)))
    .map(([rel]) => rel);
  assert.deepEqual(owners, ["lib/use-fullscreen-dialog.ts"]);
});
