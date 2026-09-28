/**
 * `/` must not fetch a font file for text that sits screens below the first
 * one while a phone on Slow 4G is still waiting to be able to tap Start.
 *
 * Google's fonts are split by `unicode-range`, and the browser fetches a
 * range's file the moment it lays out a character in it. The one character
 * on `/` in the latin-ext range is the ˣ of the solver demo's `∫ 2x · eˣ² dx`,
 * four screens down; on main laying it out fetched Geist Mono's latin-ext
 * file (15 KB, highest priority, the same pipe as the scripts the Start
 * button waits for) before the page hydrated. w31 measured it on a local
 * `next start` with an Instagram phone's user agent at 390×844, Slow 4G and a
 * 4× CPU: failing only that file moved "Start answers a tap" from 9131 to
 * 8858 ms (median of 3), and the fix below, main against it in 10 interleaved
 * pairs, from 9111 to 8865 ms (paired median −229 ms; the last pre-hydration
 * script's median 8655 → 8320 ms, every b1 run under every main run).
 *
 * The fix is `content-visibility: auto` on that line: the browser skips its
 * layout until it nears the screen, so the file is fetched then, not with the
 * first paint. `contain-intrinsic-block-size` keeps its box while skipped so
 * nothing moves when it is drawn.
 *
 * And the element must leave its glyphs room. `content-visibility: auto`
 * brings paint containment, which clips everything the element draws to its
 * padding box, and the ∫ rises above its 20 px line: w31's first version cut
 * its top curl off (the reviewer's pixel diff: rows 45–49 of the card at
 * 390 px wide, the curl on main, background on the branch). So the element
 * carries padding for its ink and takes the same amount back with a negative
 * margin, which leaves its footprint exactly where it was: the w31 fix's
 * card crops at 390 px are byte-identical to main's. This test reads the page's JSX and fails
 * when a text in the latin-ext range is rendered outside such an element, and
 * when an English string the page shows carries one (a dictionary string has
 * no element of its own to defer, so it would fetch the file on every load).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

import { src } from "./source-scan";
import en from "../lib/i18n/dictionaries/en";

/**
 * Geist Mono's latin-ext face as next/font writes it into the build's CSS.
 * Characters that are in its latin face too (U+304, U+308, U+329, U+2020)
 * are left out: those are served by the file the first screen already needs.
 */
const LATIN_EXT: [number, number][] = [
  [0x100, 0x2ba], [0x2bd, 0x2c5], [0x2c7, 0x2cc], [0x2ce, 0x2d7], [0x2dd, 0x2ff],
  [0x1d00, 0x1dbf], [0x1e00, 0x1e9f], [0x1ef2, 0x1eff],
  [0x20a0, 0x20ab], [0x20ad, 0x20c0], [0x2113, 0x2113], [0x2c60, 0x2c7f], [0xa720, 0xa7ff],
];
const latinExt = (s: string) =>
  [...s].filter((c) => {
    const p = c.codePointAt(0)!;
    return LATIN_EXT.some(([a, b]) => p >= a && p <= b);
  });

const FILE = "app/landing-page.tsx";

/** Every piece of text the page's JSX writes itself, with where it sits. */
function jsxTexts(code: string) {
  const sf = ts.createSourceFile(FILE, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: { text: string; node: ts.Node }[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isJsxText(n)) out.push({ text: n.text, node: n });
    // {"…"} and {`…`} children, which are text on the page just the same.
    if (ts.isJsxExpression(n) && n.expression && ts.isStringLiteralLike(n.expression) && !ts.isJsxAttribute(n.parent)) {
      out.push({ text: n.expression.text, node: n });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** The inline style object of a JSX element, as { property: source text }. */
function styleOf(el: ts.JsxElement): Record<string, string> {
  const style: Record<string, string> = {};
  for (const a of el.openingElement.attributes.properties) {
    if (!ts.isJsxAttribute(a) || a.name.getText() !== "style") continue;
    const e = a.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined;
    if (!e || !ts.isObjectLiteralExpression(e)) continue;
    for (const p of e.properties) {
      if (ts.isPropertyAssignment(p)) style[p.name.getText()] = p.initializer.getText();
    }
  }
  return style;
}

/** The nearest enclosing element that skips its own layout while off screen. */
function deferredBy(node: ts.Node): Record<string, string> | null {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if (ts.isJsxElement(n)) {
      const s = styleOf(n);
      if (s.contentVisibility === '"auto"') return s;
    }
  }
  return null;
}

test("the page does write a latin-ext character, so the next test is not vacuous", () => {
  const found = jsxTexts(src(FILE)).filter((t) => latinExt(t.text).length);
  assert.ok(found.length >= 1, "no latin-ext text left on / — retire this file with the ∫ line");
  assert.ok(found.some((t) => t.text.includes("eˣ²")), "the solver demo's integral moved or changed");
});

test("every latin-ext text on / waits for its screen, and keeps its box while it waits", () => {
  const code = src(FILE);
  for (const { text, node } of jsxTexts(code)) {
    const chars = latinExt(text);
    if (!chars.length) continue;
    const line = code.slice(0, node.getStart()).split("\n").length;
    const s = deferredBy(node);
    assert.ok(
      s,
      `${FILE}:${line} lays out ${chars.join("")} (in ${JSON.stringify(text.trim())}) with the first screen, ` +
        "which fetches the latin-ext font file before Start answers a tap — put it in an element with contentVisibility: \"auto\"",
    );
    assert.match(
      s.containIntrinsicBlockSize ?? "",
      /^"auto \d/,
      `${FILE}:${line}: a skipped element with no intrinsic size is 0 px tall, and the page jumps when it is drawn`,
    );
    assertInkRoom(s, `${FILE}:${line}`);
  }
});

/**
 * Padding for the glyphs to draw into, on every side, taken back by an equal
 * negative margin. Any other longhand beside the pair could undo either half,
 * so there may be none.
 */
function assertInkRoom(s: Record<string, string>, where: string) {
  const pad = /^"(\d*\.?\d+)rem"$/.exec(s.padding ?? "");
  assert.ok(
    pad && Number(pad[1]) >= 0.25,
    `${where}: content-visibility: auto clips paint to the padding box, and a glyph taller than its line ` +
      "(the ∫) loses its top — give the element padding: \"0.5rem\" for its ink",
  );
  assert.equal(
    s.margin,
    `"-${pad[1]}rem"`,
    `${where}: the ink padding must be taken back by an equal negative margin, or the line's footprint grows and everything below it moves`,
  );
  const stray = Object.keys(s).filter((k) => /^(padding|margin)./.test(k));
  assert.deepEqual(stray, [], `${where}: a longhand beside the padding/margin pair changes one side of it`);
}

test("the ink-room rule refuses a deferred line that would clip or move", () => {
  const ok = { contentVisibility: '"auto"', containIntrinsicBlockSize: '"auto 1.25rem"', padding: '"0.5rem"', margin: '"-0.5rem"' };
  assert.doesNotThrow(() => assertInkRoom(ok, "ok"));
  // w31's first version: no room, so the ∫ was clipped at the line box.
  const bare = Object.fromEntries(Object.entries(ok).filter(([k]) => k !== "padding" && k !== "margin"));
  assert.throws(() => assertInkRoom(bare, "bare"), /clips paint/);
  // Room, but the line's footprint grows by it.
  assert.throws(() => assertInkRoom({ ...ok, margin: '"0"' }, "grows"), /equal negative margin/);
  assert.throws(() => assertInkRoom({ ...ok, margin: '"-0.25rem"' }, "uneven"), /equal negative margin/);
  // A longhand that puts one side back.
  assert.throws(() => assertInkRoom({ ...ok, marginBottom: "0" }, "side"), /longhand/);
});

test("no English string / shows carries a latin-ext character", () => {
  const code = src(FILE);
  const keys = new Set<string>();
  for (const m of code.matchAll(/\bt\("([\w.]+)"/g)) keys.add(m[1]);
  // The page's own namespace, whole, for the keys it builds at run time.
  const walk = (v: unknown, path: string, out: [string, string][]) => {
    if (typeof v === "string") out.push([path, v]);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`, out);
    return out;
  };
  const strings = walk((en as Record<string, unknown>).landing, "landing", []);
  for (const key of keys) {
    const v = key.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), en);
    walk(v, key, strings);
  }
  assert.ok(strings.length > 50, "read too few of the page's strings to mean anything");
  const carrying = strings.filter(([, v]) => latinExt(v).length).map(([k, v]) => `${k}: ${latinExt(v).join("")}`);
  assert.deepEqual(carrying, [], "these strings fetch Geist Mono's (or the body font's) latin-ext file on every load of /");
});
