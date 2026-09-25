/**
 * The region a `.tap` control answers, from the box it draws and the classes
 * it carries, with the insets read out of globals.css rather than restated.
 *
 * tests/nav-hit-area.test.ts does these sums for the header. The study
 * controls (tests/study-tap-area.test.ts) and the settings switch
 * (tests/settings-push-in-app.test.ts) needed the same ones, and three copies
 * of "which of these classes wins, and by how much" is three chances to
 * disagree about it. The cascade order that makes the tall variants win at all
 * is tests/tap-tall-cascade.test.ts's to hold; this only reads the numbers.
 */
import assert from "node:assert/strict";
import { blockEnd, src } from "./source-scan";
import { withoutCssComments } from "./strip-comments";

const CSS = withoutCssComments(src("app/globals.css"));

/** The variants that ride on `.tap` and replace its inset. */
export const VARIANTS = ["tap-tall", "tap-tall-under", "tap-y"];

/**
 * The px each side `.<cls>::after` reaches past the box, as its `inset` says.
 * `0 - x` rather than `-x`, so an inset of 0 reads as 0 and not -0, which
 * strict equality tells apart.
 */
export function insetOf(cls: string): { top: number; right: number; bottom: number; left: number } {
  const at = CSS.indexOf(`.${cls}::after`);
  assert.ok(at >= 0, `.${cls}::after is gone from globals.css`);
  const body = CSS.slice(at, blockEnd(CSS, CSS.indexOf("{", at)));
  const values = /inset:\s*([^;}]+)/.exec(body)?.[1].trim().split(/\s+/).map((v) => 0 - parseFloat(v));
  assert.ok(values && values.every((v) => Number.isFinite(v)), `.${cls}::after sets no inset in px`);
  const [top, right = top, bottom = top, left = right] = values;
  return { top, right, bottom, left };
}

/**
 * The height and width a tap lands on, for a box of `h` × `w` carrying `cls`.
 *
 * `relative` and `tap` are both required: without `tap` the pseudo-element has
 * no content and no position, and without `relative` it is placed against
 * whatever ancestor is positioned, which is a region somewhere else.
 */
export function tapRegion(cls: string, h: number, w: number): { h: number; w: number } {
  const list = cls.split(/\s+/);
  assert.ok(list.includes("relative"), `no \`relative\`, so the region is placed against some ancestor: ${cls}`);
  assert.ok(list.includes("tap"), `no \`tap\`, so the region has no content or position: ${cls}`);
  const variant = list.filter((c) => VARIANTS.includes(c));
  assert.ok(variant.length <= 1, `two variants on one control, and the sheet's order picks one: ${cls}`);
  const { top, right, bottom, left } = insetOf(variant[0] ?? "tap");
  return { h: h + top + bottom, w: w + left + right };
}
