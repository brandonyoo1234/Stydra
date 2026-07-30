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
import { sources, src, tag, blockEnd } from "./source-scan";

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
