/**
 * The rule: the nav's brand mark is in the server's HTML and in the first
 * paint, on every theme, and it does not depend on anything React learns
 * after hydration.
 *
 * `components/NavLogo.tsx` used to wait for the theme provider's `ready`
 * before it mounted an <img>. The server rendered an empty, hidden box; no
 * byte of the HTML or the head named the picture; and the request for it
 * could not start until the page's scripts had run. Measured on the built app
 * (360x740, CPU 4x, 560 ms a request) the mark was painted 1.9-2.7 s into
 * /try and /upgrade, where the first paint is at 0.6-1.0 s.
 *
 * It is now a box whose background is `var(--logo)`, which app/globals.css
 * sets per `[data-theme]` and the head script settles before first paint.
 * tests/first-load-budget.test.ts holds which file that is; this file holds
 * the part that put the mark back in the first paint: the component is
 * rendered here, with no provider and no browser, and what comes out has to
 * be the finished mark.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";

import { NavLogo } from "../components/NavLogo";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const CODE = withoutComments(src("components/NavLogo.tsx"));

/** The server's HTML for the mark. No theme provider is mounted: the server has none that knows the student's theme either. */
function html(props: { size?: number; eager?: boolean }): string {
  return renderToStaticMarkup(NavLogo(props));
}

test("the server's HTML already carries the mark: named, sized and drawn from --logo", () => {
  for (const size of [26, 30, 36, 40, 56]) {
    const out = html({ size });
    assert.match(out, /^<span\b[^>]*><\/span>$/, `${size}: not one element`);
    assert.match(out, /\brole="img"/, `${size}: the box is not an image to a screen reader`);
    assert.match(out, /\baria-label="Stydra"/, `${size}: the image has no name`);
    assert.doesNotMatch(out, /aria-hidden/, `${size}: the server rendered the hidden placeholder`);
    const style = /\bstyle="([^"]*)"/.exec(out)?.[1] ?? "";
    assert.match(style, /(^|;)background-image:var\(--logo\)(;|$)/, `${size}: the server's box has no picture`);
    assert.match(style, new RegExp(`(^|;)width:${size}px(;|$)`), `${size}: wrong width`);
    assert.match(style, new RegExp(`(^|;)height:${size}px(;|$)`), `${size}: wrong height`);
    assert.match(style, /(^|;)background-size:cover(;|$)/, `${size}: the 224 px file is not fitted to the box`);
    assert.match(style, /(^|;)background-repeat:no-repeat(;|$)/);
  }
});

test("the box's style is exactly the mark's seven declarations, so nothing can hide or move it", () => {
  // Matching declarations one at a time let a stray one through: a
  // `display:none` (or a `visibility:hidden`, an `opacity:0`) added beside
  // them still passed every assertion above, and the mark was gone from the
  // first paint it is here to be in. So the whole list, in order.
  for (const size of [26, 30, 36, 40, 56]) {
    const style = /\bstyle="([^"]*)"/.exec(html({ size }))?.[1] ?? "";
    const keys = style.split(";").filter(Boolean).map((d) => d.slice(0, d.indexOf(":")));
    assert.deepEqual(keys, [
      "width", "height", "background-image", "background-size",
      "background-position", "background-repeat", "print-color-adjust",
    ], `${size}: the box carries a declaration the mark does not`);
  }
});

test("the box is 36 px when no size is given, and `eager` changes nothing", () => {
  assert.match(html({}), /width:36px;height:36px/);
  assert.equal(html({ size: 30, eager: true }), html({ size: 30 }));
  assert.equal(html({ size: 30, eager: false }), html({ size: 30 }));
});

test("the mark reads nothing that is only known after hydration", () => {
  // `ready` and `theme` are the theme provider's client state: the first is
  // false and the second the default on the server and for the first render
  // in the browser. Anything drawn from either is a second paint.
  assert.doesNotMatch(CODE, /\bready\b/, "the mark waits for the theme provider again");
  assert.doesNotMatch(CODE, /\buseTheme\b|theme-provider/, "the mark reads the provider's theme, which is the default until hydration");
  assert.doesNotMatch(CODE, /\buse(State|Effect|LayoutEffect|SyncExternalStore|Context|Ref)\b/, "the mark has state of its own, so it can differ between server and browser");
  assert.doesNotMatch(CODE, /\bTHEMES\b|lib\/themes/, "the mark picks its file in JS; --logo already follows data-theme");
  assert.doesNotMatch(CODE, /\btypeof window\b|\bdocument\b|\blocalStorage\b/, "the mark branches on being in a browser");
  assert.equal((CODE.match(/\breturn\b/g) ?? []).length, 1, "the mark has more than one thing it can render");
});
