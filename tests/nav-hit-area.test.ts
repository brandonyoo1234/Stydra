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
import { blockEnd, sources, src, tag } from "./source-scan";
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

// `.tap-y` is the pack page's rating buttons', not the header's; it is listed
// because it rides on `.tap` the same way and is held to the same order.
const VARIANTS = ["tap-tall", "tap-tall-under", "tap-y"];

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

/**
 * Phone padding in px from a class list's unprefixed `py-N`/`p-N`, or from an
 * inline `padding: "Npx"`; 0 when the tag sets none.
 */
function phonePadY(openTag: string): number {
  const cls = /className="([^"]*)"/.exec(openTag)?.[1] ?? "";
  for (const c of cls.split(/\s+/)) {
    const m = /^(?:py|p)-(\d+(?:\.\d+)?)$/.exec(c);
    if (m) return Number(m[1]) * 4;
  }
  const inline = /padding:\s*"(\d+)px"/.exec(openTag);
  return inline ? Number(inline[1]) : 0;
}

/**
 * Every logo drawn inside a link, anywhere in the app, as `[file, size, the
 * link's opening tag, the tag that holds the link]`. A logo outside any link
 * (onboarding's, /claim's, the signed-in home's) is not a control.
 */
function linkedLogos(): [string, number, string, string][] {
  const out: [string, number, string, string][] = [];
  for (const [file, raw] of sources()) {
    if (!file.endsWith(".tsx")) continue;
    const code = withoutComments(raw);
    for (const m of code.matchAll(/<NavLogo size=\{(\d+)\}/g)) {
      const at = m.index;
      const open = Math.max(code.lastIndexOf("<Link", at), code.lastIndexOf("<LangLink", at), code.lastIndexOf("<a ", at));
      if (open < 0) continue;
      const between = code.slice(open, at);
      if (/<\/(Link|LangLink|a)>/.test(between)) continue;
      const parent = Math.max(code.lastIndexOf("<nav", open), code.lastIndexOf("<div", open));
      out.push([file, Number(m[1]), tag(code, open), parent >= 0 ? tag(code, parent) : ""]);
    }
  }
  return out;
}

test("every logo that is a link answers a 44px tap, from inside its bar", () => {
  // Measured with Instagram's user agent at 390 and 320, signed in, before
  // w22: the logo link on 21 signed-in pages answered 32 to 40px tall, its
  // own box, which is the mark's size: 32 on /voice-tutor, /feedback and
  // /invite; 36 on /dashboard, /pack, /upgrade, /review, /quiz, /weak-spots,
  // /privacy and /terms; 40 on the rest, less where a full row squeezes it.
  // After, 46 to 57 on every one of them, in all ten locales at 320 (46 is
  // /profile in Portuguese, whose row squeezes the mark to 32.5), and no page
  // scrolls sideways. /share and /quiz/[id] took the same class unrendered.
  const logos = linkedLogos();
  // The sweep finds the pages, so a new one can't miss the rule by being new;
  // this floor is what stops it from quietly finding none.
  assert.ok(logos.length >= 26, `only ${logos.length} linked logos found; the sweep stopped seeing them`);
  for (const [file, size, link, parent] of logos) {
    const cls = /className="([^"]*)"/.exec(link)?.[1] ?? "";
    const own = phonePadY(link);
    const list = cls.split(/\s+/);
    let h = size + 2 * own;
    let reach = 0;
    if (list.includes("tap")) {
      h = answers(cls, size + 2 * own);
      reach = (h - size - 2 * own) / 2;
    }
    assert.ok(h >= 44, `${file}'s ${size}px logo answers ${h}px: ${cls}`);
    // The region grows into the bar's padding and no further, or it would
    // take taps from whatever sits under the bar.
    if (reach > 0) {
      // A bar with a fixed phone height (the homepage's `h-14`) centres the
      // row, so the room is what the height leaves over the link's box.
      const height = /className="[^"]*?(?<![\w:-])h-(\d+)\b/.exec(parent)?.[1];
      const room = height ? (Number(height) * 4 - size - 2 * own) / 2 : phonePadY(parent);
      assert.ok(reach <= room, `${file}'s logo region reaches ${reach}px past its box into ${room}px of padding`);
    }
  }
});

test("where a full row puts the logo against a button, the buttons are painted over its region", () => {
  // At 320 the logo's box met the first button with no gap on /friends in
  // English and on /profile in German: the region's 8px to the right took the
  // first 8px of "Leaderboard" and "Settings" (100 and 96 of their 2px sample
  // points answered as the logo). `relative` on the row puts the buttons in
  // the same positioned layer as the logo's `::after`, later in the tree, so
  // they paint over it and keep their own taps. /knowledge has the same row.
  for (const file of ["app/friends/page.tsx", "app/profile/page.tsx", "app/knowledge/page.tsx"]) {
    const page = withoutComments(src(file));
    const logo = page.indexOf("<NavLogo size={40} />");
    const end = page.indexOf("</Link>", logo);
    const row = page.indexOf("<div", end);
    // A JSX comment between them strips to an empty `{ }`.
    assert.equal(page.slice(end, row).replace(/\{\s*\}/g, "").trim(), "</Link>", `${file}: the logo's next sibling is not the button row`);
    const cls = classAt(page, row);
    assert.ok(cls.split(/\s+/).includes("relative"), `${file}: the button row is not positioned, so the logo's region covers its first button: ${cls}`);
  }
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
