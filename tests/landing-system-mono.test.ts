/**
 * `/` draws its mono text in the device's own monospace, so it never fetches
 * Geist Mono.
 *
 * Chrome fetches a web font when it lays out a character the face covers,
 * anywhere in the tree, and `/` lays out mono text at first render: the app
 * preview's title bar on the first screen, the How numerals and the toolkit
 * counts below it. On main that pulled Geist Mono's latin file (23 KB, highest
 * priority) into Slow 4G's pipe beside the scripts the Start button waits for.
 * w33 points `--font-mono` at local faces on the page's root instead
 * (SYSTEM_MONO in app/landing-page.tsx).
 *
 * This reads the source, so it runs every time; the served HTML is checked by
 * tests/landing-deferral-built.test.ts when a fresh build is there.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const FILE = "app/landing-page.tsx";
/** The files that render `/`'s signed-out page and write mono text. */
const RENDERED_UNDER_ROOT = [FILE, "components/ScrollStory.tsx"];

function systemMono(sf: ts.SourceFile): string | null {
  let value: string | null = null;
  const visit = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && n.name.getText() === "SYSTEM_MONO" && n.initializer && ts.isStringLiteralLike(n.initializer)) value = n.initializer.text;
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return value;
}

/** The `style` object of the element carrying `data-anon-home`, as { key: source text }. */
function rootStyle(sf: ts.SourceFile): Record<string, string> | null {
  let style: Record<string, string> | null = null;
  const visit = (n: ts.Node) => {
    if (ts.isJsxOpeningElement(n) && n.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText() === "data-anon-home")) {
      for (const a of n.attributes.properties) {
        if (!ts.isJsxAttribute(a) || a.name.getText() !== "style" || !a.initializer || !ts.isJsxExpression(a.initializer)) continue;
        let e = a.initializer.expression;
        while (e && (ts.isAsExpression(e) || ts.isParenthesizedExpression(e) || ts.isSatisfiesExpression(e))) e = e.expression;
        if (!e || !ts.isObjectLiteralExpression(e)) continue;
        style = {};
        for (const p of e.properties) if (ts.isPropertyAssignment(p)) style[p.name.getText().replace(/^["']|["']$/g, "")] = p.initializer.getText();
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return style;
}

test("the page root points --font-mono at SYSTEM_MONO, and SYSTEM_MONO names only faces a device has", () => {
  const sf = ts.createSourceFile(FILE, src(FILE), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const stack = systemMono(sf);
  assert.ok(stack, `${FILE} no longer declares SYSTEM_MONO as a string`);
  assert.doesNotMatch(stack, /geist|var\(/i, "SYSTEM_MONO reaches a web font, which fetches it on every load of /");
  assert.match(stack, /^Menlo, ui-monospace,/, "a named Apple face leads (the ui-monospace alias first cost a paired median 44 ms of first paint in w33), with the system alias behind it");
  assert.match(stack, /, monospace$/, "the generic family closes the stack");
  const style = rootStyle(sf);
  assert.ok(style, "the data-anon-home root lost its style object");
  assert.equal(style["--font-mono"], "SYSTEM_MONO", "the root no longer overrides --font-mono, so every .mono under it is Geist Mono again");
});

test("nothing under the root asks for Geist Mono by name", () => {
  for (const f of RENDERED_UNDER_ROOT) {
    const code = withoutComments(src(f));
    assert.doesNotMatch(code, /--font-geist-mono|Geist Mono|GeistMono/, `${f} names Geist Mono directly, past the root's --font-mono`);
    assert.match(code, /\b(mono|font-mono)\b/, `${f} writes no mono text any more — drop it from this list`);
  }
});

/**
 * Android's platform font config (AOSP frameworks/base/data/fonts/fonts.xml)
 * aliases these names to `serif-monospace`, which is Cutive Mono, a typewriter
 * serif. Android ships none of the Apple, Windows or Linux names in
 * SYSTEM_MONO, so the first of these in the stack is the face it draws, and it
 * never reaches the generic `monospace` (Droid Sans Mono). Read off the
 * config, not seen on a device.
 */
const ANDROID_SERIF_MONO = ["courier", "courier new", "serif-monospace", "cutive mono"];

test("SYSTEM_MONO names nothing Android draws as a typewriter serif", () => {
  const sf = ts.createSourceFile(FILE, src(FILE), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const stack = systemMono(sf);
  assert.ok(stack, `${FILE} no longer declares SYSTEM_MONO as a string`);
  const families = stack.split(",").map((f) => f.trim().replace(/^["']|["']$/g, "").toLowerCase());
  for (const f of families) {
    assert.ok(
      !ANDROID_SERIF_MONO.includes(f),
      `SYSTEM_MONO names "${f}", which Android's fonts.xml aliases to Cutive Mono: every mono line on / would draw in a typewriter serif there`,
    );
  }
});
