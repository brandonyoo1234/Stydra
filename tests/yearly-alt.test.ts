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
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "test-key";

// Loaded after the environment above is settled, not hoisted above it.
const load = async () => ({
  ...(await import("../components/YearlyAlt")),
  YEARLY_AVAILABLE: (await import("../lib/checkout")).YEARLY_AVAILABLE,
});

const HOSTS = [
  { rel: "components/UpgradePrompt.tsx", surface: "quota_prompt", primary: 't("common.upgradeProFirst"' },
  { rel: "components/LastFreePack.tsx", surface: "last_free_pack", primary: 't("nudge.ctaFirst"' },
  { rel: "components/UpgradeNudge.tsx", surface: "nudge", primary: 't("nudge.ctaFirst"' },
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
    assert.match(open, /\bemail=\{email\}/, `${rel}: the year does not carry the buyer's email: ${open}`);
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
