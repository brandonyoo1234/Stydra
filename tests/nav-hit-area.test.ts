/**
 * The header controls a paid visitor meets first, as a thumb meets them.
 *
 * Measured in Chrome with Instagram's user agent at 390 and 320 wide, as the
 * height a tap lands on (elementFromPoint in 1px steps through the centre):
 * the language globe was 30px on /, /try, /auth and /reset-password, the
 * homepage's logo 30, the /auth and /reset-password logos 40, and on /try,
 * where the ads land, the logo 38 and "Log in" 34.8. Both phone platforms ask
 * for 44.
 *
 * Padding would grow the boxes and move the header, so the region grows
 * instead, with globals.css's `.tap` and `.tap-tall`: a 30px box gets `.tap-tall`
 * and a 34.8px or taller one `.tap`. Measured again after: the globe 52 (53 on
 * /try), the homepage logo 54, the /auth and /reset-password logos 52, /try's
 * logo 50 and its "Log in" 45. The controls beside them kept what they had, and
 * no page grew a sideways scroll.
 *
 * The same sums as tests/generate-topic.test.ts, done for the header, plus the
 * thing that test never checked: that the tall variants still win the cascade.
 * They set only `inset`, with the same specificity as `.tap::after`, so order
 * is the whole of it. Moved above `.tap::after` they lose, every one of them
 * is back to 12px, and nothing else fails.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, src, tag } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const CSS = withoutCssComments(src("app/globals.css"));

/** Brace depth at `at`: 0 is the top of the sheet, outside any @media or @layer. */
function depthAt(css: string, at: number): number {
  let depth = 0;
  for (let i = 0; i < at; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}") depth--;
  }
  return depth;
}

/** Every index where a rule for exactly `selector` starts. */
function rulesFor(css: string, selector: string): number[] {
  const out: number[] = [];
  const re = new RegExp(`(^|[}\\s,])${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`, "g");
  for (let m = re.exec(css); m; m = re.exec(css)) out.push(m.index + m[1].length);
  return out;
}

/** The px each side a class's `::after` reaches past the box. */
function inset(cls: string) {
  const [at] = rulesFor(CSS, `.${cls}::after`);
  assert.ok(at !== undefined, `.${cls}::after is gone from app/globals.css`);
  const body = CSS.slice(at, blockEnd(CSS, CSS.indexOf("{", at)));
  const values = /inset:\s*([^;}]+)/.exec(body)?.[1].trim().split(/\s+/).map((v) => -parseFloat(v));
  assert.ok(values && values.every((v) => Number.isFinite(v)), `.${cls}::after sets no inset in px`);
  const [top, right = top, bottom = top, left = right] = values;
  return { top, right, bottom, left };
}

const VARIANTS = ["tap-tall", "tap-tall-under"];

test("the tall hit areas come after .tap's, where they win", () => {
  const base = rulesFor(CSS, ".tap::after");
  assert.equal(base.length, 1, `${base.length} rules for .tap::after; a later one would undo the variants`);
  assert.equal(depthAt(CSS, base[0]), 0, ".tap::after moved inside an at-rule, which changes what beats it");
  const body = CSS.slice(base[0], blockEnd(CSS, CSS.indexOf("{", base[0])));
  assert.match(body, /content:\s*""/);
  assert.match(body, /position:\s*absolute/);
  for (const v of VARIANTS) {
    const rules = rulesFor(CSS, `.${v}::after`);
    assert.equal(rules.length, 1, `.${v}::after is defined ${rules.length} times`);
    assert.ok(rules[0] > base[0], `.${v}::after comes before .tap::after, so .tap's inset wins and the tall area is gone`);
    // Same layer as .tap's, or order stops deciding: an unlayered rule beats a
    // layered one wherever it is.
    assert.equal(depthAt(CSS, rules[0]), 0, `.${v}::after moved inside an at-rule`);
  }
});

/** The className on the tag that opens at `at`. */
function classAt(source: string, at: number): string {
  assert.ok(at >= 0, "the element is gone");
  const cls = /className="([^"]*)"/.exec(tag(source, at))?.[1];
  assert.ok(cls !== undefined, "the element has no literal className");
  return cls;
}

/** The height a tap lands on, from the box and the classes it carries. */
function answers(cls: string, box: number): number {
  const list = cls.split(/\s+/);
  assert.ok(list.includes("relative"), `no \`relative\`, so the region is placed against some ancestor: ${cls}`);
  assert.ok(list.includes("tap"), `no \`tap\`, so the region has no content or position: ${cls}`);
  const tall = list.find((c) => VARIANTS.includes(c));
  const { top, bottom } = inset(tall ?? "tap");
  return box + top + bottom;
}

// Box heights as measured, with the classes that make them that height pinned
// beside each, so a change to either is a change this test sees.
const SELECTOR = withoutComments(src("components/LanguageSelector.tsx"));
const LANDING = withoutComments(src("app/landing-page.tsx"));

test("the language globe answers a 44px tap in every nav that draws it", () => {
  const cls = classAt(SELECTOR, SELECTOR.lastIndexOf("<button", SELECTOR.indexOf("ref={triggerRef}")));
  // 30 = the 16px globe, `py-1.5` and a 1px border; the compact variant has no
  // text. The region is placed against the padding box, inside the border, so
  // it grows from 28: 52 measured, not 54.
  assert.match(cls, /\bpy-1\.5\b/, "the button's padding changed, so its 30px box did");
  assert.match(SELECTOR, /<svg width="16" height="16"/, "the globe changed size, so the box did");
  const h = answers(cls, 28);
  assert.ok(h >= 44, `the language button answers ${h}px`);
});

test("the homepage's logo answers a 44px tap inside its bar", () => {
  const logo = LANDING.indexOf("<NavLogo size={30} eager />");
  const cls = classAt(LANDING, LANDING.lastIndexOf("<Link", logo));
  const h = answers(cls, 30);
  assert.ok(h >= 44, `the homepage logo answers ${h}px`);
  // The bar is `h-14` on a phone: the region stays inside it.
  const bar = classAt(LANDING, LANDING.lastIndexOf("<div", LANDING.lastIndexOf("<Link", logo)));
  assert.match(bar, /(?<![\w:-])h-14\b/, "the bar's phone height changed");
  assert.ok(h <= 56, `the logo's region is ${h}px in a 56px bar`);
});

test("the /auth and /reset-password logos answer a 44px tap", () => {
  for (const file of ["app/auth/page.tsx", "app/reset-password/page.tsx"]) {
    const page = withoutComments(src(file));
    const logo = page.indexOf("<NavLogo size={40} />");
    const h = answers(classAt(page, page.lastIndexOf("<Link", logo)), 40);
    assert.ok(h >= 44, `${file}'s logo answers ${h}px`);
  }
});

const TRY = withoutComments(src("app/try/page.tsx"));

test("/try's logo and log-in button answer a 44px tap", () => {
  // The page every paid visitor lands on, and the one the 38 and the 34.8 were
  // measured on.
  const logo = TRY.indexOf("<NavLogo size={38} />");
  const logoCls = classAt(TRY, TRY.lastIndexOf("<Link", logo));
  const logoH = answers(logoCls, 38);
  assert.ok(logoH >= 44, `/try's logo answers ${logoH}px`);
  // The nav is `py-3` on a phone, 12px above and below the 38px row: the
  // region reaches into that padding and stays inside the nav.
  const nav = classAt(TRY, TRY.lastIndexOf("<nav", logo));
  assert.match(nav, /(?<![\w:-])py-3\b/, "/try's nav changed its phone padding");
  assert.ok((logoH - 38) / 2 <= 12, `/try's logo region reaches ${(logoH - 38) / 2}px past a 12px padding`);

  const login = TRY.lastIndexOf("<Link", TRY.indexOf('t("growth.try.login")'));
  const loginCls = classAt(TRY, login);
  // 34.8 = `py-2` twice, a `text-sm` line at .btn-ghost's 1.2 and its 1px
  // border. The region is placed against the padding box, inside the border,
  // so it grows from 32.8: 45 measured, not 47.
  for (const c of ["btn-ghost", "py-2", "text-sm"]) {
    assert.ok(loginCls.split(/\s+/).includes(c), `"Log in" lost \`${c}\`, so its box changed: ${loginCls}`);
  }
  assert.match(CSS, /\.btn-ghost\s*\{[^}]*line-height:\s*1\.2\s*;/, ".btn-ghost's line-height changed, so the box did");
  assert.match(CSS, /\.btn-ghost\s*\{[^}]*border:\s*1px\b/, ".btn-ghost's border changed, so the padding box did");
  const loginH = answers(loginCls, 2 * 8 + 14 * 1.2);
  assert.ok(loginH >= 44, `/try's "Log in" answers ${loginH}px`);
});

test("the globe and /try's log-in button split the gap between them", () => {
  // Both are positioned, and "Log in" comes later in the tree, so its region
  // is painted over the globe's: reaching past the row's `gap-2` it would take
  // the globe's own taps. The globe's region is painted under "Log in" and
  // takes nothing from it today; it is held to the gap too, so that stays true
  // if "Log in" ever loses `relative` and drops below it.
  const row = classAt(TRY, TRY.lastIndexOf("<div", TRY.indexOf("<LanguageSelector />")));
  assert.match(row, /(?<![\w:-])gap-2\b/, "/try's header row changed its gap");
  const reach = (cls: string) => inset(cls.split(/\s+/).find((c) => VARIANTS.includes(c)) ?? "tap");
  const globe = classAt(SELECTOR, SELECTOR.lastIndexOf("<button", SELECTOR.indexOf("ref={triggerRef}")));
  assert.ok(reach(globe).right <= 8, `the globe's region reaches ${reach(globe).right}px right, over /try's log-in button`);
  const login = classAt(TRY, TRY.lastIndexOf("<Link", TRY.indexOf('t("growth.try.login")')));
  assert.ok(reach(login).left <= 8, `/try's log-in region reaches ${reach(login).left}px left, over the globe`);
});
