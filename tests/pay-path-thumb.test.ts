/**
 * The buttons that take a free account to checkout answer a 44px thumb.
 *
 * tests/tap-target.test.ts holds the landing, /try and /upgrade's primaries to
 * 44 with `min-h-11`, which makes the button itself taller. The pay path inside
 * the app was never on that list. It has five controls, and w23 measured all
 * of them short:
 *
 *  - the wall's buy button, under the refusal on /upload, drawn 28px tall;
 *  - the "last free pack" link in the sentence under the packs meter, 17px;
 *  - the locked-feature rows' buy button on the home screen, 28px;
 *  - the same rows' "switch to Max" button for somebody already paying, 28px;
 *  - the home nudge's buy button, 35px wherever its label fits on one line
 *    (Korean at 390, English on a wider screen). English at 390 wraps it to
 *    two lines and 52px, which is why the first pass missed it.
 *
 * These sit between a sentence and the block under it, so a taller box would
 * move both. The fix grows the region that answers a tap instead, with
 * `.tap` + `.tap-tall` (app/globals.css), which leaves the drawing alone. So
 * this adds up what the region comes to, from the numbers in the sheet:
 *
 *  - the absolutely-positioned `::after` is placed against the padding box, so
 *    a `.btn-glow`'s one-pixel border is not in it (the nav's globe learned
 *    this, see the comment over `.tap-tall::after`);
 *  - a `.btn-glow`'s line is its font size times the sheet's own line-height,
 *    which beats Tailwind's pairing (see `glowBox` in tests/tap-target);
 *  - a link inside a sentence has to be `inline-block`. As a plain inline its
 *    box is the font's content area (17px at `text-sm`), and at 320 it breaks
 *    across two lines, where its `::after` has no usable box: w23's
 *    after-render measured 21px per line while this file added up to 45. As
 *    an inline-block it is one box, the height of the sentence's line.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, tagEnd, blockEnd } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const THUMB = 44;
const SP = 4;
const FONT: Record<string, number> = { xs: 12, sm: 14, base: 16 };
/** Tailwind's `leading-*` ratios, for a sentence's line. */
const LEADING: Record<string, number> = { tight: 1.25, snug: 1.375, normal: 1.5, relaxed: 1.625, loose: 2 };

const CSS = withoutCssComments(src("app/globals.css"));

/** The declarations of the first rule whose selector matches. */
function ruleBody(selector: RegExp): string {
  const m = selector.exec(CSS);
  if (!m) return "";
  const open = CSS.indexOf("{", m.index);
  return CSS.slice(open, blockEnd(CSS, open));
}

/** How much the region grows vertically, top plus bottom, for one tap class. */
function growth(cls: "tap" | "tap-tall"): number {
  const inset = /inset:\s*([^;]+);/.exec(ruleBody(new RegExp(`\\.${cls}::after\\s*\\{`)))?.[1];
  if (!inset) return 0;
  const parts = inset.trim().split(/\s+/).map((p) => Math.abs(parseFloat(p)));
  // CSS shorthand: one value is all four sides, two are vertical then
  // horizontal, three and four name top and bottom explicitly.
  const [top, bottom] = parts.length === 1 ? [parts[0], parts[0]] : parts.length === 2 ? [parts[0], parts[0]] : [parts[0], parts[2]];
  return top + bottom;
}

/** `.btn-glow`'s line-height ratio, which beats Tailwind's pairing. */
const GLOW_LEADING = parseFloat(/line-height:\s*([\d.]+)\s*;/.exec(ruleBody(/\.btn-glow,\s*\.btn-ghost\s*\{/))?.[1] ?? "NaN");

const has = (cls: string, name: string) => new RegExp(`(?<![\\w:-])${name}(?![\\w-])`).test(cls);
const padY = (cls: string) => 2 * SP * parseFloat(/(?<![\w:-])py-([\d.]+)(?![\w-])/.exec(cls)?.[1] ?? "0");

type Site = { where: string; open: string };

/** The opening tag of the `<Tag` that last opens before `marker` in `rel`. */
function site(rel: string, tagName: string, marker: string): Site {
  const code = withoutComments(src(rel));
  const at = code.indexOf(marker);
  assert.ok(at >= 0, `${rel}: ${marker} is gone — this test has lost the control it measures`);
  const start = code.lastIndexOf(`<${tagName}`, at);
  assert.ok(start >= 0, `${rel}: no <${tagName} before ${marker}`);
  return { where: `${rel} <${tagName}> before ${marker}`, open: code.slice(start, tagEnd(code, start)) };
}

const classOf = (open: string) => /className="([^"]*)"/.exec(open)?.[1] ?? "";

/**
 * The five controls, found by the label each one draws. A function rather
 * than a constant, so a control that goes missing fails the test below by
 * name instead of taking the whole file down at import.
 */
const payPath = (): { site: Site; box: (cls: string) => number }[] => [
  {
    site: site("components/UpgradePrompt.tsx", "CheckoutLink", 't("common.upgradeProFirst"'),
    box: (cls) => glowBox(cls),
  },
  {
    site: site("components/LastFreePack.tsx", "CheckoutLink", 't("nudge.ctaFirst"'),
    box: (cls) => inSentence(cls, classOf(site("components/LastFreePack.tsx", "p", 't("nudge.lastFreePack")').open)),
  },
  {
    site: site("app/signed-in-home.tsx", "CheckoutLink", 't("common.upgradeMaxFirst"'),
    box: (cls) => glowBox(cls),
  },
  {
    site: site("app/signed-in-home.tsx", "NewTabLink", 't("home.switchToMaxProrated")'),
    box: (cls) => glowBox(cls),
  },
  {
    site: site("components/UpgradeNudge.tsx", "CheckoutLink", 't("nudge.ctaFirst"'),
    box: (cls) => glowBox(cls),
  },
];

/** A `.btn-glow`'s padding box: its line plus its vertical padding, no border. */
function glowBox(cls: string): number {
  const size = /(?<![\w:-])text-(xs|sm|base)(?![\w-])/.exec(cls)?.[1];
  assert.ok(size, `no text size this can read in ${cls}`);
  return FONT[size] * GLOW_LEADING + padY(cls);
}

/** A link inside a sentence: one box only as an inline-block, and then as tall as the sentence's line. */
function inSentence(cls: string, sentence: string): number {
  assert.ok(
    has(cls, "inline-block"),
    `a link inside a sentence breaks across lines at 320, and a broken inline's \`::after\` has no box to grow — it needs \`inline-block\`: ${cls}`,
  );
  const size = /(?<![\w:-])text-(xs|sm|base)(?![\w-])/.exec(sentence)?.[1];
  const leading = /(?<![\w:-])leading-(\w+)(?![\w-])/.exec(sentence)?.[1];
  assert.ok(size && leading && LEADING[leading], `the sentence's line cannot be read from ${sentence}`);
  return FONT[size] * LEADING[leading] + padY(cls);
}

test("the sheet still has the numbers this adds up", () => {
  assert.ok(GLOW_LEADING > 0, "`.btn-glow` no longer sets a line-height in app/globals.css");
  assert.ok(growth("tap") > 0, "`.tap::after` has no inset");
  assert.ok(growth("tap-tall") > growth("tap"), "`.tap-tall::after` no longer grows further than `.tap`");
});

test("every control on the pay path answers a 44px thumb without being drawn taller", () => {
  const short: string[] = [];
  for (const { site: { where, open }, box } of payPath()) {
    const cls = classOf(open);
    assert.ok(cls, `${where}: the class list is computed, so its height cannot be read`);
    assert.ok(has(cls, "relative"), `${where}: \`.tap::after\` is absolute and nothing here is positioned for it: ${cls}`);
    assert.ok(has(cls, "tap"), `${where}: no \`.tap\`, so there is no region to grow: ${cls}`);
    assert.ok(!/(?<![\w:-])(min-h|h)-/.test(cls), `${where}: sets its own height, which moves the layout: ${cls}`);
    assert.ok(!/\b(truncate|overflow-hidden)\b/.test(cls), `${where}: clips the region it grows: ${cls}`);
    const grown = has(cls, "tap-tall") ? growth("tap-tall") : growth("tap");
    const region = Math.round((box(cls) + grown) * 10) / 10;
    if (region < THUMB) short.push(`${where}  ${region}px  ${cls}`);
  }
  assert.deepEqual(short, [], "These answer less than 44px on a phone. Add `tap-tall` beside `tap`.");
});

/** Top and bottom growth of one tap class's region, read off its inset. */
function sides(cls: "tap" | "tap-tall" | "tap-tall-under"): [number, number] {
  const inset = /inset:\s*([^;]+);/.exec(ruleBody(new RegExp(`\\.${cls}::after\\s*\\{`)))?.[1];
  assert.ok(inset, `.${cls}::after has no inset`);
  const p = inset.trim().split(/\s+/).map((v) => Math.abs(parseFloat(v)));
  return p.length <= 2 ? [p[0], p[0]] : [p[0], p[2]];
}

/** The region an element's classes give it: the tall variants sit after `.tap`. */
const grows = (cls: string) =>
  sides(has(cls, "tap-tall-under") ? "tap-tall-under" : has(cls, "tap-tall") ? "tap-tall" : "tap");

/** `text-sm`'s line in Tailwind (1.25rem), which a flex item's box is. */
const LINE_TEXT_SM = 20;

test("the wall's buy button keeps 44px when the link beside it wraps under it", () => {
  // At 390 in English, and at 320 in any language, the row is too narrow for
  // both, so "What Pro includes" drops under the button with the row's gap
  // between them. Both regions reach into that gap, and the link is painted
  // later, so it takes the part they share. w23's after-render measured the
  // button at 40px that way while every number above still added up to 52.
  const rel = "components/UpgradePrompt.tsx";
  const row = classOf(site(rel, "div", 't("common.upgradeProFirst"').open);
  assert.ok(has(row, "flex-wrap"), `${rel}: the wall's row no longer wraps, so this case is gone: ${row}`);
  const gap = SP * parseFloat(/(?<![\w:-])gap-(?:y-)?([\d.]+)(?![\w-])/.exec(row)?.[1] ?? "0");
  const buy = classOf(site(rel, "CheckoutLink", 't("common.upgradeProFirst"').open);
  const link = classOf(site(rel, "Link", 't("common.whatProIncludes")').open);

  const [buyUp, buyDown] = grows(buy);
  const [linkUp, linkDown] = grows(link);
  const buyKeeps = Math.max(0, Math.min(buyDown, gap - linkUp));
  const buyRegion = buyUp + glowBox(buy) + buyKeeps;
  const linkRegion = Math.min(linkUp, gap) + LINE_TEXT_SM + linkDown;

  assert.ok(buyRegion >= THUMB, `the buy button answers ${buyRegion}px once the link wraps under it (${gap}px gap, the link grows ${linkUp}px up): ${link}`);
  assert.ok(linkRegion >= THUMB, `"What Pro includes" answers ${linkRegion}px: ${link}`);
});
