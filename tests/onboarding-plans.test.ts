/**
 * Onboarding's one-time plans step.
 *
 * Before it, a new account saved its name and went to step 2 (or to the pack
 * /claim saved for it) without one price on the way: the home waits for a
 * pack before it sells, /upload hides its offer on the first free pack, and
 * most accounts stop at one pack. The step is the plans, once, with a small
 * "Continue with Free" that puts the account exactly where it was going.
 *
 * There is no DOM in this suite, so these read the wiring, the shapes that
 * would have to change for the step to vanish, strand a student, or sell an
 * anonymous checkout.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { block, closeParen, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/onboarding/page.tsx"));
const PANEL = withoutComments(src("components/OnboardingPlans.tsx"));

/** The save's tail: everything after complete_registration up to its catch. */
function saveTail(): string {
  const start = PAGE.indexOf('track("complete_registration"');
  assert.ok(start > 0, "the name save no longer tracks complete_registration");
  const end = PAGE.indexOf("} catch", start);
  assert.ok(end > start, "the name save lost its catch");
  return PAGE.slice(start, end);
}

/** The body of a named function declared in the page. */
function fnBody(name: string): string {
  const at = PAGE.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `app/onboarding/page.tsx has no function ${name}`);
  return block(PAGE, PAGE.indexOf("{", closeParen(PAGE, PAGE.indexOf("(", at))));
}

test("(a) a saved name on a free account goes to the plans step, not past it", () => {
  const tail = saveTail();
  const read = tail.indexOf("readPlan(");
  assert.ok(read >= 0, "the save does not read the plan before choosing where to go");
  const plans = tail.indexOf('setStep("plans")');
  assert.ok(plans > read, "the save never goes to the plans step");
  // Gated on Free, and only Free: a failed read (null) and a paid plan go on.
  const gate = tail.slice(read, plans);
  assert.match(gate, /if\s*\(\s*plan\s*===\s*"free"\s*\)\s*\{\s*$/, "the plans step is not gated on plan === \"free\"");
  // The old tail went straight on; it must not survive in front of the step.
  assert.ok(!/router\.replace\(next\)|setStep\(2\)/.test(tail.slice(0, plans)), "the save leaves before the plans step");
  // And the page draws the panel for that step before step 2's screen.
  const draw = PAGE.indexOf('if (step === "plans" && userId)');
  assert.ok(draw > 0, "the page never draws the plans step");
  assert.ok(draw < PAGE.indexOf("if (step === 2) {"), "the plans step is drawn after step 2's return");
  assert.match(block(PAGE, PAGE.indexOf("{", draw)), /<OnboardingPlans\b/);
});

test("(b) Continue with Free lands where the save used to: the pack, else step 2", () => {
  const leave = fnBody("leaveNameStep");
  assert.match(leave, /if\s*\(\s*next\s*\)\s*\{\s*router\.replace\(next\);\s*return;\s*\}\s*setStep\(2\);/,
    "leaveNameStep no longer goes to ?next= first and step 2 otherwise");
  // The step's way past and the skipped-step path both use it.
  const draw = PAGE.indexOf("<OnboardingPlans");
  assert.match(tag(PAGE, draw), /onContinue=\{leaveNameStep\}/, "the plans step's Continue is not leaveNameStep");
  assert.match(saveTail(), /leaveNameStep\(\)/, "a paid account no longer leaves the name step");
  // In the panel: a real button, 44px, wired to onContinue.
  const at = PANEL.indexOf("data-stay-free");
  assert.ok(at > 0, "the panel lost its Continue with Free button");
  const button = tag(PANEL, PANEL.lastIndexOf("<button", at));
  assert.match(button, /onClick=\{onContinue\}/);
  assert.match(button, /type="button"/);
  assert.match(button, /\bmin-h-11\b/, "Continue with Free is under a 44px tap target");
  assert.match(PANEL, /t\("onboarding\.plansStayFree"\)/);
});

test("(c) every checkout the panel opens carries the account", () => {
  const opens = [...PANEL.matchAll(/<(CheckoutLink|YearlyAlt)\b/g)];
  assert.ok(opens.filter((m) => m[1] === "CheckoutLink").length >= 2, "the panel sells fewer than two plans");
  for (const m of opens) {
    const t = tag(PANEL, m.index!);
    assert.match(t, /userId=\{userId\}/, `${m[1]} without userId: ${t}`);
    assert.match(t, /surface=\{SURFACE\}/, `${m[1]} without the onboarding surface`);
  }
  assert.match(PANEL, /from "@\/components\/CheckoutLink"/);
  assert.match(PANEL, /<CheckoutTrust\b/);
  // Hidden on the verdict, as every other offer is; the cards are not.
  assert.match(PANEL, /useOfferVerdict\(/);
  assert.match(PANEL, /useAiDown\(/);
  // Every selling part sits inside an <Offer shape={shape}>, and the shape is
  // the verdict's. (A look-behind for `{clear && ` used to stand here; the
  // price line's own gate was always in its window, so it held nothing.)
  assert.match(PANEL, /const shape = offerShape\(clear, aiDown\);/, "the offer's shape is not the verdict's");
  const spans = offerSpans();
  assert.ok(spans.length >= 4, "the panel lost its Offer wrappers");
  const parts = [...PANEL.matchAll(/<(CheckoutLink|YearlyAlt|CheckoutTrust)\b|(?<!const )\bfirstLine\(/g)];
  assert.ok(parts.length >= 6, "the panel's selling parts were not found");
  for (const m of parts) {
    const inside = spans.some(([open, close]) => open < m.index! && m.index! < close);
    assert.ok(inside, `${m[0]} is drawn outside an <Offer shape={shape}>: ${PANEL.slice(m.index!, m.index! + 60)}`);
  }
});

/** [start, end) of each `<Offer shape={shape}>…</Offer>` in the panel. */
function offerSpans(): [number, number][] {
  const out: [number, number][] = [];
  for (const m of PANEL.matchAll(/<Offer shape=\{shape\}>/g)) {
    const close = PANEL.indexOf("</Offer>", m.index!);
    assert.ok(close > m.index!, "an <Offer> is never closed");
    const nested = PANEL.indexOf("<Offer", m.index! + 1);
    assert.ok(nested < 0 || nested > close, "an <Offer> nests another");
    out.push([m.index!, close]);
  }
  return out;
}

test("(c2) the buy parts: held unseen and inert until the check answers, gone in an outage", async () => {
  // OnboardingPlans reaches CheckoutLink, which reaches the browser Supabase
  // client; nothing here makes a request and the port is closed.
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-key";
  const { offerShape, Offer } = await import("../components/OnboardingPlans");
  assert.equal(offerShape(true, false), "draw");
  assert.equal(offerShape(true, true), "draw", "a clear verdict is the one that draws");
  assert.equal(offerShape(false, false), "hold", "a pending check must hold the space, not collapse it");
  assert.equal(offerShape(false, true), "none", "an outage must not keep a buy button, even unseen");

  const draw = (shape: "draw" | "hold" | "none") =>
    renderToStaticMarkup(createElement(Offer, { shape } as Parameters<typeof Offer>[0], createElement("a", { href: "#buy" }, "Buy")));
  assert.equal(draw("none"), "", "an outage still draws the buy parts");
  const held = draw("hold");
  assert.match(held, /<a href="#buy">Buy<\/a>/, "the hold does not lay the parts out, so the answer moves the cards");
  assert.match(held, /^<div[^>]*\binert=""/, "the held parts can be pressed");
  assert.match(held, /^<div[^>]*\bclass="invisible"/, "the held parts are seen");
  assert.match(held, /^<div[^>]*\baria-hidden="true"/);
  const shown = draw("draw");
  assert.match(shown, /<a href="#buy">Buy<\/a>/);
  assert.doesNotMatch(shown, /inert|invisible|aria-hidden/, "a clear offer is drawn held");
});

test("(d) the panel types no price: every figure comes from the price tables", () => {
  assert.ok(!/\$\d|\d+\.\d\d/.test(PANEL), "components/OnboardingPlans.tsx types a figure");
  assert.match(PANEL, /launchPriceLabel\(/);
  assert.match(PANEL, /PRICE_KEY\.pro/);
  assert.match(PANEL, /PRICE_KEY\.max/);
  // And the two whole-tree scans hold it to the same rules as the landing.
  assert.ok(src("tests/price-truth.test.ts").includes('"components/OnboardingPlans.tsx"'),
    "price-truth no longer scans the onboarding panel");
  assert.ok(src("tests/pricing-truth.test.ts").includes('{ file: "app/onboarding/page.tsx", withholds: null }'),
    "pricing-truth no longer lists onboarding's plan read");
});

test("(e) the impression is counted once, as onboarding_plans", () => {
  assert.match(PANEL, /export const SURFACE = "onboarding_plans";/);
  const calls = [...PANEL.matchAll(/useFunnelOnce\(/g)];
  assert.equal(calls.length, 1, "the panel counts its impression more or less than once");
  const call = PANEL.slice(calls[0].index!, closeParen(PANEL, calls[0].index! + "useFunnelOnce".length));
  assert.match(call, /^useFunnelOnce\("upgrade_shown",\s*counted,/, "the impression is not upgrade_shown on the counted verdict");
  assert.match(call, /refusalCode:\s*"onboarding_plans"/);
  assert.match(call, /userId[,\s]/);
});
