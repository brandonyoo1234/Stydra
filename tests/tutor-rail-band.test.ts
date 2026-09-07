/**
 * The rule: the band the desktop tutor rail occupies, measured from the
 * physical right edge of the display, is one number. The panel's own box, the
 * margin the page reserves for it, and the offset anything floating beside it
 * uses to stay clear must all be that number — and all three have to move when
 * the right safe-area inset does, because `right-0` under `viewport-fit=cover`
 * is the display edge, not the edge of the safe area.
 *
 * Two of the three used to be plain pixel literals, so on a notched phone in
 * landscape the rail covered the page by exactly the inset and the theme
 * picker landed inside the rail. Literals cannot be made to agree; a shared
 * measurement can.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tag } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { edgesPinned, insetsSpent, ruleFor } from "./edge-chrome";
import {
  RAIL_OPEN_PX, RAIL_COLLAPSED_PX, RAIL_GAP_PX,
  railWidthPx, railBand, railReserve, clearOfRail,
} from "../lib/tutor-rail";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/**
 * Resolve the tiny CSS these helpers emit — a sum of `<n>px` terms and
 * `var(--safe-right)`, optionally wrapped in one `calc()` — to a number of
 * pixels at a given inset. Anything else is a length this test cannot vouch
 * for, and saying so is the point: a helper that starts emitting `%` or `em`
 * has stopped being a band measured against the other two.
 */
function px(expr: string, inset: number): number {
  const body = expr.startsWith("calc(") && expr.endsWith(")") ? expr.slice(5, -1) : expr;
  let total = 0;
  for (const term of body.split("+").map((t) => t.trim())) {
    if (term === "var(--safe-right)") {
      total += inset;
      continue;
    }
    const m = /^(-?\d+(?:\.\d+)?)px$/.exec(term);
    assert.notEqual(m, null, `${expr} has a term this test cannot read: ${JSON.stringify(term)}`);
    total += Number(m![1]);
  }
  return total;
}

/** The class tokens on a tag, in source order. */
function classesOf(tagText: string): string[] {
  const m = /className="([^"]*)"/.exec(tagText);
  return m === null ? [] : m[1].split(/\s+/).filter(Boolean);
}

/** Insets: the flat screen, the hairline, and a spread of real notch widths. */
function insets(): number[] {
  const r = rng(20260820);
  const out = [0, 1, 21, 44, 59];
  for (let i = 0; i < 15; i++) out.push(Math.floor(r() * 65));
  return out;
}

test("the evaluator reads the lengths it is given and refuses the ones it cannot", () => {
  assert.equal(px("0px", 44), 0);
  assert.equal(px("calc(10px + var(--safe-right))", 7), 17);
  assert.equal(px("calc(10px + var(--safe-right))", 0), 10);
  assert.equal(px("calc(0px + var(--safe-right))", 44), 44);
  assert.throws(() => px("calc(10em + var(--safe-right))", 0));
  assert.throws(() => px("calc(10px + var(--safe-left))", 0));
  assert.throws(() => px("100%", 0));
});

test("the page reserves exactly the band the rail occupies — no overlap, no gap", () => {
  for (const inset of insets()) {
    for (const collapsed of [false, true]) {
      const band = px(railBand(collapsed), inset);
      const reserved = px(railReserve(true, collapsed), inset);
      assert.equal(
        reserved, band,
        `at a ${inset}px inset the rail takes ${band}px and the page reserves ${reserved}px`,
      );
    }
  }
});

test("the band is the panel over the inset, so the panel's usable width never changes", () => {
  for (const inset of insets()) {
    for (const collapsed of [false, true]) {
      assert.equal(
        px(railBand(collapsed), inset) - inset, railWidthPx(collapsed),
        `a ${inset}px inset eats into the ${collapsed ? "collapsed" : "open"} rail's own width`,
      );
      assert.ok(railWidthPx(collapsed) > 0);
    }
  }
  // The band has to move with the inset at all, or the helper is a literal
  // wearing a calc(): open and collapsed both, since they are separate arms.
  assert.equal(px(railBand(false), 44) - px(railBand(false), 0), 44);
  assert.equal(px(railBand(true), 44) - px(railBand(true), 0), 44);
  assert.notEqual(railWidthPx(true), railWidthPx(false));
  assert.equal(railWidthPx(false), RAIL_OPEN_PX);
  assert.equal(railWidthPx(true), RAIL_COLLAPSED_PX);
});

test("a floating control clears the rail by the gap, and clears the notch without one", () => {
  for (const inset of insets()) {
    for (const collapsed of [false, true]) {
      assert.equal(
        px(clearOfRail(true, collapsed), inset) - px(railBand(collapsed), inset), RAIL_GAP_PX,
        `at a ${inset}px inset the floating control does not sit one gap clear of the rail`,
      );
      // With no rail there is nothing to clear but the notch itself.
      assert.equal(px(clearOfRail(false, collapsed), inset), inset + RAIL_GAP_PX);
      assert.ok(
        px(clearOfRail(false, collapsed), inset) >= inset,
        `at a ${inset}px inset the floating control sits under the notch`,
      );
      assert.equal(px(railReserve(false, collapsed), inset), 0);
    }
  }
  assert.ok(RAIL_GAP_PX > 0);
});

test("the chrome asks for the band rather than spelling it out", () => {
  // The band is measured once, in lib/tutor-rail.ts, and asked for from two
  // files: the chrome sizes its own panel to it, and app/loading-wrapper.tsx —
  // which mounts the chrome and is on the page whether or not the chrome is —
  // reserves the page's margin and floats the control beside it. Neither
  // writes the number down.
  const chrome = withoutComments(src("app/ai-tutor-chrome.tsx"));
  const wrapper = withoutComments(src("app/loading-wrapper.tsx"));
  for (const [rel, code] of [["app/ai-tutor-chrome.tsx", chrome], ["app/loading-wrapper.tsx", wrapper]] as const) {
    assert.ok(
      code.includes('from "@/lib/tutor-rail"'),
      `${rel} no longer imports the one measurement of the rail's band`,
    );
    for (const n of [RAIL_OPEN_PX, RAIL_COLLAPSED_PX, RAIL_OPEN_PX + RAIL_GAP_PX, RAIL_COLLAPSED_PX + RAIL_GAP_PX]) {
      assert.ok(
        !code.includes(`"${n}px"`),
        `${rel} still writes "${n}px" — the rail's band is measured in lib/tutor-rail.ts`,
      );
    }
  }
  // One margin reserves the rail, it is the page's rather than the panel's, and
  // it is the shared one.
  assert.equal(
    chrome.split("marginRight:").length - 1, 0,
    "the chrome reserves a margin of its own — the page's margin is the wrapper's to set",
  );
  const margins = [...wrapper.matchAll(/marginRight:([^,\n]*)/g)].map((m) => m[1]);
  assert.equal(margins.length, 1, `expected one marginRight in the wrapper, found ${margins.length}`);
  assert.ok(margins[0].includes("railReserve("), `the page's right margin is not the rail's band: ${margins[0]}`);
  // Three places need the band and each asks for it exactly once, in the file
  // that owns the element: the panel's own box in the chrome; the margin the
  // page reserves and the control floating beside it in the wrapper.
  for (const [helper, owner, other] of [
    ["railBand(", chrome, wrapper],
    ["railReserve(", wrapper, chrome],
    ["clearOfRail(", wrapper, chrome],
  ] as const) {
    const asked = owner.split(helper).length - 1;
    assert.equal(asked, 1, `${helper}) is asked for ${asked} times where its element lives, expected once`);
    assert.equal(other.split(helper).length - 1, 0, `${helper}) is asked for in the other file as well`);
  }
});

test("the element sized to the band also pays for the inset the band covers", () => {
  const wrapper = withoutComments(src("app/ai-tutor-chrome.tsx"));
  const at = wrapper.indexOf("width: railBand(");
  assert.notEqual(at, -1, "nothing in the chrome is sized to the rail's band");
  const panel = tag(wrapper, wrapper.lastIndexOf("<", at));
  assert.ok(
    edgesPinned(panel).includes("right"),
    `the rail is measured from the right edge and is not pinned to it: ${panel}`,
  );
  assert.ok(
    insetsSpent(panel).includes("right"),
    `the rail's box covers the right inset and nothing pads its contents clear of it: ${panel}`,
  );
  // The panel paints across its whole box, which is the precondition for the
  // next assertion: an offset would carry that paint off the display edge and
  // out of the band the page reserved, which is the bug this unit fixes.
  assert.match(panel, /background:/, `the rail no longer paints its own background: ${panel}`);

  const css = withoutCssComments(src("app/globals.css"));
  const paying = classesOf(panel)
    .map((token) => [token, ruleFor(css, token)] as const)
    .filter(([, rule]) => rule !== null && rule.includes("var(--safe-right)"));
  assert.ok(paying.length > 0, `no class on the rail reads the right inset: ${panel}`);
  for (const [token, rule] of paying) {
    assert.match(
      rule!, /padding-right:/,
      `.${token} pays the rail's inset without padding, so the panel's paint leaves the display edge: ${rule}`,
    );
    assert.doesNotMatch(
      rule!, /(^|[;{]|\s)right:/,
      `.${token} offsets the rail off the edge instead of padding it: ${rule}`,
    );
  }
});
