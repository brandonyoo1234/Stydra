/**
 * The install banner, as something a thumb has to get past.
 *
 * It is fixed to the foot of a phone, above the navigation, on the screens a
 * student studies from. Measured on a production build at 320x568 it was a
 * 143px card in English and 159.5px in Sinhala or German: the sentence wrapped
 * to two or three lines and the buttons wrapped under it. That is the whole of
 * the dashboard's Daily Review button. And the way out of it was a 28px cross
 * 12px from an Install button more than twice its size.
 *
 * There is no DOM in this suite, so these read the class lists the component
 * names for the purpose and do the sums on them: how big the cross is to
 * press, how tall the card can get, and which of its two sentences is allowed
 * to be cut.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, src } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { tapRegion } from "./tap-area";

const SOURCE = withoutComments(src("components/InstallPrompt.tsx"));

/** A class list the component names, e.g. `const DISMISS_CLASS = "…"`. */
function named(name: string): string[] {
  const found = new RegExp(`const ${name} = "([^"]*)"`).exec(SOURCE)?.[1];
  assert.ok(found !== undefined, `components/InstallPrompt.tsx no longer names ${name}`);
  return found.split(/\s+/).filter(Boolean);
}

/** Tailwind's spacing scale: one unit is 0.25rem, 4px at the default root. */
const UNIT = 4;

/** The px a `prefix-N` class sets, or undefined when the list has none. */
function px(list: string[], prefix: string): number | undefined {
  const hit = list.map((c) => new RegExp(`^${prefix}-(\\d+(?:\\.\\d+)?)$`).exec(c)?.[1]).find(Boolean);
  return hit === undefined ? undefined : Number(hit) * UNIT;
}

/** The card's own class list: the one element that is `pointer-events-auto`. */
function card(): string[] {
  const found = /className="(pointer-events-auto[^"]*)"/.exec(SOURCE)?.[1];
  assert.ok(found, "the card is no longer the `pointer-events-auto` element");
  return found.split(/\s+/);
}

const CSS = withoutCssComments(src("app/globals.css"));

/** The px of border `.<cls> { border: Npx … }` draws on each side. */
function borderOf(cls: string): number {
  const at = CSS.search(new RegExp(`(?<![\\w,-])\\.${cls}\\s*\\{`));
  assert.ok(at >= 0, `.${cls} has no rule of its own in globals.css`);
  const body = CSS.slice(at, blockEnd(CSS, CSS.indexOf("{", at)));
  const width = /(?<![\w-])border:\s*(\d+(?:\.\d+)?)px/.exec(body)?.[1];
  assert.ok(width !== undefined, `.${cls} sets no border in px`);
  return Number(width);
}

/** The smallest box a finger is asked to hit, WCAG 2.5.5 and both platforms' guidance. */
const THUMB = 44;

test("the cross is 44px each way to press", () => {
  const dismiss = named("DISMISS_CLASS");
  assert.ok((px(dismiss, "h") ?? 0) >= THUMB, `the dismiss button is ${px(dismiss, "h")}px tall`);
  assert.ok((px(dismiss, "w") ?? 0) >= THUMB, `the dismiss button is ${px(dismiss, "w")}px wide`);
  assert.ok(dismiss.includes("shrink-0"), "a flex row may squeeze the dismiss button under 44px");
});

test("the dismiss button in the markup is the one that was measured", () => {
  const button = /<button onClick=\{dismiss\}[^>]*>/.exec(SOURCE)?.[0];
  assert.ok(button, "no button calls dismiss");
  assert.match(button, /className=\{DISMISS_CLASS\}/);
  assert.match(button, /aria-label=\{t\("common\.dismiss"\)\}/);
});

test("the cross still looks like a 28px square, and costs the row no more than that", () => {
  const dismiss = named("DISMISS_CLASS");
  const face = named("DISMISS_FACE_CLASS");
  assert.equal(px(face, "h"), 28);
  assert.equal(px(face, "w"), 28);
  assert.match(SOURCE, /<span[^>]*className=\{DISMISS_FACE_CLASS\}/);

  // The negative margin gives back exactly what the box grew by, so the row is
  // laid out around the face.
  const pull = px(dismiss, "-m") ?? 0;
  assert.equal((px(dismiss, "w") ?? 0) - 2 * pull, 28, "the row is laid out around something other than the 28px face");

  // And what it gives back has to land somewhere that is not another control:
  // the gap before Install on one side, the card's padding on the others.
  const gap = px(card(), "gap") ?? 0;
  assert.ok(pull < gap, `the cross reaches ${pull}px into a ${gap}px gap, so it touches Install`);
  assert.ok(pull <= (px(card(), "px") ?? 0), "the cross reaches past the card's own edge");
});

test("Install answers 44px of height without being drawn that tall", () => {
  const install = named("INSTALL_CLASS");
  assert.match(SOURCE, /<button onClick=\{install\} className=\{INSTALL_CLASS\}>/);

  const drawn = px(install, "h");
  assert.ok(drawn !== undefined, "no height of its own, so the .btn-glow floor makes it 44px tall and the card with it");

  // The region is an absolutely positioned ::after, and that is placed against
  // the padding box: it grows from inside the border, not from the edge that
  // is drawn. `h-8` is a 32px box and a 42px region, which a browser measured
  // and these sums, fed the 32, did not.
  assert.ok(install.includes("btn-glow"), "Install is no longer a .btn-glow, so its border is not the one read here");
  const border = borderOf("btn-glow");
  assert.ok(border > 0, "the .btn-glow border is gone; this test's subtraction is stale");
  const width = 60; // any width: only the height is asked about
  const region = tapRegion(install.join(" "), drawn - 2 * border, width);
  assert.ok(region.h >= THUMB, `Install answers ${region.h}px of height`);

  // Sideways it must not grow at all: the cross's own 44px starts inside the
  // gap, and a region reaching out of Install would meet it there.
  assert.equal(region.w, width, "Install's region reaches sideways, toward the cross");
});

test("the card is one row", () => {
  const list = card();
  assert.ok(list.includes("flex"));
  assert.ok(!list.some((c) => c.startsWith("flex-wrap")), "the card wraps, and the buttons get a line of their own");
  assert.match(SOURCE, /<div className="flex-1 min-w-0">/, "the words can no longer shrink, so they push the buttons off the card");
});

test("on Android the title and the sentence are cut to a line each", () => {
  for (const name of ["TITLE_CLASS", "ANDROID_HINT_CLASS"]) {
    assert.ok(named(name).includes("truncate"), `${name} can wrap, and every extra line is 16-20px of somebody's button`);
  }
  assert.match(SOURCE, /<p className=\{TITLE_CLASS\}/);
  assert.match(SOURCE, /<p className=\{isIOS \? IOS_HINT_CLASS : ANDROID_HINT_CLASS\}/);
});

test("on iOS the sentence is the instruction and is never cut", () => {
  const hint = named("IOS_HINT_CLASS");
  assert.ok(!hint.some((c) => c === "truncate" || c.startsWith("line-clamp")), "the Share → Add to Home Screen steps are clipped");
  assert.ok(!named("IOS_ICON_CLASS").includes("hidden"));
});

test("the Android card is no taller than its two lines of type and a little padding", () => {
  const list = card();
  const pad = px(list, "py");
  assert.ok(pad !== undefined, "the card sets no vertical padding of its own");

  // text-sm is 14px on a 20px line; text-xs is 12px and `leading-snug` is 1.375.
  const title = named("TITLE_CLASS");
  const hint = named("ANDROID_HINT_CLASS");
  assert.ok(title.includes("text-sm") && hint.includes("text-xs") && hint.includes("leading-snug"));
  const words = 20 + 12 * 1.375;

  // The row is as tall as the tallest thing in it. The cross counts as its
  // face, because its margin takes the rest back.
  const dismiss = named("DISMISS_CLASS");
  const cross = (px(dismiss, "h") ?? 0) - 2 * (px(dismiss, "-m") ?? 0);
  const row = Math.max(words, px(named("INSTALL_CLASS"), "h") ?? THUMB, cross, px(named("ANDROID_ICON_CLASS"), "h") ?? 0);

  const height = row + 2 * pad + 2; // and a 1px border top and bottom
  assert.ok(height <= 60, `the card is ${height}px tall before anything wraps`);
  // The brief's bar: card plus the 12px seat under it, under 90px.
  assert.ok(height + 12 <= 90, `the bar is ${height + 12}px tall`);
});

test("on Android the icon gives way under 400px, where Install needs the room", () => {
  const icon = named("ANDROID_ICON_CLASS");
  assert.ok(icon.includes("hidden"));
  assert.ok(icon.includes("min-[400px]:block"));
  assert.match(SOURCE, /className=\{isIOS \? IOS_ICON_CLASS : ANDROID_ICON_CLASS\}/);
});
