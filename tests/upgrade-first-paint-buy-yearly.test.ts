/**
 * The yearly half of tests/upgrade-first-paint-buy.test.ts: with a yearly Pro
 * variant configured, the server's HTML draws Pro's quote twice until the
 * link has been read (`twin` in app/upgrade/page.tsx, ./billing-prepaint), and
 * the guessed buy links have to follow it. Each copy goes back to /upgrade on
 * its own period, and is marked with it, so `?billing=monthly` shows only the
 * month's link from the first paint and is never sent off with the year.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";

import { anchors, assertExactlyOneStands, silhouettes, arrivesWith } from "./upgrade-first-paint";

// Before anything reads lib/checkout, which settles YEARLY_AVAILABLE on import.
process.env.NEXT_PUBLIC_CHECKOUT_PRO_YEARLY = "https://yearly.localhost/checkout/buy/yearly-placeholder";
const page = async () => {
  const { LanguageProvider } = await import("../app/language-provider");
  const UpgradePage = (await import("../app/upgrade/page")).default;
  return renderToString(createElement(LanguageProvider, null, createElement(UpgradePage)));
};

test("each copy of Pro's quote carries its own signup link, on its own period", async () => {
  const { YEARLY_AVAILABLE } = await import("../lib/checkout");
  const { BILLING_PREPAINT_CSS, VIEW_ATTR } = await import("../app/upgrade/billing-prepaint");
  assert.equal(YEARLY_AVAILABLE, true, "the placeholder variant was not read as configured");
  const html = await page();
  const cards = anchors(html).filter((a) => /plan%3D(pro|max)/.test(a.href));
  assert.deepEqual(cards.map((a) => ({ ...arrivesWith(a.href), view: a.view })), [
    { plan: "pro", billing: "yearly", view: "yearly" },
    { plan: "pro", billing: "monthly", view: "monthly" },
    { plan: "max", billing: "yearly", view: "yearly" },
    { plan: "max", billing: "monthly", view: "monthly" },
  ], "the guessed links do not follow the period on screen");
  // The stylesheet that picks a copy reads the same attribute the links carry.
  assert.equal(VIEW_ATTR, "data-billing-view");
  assert.ok(BILLING_PREPAINT_CSS.includes(`[${VIEW_ATTR}="monthly"]`));

  const skeletons = silhouettes(html);
  assert.deepEqual(skeletons.map((s) => s.view), ["yearly", "monthly", null], "Pro twice, Max once");
  const nav = /<nav[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
  assertExactlyOneStands([...cards, ...anchors(nav).filter((a) => a.href.startsWith("/auth?"))], skeletons);

  // The labels: each copy states the first payment of its own period.
  const text = (view: string) => new RegExp(`<a [^>]*data-billing-view="${view}"[^>]*>([^<]*)</a>`).exec(html)?.[1];
  assert.match(text("yearly") ?? "", /^Get Pro\b/, "rendered without the dictionary");
  assert.notEqual(text("yearly"), text("monthly"), "both of Pro's copies quote the same amount");
});
