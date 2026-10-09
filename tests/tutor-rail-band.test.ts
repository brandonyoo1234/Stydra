/**
 * The rule: the band the desktop tutor rail occupies, measured from the
 * physical right edge of the display, is one number. The panel's own box and
 * the margin the page reserves for it must both be that number, and both have
 * to move when the right safe-area inset does, because `right-0` under
 * `viewport-fit=cover` is the display edge, not the edge of the safe area.
 *
 * The margin used to be a plain pixel literal, so on a notched phone in
 * landscape the rail covered the page by exactly the inset. Literals cannot be
 * made to agree; a shared measurement can.
 *
 * Two more rules live here because they are about the same strip of screen.
 * The rail starts as its handle in a window too narrow to hold it and the page
 * side by side: open, it left /upgrade's three plan columns 442px at 768 and
 * 698px at 1024. And the floating theme picker, which used to sit beside the
 * rail in the top right corner, is out of the page header's row: there it
 * covered half of "+ New pack" and of every Back link, and a click on the
 * middle of either opened the theme menu.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tag } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { edgesPinned, insetsSpent, ruleFor } from "./edge-chrome";
import {
  RAIL_OPEN_PX, RAIL_COLLAPSED_PX, RAIL_STARTS_OPEN_FROM_PX,
  railWidthPx, railBand, railReserve, railStartsCollapsed,
} from "../lib/tutor-rail";

/** Tailwind's `md`, in CSS pixels: where the rail, and the pages' own columns, begin. */
const MD_PX = 768;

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

test("with no rail the page reserves nothing", () => {
  for (const inset of insets()) {
    for (const collapsed of [false, true]) {
      assert.equal(px(railReserve(false, collapsed), inset), 0);
    }
  }
});

test("the rail starts as its handle in a window that cannot hold it and the page", () => {
  // The four widths either side of the two edges: `md`, where the rail first
  // exists, and the width it starts open from.
  assert.equal(railStartsCollapsed(MD_PX - 1), true);
  assert.equal(railStartsCollapsed(MD_PX), true);
  assert.equal(railStartsCollapsed(1099), true);
  assert.equal(railStartsCollapsed(1100), false);
  // The iPad and the half-screen laptop window the rule is for, and the
  // laptops it must leave alone.
  for (const w of [820, 900, 1024]) assert.equal(railStartsCollapsed(w), true, `${w}px opens the rail`);
  for (const w of [1280, 1440, 2560]) assert.equal(railStartsCollapsed(w), false, `${w}px starts the rail closed`);
  // One edge, and the constant is it.
  assert.equal(railStartsCollapsed(RAIL_STARTS_OPEN_FROM_PX - 1), true);
  assert.equal(railStartsCollapsed(RAIL_STARTS_OPEN_FROM_PX), false);
  const r = rng(20261009);
  for (let i = 0; i < 200; i++) {
    const w = Math.floor(r() * 3000);
    assert.equal(railStartsCollapsed(w), w < RAIL_STARTS_OPEN_FROM_PX, `at ${w}px`);
  }
  // What the edge is for. The pages lay their columns out on the viewport's
  // `md`, so wherever the rail is open the page beside it has to be at least
  // that wide itself, or a three-column grid is drawn in a phone's width.
  assert.ok(
    RAIL_STARTS_OPEN_FROM_PX - RAIL_OPEN_PX >= MD_PX,
    `an open rail at ${RAIL_STARTS_OPEN_FROM_PX}px leaves the page ${RAIL_STARTS_OPEN_FROM_PX - RAIL_OPEN_PX}px, under the ${MD_PX}px its columns assume`,
  );
});

test("the wrapper starts the rail from the window's width, once, and never again", () => {
  const wrapper = withoutComments(src("app/loading-wrapper.tsx"));
  // The server cannot know the width, so the state itself starts open and the
  // one place that closes it is a mount effect asking the helper.
  assert.match(wrapper, /const \[collapsed, setCollapsed\] = useState\(false\);/);
  const closes = [...wrapper.matchAll(/setCollapsed\(true\)/g)];
  assert.equal(closes.length, 1, `the wrapper closes the rail in ${closes.length} places, expected the one mount effect`);
  const at = closes[0].index!;
  const effect = wrapper.slice(wrapper.lastIndexOf("useEffect(", at), wrapper.indexOf("}, [", at) + 6);
  assert.match(
    effect.replace(/\s+/g, " "),
    /^useEffect\(\(\) => \{ if \(railStartsCollapsed\(window\.innerWidth\)\) setCollapsed\(true\); \}, \[\]\)/,
    `the rail's starting state is not the helper's answer for this window, on mount only: ${effect}`,
  );
  // Before the session read that puts the rail on screen: effects run in
  // source order, and that read is started by the mount effect that also
  // listens for "open-ai-tutor".
  const opener = wrapper.indexOf('addEventListener("open-ai-tutor"');
  assert.ok(opener > at, "the rail's starting width is read after the effect that can put the rail on screen");
  // A student's toggle is theirs: nothing here watches the window afterwards.
  assert.ok(!/["'`]resize["'`]/.test(wrapper), "the wrapper listens for resize, which would undo the student's own toggle");
  assert.ok(!wrapper.includes("matchMedia("), "the wrapper watches a media query, which would undo the student's own toggle");
  // And asking for the tutor still opens it at any width.
  const handler = wrapper.slice(wrapper.lastIndexOf("const handleOpen", opener), opener);
  assert.match(handler, /setCollapsed\(false\)/, `"open-ai-tutor" no longer opens the rail: ${handler}`);
});

test("the desktop theme picker is out of the header's row, and its menu opens on screen", () => {
  const wrapper = withoutComments(src("app/loading-wrapper.tsx"));
  // Two pickers: the phone's, a tab in the bottom nav, and the desktop one,
  // the last thing the wrapper renders.
  const at = wrapper.lastIndexOf("<ThemePicker");
  assert.notEqual(at, wrapper.indexOf("<ThemePicker"), "the wrapper renders one theme picker, expected the phone's and the desktop's");
  const picker = tag(wrapper, at);
  const box = tag(wrapper, wrapper.lastIndexOf("<div", at));
  const classes = classesOf(box);
  assert.ok(classes.includes("fixed") && classes.includes("hidden") && classes.includes("md:block"), `not the desktop picker's box: ${box}`);
  // Every signed-in page's header is the top row, and its right-hand button is
  // where this used to be drawn.
  assert.deepEqual(
    classes.filter((c) => /^-?(top|inset|inset-y)-/.test(c.split(":").pop()!)), [],
    `the desktop theme picker is pinned to the top of the screen, over the page header: ${box}`,
  );
  assert.doesNotMatch(box, /\btop:/, `the desktop theme picker is offset from the top of the screen: ${box}`);
  // Nor beside the rail, which is the same corner by another name.
  assert.doesNotMatch(box, /\bright:/, `the desktop theme picker is measured from the right edge, the header button's: ${box}`);
  assert.ok(!classes.some((c) => /^right-\d/.test(c)), `the desktop theme picker is pinned to the right edge: ${box}`);
  assert.equal(wrapper.split("clearOfRail(").length - 1, 0, "the wrapper still floats something beside the rail");
  // The bottom left, clear of both insets a phone on its side has there.
  assert.match(box, /left: "calc\(1rem \+ var\(--safe-left\)\)"/, `the picker is not one gap in from the left safe edge: ${box}`);
  assert.match(box, /bottom: "calc\(1rem \+ var\(--safe-bottom\)\)"/, `the picker is not one gap up from the bottom safe edge: ${box}`);
  // From the bottom of the screen the menu can only open upward.
  assert.match(picker, /\bdropUp\b/, `the picker at the foot of the screen opens its menu downward, off it: ${picker}`);
  // The picker hangs its menu from its right edge, and the menu is wider than
  // the pill: in the left corner that is off the left of the screen unless the
  // box turns it round.
  const menu = withoutComments(src("components/ThemePicker.tsx"));
  const list = tag(menu, menu.lastIndexOf("<div", menu.indexOf('role="listbox"')));
  assert.match(list, /\babsolute right-0\b/, `the picker's menu is no longer hung from its right edge, so the box's override is stale: ${list}`);
  for (const c of ["[&_[role=listbox]]:left-0", "[&_[role=listbox]]:right-auto"]) {
    assert.ok(classes.includes(c), `the box does not turn the menu to open from the pill's left edge (${c}): ${box}`);
  }
});

test("the chrome asks for the band rather than spelling it out", () => {
  // The band is measured once, in lib/tutor-rail.ts, and asked for from two
  // files: the chrome sizes its own panel to it, and app/loading-wrapper.tsx —
  // which mounts the chrome and is on the page whether or not the chrome is —
  // reserves the page's margin. Neither writes the number down.
  const chrome = withoutComments(src("app/ai-tutor-chrome.tsx"));
  const wrapper = withoutComments(src("app/loading-wrapper.tsx"));
  for (const [rel, code] of [["app/ai-tutor-chrome.tsx", chrome], ["app/loading-wrapper.tsx", wrapper]] as const) {
    assert.ok(
      code.includes('from "@/lib/tutor-rail"'),
      `${rel} no longer imports the one measurement of the rail's band`,
    );
    for (const n of [RAIL_OPEN_PX, RAIL_COLLAPSED_PX]) {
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
  // Two places need the band and each asks for it exactly once, in the file
  // that owns the element: the panel's own box in the chrome, and the margin
  // the page reserves in the wrapper.
  for (const [helper, owner, other] of [
    ["railBand(", chrome, wrapper],
    ["railReserve(", wrapper, chrome],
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
