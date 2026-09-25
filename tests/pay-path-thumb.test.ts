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
 *
 * w24 measured the last four short targets between a free account and a card
 * form, at 390 and 320 in English and Sinhala: the home banner's buy button
 * (hit 36 wherever its label fits one line), the nudge's "Maybe later" (32),
 * the Terms and Privacy links under every checkout button (16, in two pieces
 * where the sentence broke inside one), and the two buttons of /upload's "not
 * saved" panel (29). All four now grow the region the same way, and each sum
 * is below, including the wrapped rows where a later sibling takes the gap.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, tagEnd, blockEnd } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";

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
  assert.equal(code.indexOf(marker, at + 1), -1, `${rel}: ${marker} is in more than one place, so which control this measures is a guess`);
  const start = code.lastIndexOf(`<${tagName}`, at);
  assert.ok(start >= 0, `${rel}: no <${tagName} before ${marker}`);
  return { where: `${rel} <${tagName}> before ${marker}`, open: code.slice(start, tagEnd(code, start)) };
}

const classOf = (open: string) => /className="([^"]*)"/.exec(open)?.[1] ?? "";

/** Tailwind's own line for each text size, which a bare flex item's box is. */
const TW_LINE: Record<string, number> = { xs: 16, sm: 20, base: 24 };

/** A control with no border or glow class: its text size's line plus its padding. */
function lineBox(cls: string): number {
  const size = /(?<![\w:-])text-(xs|sm|base)(?![\w-])/.exec(cls)?.[1];
  assert.ok(size, `no text size this can read in ${cls}`);
  return TW_LINE[size] + padY(cls);
}

/**
 * The controls, found by the label each one draws. A function rather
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
  // w24's. The banner's buy button shares its label with the locked rows'
  // (the `(proFirst ? …` one above), so it is found by the brace that opens
  // its own.
  {
    site: site("app/signed-in-home.tsx", "CheckoutLink", '{proFirst ? t("common.upgradeProFirst"'),
    box: (cls) => glowBox(cls),
  },
  {
    site: site("components/UpgradeNudge.tsx", "button", 't("nudge.later")'),
    box: (cls) => lineBox(cls),
  },
  {
    site: site("app/upload/page.tsx", "button", 't("upload.keepCards"'),
    box: (cls) => glowBox(cls),
  },
  {
    site: site("app/upload/page.tsx", "button", '{confirmRegen ? t("upload.newPackConfirm")'),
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

/**
 * What the upper of two wrapped controls keeps below its own box: its growth
 * down, less whatever of the gap the lower one's region reaches up into. The
 * lower one is painted later and wins where they overlap, so a region that
 * reaches past the gap takes part of the upper one's box too, and this goes
 * negative rather than stopping at zero.
 */
const keepsBelow = (down: number, gap: number, laterUp: number) => Math.min(down, gap - laterUp);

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
    const [up, down] = grows(cls);
    const region = Math.round((box(cls) + up + down) * 10) / 10;
    if (region < THUMB) short.push(`${where}  ${region}px  ${cls}`);
  }
  assert.deepEqual(short, [], "These answer less than 44px on a phone. Add `tap-tall` beside `tap`.");
});

/** `text-sm`'s line in Tailwind (1.25rem), which a flex item's box is. */
const LINE_TEXT_SM = TW_LINE.sm;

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
  const buyKeeps = keepsBelow(buyDown, gap, linkUp);
  const buyRegion = buyUp + glowBox(buy) + buyKeeps;
  const linkRegion = Math.min(linkUp, gap) + LINE_TEXT_SM + linkDown;

  assert.ok(buyRegion >= THUMB, `the buy button answers ${buyRegion}px once the link wraps under it (${gap}px gap, the link grows ${linkUp}px up): ${link}`);
  assert.ok(linkRegion >= THUMB, `"What Pro includes" answers ${linkRegion}px: ${link}`);
});

test("the nudge's buy button keeps 44px when \"Maybe later\" wraps under it", () => {
  // The same shape as the wall's row, with no link in it: at 320 in Sinhala,
  // or wherever the buy label runs long, "Maybe later" drops under the button
  // and, painted later, takes whatever of the row's gap both regions reach.
  const rel = "components/UpgradeNudge.tsx";
  const row = classOf(site(rel, "div", 't("nudge.ctaFirst"').open);
  assert.ok(has(row, "flex-wrap"), `${rel}: the nudge's row no longer wraps, so this case is gone: ${row}`);
  const gap = SP * parseFloat(/(?<![\w:-])gap-(?:y-)?([\d.]+)(?![\w-])/.exec(row)?.[1] ?? "0");
  const buy = classOf(site(rel, "CheckoutLink", 't("nudge.ctaFirst"').open);
  const later = classOf(site(rel, "button", 't("nudge.later")').open);

  const [buyUp, buyDown] = grows(buy);
  const [laterUp, laterDown] = grows(later);
  const buyRegion = buyUp + glowBox(buy) + keepsBelow(buyDown, gap, laterUp);
  const laterRegion = Math.min(laterUp, gap) + lineBox(later) + laterDown;

  assert.ok(buyRegion >= THUMB, `the buy button answers ${buyRegion}px once "Maybe later" wraps under it (${gap}px gap): ${later}`);
  assert.ok(laterRegion >= THUMB, `"Maybe later" answers ${laterRegion}px: ${later}`);
});

test("/upload's not-saved panel keeps both buttons 44px when the second wraps under the first", () => {
  // Sinhala at 320 after a stopped stream: "Keep these 3 cards" and "Try
  // again" do not fit one line of the panel. The second is painted later.
  const rel = "app/upload/page.tsx";
  const row = classOf(site(rel, "div", 't("upload.keepCards"').open);
  assert.ok(has(row, "flex-wrap"), `${rel}: the panel's row no longer wraps, so this case is gone: ${row}`);
  const rowGap = /(?<![\w:-])gap-y-([\d.]+)(?![\w-])/.exec(row)?.[1] ?? /(?<![\w:-])gap-([\d.]+)(?![\w-])/.exec(row)?.[1] ?? "0";
  const gapY = SP * parseFloat(rowGap);
  const save = classOf(site(rel, "button", 't("upload.keepCards"').open);
  const second = classOf(site(rel, "button", '{confirmRegen ? t("upload.newPackConfirm")').open);

  const [saveUp, saveDown] = grows(save);
  const [secondUp, secondDown] = grows(second);
  const saveRegion = saveUp + glowBox(save) + keepsBelow(saveDown, gapY, secondUp);
  const secondRegion = Math.min(secondUp, gapY) + glowBox(second) + secondDown;

  assert.ok(saveRegion >= THUMB, `the save button answers ${saveRegion}px once the second button wraps under it (${gapY}px between rows): ${row}`);
  assert.ok(secondRegion >= THUMB, `the second button answers ${secondRegion}px: ${second}`);
});

test("the Terms and Privacy links under every checkout button answer 44px, side by side or wrapped", async () => {
  const rel = "components/CheckoutTrust.tsx";
  const code = withoutComments(src(rel));
  const sentence = classOf(site(rel, "p", "{trustLine}").open);
  const size = /(?<![\w:-])text-(xs|sm|base)(?![\w-])/.exec(sentence)?.[1];
  const leading = /(?<![\w:-])leading-(\w+)(?![\w-])/.exec(sentence)?.[1];
  assert.ok(size && leading && LEADING[leading], `${rel}: the sentence's line cannot be read from ${sentence}`);
  const line = FONT[size] * LEADING[leading];

  const terms = classOf(site(rel, "Link", 't("auth.termsOfService")').open);
  const privacy = classOf(site(rel, "Link", 't("auth.privacyPolicy")').open);
  const box = (cls: string, name: string) => {
    assert.ok(has(cls, "relative") && has(cls, "tap"), `${rel}: ${name} has no region to grow: ${cls}`);
    // The padding is what the region grows from, and the equal negative
    // margin takes it back out of the line, so the sentence is as tall as it
    // was. Unequal, the line under every checkout button moves.
    const py = /(?<![\w:-])py-([\d.]+)(?![\w-])/.exec(cls)?.[1];
    const my = /(?<![\w:])-my-([\d.]+)(?![\w-])/.exec(cls)?.[1];
    assert.equal(my, py, `${rel}: ${name}'s padding and negative margin differ, so the sentence's line changes height: ${cls}`);
    return line + padY(cls);
  };
  const termsBox = box(terms, "Terms");
  const privacyBox = box(privacy, "Privacy");
  const [termsUp, termsDown] = grows(terms);
  const [privUp, privDown] = grows(privacy);

  // Side by side, on one line of the sentence.
  assert.ok(termsUp + termsBox + termsDown >= THUMB, `Terms answers ${termsUp + termsBox + termsDown}px: ${terms}`);
  assert.ok(privUp + privacyBox + privDown >= THUMB, `Privacy answers ${privUp + privacyBox + privDown}px: ${privacy}`);

  // The two are one flex row, from the first hole to the last, so neither can
  // break inside itself and the pair moves to the next line whole. As loose
  // inlines, Privacy could start the line under Terms and take half of it.
  assert.match(code, /const from = parts\.findIndex\(isHole\);/, `${rel}: the pair row no longer starts at the first link`);
  assert.match(code, /const to = parts\.findLastIndex\(isHole\);/, `${rel}: the pair row no longer ends at the last link`);
  const rowAt = code.indexOf("{parts.slice(from, to + 1)");
  assert.ok(rowAt > 0, `${rel}: the two links are no longer drawn in one row`);
  const row = classOf(code.slice(code.lastIndexOf("<span", rowAt), rowAt));
  assert.ok(has(row, "inline-flex") && has(row, "flex-wrap"), `${rel}: the links' row must be an inline-flex that wraps: ${row}`);
  // Its middle is a flex item, whose edge spaces collapse unless preserved.
  assert.match(code, /i > from && i < to \? "whitespace-pre"/, `${rel}: the " · " between the links lost whitespace-pre, and reads "Terms·Privacy"`);

  // Wrapped (French or German on a narrow card): Privacy is painted later,
  // under Terms, with the row's gap between the lines. Each padding box sits
  // its padding outside its line, so the boxes are that much closer.
  const gapY = SP * parseFloat(/(?<![\w:-])gap-y-([\d.]+)(?![\w-])/.exec(row)?.[1] ?? "0");
  const between = gapY - padY(terms) / 2 - padY(privacy) / 2;
  const termsWrapped = termsUp + termsBox + keepsBelow(termsDown, between, privUp);
  const privWrapped = Math.min(privUp, Math.max(0, between)) + privacyBox + privDown;
  assert.ok(termsWrapped >= THUMB, `Terms answers ${termsWrapped}px when Privacy wraps under it (${gapY}px between the rows): ${row}`);
  assert.ok(privWrapped >= THUMB, `Privacy answers ${privWrapped}px when it wraps under Terms: ${privacy}`);

  // Which link is second is the sentence's word order. Every locale has to
  // put Terms first, or the link that grows downward would be the upper one.
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    const s = translate(locale, "upgrade.paymentTrust");
    const at = { terms: s.indexOf("{terms}"), privacy: s.indexOf("{privacy}") };
    assert.ok(at.terms >= 0 && at.privacy > at.terms, `${locale}: upgrade.paymentTrust must put {terms} before {privacy}: ${s}`);
  }
});
