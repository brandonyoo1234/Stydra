/**
 * /upgrade's Get Pro on the first screen of a budget phone.
 *
 * Measured with headless Chrome on a production build of main (39faa95), a
 * signed-in free account and the yearly toggle showing: at 360x620 the Pro
 * button's box was 599–643 in English and Sinhala and 579–623 in Korean, with
 * the tab bar's top at 555 — a price on screen and not one pixel of the button
 * that buys it. At 320x568 it was 615–659 (en), 635–679 (si) against 503.
 *
 * What stood above it, below `sm`: the heading, the anchor sentence (two to
 * five lines, twice in the DOM while the month's copy is drawn), then in the
 * card the name, the quote with its toggle, and the description. The subtitle
 * had already gone `hidden sm:block` for the same reason, and the feature list
 * was already ordered after the button. This moves the two remaining blocks:
 *
 *  - the anchor is `hidden sm:block` above the grid and has a `sm:hidden` copy
 *    after it, the same two calls, so each keeps its `data-billing-view` and the
 *    prepaint stylesheet still picks the year's or the month's;
 *  - the description is `hidden sm:block` in the card's header, and a
 *    `sm:hidden` copy is a flex item ordered after the button (`order-3`, like
 *    the list, and written before the list so it reads first).
 *
 * Desktop draws exactly what it drew: the same elements, the same classes from
 * `sm` up. These are source pins, the kind tests/billing-through-signup.test.ts
 * holds this page to; the measured before and after are in the commit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const page = readFileSync(join(__dirname, "..", "app", "upgrade", "page.tsx"), "utf8");
const body = page.slice(page.indexOf("return (\n    <div className=\"min-h-screen"));
const PAIR = '{anchor(proPrice, twin ? "yearly" : undefined)}\n            {twin && anchor(twin.price, "monthly")}';
const PAIR_RE = /\{anchor\(proPrice, twin \? "yearly" : undefined\)\}\s*\{twin && anchor\(twin\.price, "monthly"\)\}/g;
const gridAt = body.search(/<div className="[^"]*\bgrid items-stretch/);
const fairUseAt = body.indexOf('href="/terms#fair-use"');

/** Tailwind's `order-N` below `sm` for a class list: the unprefixed one, or 0. */
const phoneOrder = (classes: string): number => {
  const m = classes.split(/\s+/).find((c) => /^order-\d+$/.test(c));
  return m ? Number(m.slice("order-".length)) : 0;
};
/** Whether a class list is displayed below `sm`. */
const onPhone = (classes: string): boolean => !classes.split(/\s+/).includes("hidden");
/** Whether a class list is displayed from `sm` up. */
const onDesktop = (classes: string): boolean => {
  const c = classes.split(/\s+/);
  if (c.includes("sm:hidden")) return false;
  return !c.includes("hidden") || c.some((x) => /^sm:(block|flex|grid|inline)/.test(x));
};

test("the anchor is drawn twice, once each side of the cards", () => {
  assert.ok(gridAt > 0 && fairUseAt > gridAt, "the cards grid or the fair-use line moved; re-read this file's anchors");
  const at = [...body.matchAll(PAIR_RE)].map((m) => m.index!);
  assert.equal(at.length, 2, `the anchor pair is rendered ${at.length} time(s); one above the grid and one after it`);
  assert.ok(at[0] < gridAt, "the first anchor is not above the cards");
  assert.ok(at[1] > gridAt && at[1] < fairUseAt, "the second anchor is not between the cards and the fair-use line");
});

test("on a phone the anchor above the cards is not displayed, and the one after them is", () => {
  const wrapperOf = (at: number) => {
    const open = body.lastIndexOf("<div", at);
    return /className="([^"]*)"/.exec(body.slice(open, at))?.[1] ?? "";
  };
  const at = [...body.matchAll(PAIR_RE)].map((m) => m.index!);
  const above = wrapperOf(at[0]), below = wrapperOf(at[1]);
  assert.ok(!onPhone(above), `the anchor above the cards is displayed on a phone (wrapper "${above}"), where it pushes Get Pro under the tab bar`);
  assert.ok(onDesktop(above), `the anchor above the cards is not displayed from sm up (wrapper "${above}")`);
  assert.ok(below.split(/\s+/).includes("sm:hidden"), `the anchor after the cards is shown on desktop too (wrapper "${below}"), so desktop reads it twice`);
  assert.ok(onPhone(below), `the anchor after the cards is not displayed on a phone (wrapper "${below}")`);
  // Exactly the two calls in each wrapper, nothing else drawn between them.
  assert.ok(body.includes(PAIR), "the pair's formatting changed; the pins above read it");
});

test("in the card, the description follows the buy button on a phone and keeps its place from sm up", () => {
  const card = body.slice(gridAt, body.indexOf("{/* Free, on a phone", gridAt));
  const descs = [...card.matchAll(/<p className="([^"]*)"[^>]*>\{p\.desc\}<\/p>/g)].map((m) => ({ at: m.index!, cls: m[1] }));
  assert.equal(descs.length, 2, `p.desc is rendered ${descs.length} time(s) in a card; one for each layout`);
  const header = /<div className="order-1 sm:min-h-\[10\.5rem\]">/.exec(card);
  assert.ok(header, "the card's header block moved");
  const headerEnd = card.indexOf("</div>\n              {/*", card.indexOf("{p.desc}"));
  const inHeader = descs.filter((d) => d.at > header!.index && d.at < headerEnd);
  const outside = descs.filter((d) => d.at > headerEnd);
  assert.equal(inHeader.length, 1, "the desktop description is not inside the fixed-height header");
  assert.equal(outside.length, 1, "the phone description is not a flex item of its own");
  assert.ok(!onPhone(inHeader[0].cls) && onDesktop(inHeader[0].cls), `the header's description is displayed on a phone ("${inHeader[0].cls}")`);
  assert.ok(onPhone(outside[0].cls) && !onDesktop(outside[0].cls), `the phone description is wrong for one layout ("${outside[0].cls}")`);

  const cta = /<div className="([^"]*)">\{p\.cta\}<\/div>/.exec(card);
  const list = /<ul className="([^"]*)"/.exec(card);
  assert.ok(cta && list, "the card's button block or list moved");
  // The flex column's order below sm: header 1, button 2, then description and list.
  assert.ok(phoneOrder(outside[0].cls) > phoneOrder(cta![1]),
    `on a phone the description (order ${phoneOrder(outside[0].cls)}) is not after the button (order ${phoneOrder(cta![1])})`);
  assert.ok(phoneOrder(outside[0].cls) < phoneOrder(list![1])
    || (phoneOrder(outside[0].cls) === phoneOrder(list![1]) && outside[0].at < list!.index),
    "on a phone the description is drawn after the feature list rather than before it");
  assert.ok(phoneOrder(cta![1]) > 1, "on a phone the button is not after the header with the price");
});
