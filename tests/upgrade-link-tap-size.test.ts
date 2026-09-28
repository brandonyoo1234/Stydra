/**
 * /upgrade's own small links — the support address, Terms of Service and
 * Privacy Policy under each buy button — as a thumb meets them.
 *
 * Measured with headless Chrome on a production build at 390 and 320 wide
 * before this: the address answered on 27–28px of height, Terms and Privacy on
 * 15–16 (their bare text). Both phone platforms ask for 44. After: 47–48 and 45,
 * every other element on the page where it was, and the page the same height.
 *
 * The sums here are those boxes from the classes in app/upgrade/tap-sizes.ts:
 * the 15px a line of 12px text draws for an inline element, the padding the
 * class adds above and below it, and — for the address — `.tap`'s inset, read
 * out of globals.css by tests/tap-area.
 *
 * Padding that tall reaches into the neighbouring lines, so where the payment
 * line wraps Terms over Privacy (German and French at 320) Privacy's padding
 * took the taps on Terms' words. The last test renders the line and holds each
 * link's words in a layer painted over every padding.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

import { SUPPORT_EMAIL, TRUST_LINK, TRUST_TEXT } from "../app/upgrade/tap-sizes";
import { TrustLine } from "../app/upgrade/trust-line";
import { tapRegion } from "./tap-area";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** What an inline run of `text-xs` draws, measured in Chrome at 390 and 320 wide. */
const TEXT_XS_INLINE = 15;
/** The line box of the payment line: `text-xs` (12px) at `leading-relaxed` (1.625). */
const LINE = 12 * 1.625;
const MIN = 44;

/** Tailwind's spacing step, with no `--spacing` override in globals.css. */
const STEP = 4;

/** The px one side of `py-*` adds, from a class list: `py-2.5` is 10, `py-[15px]` is 15. */
function paddingY(cls: string): number {
  const found = cls.split(/\s+/).filter((c) => /^py-/.test(c));
  assert.ok(found.length <= 1, `two vertical paddings on one link, and the sheet's order picks one: ${cls}`);
  if (found.length === 0) return 0;
  const v = found[0].slice(3);
  const px = /^\[(\d+(?:\.\d+)?)px\]$/.exec(v);
  if (px) return Number(px[1]);
  assert.match(v, /^\d+(\.\d+)?$/, `a padding this test cannot size: ${found[0]}`);
  return Number(v) * STEP;
}

test("the parser reads the paddings it is given", () => {
  assert.equal(paddingY("a py-2.5 b"), 10);
  assert.equal(paddingY("py-[15px]"), 15);
  assert.equal(paddingY("underline"), 0);
});

test("Terms of Service and Privacy Policy are 44px tall to a thumb", () => {
  const h = TEXT_XS_INLINE + 2 * paddingY(TRUST_LINK);
  assert.ok(h >= MIN, `Terms and Privacy answer on ${h}px, under ${MIN}`);
});

test("the support address is 44px tall to a thumb", () => {
  const box = TEXT_XS_INLINE + 2 * paddingY(SUPPORT_EMAIL);
  const { h } = tapRegion(SUPPORT_EMAIL, box, 164);
  assert.ok(h >= MIN, `the address answers on ${h}px, under ${MIN}`);
});

test("neither grows its box sideways, which would move the words beside it", () => {
  for (const cls of [TRUST_LINK, SUPPORT_EMAIL]) {
    const sideways = cls.split(/\s+/).filter((c) => /^(p|px|pl|pr|ps|pe|m|mx|ml|mr|ms|me|my|mt|mb)-/.test(c));
    assert.deepEqual(sideways, [], `${cls} pads or margins more than top and bottom`);
    assert.ok(!/\b(block|inline-block|inline-flex|flex)\b/.test(cls), `${cls} is no longer inline, so its padding opens the line`);
  }
});

test("the page draws those three links with these classes", () => {
  const page = withoutComments(src("app/upgrade/page.tsx"));
  assert.equal(page.split("<TrustLine").length - 1, 1, "the payment line is no longer drawn by TrustLine");
  assert.deepEqual(drawn().map((l) => l.cls), [TRUST_LINK, TRUST_LINK], "Terms and Privacy no longer both carry TRUST_LINK");
  assert.equal(page.split("className={SUPPORT_EMAIL}").length - 1, 1, "the support address no longer carries SUPPORT_EMAIL");
});

/**
 * Where a box paints — and so where a tap on it lands — among its neighbours,
 * from its classes: in-flow inline content is 0, a positioned box with no
 * z-index paints over all of that (0.5), and a positioned box with `z-[n]` is
 * a stacking layer at n. A z-index on a box that is not positioned does
 * nothing.
 */
function layer(cls: string): number {
  const list = cls.split(/\s+/);
  if (!list.some((c) => /^(relative|absolute|fixed|sticky)$/.test(c))) return 0;
  const z = list.map((c) => /^z-\[?(-?\d+)\]?$/.exec(c)).find(Boolean);
  return z ? Number(z[1]) : 0.5;
}

test("the layer model reads the classes it is given", () => {
  assert.equal(layer("underline py-[15px]"), 0);
  assert.equal(layer("z-[5] underline"), 0);
  assert.equal(layer("relative tap text-xs"), 0.5);
  assert.equal(layer("relative z-[1]"), 1);
  assert.equal(layer("absolute z-10"), 10);
});

/** The payment line as the page draws it, in German, where it wraps Terms over Privacy at 320. */
function drawn(): { cls: string; inner: string }[] {
  const html = renderToString(createElement("p", null, createElement(TrustLine, {
    parts: "Zahlungen wickelt Lemon Squeezy sicher ab. {terms} · {privacy}".split(/(\{terms\}|\{privacy\})/),
    terms: "Nutzungsbedingungen", privacy: "Datenschutzerklärung", color: "#777",
  })));
  return [...html.matchAll(/<a [^>]*class="([^"]*)"[^>]*>(.*?)<\/a>/g)].map((m) => ({ cls: m[1], inner: m[2] }));
}

test("where the sentence wraps, a tap on one link's words opens that link, not its neighbour's padding", () => {
  // Measured before this in headless Chrome, German at 320: Terms ends a line
  // and Privacy starts the next under it, Privacy's 15px of padding lies over
  // Terms' words and is painted after them, and 35–70% of the taps on
  // "Nutzungsbedingungen" opened the Privacy Policy (French: 50%). The padding
  // reaches that far because it is more than the gap between two lines' text.
  const links = drawn();
  assert.deepEqual(links.map((l) => /Nutzungs|Datenschutz/.exec(l.inner)?.[0]), ["Nutzungs", "Datenschutz"], "the two links are not drawn");
  const reach = paddingY(TRUST_LINK);
  const gap = LINE - TEXT_XS_INLINE;
  // Nothing to hold if the padding stays inside its own line; then any lift is optional.
  if (reach <= gap) return;
  // Every region that can lie over those words: each link's padding, and the
  // support address's positioned `.tap` region in the paragraph above.
  const under = Math.max(...links.map((l) => layer(l.cls)), layer(SUPPORT_EMAIL));
  for (const l of links) {
    const lifted = [...l.inner.matchAll(/<span class="([^"]*)">([^<]*)<\/span>/g)];
    const outside = l.inner.replace(/<span class="[^"]*">[^<]*<\/span>/g, "").replace(/<!-- -->/g, "");
    assert.equal(outside.trim(), "", `words of a link sit outside its lifted span: ${l.inner}`);
    assert.ok(lifted.length > 0, `a link's words are not lifted over its neighbour's ${reach}px of padding: ${l.inner}`);
    for (const [, cls] of lifted) {
      assert.ok(layer(cls) > under, `a link's words paint at ${layer(cls)}, not over the padding and tap regions at ${under}: "${cls}"`);
    }
  }
  assert.equal(TRUST_TEXT, links[0].inner.match(/<span class="([^"]*)">/)?.[1], "the words are not drawn with TRUST_TEXT");
});
