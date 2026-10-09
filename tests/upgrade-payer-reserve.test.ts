/**
 * /upgrade keeps the refund promise where it first drew it.
 *
 * Measured with headless Chrome on main, a signed-in free account at 390x844:
 * the silhouette of each paid card's button was replaced, the moment the plan
 * read landed, by the button plus CopyCheckoutLink's "copy the payment link"
 * and its sentence. That block is 117px there, so "Try it risk-free" under Get
 * Pro went from 403 to 520 and the Max card from 937 to 1053 — a layout shift
 * of 0.057 on every visit a signed-in free student makes to the page that
 * takes the money. A signed-out visitor never gets the block and never moved.
 *
 * The page now draws the block's box ahead of it, hidden, and app/globals.css
 * gives that box room only when the pre-paint mark from app/layout.tsx says a
 * session is stored. What has to stay true for the page not to jump again, or
 * to hold a hole open for good:
 *
 *  - the reserve is the same box: CopyCheckoutLink's button and sentence
 *    classes, its min-height, and the two strings `buy` hands it. These are
 *    read out of components/CheckoutLink.tsx here, not restated, because that
 *    file is not the page's to import constants from;
 *  - it stands once in each paid card, outside `skeleton`, which Pro draws
 *    twice while the month's copy stands beside the year's;
 *  - it is gone once the read is no longer out: signed out, plan known, or
 *    the read failed and the silhouette is all there will be;
 *  - the stylesheet shows it to a stored session only, and hides it from
 *    everyone, with no comment inside either block (Lightning CSS has dropped
 *    the declarations after one in this file before).
 *
 * Source pins, like tests/upgrade-buy-above-fold.test.ts; the measured before
 * and after are in the commit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { src, tag } from "./source-scan";

const page = withoutComments(src("app/upgrade/page.tsx"));
const link = withoutComments(src("components/CheckoutLink.tsx"));
// The sheet is judged with its comments out, like every other guard's. The one
// test that asks whether a comment stands inside a block needs the text they
// were taken from, so it is kept on the way through.
const kept = { raw: "" };
const css = withoutCssComments((kept.raw = src("app/globals.css")));
const rawCss = kept.raw;

/** The copy block as the component draws it. */
const real = link.slice(link.indexOf("export function CopyCheckoutLink"));
/** The page's stand-in for it, from its declaration to the end of its JSX. */
const reserveAt = page.indexOf("const payerReserve =");
const reserve = reserveAt < 0 ? "" : page.slice(reserveAt, page.indexOf("\n  );", reserveAt));

/** The first `<button …>` opening tag in a stretch of JSX, past the `>` of any arrow in a prop. */
const buttonTag = (jsx: string): string => {
  const at = jsx.search(/<button\b/);
  return at < 0 ? "" : tag(jsx, at);
};
const classOf = (tag: string): string | null => /className="([^"]*)"/.exec(tag)?.[1] ?? null;
const minHeightOf = (tag: string): string | null => /minHeight:\s*(\d+)/.exec(tag)?.[1] ?? null;

/** Every rule in the sheet whose selector names the reserve: [selector, declarations]. */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map((m) => [m[1].trim().replace(/\s+/g, " "), m[2]] as const)
  .filter(([selector]) => selector.includes("payer-reserve"));
const decls = (body: string): Record<string, string> =>
  Object.fromEntries(body.split(";").map((d) => d.split(":").map((s) => s.trim())).filter((d) => d.length === 2));

test("the page holds a hidden stand-in for the copy-link block", () => {
  assert.ok(reserve, "app/upgrade/page.tsx no longer declares `payerReserve`; the copy block arrives into no room and the refund line jumps");
  const wrapper = /<div\b[^>]*className="payer-reserve"[^>]*>/.exec(reserve)?.[0] ?? "";
  assert.ok(wrapper, "the stand-in is not wrapped in `.payer-reserve`, the class app/globals.css sizes and hides it by");
  assert.match(wrapper, /aria-hidden="true"/, "the stand-in is announced: a screen reader would read the copy button twice");
  assert.doesNotMatch(reserve, /data-billing-view/, "the stand-in is marked with a billing view; that stylesheet and this one would then both rule on its display");
});

test("the stand-in is the same box as CopyCheckoutLink's button and sentence", () => {
  const theirs = buttonTag(real), ours = buttonTag(reserve);
  assert.ok(classOf(theirs) && minHeightOf(theirs), "CopyCheckoutLink's button changed shape; re-read this file's anchors");
  assert.equal(classOf(ours), classOf(theirs), "the stand-in's button does not wear the copy button's classes, so it is not the copy button's height");
  assert.equal(minHeightOf(ours), minHeightOf(theirs), "the stand-in's button does not have the copy button's min-height");
  assert.match(ours, /\sdisabled\s/, "the stand-in's button can be pressed; it is a copy button that copies nothing");
  assert.doesNotMatch(ours, /onClick/, "the stand-in's button does something when pressed");

  const theirNote = /<p className="([^"]*)"[^>]*>\{note\}<\/p>/.exec(real)?.[1];
  assert.ok(theirNote, "CopyCheckoutLink's sentence changed shape; re-read this file's anchors");
  const ourNote = /<p className="([^"]*)"[^>]*>\{t\("upgrade\.payer\.note"\)\}<\/p>/.exec(reserve)?.[1];
  assert.equal(ourNote, theirNote, "the stand-in's sentence does not wear the note's classes, so it wraps to a different height");

  // Only what is always drawn. The read-only field with the link in it appears
  // after a refused copy, which is a press and not a load.
  assert.doesNotMatch(reserve, /<input\b/, "the stand-in reserves room for the refused-copy field, which is not there on arrival");
});

test("the stand-in holds the two strings the real block is given", () => {
  const given = /<CopyCheckoutLink\b[\s\S]*?\/>/.exec(page)?.[0] ?? "";
  const label = /label=\{(t\("[^"]+"\))\}/.exec(given)?.[1];
  const note = /note=\{(t\("[^"]+"\))\}/.exec(given)?.[1];
  assert.ok(label && note, "the page no longer hands CopyCheckoutLink a label and a note the way this test reads them");
  assert.ok(buttonTag(reserve) && reserve.slice(reserve.indexOf(buttonTag(reserve))).includes(`{${label}}`),
    `the stand-in's button does not hold ${label}, the label the copy button opens on, so it can wrap differently`);
  assert.ok(reserve.includes(`{${note}}</p>`), `the stand-in's sentence is not ${note}, the one the block draws`);
});

test("it is drawn only while the plan read is still out", () => {
  const gate = reserve.slice(0, reserve.indexOf("(\n"));
  assert.match(gate, /!signedOut\b/, "a signed-out visitor is never given the copy block, and must not hold room for it");
  assert.match(gate, /\bplan === null\b/, "once the plan is known the real block, or a subscriber's pill, has taken the silhouette's place");
  assert.match(gate, /!planFailed\b/, "a read that failed leaves the silhouette up for good, and the stand-in with it: a permanent gap above the refund line");
});

test("each paid card draws it once, and the silhouette does not carry it", () => {
  const free = page.indexOf('key: "free"'), pro = page.indexOf('key: "pro"'), max = page.indexOf('key: "max"');
  const end = page.indexOf("return (\n    <div className=\"min-h-screen");
  assert.ok(free > 0 && free < pro && pro < max && max < end, "the cards moved; re-read this file's anchors");
  const count = (from: number, to: number) => page.slice(from, to).split("{payerReserve}").length - 1;
  assert.equal(count(free, pro), 0, "the Free card holds room for a copy block it never draws");
  assert.equal(count(pro, max), 1, "Pro's card does not draw the stand-in exactly once");
  assert.equal(count(max, end), 1, "Max's card does not draw the stand-in exactly once");
  assert.equal(count(0, page.length), 2, "the stand-in is drawn somewhere other than the two paid cards");

  // After the silhouette and before the lines it used to push down.
  for (const [name, from, to] of [["Pro", pro, max], ["Max", max, end]] as const) {
    const card = page.slice(from, to);
    const at = card.indexOf("{payerReserve}");
    assert.ok(card.lastIndexOf("skeleton(", at) >= 0, `${name}: the stand-in is not under the button's silhouette`);
    assert.ok(card.indexOf("{offering && objections}", at) > at, `${name}: the stand-in is not above the refund promise`);
  }

  const skeletonAt = page.indexOf("const skeleton =");
  const skeleton = page.slice(skeletonAt, page.indexOf("\n  );", skeletonAt));
  assert.ok(skeletonAt > 0 && !/payer/.test(skeleton),
    "the silhouette draws the stand-in itself; Pro draws two silhouettes while the month's copy is up, which would hold the room twice");
});

test("the stylesheet gives it room only where a session is stored, and never shows it", () => {
  assert.deepEqual(rules.map(([selector]) => selector).sort(), ['.payer-reserve', 'html[data-auth="in"] .payer-reserve'].sort(),
    "app/globals.css should rule on `.payer-reserve` exactly twice: off by default, and on under the stored-session mark");
  const off = decls(rules.find(([s]) => s === ".payer-reserve")![1]);
  const on = decls(rules.find(([s]) => s !== ".payer-reserve")![1]);
  assert.deepEqual(off, { display: "none" }, "by default the stand-in must take no room: a signed-out visitor would get a gap under the button");
  assert.equal(on.display, "block", "under the stored-session mark the stand-in must take its room");
  assert.equal(on.visibility, "hidden", "the stand-in must never be seen or pressed: it is a copy button that copies nothing");
  assert.deepEqual(Object.keys(on).sort(), ["display", "visibility"], "the stand-in's rule sets something besides its room and its invisibility");
});

test("no comment inside either block, where it would cost the declarations after it", () => {
  const blocks = [...rawCss.matchAll(/\.payer-reserve\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.equal(blocks.length, 2, "the two rules moved; re-read this file's anchors");
  for (const b of blocks) assert.ok(!b.includes("/*"), "a comment inside a `.payer-reserve` block");
});

test("the mark the stylesheet keys on is still set before the first paint", () => {
  assert.match(src("app/layout.tsx"), /setAttribute\("data-auth",/,
    "app/layout.tsx no longer sets `data-auth`; the stand-in would never take its room and the jump is back");
});
