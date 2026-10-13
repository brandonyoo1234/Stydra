/**
 * Paid, and not yet read as paid.
 *
 * Lemon Squeezy's confirmation button sends a buyer to `/?upgraded=1`. The
 * webhook that writes their plan is a separate delivery, and when it is slower
 * than the page the first screen a buyer saw said Free: the header's Upgrade,
 * the phone banner, the nudge, two priced buttons on the locked toolkit rows
 * and the plan banner's own, all live, and an `upgrade_shown` row counting the
 * offer. The reads stopped at 29 s, so a webhook later than that left it so
 * until a reload.
 *
 * What is held here: on that arrival, until a read says paid, the home says
 * the payment arrived, sells nothing and counts nothing; it keeps asking for
 * nine minutes; and when that runs out it says what to do next. Every other
 * visit is as it was. The schedule itself is in tests/plan-refresh.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { CHECKOUT_RETURN_DELAYS, RETRY_DELAYS, checkoutPending } from "../lib/plan-refresh";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { withoutComments } from "./strip-comments";
import de from "../lib/i18n/dictionaries/de";
import en, { type Dictionary } from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICTS: Record<Locale, Dictionary> = { de, en, es, fr, hi, ja, ko, pt, si, zh };

const ROOT = join(import.meta.dirname, "..");
const HOME = withoutComments(readFileSync(join(ROOT, "app/signed-in-home.tsx"), "utf8"));
const HOOK = withoutComments(readFileSync(join(ROOT, "lib/use-plan-refresh.ts"), "utf8"));

// ── who is pending ───────────────────────────────────────────────────────

test("pending is a receipt with no paid read behind it", () => {
  // Free is the webhook being late; null is the read failing or not back yet.
  // Both have paid, by the only address that says so.
  assert.equal(checkoutPending(true, "free"), true);
  assert.equal(checkoutPending(true, null), true);
  assert.equal(checkoutPending(true, undefined), true);
  assert.equal(checkoutPending(true, ""), true);
  // A read that says paid ends it, and so does a tier this build has not
  // heard of: it ranks above Max and is not kept waiting for what it has.
  assert.equal(checkoutPending(true, "pro"), false);
  assert.equal(checkoutPending(true, "max"), false);
  assert.equal(checkoutPending(true, "ultra"), false);
});

test("no other visit is ever pending", () => {
  for (const plan of ["free", "pro", "max", "ultra", "", null, undefined]) {
    assert.equal(checkoutPending(false, plan), false, `plain visit on ${String(plan)}`);
  }
});

test("home asks that question of the arrival and the plan it holds", () => {
  assert.match(HOME, /const pending = checkoutPending\(fromCheckout, plan\);/);
});

// ── nothing sells, nothing is counted ────────────────────────────────────

test("no offer is counted for a buyer", () => {
  assert.match(HOME, /const offersUpgrade = ready && plan === "free" && !pending;/);
  // And the event is still sent from that one condition, once the health
  // route has answered for it (w59: `counted`, not the `clear` that draws).
  assert.match(HOME, /useFunnelOnce\("upgrade_shown", offersUpgrade && counted,/);
});

test("the header's Upgrade and the phone banner stand down", () => {
  assert.match(HOME, /const sellsPlan = plan === "free" && !pending && packsCount !== null && packsCount > 0;/);
  // Both are drawn from that and nothing else.
  assert.equal(HOME.split('href="/upgrade"').length - 1, 2, "a road to /upgrade this test has not seen");
  assert.equal(HOME.split("{sellsPlan && (").length - 1, 2);
});

test("the header's plan badge stands down too: it read Free beside the payment line", () => {
  // A buyer on `/?upgraded=1` holds "free" until the webhook lands, and
  // `isPlan("free")` is true, so the pill said Free a few pixels from
  // "Payment received".
  assert.match(HOME, /\{isPlan\(plan\) && !pending && \(\s*<div className="hidden sm:block rounded-full/);
  // One badge, and it is the gated one.
  assert.equal(HOME.split('plan === "free" ? t("common.free")').length - 1, 1);
});

test("the nudge stands down", () => {
  assert.match(HOME, /\{plan && !pending && packsCount !== null && \(\s*<UpgradeNudge /);
  assert.equal(HOME.split("<UpgradeNudge").length - 1, 1);
});

test("every checkout link on the home is behind the wait", () => {
  // Three in the source: the locked toolkit row's (Pro or Max by its badge),
  // and the plan banner's. The yearly line is inside the banner with it.
  const links = HOME.split("<CheckoutLink ").length - 1;
  assert.equal(links, 2, "a checkout link this test has not seen");

  // The toolkit row's whole price column, the portal branch included.
  const row = HOME.match(/\{!pending && !aiDown && <span className="ml-8 w-full[^>]*>([\s\S]*?)<\/span>\}\s*<\/li>/);
  assert.ok(row, "the locked row's button is not gated on the wait");
  assert.ok(row[1].includes("<CheckoutLink "), "the gate is not around the checkout link");

  // The banner.
  const banner = HOME.match(/\{plan === "free" && !pending && clear && \(\s*<div[\s\S]*?\n        \)\}/);
  assert.ok(banner, "the plan banner is not gated on the wait");
  assert.ok(banner[0].includes("<CheckoutLink "), "the gate is not around the banner's button");
  assert.ok(banner[0].includes("<YearlyAlt "), "the yearly line is outside the gate");
  assert.equal(HOME.split("<YearlyAlt ").length - 1, 1);
});

// ── what it says instead ─────────────────────────────────────────────────

test("the wait has one line, a status, that names no plan", () => {
  const line = HOME.match(/\{pending && \(\s*<p role="status"[^>]*>([\s\S]*?)<\/p>\s*\)\}/);
  assert.ok(line, "no status line for a pending purchase");
  assert.match(line[1], /\{waitedOut \? t\("home\.upgradeLate"\) : t\("home\.upgradePending"\)\}/);
  // The address only once the wait is over, and by the shared component.
  assert.match(line[1], /\{waitedOut && \(\s*<span className="block">\s*<CopyEmail /);
  assert.match(line[1], /min-h-\[44px\]/, "the address is not a 44px target");
  assert.ok(!/upgradedTo(Pro|Max)/.test(line[1]), "the pending line names a plan");
  for (const key of ["home.upgradePending", "home.upgradeLate"]) {
    assert.equal(HOME.split(`t("${key}")`).length - 1, 1, `${key} is rendered somewhere else too`);
  }
});

test("every language has both lines, and neither names a plan", () => {
  for (const locale of LOCALES) {
    const { upgradePending: p, upgradeLate: l } = DICTS[locale].home;
    assert.ok(p && l, `${locale} is missing a line`);
    assert.notEqual(p, l);
    assert.ok(!/\b(Pro|Max)\b/.test(p + l), `${locale} names a plan no read confirmed`);
    assert.ok(!/[{}]/.test(p + l), `${locale} has a placeholder nothing fills`);
    if (locale !== "en") {
      assert.notEqual(p, en.home.upgradePending, `${locale} pending line is English`);
      assert.notEqual(l, en.home.upgradeLate, `${locale} late line is English`);
    }
  }
  assert.match(en.home.upgradePending, /^Payment received/);
});

// ── the longer wait is this arrival's alone ──────────────────────────────

test("home asks for the long wait on the arrival, and for no wait of its own on any other visit", () => {
  // Every visit hands the hook the billing link's setter
  // (tests/billing-links-fresh.test.ts); the delays, the ending and the start
  // without a mark are the arrival's alone.
  assert.match(
    HOME,
    /usePlanRefresh\(userId, plan \?\? \(fromCheckout \? "free" : null\), setPlan, fromCheckout \? \{\s*onPortalUrl: setPortalUrl,\s*delays: CHECKOUT_RETURN_DELAYS,\s*onExhausted: \(\) => \{ setWaitedOut\(true\); recordWaitedOut\(userId\); \},\s*startWithoutMark: true,\s*\} : \{ onPortalUrl: setPortalUrl \}\);/,
  );
  assert.ok(CHECKOUT_RETURN_DELAYS.length > RETRY_DELAYS.length);
});

test("the hook hands the screen's delays and its ending to the schedule", () => {
  assert.match(HOOK, /delays: optionsRef\.current\?\.delays,/);
  assert.match(HOOK, /onExhausted: \(\) => \{\s*if \(!cancelled\) optionsRef\.current\?\.onExhausted\?\.\(\);\s*\}/);
  // Current before the mount check starts a schedule: written in the effect
  // declared first.
  assert.ok(HOOK.indexOf("optionsRef.current = options;") < HOOK.indexOf("stopSchedule = scheduleReads"));
});

test("no other screen changed its wait", () => {
  const files: string[] = [];
  (function walk(dir: string) {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name)) files.push(path);
    }
  })(join(ROOT, "app"));
  (function walk(dir: string) {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name)) files.push(path);
    }
  })(join(ROOT, "components"));
  let callers = 0;
  for (const file of files) {
    const src = withoutComments(readFileSync(file, "utf8"));
    if (!src.includes("usePlanRefresh(")) continue;
    callers++;
    const long = src.includes("CHECKOUT_RETURN_DELAYS") || src.includes("onExhausted") || src.includes("startWithoutMark");
    assert.equal(long, file.endsWith("app/signed-in-home.tsx"), `${file} asks for a different wait`);
  }
  assert.ok(callers >= 10, `only ${callers} screens found`);
});
