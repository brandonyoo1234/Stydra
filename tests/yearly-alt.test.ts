/**
 * The year, offered where the month is — and nowhere while there is no year.
 *
 * The owner's pricing call (2026-09-28) was to lead with the yearly Pro plan,
 * and until w34 it was sold on /upgrade alone. The three in-app offers — the
 * free wall (components/UpgradePrompt), the last-free-pack line
 * (components/LastFreePack) and the home nudge (components/UpgradeNudge) —
 * linked the monthly checkout and nothing else, so a student who would have
 * taken the year had to leave the offer in front of them to find it.
 *
 * components/YearlyAlt.tsx draws one line under each host's buy button:
 * "or $149.99/year — save 37%", a yearly checkout, labelled with the host's
 * surface plus `_yearly`. With no yearly variant configured it draws nothing,
 * and the hosts are what they were.
 *
 * w35 adds the two places w34 left out, both of which a student meets right
 * after studying: the pack page's Pro panel (app/pack/[id]/page.tsx `ProOffer`,
 * in both of its shapes) and the locked-tool wall (components/UpgradeWall) —
 * under its Pro button only, because there is no yearly Max.
 *
 * This file runs with the variable unset — the state of every deploy until the
 * owner sets it. tests/yearly-alt-on.test.ts is the other state, in its own
 * process, because the variable is read once when lib/checkout.ts loads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { LOCALES, type Locale } from "../lib/i18n/config";
import { priceLabel, PRICE_KEY } from "../lib/launch-price";
import { PRICE_YEARLY_USD, yearlySavingsPercent } from "../lib/plan";
import { src, tagEnd } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { hookHost } from "./hook-host";

delete process.env.NEXT_PUBLIC_CHECKOUT_PRO_YEARLY;
// components/CheckoutLink imports the browser Supabase client, which refuses to
// construct without a URL. Nothing here makes a request; the port is closed.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";

// Loaded after the environment above is settled, not hoisted above it.
const load = async () => ({
  ...(await import("../components/YearlyAlt")),
  YEARLY_AVAILABLE: (await import("../lib/checkout")).YEARLY_AVAILABLE,
});

const HOSTS = [
  { rel: "components/UpgradePrompt.tsx", surface: "quota_prompt", primary: 't("common.upgradeProFirst"' },
  { rel: "components/LastFreePack.tsx", surface: "last_free_pack", primary: 't("nudge.ctaFirst"' },
  { rel: "components/UpgradeNudge.tsx", surface: "nudge", primary: 't("nudge.ctaFirst"' },
  // w40: the offer under a free pack just saved on /upload — the most frequent
  // in-app paid surface, and the last of them with the month alone.
  { rel: "app/upload/page.tsx", surface: "upload_offer", primary: 't("common.upgradeProFirst"' },
] as const;

type Dict = Record<string, Record<string, unknown>>;
const dict = async (locale: Locale) => (await import(`../lib/i18n/dictionaries/${locale}`)).default as Dict;

const proLabel = async (locale: Locale) => {
  const [section, sub, key] = PRICE_KEY.pro.split(".");
  return ((await dict(locale))[section][sub] as Record<string, string>)[key];
};

test("unset, there is no year to sell and the line draws nothing", async () => {
  const { YEARLY_AVAILABLE, yearlyOffer, YearlyAlt } = await load();
  assert.equal(YEARLY_AVAILABLE, false, "this process was meant to run with no yearly variant configured");
  assert.equal(yearlyOffer("$19.99"), null, "the offer reads the module's answer and it said yes with nothing configured");

  // Called as a component, with its hooks, and it returns null — not an empty
  // element, not a wrapper: a host that renders it is the host that did not.
  const host = hookHost(YearlyAlt);
  for (const { surface } of HOSTS) {
    assert.equal(host.render({ surface, userId: "u-1", email: null }), null, `${surface}: YearlyAlt drew something with no yearly variant`);
  }
});

test("the numbers on the line are lib/plan.ts's, in the translator's notation", async () => {
  const { yearlyOffer } = await load();
  const offer = yearlyOffer("$19.99", true);
  assert.deepEqual(offer, { price: priceLabel(PRICE_YEARLY_USD, "$19.99"), percent: yearlySavingsPercent() });
  assert.equal(offer?.price, "$149.99");
  assert.ok((offer?.percent ?? 0) > 0, "a year that saves nothing is offered with a percentage");

  // In every language, the monthly label has a numeral to swap, so the line
  // draws in all ten; and the price it draws is in that label's decimal mark.
  for (const locale of LOCALES) {
    const label = await proLabel(locale);
    const o = yearlyOffer(label, true);
    assert.ok(o, `${locale}: "${label}" has no numeral, so the year is never offered in it`);
    assert.ok(o.price.includes(label.includes(",") ? "149,99" : "149.99"), `${locale}: ${o.price} is not in "${label}"'s notation`);
  }

  // Nothing true to say, nothing said.
  assert.equal(yearlyOffer("Pro", true), null, "a label with no numeral drew a price anyway");
});

test("the line's sentence holds both numbers in every language", async () => {
  for (const locale of LOCALES) {
    const common = (await dict(locale)).common as Record<string, string>;
    const s = common.orYearly;
    assert.equal(typeof s, "string", `${locale}: common.orYearly is missing`);
    assert.deepEqual([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), ["percent", "price"],
      `${locale}: common.orYearly does not take exactly {price} and {percent}: ${s}`);
    assert.doesNotMatch(s, /\d/, `${locale}: a number is typed into the sentence instead of sent: ${s}`);
  }
});

/** The opening tag of the one `<YearlyAlt …/>` in a host. */
function yearlyTag(code: string, rel: string): { at: number; open: string } {
  const at = code.indexOf("<YearlyAlt");
  assert.ok(at >= 0, `${rel} does not draw the year`);
  assert.equal(code.indexOf("<YearlyAlt", at + 1), -1, `${rel} draws the year twice`);
  return { at, open: code.slice(at, tagEnd(code, at)) };
}

test("each in-app offer draws the year under its buy button, labelled as itself", () => {
  for (const { rel, surface, primary } of HOSTS) {
    const code = withoutComments(src(rel));
    assert.match(code, new RegExp(`const SURFACE = "${surface}";`), `${rel}: the monthly surface label moved`);
    assert.match(code, /import \{ YearlyAlt \} from "@\/components\/YearlyAlt";/, `${rel}: does not import YearlyAlt`);
    const { at, open } = yearlyTag(code, rel);
    assert.match(open, /\bsurface=\{SURFACE\}/, `${rel}: the year is not labelled with this surface: ${open}`);
    assert.match(open, /\buserId=\{userId\}/, `${rel}: the year does not carry the buyer: ${open}`);
    // /upload holds the address as `userEmail`, the same value under its own name.
    assert.match(open, /\bemail=\{(?:email|userEmail)\}/, `${rel}: the year does not carry the buyer's email: ${open}`);
    assert.match(open, /\/>$/, `${rel}: YearlyAlt wraps something, so its host changes shape: ${open}`);

    const buy = code.indexOf(primary);
    const trust = code.indexOf("<CheckoutTrust");
    assert.ok(buy >= 0 && buy < at, `${rel}: the year is not under the monthly buy button`);
    assert.ok(trust > at, `${rel}: the year is not above the trust block`);
    // The monthly button is still the monthly one.
    const monthly = code.slice(code.lastIndexOf("<CheckoutLink", buy), buy);
    assert.doesNotMatch(monthly, /billing=/, `${rel}: the monthly button's period was changed`);
  }
});

test("YearlyAlt is the yearly checkout, with the host's surface plus _yearly", () => {
  const code = withoutComments(src("components/YearlyAlt.tsx"));
  const at = code.indexOf("<CheckoutLink");
  assert.ok(at >= 0 && code.indexOf("<CheckoutLink", at + 1) === -1, "YearlyAlt is not exactly one checkout");
  const open = code.slice(at, tagEnd(code, at));
  assert.match(open, /\bplan="pro"/);
  assert.match(open, /\bbilling="yearly"/);
  assert.match(open, /\bsurface=\{`\$\{surface\}_yearly`\}/);
  // Null when there is no offer, and before anything is drawn.
  assert.match(code, /if \(!offer\) return null;/);
});

// ── A thumb ──────────────────────────────────────────────────────────────

const CSS = withoutCssComments(src("app/globals.css"));
const SP = 4;
const TW_LINE: Record<string, number> = { xs: 16, sm: 20, base: 24 };

/** Top and bottom growth of one tap class's region, from its `::after` inset. */
function sides(cls: "tap" | "tap-tall" | "tap-tall-under"): [number, number] {
  const m = new RegExp(`\\.${cls}::after\\s*\\{([^}]*)\\}`).exec(CSS);
  const inset = m && /inset:\s*([^;]+);/.exec(m[1])?.[1];
  assert.ok(inset, `.${cls}::after has no inset`);
  const p = inset.trim().split(/\s+/).map((v) => Math.abs(parseFloat(v)));
  return p.length <= 2 ? [p[0], p[0]] : [p[0], p[2]];
}
const has = (cls: string, name: string) => new RegExp(`(?<![\\w:-])${name}(?![\\w-])`).test(cls);
const grows = (cls: string) =>
  sides(has(cls, "tap-tall-under") ? "tap-tall-under" : has(cls, "tap-tall") ? "tap-tall" : "tap");

/**
 * How far below its own box the lowest control above the line reaches, per
 * host: the wall's "What Pro includes" (wrapped under the button, the lowest
 * thing in the row), the sentence's link (on the sentence's last line), and
 * the nudge's buy button and "Maybe later" (whichever wraps lower).
 */
const ABOVE: Record<string, { tag: string; marker: string }[]> = {
  "components/UpgradePrompt.tsx": [
    { tag: "CheckoutLink", marker: 't("common.upgradeProFirst"' },
    { tag: "Link", marker: 't("common.whatProIncludes")' },
  ],
  "components/LastFreePack.tsx": [{ tag: "CheckoutLink", marker: 't("nudge.ctaFirst"' }],
  "components/UpgradeNudge.tsx": [
    { tag: "CheckoutLink", marker: 't("nudge.ctaFirst"' },
    { tag: "button", marker: 't("nudge.later")' },
  ],
  "app/upload/page.tsx": [{ tag: "CheckoutLink", marker: 't("common.upgradeProFirst"' }],
};

test("the year answers a 44px thumb and takes no part of the button above it", () => {
  for (const { rel } of HOSTS) {
    const code = withoutComments(src(rel));
    const cls = /className="([^"]*)"/.exec(yearlyTag(code, rel).open)?.[1] ?? "";
    for (const need of ["relative", "tap", "block", "w-fit"]) assert.ok(has(cls, need), `${rel}: the year's link lacks \`${need}\`: ${cls}`);
    const size = /(?<![\w:-])text-(xs|sm|base)(?![\w-])/.exec(cls)?.[1];
    assert.ok(size, `${rel}: no text size to read in ${cls}`);
    const [up, down] = grows(cls);
    assert.ok(TW_LINE[size] + up + down >= 44, `${rel}: the year answers ${TW_LINE[size] + up + down}px: ${cls}`);

    // The gap above it: its own margin. Every control above reaches down into
    // it; the year is painted later, so any overlap would be taken from them.
    const gap = SP * parseFloat(/(?<![\w:-])mt-([\d.]+)(?![\w-])/.exec(cls)?.[1] ?? "0");
    for (const { tag, marker } of ABOVE[rel]) {
      const m = code.indexOf(marker);
      const open = code.slice(code.lastIndexOf(`<${tag}`, m), tagEnd(code, code.lastIndexOf(`<${tag}`, m)));
      const [, reach] = grows(/className="([^"]*)"/.exec(open)?.[1] ?? "");
      assert.ok(gap >= reach + up, `${rel}: ${marker} reaches ${reach}px down and the year ${up}px up across a ${gap}px gap`);
    }
  }
});

// ── w35: the pack page's Pro panel and the locked-tool wall ────────────────

/** Every `<YearlyAlt …/>` in a file, in order: where it is and its opening tag. */
function yearlyTags(code: string): { at: number; open: string }[] {
  const out: { at: number; open: string }[] = [];
  for (let at = code.indexOf("<YearlyAlt"); at >= 0; at = code.indexOf("<YearlyAlt", at + 1)) {
    out.push({ at, open: code.slice(at, tagEnd(code, at)) });
  }
  return out;
}
const classOf = (open: string) => /className="([^"]*)"/.exec(open)?.[1] ?? "";

const PACK_REL = "app/pack/[id]/page.tsx";
const WALL_REL = "components/UpgradeWall.tsx";

/** The pack page's `ProOffer`, from its declaration to the next top-level one. */
function proOffer(): string {
  const code = withoutComments(src(PACK_REL));
  const from = code.indexOf("function ProOffer(");
  assert.ok(from >= 0, "the pack page has no ProOffer");
  const to = code.indexOf("\ntype Pack = {", from);
  assert.ok(to > from, "ProOffer's end moved");
  return code.slice(from, to);
}

test("the pack page's Pro offer draws the year under both of its Pro buttons", () => {
  const page = withoutComments(src(PACK_REL));
  assert.match(page, /const SURFACE = "pack_offer";/, "the pack offer's surface label moved");
  assert.match(page, /import \{ YearlyAlt \} from "@\/components\/YearlyAlt";/, "the pack page does not import YearlyAlt");

  const offer = proOffer();
  // Every Pro checkout this page draws is inside ProOffer, so "both" is all.
  const buys = [...offer.matchAll(/<CheckoutLink plan="pro"/g)].map((m) => m.index);
  assert.equal(buys.length, 2, "ProOffer no longer has exactly two Pro buttons");
  assert.equal([...page.matchAll(/<CheckoutLink plan="pro"/g)].length, 2, "a Pro button was added outside ProOffer, with no year under it");
  const years = yearlyTags(offer);
  assert.equal(years.length, 2, `ProOffer draws the year ${years.length} times for two Pro buttons`);

  // One year per branch, after that branch's button and before the next one.
  const ends = [buys[1], offer.length];
  years.forEach(({ at, open }, k) => {
    assert.ok(at > buys[k] && at < ends[k], `Pro button ${k + 1} has no year under it`);
    assert.match(open, /\bsurface=\{SURFACE\}/, `the year is not labelled with the pack offer's surface: ${open}`);
    assert.match(open, /\buserId=\{userId\}/, `the year does not carry the buyer: ${open}`);
    assert.match(open, /\bemail=\{email\}/, `the year does not carry the buyer's email: ${open}`);
    assert.match(open, /\/>$/, `YearlyAlt wraps something, so the panel changes shape with no year: ${open}`);
    // Not inside the monthly link.
    const closed = offer.indexOf("</CheckoutLink>", buys[k]);
    assert.ok(closed > 0 && closed < at, `year ${k + 1} is inside the monthly link`);
  });
  // The quiet line: after its sentence closes, above the refund promise.
  const promise = offer.indexOf('t("upgrade.trustShort")');
  assert.ok(offer.indexOf("</p>", buys[0]) < years[0].at && years[0].at < promise, "the quiet line's year is not between the sentence and the refund promise");
  // The panel: after the button row closes, above the trust block.
  const compare = offer.indexOf('t("pack.offer.compare")');
  const rowEnd = offer.indexOf("</div>", compare);
  const trust = offer.indexOf("<CheckoutTrust");
  assert.ok(compare > buys[1] && rowEnd < years[1].at && years[1].at < trust, "the panel's year is not between the button row and the trust block");
  // The monthly buttons are still monthly.
  for (const at of buys) assert.doesNotMatch(offer.slice(at, tagEnd(offer, at)), /billing=/, "a monthly button's period was changed");
});

test("the locked-tool wall draws the year under Pro and never under Max", () => {
  const code = withoutComments(src(WALL_REL));
  assert.match(code, /const SURFACE = "wall";/, "the wall's surface label moved");
  assert.match(code, /import \{ YearlyAlt \} from "@\/components\/YearlyAlt";/, "the wall does not import YearlyAlt");
  const years = yearlyTags(code);
  assert.equal(years.length, 1, `the wall draws the year ${years.length} times`);
  const [{ at, open }] = years;
  assert.match(open, /\bsurface=\{SURFACE\}/, `the year is not labelled as the wall: ${open}`);
  assert.match(open, /\buserId=\{userId \?\? null\}/, `the year does not carry the buyer: ${open}`);
  assert.match(open, /\bemail=\{email\}/, `the year does not carry the buyer's email: ${open}`);
  assert.match(open, /\/>$/, `YearlyAlt wraps something: ${open}`);

  const pro = code.indexOf('<CheckoutLink plan="pro"');
  const max = code.indexOf('<CheckoutLink plan="max"');
  const trust = code.indexOf("<CheckoutTrust");
  assert.ok(pro >= 0 && max > pro && trust > max, "the wall's buttons moved");
  assert.ok(code.indexOf("</CheckoutLink>", pro) < at && at < max, "the year is not between the Pro button and the Max one");
  // Its own guard, the nearest one above it, is the Pro wall's: a Max wall has
  // no yearly plan to offer, and a yearly Pro link there would undersell it.
  const guards = [...code.slice(0, at).matchAll(/\{requiredPlan === "(pro|max)" && \(/g)];
  assert.equal(guards.at(-1)?.[1], "pro", "the year is not behind the Pro wall's guard");
  assert.ok((guards.at(-1)?.index ?? 0) > code.indexOf("</CheckoutLink>", pro), "the year shares the Pro button's guard instead of having its own after it");
  assert.equal(code.slice(guards.at(-1)!.index + guards.at(-1)![0].length, at).trim(), "", "something stands between the Pro guard and the year it guards");
  // And never in the branch for somebody already paying.
  const paying = code.indexOf("{alreadyPaying ? (");
  const buying = code.indexOf(") : (", paying);
  assert.ok(paying >= 0 && buying > paying && at > buying, "the year is offered to somebody already paying");
});

test("the pack page's and the wall's year is a 44px box of its own, clear of the taps above it", () => {
  const offer = proOffer();
  const wall = withoutComments(src(WALL_REL));
  const tags = [...yearlyTags(offer).map((y) => ({ ...y, rel: PACK_REL })), ...yearlyTags(wall).map((y) => ({ ...y, rel: WALL_REL }))];
  assert.equal(tags.length, 3);
  for (const { open, rel } of tags) {
    const cls = classOf(open);
    // A real box, not a grown region: 44px tall whatever the line wraps to,
    // and only as wide as its words.
    for (const need of ["flex", "min-h-11", "items-center", "w-fit"]) assert.ok(has(cls, need), `${rel}: the year's link lacks \`${need}\`: ${cls}`);
    assert.ok(/(?<![\w:-])text-(xs|sm|base)(?![\w-])/.test(cls), `${rel}: no text size in ${cls}`);
    assert.ok(!has(cls, "tap"), `${rel}: the year grows a tap region on top of its 44px box: ${cls}`);
  }
  // ProOffer: the links above each year carry `.tap`, which reaches down out
  // of their box; the year's margin has to be at least that reach.
  const [, reach] = sides("tap");
  const years = yearlyTags(offer);
  const above = ['t("pack.offer.ctaFirst"', 't("pack.offer.compare")'];
  years.forEach(({ open }, k) => {
    const gap = SP * parseFloat(/(?<![\w:-])mt-([\d.]+)(?![\w-])/.exec(classOf(open))?.[1] ?? "0");
    assert.ok(gap >= reach, `${above[k]} reaches ${reach}px down into a ${gap}px gap above the year`);
  });
  // The wall: the stack's own spacing is the gap, and the button above has no
  // grown region to reach across it.
  assert.match(wall, /<div className="space-y-3">\s*\{requiredPlan === "pro" && \(\s*<CheckoutLink plan="pro"/, "the wall's Pro button left the spaced stack");
  const proAt = wall.indexOf('<CheckoutLink plan="pro"');
  assert.ok(!has(classOf(wall.slice(proAt, tagEnd(wall, proAt))), "tap"), "the wall's Pro button now grows a tap region toward the year");
});
