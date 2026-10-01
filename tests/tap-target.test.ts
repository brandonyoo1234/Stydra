/**
 * Controls small enough that a thumb misses them.
 *
 * A text-only button is exactly as tall as its text. At `text-xs` that is a
 * 16px box; the ✕ that clears the dashboard search was 9px wide. Eighteen of
 * these were live across the app, and four sat on the path a paying customer
 * takes: "Use sample notes" on the free demo, Show/Hide inside all three
 * password boxes, "Forgot your password?" under the sign-in field. WCAG 2.5.8
 * Target Size (Minimum), AA, asks 24 CSS pixels in both directions.
 *
 * The spacing exception in 2.5.8 lets a smaller target pass if a 24px circle
 * centred on it clears every other target. None of these cleared anything: the
 * three Show/Hide toggles sit *inside* the password field, and "Forgot your
 * password?" is 8px under it. Missing one of those on a phone puts the caret
 * into a password you can't read back.
 *
 * The fix is `.tap` in globals.css — a pseudo-element that grows the region
 * answering a tap without touching the box, the baseline or the layout. So the
 * numbers this test needs are in the stylesheet, and it reads them from there
 * rather than restating them. Shrink that inset and this fails, which is the
 * point: the class is the only reason eighteen 16px boxes are allowed to stay
 * 16px boxes.
 *
 * What the model can and cannot see: height comes from the font and leading
 * classes, which are in the source. Width comes from the text, which is not —
 * it is nine translations long and reflows. That asymmetry is why the fix
 * grows both directions and the check only tests one; a control that passes
 * here can still be 9px wide, and `.tap` is what covers it either way.
 *
 * An `<a>` inside running text is exempt from 2.5.8 ("in a sentence"). There
 * are none in this tree with a className, so there is no allow-list for it —
 * if one appears, that is the moment to add one, not before.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { sources, src, tag, blockEnd, skipString } from "./source-scan";

/** WCAG 2.5.8 Target Size (Minimum), AA. */
const MIN = 24;

/** Tailwind's spacing unit: `py-2` is 2 × this. */
const SP = 4;

/**
 * How much taller `.tap` makes the tappable region, read out of the sheet.
 *
 * `inset: -6px -8px` is vertical then horizontal, so the height gains twice the
 * first number. Read rather than restated, so weakening the CSS fails here
 * instead of quietly re-shrinking eighteen controls.
 *
 * Missing rule means zero growth rather than a throw. tests/focus-visible
 * learned this one already: asserting at module scope means deleting the rule
 * takes down the whole file at import — no named test, no message about what
 * broke. Reporting nothing is also the honest answer, because with the rule
 * gone the eighteen controls really are back to their text height, and the
 * test below says so in those words.
 */
function tapGrowth(): number {
  const css = withoutCssComments(src("app/globals.css"));
  const at = css.indexOf(".tap::after");
  if (at === -1) return 0;
  const body = css.slice(at, blockEnd(css, css.indexOf("{", at)));
  const inset = /inset:\s*(-?[\d.]+)px/.exec(body);
  return inset ? Math.abs(parseFloat(inset[1])) * 2 : 0;
}

/** The static class list of a tag, or "" if it is computed or absent. */
function classOf(t: string): string {
  const m = /className=(?:"([^"]*)"|\{`([^`]*)`\})/.exec(t);
  return m ? (m[1] ?? m[2]) : "";
}

/** A Tailwind length: `4` is 4 spacing units, `[10px]` is literal. */
const len = (v: string | undefined) =>
  v === undefined ? undefined : v.startsWith("[") ? parseFloat(v.slice(1)) : parseFloat(v) * SP;

const FONT: Record<string, number> = { xs: 12, sm: 14, base: 16, lg: 18, xl: 20, "2xl": 24, "3xl": 30 };
/** The line-height Tailwind pairs with each `text-*` size. */
const PAIRED: Record<string, number> = { xs: 16, sm: 20, base: 24, lg: 28, xl: 28, "2xl": 32, "3xl": 36 };
/** `leading-*` keywords, as multiples of the font size. */
const LEADING: Record<string, number> = { none: 1, tight: 1.25, snug: 1.375, normal: 1.5, relaxed: 1.625, loose: 2 };

/**
 * The height of one line of this element's text.
 *
 * Anything unreadable resolves upwards. No `text-*` class means the element
 * inherits, which this treats as the body's 24px and therefore as passing —
 * a guard that guesses small reports controls that are fine, and a guard
 * nobody believes gets deleted.
 */
function lineHeight(cls: string): number {
  const size = /\btext-(xs|sm|base|lg|xl|2xl|3xl|\[[\d.]+px\])\b/.exec(cls)?.[1];
  const font = size === undefined ? 16 : size.startsWith("[") ? parseFloat(size.slice(1)) : FONT[size];
  const lead = /\bleading-(\[[\d.]+px\]|[\d.]+|none|tight|snug|normal|relaxed|loose)\b/.exec(cls)?.[1];
  if (lead !== undefined) {
    if (lead in LEADING) return font * LEADING[lead];
    return len(lead)!;
  }
  if (size === undefined) return PAIRED.base;
  // An arbitrary size has no paired leading, so the line box is whatever it
  // inherits. 1.5 is the body's, and erring high keeps this quiet rather than
  // wrong.
  return size.startsWith("[") ? font * 1.5 : PAIRED[size];
}

/** Vertical padding, later shorthands overriding earlier ones as CSS would. */
function padY(cls: string): number {
  let top = 0;
  let bottom = 0;
  const all = len(/\bp-(\[[\d.]+px\]|[\d.]+)\b/.exec(cls)?.[1]);
  if (all !== undefined) [top, bottom] = [all, all];
  const both = len(/\bpy-(\[[\d.]+px\]|[\d.]+)\b/.exec(cls)?.[1]);
  if (both !== undefined) [top, bottom] = [both, both];
  const t = len(/\bpt-(\[[\d.]+px\]|[\d.]+)\b/.exec(cls)?.[1]);
  if (t !== undefined) top = t;
  const b = len(/\bpb-(\[[\d.]+px\]|[\d.]+)\b/.exec(cls)?.[1]);
  if (b !== undefined) bottom = b;
  return top + bottom;
}

/** Declares its own height, or is stretched to fill something that does. */
const SIZED = /\b(h|min-h|size)-(\[|[\d.]|full|screen|auto)|\binset-|\baspect-/;

/** `.tap` paints outside the box, so a box that clips its overflow eats it. */
const CLIPS = /\btruncate\b|\boverflow-hidden\b|\boverflow-y-hidden\b/;

/** The pseudo-element is `position: absolute`; it needs something to be absolute to. */
const POSITIONED = /\b(relative|absolute|fixed|sticky)\b/;

/**
 * Things you tap. `<input>` and `<select>` draw their own box and are sized by it.
 *
 * `Link` is here because next/link is how this app writes a link: 139 of them
 * against 43 bare `<a>`. Leaving it out is what let the 16px "View profile" on
 * the dashboard through — a guard that walks a quarter of the links reads
 * exactly like one that walks all of them.
 */
const TAGS = ["button", "a", "Link", "summary"];

/** A control whose class list is whatever its caller handed down. */
const FORWARDS = /className=\{className\}/;

/**
 * Components that put their caller's `className` straight onto a control.
 *
 * `<CheckoutLink>` is the live one, and it is every buy button in the app: the
 * element is an `<a>` or a `<button>` in components/CheckoutLink.tsx, but its
 * padding comes from twelve call sites in five other files. Reading only the
 * component, the guard sees `className={className}` and nothing to measure;
 * reading only the call sites, it sees a tag name it does not recognise. So it
 * has to learn the name.
 *
 * Learned, not listed. Writing `CheckoutLink` into the alternation above would
 * be the same mistake one floor up — the next wrapper gets a different name and
 * is silently exempt. What matters is the property: this component decides
 * nothing about its own size. That is what this looks for.
 */
function forwarders(): string[] {
  const found = new Set<string>();
  const control = new RegExp(`<(${TAGS.join("|")})[\\s>]`, "g");
  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const s = withoutComments(raw);
    for (const m of s.matchAll(control)) {
      if (!FORWARDS.test(tag(s, m.index))) continue;
      // The nearest capitalised declaration above the tag is the component it
      // is returned from.
      const decl = [...s.slice(0, m.index).matchAll(/(?:function|const)\s+([A-Z]\w*)/g)].pop();
      if (decl) found.add(decl[1]);
    }
  }
  return [...found].sort();
}

const CONTROL = new RegExp(`<(${[...TAGS, ...forwarders()].join("|")})[\\s>]`, "g");

type Site = { where: string; cls: string; box: number };

function walk(): { small: Site[]; clipped: Site[]; unpositioned: Site[] } {
  const small: Site[] = [];
  const clipped: Site[] = [];
  const unpositioned: Site[] = [];
  const growth = tapGrowth();

  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const s = withoutComments(raw);
    for (const m of s.matchAll(CONTROL)) {
      const cls = classOf(tag(s, m.index));
      if (!cls) continue;
      const has = /\btap\b/.test(cls);
      const where = `${rel}:${s.slice(0, m.index).split("\n").length}`;
      const box = lineHeight(cls) + padY(cls);
      const site = { where, cls: cls.replace(/\s+/g, " ") , box };

      if (has && CLIPS.test(cls)) clipped.push(site);
      if (has && !POSITIONED.test(cls)) unpositioned.push(site);
      if (SIZED.test(cls)) continue;
      if (box + (has ? growth : 0) < MIN) small.push(site);
    }
  }
  return { small, clipped, unpositioned };
}

const found = walk();
const show = (sites: Site[]) => sites.map((s) => `${s.where}  ${s.box}px  ${s.cls}`);

test("the rule that grows a hit area is still in the stylesheet", () => {
  assert.ok(
    tapGrowth() > 0,
    "`.tap::after` in app/globals.css has lost its px inset, or the rule is gone. " +
      "Sixteen controls carry the class and nothing else keeps them above 24px.",
  );
});

test("no control is shorter than a finger", () => {
  assert.deepEqual(
    show(found.small),
    [],
    "These render a box under 24px tall and nothing widens it. Add `relative tap` " +
      "(or `tap` alone if it is already positioned) — it grows the tappable region " +
      "without moving the text. Padding works too, if the layout can take it.",
  );
});

test("nothing hides the hit area it just asked for", () => {
  assert.deepEqual(
    show(found.clipped),
    [],
    "`.tap` paints a pseudo-element outside the box; `truncate` and `overflow-hidden` " +
      "clip it away, so these read as fixed and are not. Use padding on these.",
  );
});

test("the grown hit area has something to be positioned against", () => {
  assert.deepEqual(
    show(found.unpositioned),
    [],
    "`.tap::after` is `position: absolute`, so without `relative` on the element it " +
      "anchors to whichever ancestor is positioned — landing somewhere else on the " +
      "screen entirely, or nowhere. Add `relative`.",
  );
});

/**
 * The floor a thumb asks for, on the path a stranger pays through.
 *
 * 24px is the least WCAG will accept, and it is what the whole tree is held to
 * above. The filled buttons that carry the funnel — the landing's (`/` renders
 * app/landing-page.tsx, and the nine translated homepages all render
 * components/LocalizedLanding.tsx), every ask on /try, the buy buttons on
 * /upgrade — are held to 44: the AAA size (2.5.5) and what both phone
 * platforms ask for, because a press missed there is a visitor lost rather
 * than a retry. `min-h-11` is how the app spells it; the landing's footer and
 * pricing cards already did.
 *
 * Files, not pages, because a page's asks are not all in the page's file. The
 * copy-link button in components/BrowserHint.tsx is the way out of Instagram's
 * browser on /try, which is where the paid traffic lands, and the /claim
 * button in components/PendingPackBanner.tsx is what carries a demo pack into
 * the account just made for it. They drew 28px and 35px while the pages that
 * import them were held to 44, and the translated homepages' three drew 35px
 * and 43px beside an English one that passed — a list of pages walked straight
 * past all five.
 *
 * Primaries only. `btn-glow` is the one filled button a screen offers, and the
 * outlines beside it are allowed to be the smaller thing they look like.
 */
const THUMB = 44;
const MONEY_PATH = [
  "app/landing-page.tsx",
  "components/LocalizedLanding.tsx",
  "app/try/page.tsx",
  "components/BrowserHint.tsx",
  "components/PendingPackBanner.tsx",
  "app/upgrade/page.tsx",
];
const GLOW = /(?<![\w-])btn-glow(?![\w-])/;

/**
 * What `.btn-glow` does to the box, read out of the sheet.
 *
 * `lineHeight` above answers with the leading Tailwind pairs with each size,
 * and for nearly everything in the tree that is what renders. Not for the
 * buttons: `.btn-glow, .btn-ghost` in app/globals.css set `line-height: 1.2`
 * outside any `@layer`, and an unlayered rule beats Tailwind's utilities
 * whatever their specificity — so `text-sm` on a button draws a 16.8px line,
 * not 20, and no `leading-*` puts it back. That is how /try's main button
 * measured 43px while its classes added up to 46. The walk above can afford
 * the generous reading at 24px; at 44 it is the whole difference.
 *
 * No ratio in the sheet means Tailwind's pairing wins after all, so `null`
 * hands the question back to `lineHeight`. No border means none.
 */
function glowBox(): { ratio: number | null; border: number } {
  const css = withoutCssComments(src("app/globals.css"));
  const rule = (selector: RegExp) => {
    const m = selector.exec(css);
    if (!m) return "";
    const open = css.indexOf("{", m.index);
    return css.slice(open, blockEnd(css, open));
  };
  const shared = rule(/\.btn-glow,\s*\.btn-ghost\s*\{/);
  const own = rule(/\.btn-glow\s*\{/);
  const leading = /line-height:\s*([\d.]+)\s*;/;
  const ratio = (leading.exec(own) ?? leading.exec(shared))?.[1];
  const border = /border:\s*([\d.]+)px/.exec(own)?.[1];
  return { ratio: ratio ? parseFloat(ratio) : null, border: border ? parseFloat(border) : 0 };
}

/**
 * Every class list in a file that paints a `.btn-glow`, with the constants it
 * is built from filled in.
 *
 * Not only `className="…"`: /upgrade builds its buy button out of a `ctaBase`
 * constant and hands it down, and the landing's pricing cards pick the class
 * in a ternary. A scan that read literal attributes alone would find nothing
 * on the page that takes the money, and call it clean.
 */
function glowLists(rel: string): { where: string; cls: string }[] {
  const s = withoutComments(src(rel));
  const consts = new Map<string, string>();
  for (const m of s.matchAll(/const\s+(\w+)\s*=\s*(?:"([^"]*)"|`([^`]*)`)/g)) consts.set(m[1], m[2] ?? m[3]);
  const fill = (text: string, depth = 0): string =>
    depth > 4
      ? text
      : text.replace(/\$\{([^{}]*)\}/g, (whole, expr: string) => {
          // `a ? "x" : "y"`: the branch that paints the glow is the one measured.
          const branches = expr.includes("?") ? expr.slice(expr.indexOf("?") + 1).split(":") : [expr];
          const values = branches.map((b) => {
            const t = b.trim();
            const quoted = /^"([^"]*)"$/.exec(t);
            if (quoted) return quoted[1];
            return consts.has(t) ? fill(consts.get(t)!, depth + 1) : undefined;
          });
          if (values.includes(undefined)) return whole;
          return values.find((v) => GLOW.test(v!)) ?? values[0]!;
        });
  const out: { where: string; cls: string }[] = [];
  const lists = /className=(?:"([^"]*)"|\{`([^`]*)`\})|const\s+\w+\s*=\s*(?:"([^"]*)"|`([^`]*)`)/g;
  for (const m of s.matchAll(lists)) {
    const cls = fill(m[1] ?? m[2] ?? m[3] ?? m[4]).replace(/\s+/g, " ");
    if (!GLOW.test(cls)) continue;
    out.push({ where: `${rel}:${s.slice(0, m.index).split("\n").length}`, cls });
  }
  return out;
}

/**
 * The height a `.btn-glow` with these classes draws on a phone.
 *
 * Unprefixed classes only: the phone is the base, and `sm:` is somebody with a
 * mouse. `min-h-*` and `h-*` count as box heights — the sheet leaves
 * `box-sizing` at Tailwind's `border-box`, so they include the padding and the
 * border rather than adding to them.
 */
function glowHeight(cls: string, box: { ratio: number | null; border: number }): number {
  const bare = (name: string) => len(new RegExp(`(?<![\\w:-])${name}-(\\[[\\d.]+px\\]|[\\d.]+)(?![\\w.-])`).exec(cls)?.[1]);
  const fixed = bare("h");
  if (fixed !== undefined) return fixed;
  const size = /(?<![\w:-])text-(xs|sm|base|lg|xl|2xl|3xl|\[[\d.]+px\])(?![\w-])/.exec(cls)?.[1];
  const font = size === undefined ? 16 : size.startsWith("[") ? parseFloat(size.slice(1)) : FONT[size];
  const line = box.ratio === null ? lineHeight(cls) : font * box.ratio;
  const drawn = Math.round((line + padY(cls) + 2 * box.border) * 10) / 10;
  return Math.max(bare("min-h") ?? 0, drawn);
}

test("the money path's filled buttons are the size a thumb is aimed at", () => {
  const box = glowBox();
  const short: string[] = [];
  const unread: string[] = [];
  for (const rel of MONEY_PATH) {
    const lists = glowLists(rel);
    // A scan that finds nothing passes everything; each of these pages has at
    // least its one filled button, so none found is the scan failing.
    assert.ok(lists.length > 0, `${rel}: no \`btn-glow\` class list found — the scan has stopped reading this page`);
    for (const { where, cls } of lists) {
      if (cls.includes("${")) { unread.push(`${where}  ${cls}`); continue; }
      const h = glowHeight(cls, box);
      if (h < THUMB) short.push(`${where}  ${h}px  ${cls}`);
    }
  }
  assert.deepEqual(unread, [], "These build their classes out of something the scan cannot fill in, so their height is unknown.");
  assert.deepEqual(
    short,
    [],
    "These primaries draw under 44px on a phone. Add `min-h-11` (with `items-center` " +
      "if the element is a flex box, and `inline-flex items-center` if it is a link " +
      "that isn't) — padding alone is measured against `.btn-glow`'s 1.2 line-height, " +
      "not the one `text-*` brings.",
  );
});

/**
 * The floor under every other button, on a phone.
 *
 * The list above is six files because six files were measured. Everywhere else
 * a `.btn-glow` or `.btn-ghost` drew whatever its padding added up to against
 * the sheet's 1.2 line-height: 34.8px for `py-2 text-sm` (the way back to the
 * dashboard, /upload's three tabs, Study and Recall on a pack), 38.8px for
 * `py-2.5` (/upload's Generate), 28.4px for `py-1.5 text-xs`. On a 320px touch
 * screen 91 of the 130 drawn across /, /try, /auth, /upload, /upgrade, a pack,
 * the review and the signed-in home were under 44.
 *
 * One rule in app/globals.css is the floor, and where it sits is the whole of
 * whether it is safe, so that is what is read here:
 *
 *  - inside `@layer components`. `.btn-glow` and `.btn-ghost` are otherwise
 *    declared outside any layer, and an unlayered rule beats every utility —
 *    it is why `line-height: 1.2` beats `text-sm`'s 20px. A floor out there
 *    would beat a caller's own `min-h-*` the same way;
 *  - inside a coarse-pointer query, so nothing a mouse sees changes size;
 *  - with no `display` and no `position`, in this rule or any other on the two
 *    classes. Unlayered, either one would un-hide the `hidden sm:block`
 *    buttons and unseat the `absolute` ones; layered it would merely be wrong
 *    for whichever of flex, inline-flex and block the caller asked for;
 *  - skipping a button with a height of its own. `min-height` outranks
 *    `height`, so an `h-8 w-8` close button would be stretched to 32 by 44;
 *  - with no comment inside the block. Lightning CSS has dropped the
 *    declarations after one in this sheet before, and the build stayed green.
 */
type CssRule = { selector: string; body: string; chain: string[]; outer: number; to: number };

/** Every style rule in a comment-free sheet, with the at-rules it sits inside. */
function cssRules(css: string): CssRule[] {
  const out: CssRule[] = [];
  const stack: { prelude: string; open: number }[] = [];
  let mark = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") { i = skipString(css, i); continue; }
    if (c === ";") mark = i + 1;
    else if (c === "{") {
      stack.push({ prelude: css.slice(mark, i).replace(/\s+/g, " ").trim(), open: i });
      mark = i + 1;
    } else if (c === "}") {
      const top = stack.pop();
      mark = i + 1;
      if (!top || top.prelude.startsWith("@")) continue;
      out.push({
        selector: top.prelude,
        body: css.slice(top.open + 1, i),
        chain: stack.map((s) => s.prelude),
        outer: (stack[0] ?? top).open,
        to: i,
      });
    }
  }
  return out;
}

const SHEET_FILE = "app/globals.css";
const SHEET = withoutCssComments(src(SHEET_FILE));
const BUTTON = /\.btn-(glow|ghost)(?![\w-])/;
const buttonRules = cssRules(SHEET).filter((r) => BUTTON.test(r.selector));
const declares = (body: string, prop: string) => new RegExp(`(^|[;\\s])${prop}\\s*:`).test(body);
const floors = buttonRules.filter((r) => declares(r.body, "min-height"));
const px = (body: string, prop: string) =>
  parseFloat(new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([\\d.]+)px`).exec(body)?.[1] ?? "0");
/** A selector list's members, the commas inside `:not(…)` left alone. */
const members = (selector: string) => selector.split(/,(?![^(]*\))/).map((s) => s.trim());

test("under a thumb, both buttons have a 44px floor", () => {
  assert.equal(floors.length, 1, "app/globals.css should hold exactly one rule giving `.btn-glow` and `.btn-ghost` a min-height");
  const [floor] = floors;
  for (const cls of [".btn-glow", ".btn-ghost"]) {
    assert.ok(members(floor.selector).some((s) => s.startsWith(cls)), `the floor no longer covers ${cls}: ${floor.selector}`);
  }
  assert.ok(px(floor.body, "min-height") >= THUMB, `the floor is ${px(floor.body, "min-height")}px, under ${THUMB}`);
  assert.ok(px(floor.body, "min-width") >= THUMB, "the floor no longer widens a 38px icon button to the same 44");
  assert.ok(declares(floor.body, "align-content"), "nothing centres a link's label in a box now taller than its padding");
});

/**
 * The same, for a button that is a flex box itself.
 *
 * `align-content` centres the lines of a block and of a flex *item*. On a
 * single-line flex container it does nothing, so a button written
 * `btn-glow inline-flex px-4 py-2 text-sm`, with no `items-center`, grew to
 * 44px with its label where it had always been: at the top. "Find friends" on
 * /friends measured 5.5px above the middle on a 320 and a 390px touch screen,
 * against 0.9 before the floor; the sample owner's "create your own pack" on a
 * pack and the way out of a finished quiz are written the same way.
 *
 * `align-items: center` in the floor is what holds them, so that is read here,
 * with the two things that make it safe: there is a call site that needs it
 * (or the scan has stopped reading the tree), and no button is a column, the
 * one shape where it would pull the children in from the sides instead.
 */
const FLEX = /(?<![\w-])(?:[\w-]+:)*(?:inline-)?flex(?![\w-])/;

function buttonClassLists(): [string, string][] {
  const out: [string, string][] = [];
  for (const [rel, text] of sources()) {
    for (const m of withoutComments(text).matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
      const cls = m[1] ?? m[2];
      if (/(?<![\w-])btn-(glow|ghost)(?![\w-])/.test(cls)) out.push([rel, cls]);
    }
  }
  return out;
}

test("a flex button's label sits in the middle of the 44px too", () => {
  assert.ok(floors.length > 0, "no floor to check — see the tests above");
  const [floor] = floors;
  assert.match(
    floor.body,
    /(^|[;\s])align-items\s*:\s*center\s*(;|$)/,
    "the floor no longer declares `align-items: center`: an `inline-flex` button without `items-center` " +
      "draws its label at the top of the 44px box (`align-content` does not reach a single-line flex container)",
  );
  const lists = buttonClassLists();
  const bare = lists.filter(([, cls]) => FLEX.test(cls) && !/items-/.test(cls));
  assert.ok(
    bare.length > 0,
    "no flex button without `items-center` found. Either every call site centres itself now, or the scan has stopped reading the tree",
  );
});

test("no button is a column, where the floor would pull its children in from the sides", () => {
  const lists = buttonClassLists();
  assert.ok(lists.length > 50, `only ${lists.length} button class lists found — the scan has stopped reading the tree`);
  const columns = lists.filter(([, cls]) => /flex-col/.test(cls)).map(([rel, cls]) => `${rel}: ${cls}`);
  assert.deepEqual(
    columns,
    [],
    "The floor's `align-items: center` centres across the main axis. In a column that is left to right: these " +
      "buttons' children would stop filling the width. Give them `items-stretch`, which outranks the layered floor.",
  );
});

test("the floor is layered, and only for a coarse pointer", () => {
  assert.ok(floors.length > 0, "no floor to check — see the test above");
  for (const floor of floors) {
    assert.ok(
      floor.chain.includes("@layer components"),
      `the floor is outside \`@layer components\` (inside: ${floor.chain.join(" > ") || "nothing"}). Unlayered it ` +
        "beats every utility, a caller's own `min-h-*` included.",
    );
    const media = floor.chain.filter((p) => p.startsWith("@media"));
    assert.ok(
      media.some((p) => /^@media\s*\(\s*pointer:\s*coarse\s*\)$/.test(p)),
      `the floor is not behind \`(pointer: coarse)\` alone: ${media.join(" > ") || "no media query"}`,
    );
    assert.equal(media.length, 1, `the floor is behind more than the pointer query: ${media.join(" > ")}`);
  }
});

test("no rule on the two buttons sets display or position", () => {
  assert.ok(buttonRules.length >= 4, "the scan has stopped finding `.btn-glow` / `.btn-ghost` rules in app/globals.css");
  const bad = buttonRules
    .filter((r) => declares(r.body, "display") || declares(r.body, "position"))
    .map((r) => `${r.chain.join(" > ") || "(unlayered)"}  ${r.selector}`);
  assert.deepEqual(
    bad,
    [],
    "These decide `display` or `position` for every button. Callers pick flex, inline-flex, block, `hidden sm:block`, " +
      "`relative` and `absolute` themselves; outside a layer this would overrule all of them.",
  );
});

test("a button with a height of its own keeps it", () => {
  assert.ok(floors.length > 0, "no floor to check — see the tests above");
  for (const floor of floors) {
    for (const part of members(floor.selector)) {
      assert.match(part, /:not\(.*\[class\*=" h-"\]/, `the floor would stretch an \`h-8 w-8\` button to 32 by 44: ${part}`);
      assert.match(part, /:not\(.*\[class\^="h-"\]/, `the floor would stretch a button whose class list starts with \`h-\`: ${part}`);
    }
  }
  // And the selector's two attribute tests have to be able to see the height:
  // a literal ` h-` or a leading `h-` in the class string as written.
  let sized = 0;
  for (const [rel, text] of sources()) {
    for (const m of withoutComments(text).matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
      const cls = m[1] ?? m[2];
      if (!/(?<![\w-])btn-(glow|ghost)(?![\w-])/.test(cls) || !/(?<![\w:-])h-[\d[]/.test(cls)) continue;
      sized++;
      assert.match(cls, /(^| )h-[\d[]/, `${rel}: a fixed-height button the floor's \`:not()\` cannot see: ${cls}`);
    }
  }
  assert.ok(sized > 0, "no fixed-height button found — the scan has stopped reading the tree");
});

test("nothing inside the floor's block can make Lightning CSS drop it", () => {
  assert.ok(floors.length > 0, "no floor to check — see the tests above");
  // The one read of the sheet with its comments left in, because a comment is
  // what is being looked for; no declaration is read out of it. The stripped
  // sheet keeps its newlines, so a line there is the same line in the file.
  const raw = src(SHEET_FILE).split("\n");
  for (const floor of floors) {
    const first = SHEET.slice(0, floor.outer).split("\n").length;
    const last = SHEET.slice(0, floor.to).split("\n").length;
    assert.doesNotMatch(
      raw.slice(first - 1, last).join("\n"),
      /\/\*|\*\//,
      `a comment inside the floor's block (app/globals.css:${first}-${last}); keep it above the \`@layer\``,
    );
  }
});
