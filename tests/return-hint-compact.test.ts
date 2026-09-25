/**
 * The rule: the way-back strip an account with no pack sees under the hero —
 * and any account on a day with cards due — is the compact one: one sentence,
 * the copy button and the ×. The strip at the top of the page, for everyone
 * else, is the whole panel it always was.
 *
 * Moving it under the hero (tests/return-hint-slot) took it off the top of a
 * new account's first screen, and it was still the whole panel there: 331px
 * from y511 of an 844px Instagram view, heading, two paragraphs, the address
 * and a full-width button, beside "Create your first pack". Compact it draws
 * 117px from the same y511 and ends at y628, the CTA still at y428 above it;
 * 136px at 320 wide, where the sentence takes three lines. A refused copy adds
 * the address under the button and makes it 141px, with the button left where
 * it was pressed.
 *
 * What it keeps is what the strip is for. The heading is still the region's
 * name, so the landmark is not anonymous. The × is still the return strip's
 * own dismissal, so dismissing the short form dismisses the long one it grows
 * into the day a pack exists. The copy button copies the same link at the same
 * thumb's height. And a copy the clipboard refuses still puts the address on
 * screen — only then, because printed standing it is a line of machine text
 * in a strip whose whole point is to be short.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { block, closeParen, guardsAt, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const HOME = "app/signed-in-home.tsx";
const HINT = "components/BrowserHint.tsx";

// ── the page ───────────────────────────────────────────────────────────────

/** The home's `<BrowserHint` tags, by the slot whose answer draws each one. */
function sitesBySlot(s: string): Map<string, string> {
  const out = new Map<string, string>();
  for (let at = s.indexOf("<BrowserHint"); at >= 0; at = s.indexOf("<BrowserHint", at + 1)) {
    const guard = (guardsAt(s, at)[0] ?? "").trim();
    const slot = /^hintSlot === "(\w+)" &&$/.exec(guard)?.[1] ?? `(${guard || "unguarded"})`;
    assert.ok(!out.has(slot), `two strips are drawn in the ${slot} slot`);
    out.set(slot, tag(s, at));
  }
  return out;
}

test("the under-the-hero slot draws the compact strip, and the top slot the whole one", () => {
  const s = withoutComments(src(HOME));
  const sites = sitesBySlot(s);
  assert.deepEqual([...sites.keys()].sort(), ["belowHero", "top"],
    "the home no longer draws the strip once in each slot — tests/return-hint-slot says where");

  const below = sites.get("belowHero") ?? "";
  assert.match(below, /\bvariant="return"/, `the zero-pack site draws a different strip: ${below}`);
  assert.match(below, /\scompact(?:=\{true\})?(?=\s|\/?>)/,
    `the zero-pack site draws the whole panel again, 331px of a new account's first screen: ${below}`);

  // The top slot is every account that owns a pack, and the strip there is the
  // one written for them: the reasons, the menu, the address. None of it cut.
  const top = sites.get("top") ?? "";
  assert.match(top, /\bvariant="return"/, `the top site draws a different strip: ${top}`);
  assert.doesNotMatch(top, /\bcompact\b/, `the top site lost the whole panel to the zero-pack one: ${top}`);
});

// ── the strip ──────────────────────────────────────────────────────────────

type Arm = { from: number; to: number; text: string };

/**
 * The two arms of the one `{brief ? (…) : (…)}` in the strip — the compact
 * layout and the whole one — with where each sits, so a position found in one
 * can be asked about in the file it came from.
 */
function arms(s: string): { brief: Arm; whole: Arm } {
  const at = s.indexOf("{brief ? (");
  assert.ok(at >= 0, `${HINT} no longer picks its layout with {brief ? (…) : (…)}`);
  assert.equal(s.indexOf("{brief ? (", at + 1), -1, `${HINT} picks its layout on \`brief\` twice`);
  const open = s.indexOf("(", at);
  const end = closeParen(s, open);
  const colon = /^\s*:\s*\(/.exec(s.slice(end));
  assert.ok(colon, "the compact arm is not followed by the whole strip's");
  const open2 = end + colon[0].length - 1;
  const end2 = closeParen(s, open2);
  return {
    brief: { from: open, to: end, text: s.slice(open, end) },
    whole: { from: open2, to: end2, text: s.slice(open2, end2) },
  };
}

/** Just past the `</div>` closing the `<div` at `open`, counting divs only. */
function divEnd(s: string, open: number): number {
  let depth = 0;
  const re = /<div\b|<\/div>/g;
  re.lastIndex = open;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m[0] === "</div>") {
      if (--depth === 0) return m.index + m[0].length;
    } else if (!tag(s, m.index).endsWith("/>")) depth++;
  }
  return s.length;
}

/** Every `<button` tag in `arm`, whole. */
function buttons(s: string, arm: Arm): string[] {
  return [...arm.text.matchAll(/<button\b/g)].map((m) => tag(s, arm.from + (m.index ?? 0)));
}

test("only the return strip has a compact form", () => {
  const s = withoutComments(src(HINT));
  assert.match(s, /const returning = variant === "return";/);
  assert.match(s, /const brief = returning && compact;/,
    "`compact` now shortens a strip other than the signed-in one — /auth's line or a demo's panel");
});

test("the compact strip is drawn inside the one region, still named by the heading", () => {
  const s = withoutComments(src(HINT));
  const regions = [...s.matchAll(/role="region"/g)];
  assert.equal(regions.length, 1, `${HINT} draws ${regions.length} regions; the compact form has a frame of its own`);

  const open = s.lastIndexOf("<div", regions[0].index);
  const region = tag(s, open);
  assert.match(region, /\saria-label=\{heading\}(?=\s|>)/,
    `the region is no longer named by the heading in every form, so the short one is an anonymous landmark: ${region}`);
  assert.match(s, /const heading = t\(returning \? "growth\.webview\.returnHeading" : "growth\.webview\.heading"\);/,
    "the heading is chosen some other way — the compact strip has to carry the return strip's own name");

  const { brief, whole } = arms(s);
  assert.ok(open + region.length <= brief.from && whole.to <= divEnd(s, open),
    "the layout choice is not inside the named region, so one of its arms is drawn without a name");
});

test("the compact strip says one sentence: no heading on screen, no paragraph about the menu", () => {
  const s = withoutComments(src(HINT));
  const { brief, whole } = arms(s);
  assert.match(whole.text, /t\("growth\.webview\.how"\)/,
    "the whole strip lost its paragraph about the menu, so this is reading the wrong arm");

  assert.doesNotMatch(brief.text, /growth\.webview\.how/, "the compact strip explains the webview's menu again");
  assert.doesNotMatch(brief.text, /\{heading\}/, "the compact strip prints its heading as well as being named by it");
  assert.match(brief.text, /\{body\}/, "the compact strip no longer says anything");
  assert.match(s, /const body = brief\s*\?\s*t\("growth\.webview\.returnShort"\)/,
    "the compact strip's sentence is not the short one");
});

test("the compact strip prints the address only when the copy failed", () => {
  const s = withoutComments(src(HINT));
  const { brief } = arms(s);
  const calls = [...brief.text.matchAll(/shownLink\(/g)];
  assert.equal(calls.length, 1, `the compact strip prints the address ${calls.length} times`);

  const guard = (guardsAt(s, brief.from + (calls[0].index ?? 0))[0] ?? "").trim();
  assert.match(guard, /^copied === "failed" &&/,
    `the compact strip prints the address on some other condition, or always: ${guard.split("\n")[0] || "(nothing)"}`);
});

test("the compact strip's × is the return strip's own dismissal", () => {
  const s = withoutComments(src(HINT));
  const { brief } = arms(s);
  const xs = buttons(s, brief).filter((b) => /aria-label=\{t\("common\.dismiss"\)\}/.test(b));
  assert.equal(xs.length, 1, `the compact strip has ${xs.length} dismiss buttons`);
  assert.match(xs[0], /\sonClick=\{dismiss\}(?=\s|>)/,
    `the compact strip's × is not the strip's own dismiss, so it can remember the wrong flag: ${xs[0]}`);

  // And `dismiss` is the return strip's. Dismissed here, the strip stays gone
  // at the top of the page the day this account builds a pack; dismissed with
  // the demo's flag, it comes back there, and the demo's strip is gone instead.
  assert.match(s, /const ownDismissal = variant === "return";/,
    "the return strip's own dismissal now depends on something other than being the return strip");
  const at = s.indexOf("function dismiss()");
  assert.ok(at >= 0, `${HINT} has no dismiss()`);
  const body = block(s, s.indexOf("{", at));
  assert.match(body, /if \(ownDismissal\) rememberBrowserHintReturnDismissed\(\);\s*else rememberBrowserHintDismissed\(\);/,
    `dismiss() no longer remembers the return strip's flag for the return strip: ${body}`);
  assert.match(s, /setDismissed\(ownDismissal \? browserHintReturnDismissed\(\) : browserHintDismissed\(\)\)/,
    "the strip no longer reads back the flag its own × writes");
});

test("the compact strip's copy button copies the same link at a thumb's height", () => {
  const s = withoutComments(src(HINT));
  const { brief } = arms(s);
  const copies = buttons(s, brief).filter((b) => /\sonClick=\{\(\) => void copyLink\(\)\}/.test(b));
  assert.equal(copies.length, 1, `the compact strip has ${copies.length} copy buttons`);
  assert.match(copies[0], /\bmin-h-11\b/, `the compact copy button dropped its 44px floor: ${copies[0]}`);
  assert.match(block(s, s.indexOf("{", s.indexOf("async function copyLink()"))), /copyText\(href\)/,
    "the copy button copies something other than the link the strip built");
});
