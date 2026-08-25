/**
 * The taxonomy, where it is actually attached.
 *
 * lib/funnel.ts and lib/pixel-boot.ts are both testable in isolation and both
 * were. What neither of them can tell you is whether the events are fired from
 * the right places, and every way of getting that wrong is silent: a `lead`
 * around the fetch instead of after the stream is a conversion counted for
 * every refusal, an `upgrade_shown` at the top of a component that returns
 * null is a denominator counting offers nobody was made, and a
 * `complete_registration` at sign-up rather than at the username write counts
 * confirmations that never happened. All three produce a full dashboard.
 *
 * So these read the wiring. There is no DOM in this suite; what there is, is
 * the source, and the shapes below are the ones that would have to change for
 * the numbers to start lying.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { FUNNEL_EVENTS } from "../lib/funnel";
import { pixelEventName } from "../lib/pixel-boot";
import { PRICE_USD } from "../lib/plan";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TRY = withoutComments(src("app/try/page.tsx"));
const ONBOARDING = withoutComments(src("app/onboarding/page.tsx"));
const CHECKOUT = withoutComments(src("components/CheckoutLink.tsx"));
const LANDING = withoutComments(src("app/landing-page.tsx"));

/** Every `track("…"` and `useFunnelOnce("…"` in a file, in source order. */
function fired(code: string): string[] {
  return [...code.matchAll(/\b(?:track|useFunnelOnce)\(\s*"(\w+)"/g)].map((m) => m[1]);
}

test("every event this app fires is a name the taxonomy has", () => {
  // A name the union does not hold is a row the check constraint in
  // db/funnel-events.sql refuses, and the route drops it with a 204 — the
  // event disappears and nothing anywhere says so.
  const known = new Set<string>(FUNNEL_EVENTS);
  for (const [path, text] of sources()) {
    for (const event of fired(withoutComments(text))) {
      assert.ok(known.has(event), `${path} fires "${event}", which is not a funnel event`);
    }
  }
});

// ── The demo, which is the whole top of the funnel ─────────────────────────

test("/try reports the arrival and the read as two different things", () => {
  const events = fired(TRY);
  assert.ok(events.includes("page_view"), "/try stopped reporting arrivals");
  assert.ok(events.includes("view_content"), "/try stopped reporting the demo being read");
});

test("lead fires on a finished pack, not on a request that was made", () => {
  // The distinction the ad account is optimising on. Around the fetch, `lead`
  // counts every refusal, every timeout and every dropped stream as a
  // conversion — and a campaign optimised towards that finds the audience
  // most likely to be refused.
  const guard = TRY.indexOf('if (acc.cards.length === 0) throw');
  const lead = TRY.indexOf('track("lead"');
  const fetchAt = TRY.indexOf('"/api/try"');
  assert.ok(guard !== -1, "the empty-stream guard moved; this test is now measuring nothing");
  assert.ok(lead !== -1, "/try stopped reporting a completed demo");
  assert.ok(lead > guard, "lead fires before the stream is known to have carried a card");
  assert.ok(fetchAt !== -1 && lead > fetchAt);
});

test("a refusal is reported as a refusal, and carries its code", () => {
  const refused = TRY.indexOf('track("demo_refused"');
  assert.ok(refused !== -1, "the cap dashboard's rows have nothing inserting them");
  const call = TRY.slice(refused, TRY.indexOf(")", TRY.indexOf("refusalCode", refused)));
  assert.match(call, /refusalCode: failure\.code/,
    "the refusal is logged without which refusal it was, which is the only interesting part");
  // It must be inside the !res.ok branch, where the body has already been read
  // by readApi — the success body is the stream the page renders.
  const failureBranch = TRY.indexOf("if (!res.ok)");
  assert.ok(failureBranch !== -1 && refused > failureBranch);
});

test("no purchase-intent event is fired from the refusal branch", () => {
  // Fair-use refusals (rate_burst, rate_month) deliberately never sell an
  // upgrade, and a refusal of any kind is not interest. The events that reach
  // Meta are the ones with a name in the pixel table; none of them may be
  // fired from the branch that tells somebody no.
  const start = TRY.indexOf("if (!res.ok)");
  const end = TRY.indexOf("const reader = res.body.getReader()");
  assert.ok(start !== -1 && end > start);
  for (const event of fired(TRY.slice(start, end))) {
    assert.equal(pixelEventName(event), null,
      `the refusal branch reports "${event}" to Meta as an intent signal`);
  }
});

// ── Registration ───────────────────────────────────────────────────────────

test("complete_registration fires after the username write, and only if it worked", () => {
  const save = ONBOARDING.indexOf("error: saveError, degraded } = await saveProfileWithOptional(");
  const failed = ONBOARDING.indexOf("if (saveError) {", save);
  const closed = ONBOARDING.indexOf("\n      }", failed);
  const event = ONBOARDING.indexOf('track("complete_registration"');
  assert.ok(save !== -1 && failed !== -1 && event !== -1);
  assert.ok(event > closed,
    "an account is registered before the write that registers it is known to have landed");
  assert.equal(fired(ONBOARDING).filter((e) => e === "complete_registration").length, 1,
    "one account can now register twice");
});

test("registration carries what Meta matches an account by", () => {
  const call = ONBOARDING.slice(
    ONBOARDING.indexOf('track("complete_registration"'),
    ONBOARDING.indexOf("});", ONBOARDING.indexOf('track("complete_registration"')),
  );
  assert.match(call, /userId: uid/, "external_id has nothing to be hashed from");
  assert.match(call, /email: session\?\.user\?\.email/, "em has nothing to be hashed from");
});

// ── Checkout ───────────────────────────────────────────────────────────────

test("both checkout branches report, and neither invents a price", () => {
  // Ten checkout entries across the app go through this one component, and it
  // has two branches: the anchor a screen that knows its viewer renders, and
  // the button /upload and the walls render. Half the instrumentation is a
  // conversion rate over a self-selected half of the buyers.
  // Both anchor branches — the new tab and the webview's same-tab — share one
  // `press`, which is the point of it being one.
  assert.match(CHECKOUT, /const press = \(\) => \{\s*markUpgradeStarted\(\);\s*recordCheckout\(plan, userId, email\);\s*\};/,
    "the anchor branch opens a checkout nobody counted");
  assert.equal(CHECKOUT.match(/onClick=\{press\}/g)?.length, 2,
    "one of the two anchor branches opens a checkout nobody counted");
  assert.match(CHECKOUT, /markUpgradeStarted\(\);\s*recordCheckout\(plan, user\.id, user\.email\);/,
    "the click-resolve branch opens a checkout nobody counted");
  assert.match(CHECKOUT, /value: PRICE_USD\[plan\]/,
    "a price typed into an analytics call drifts from the one being charged");
  assert.doesNotMatch(CHECKOUT, /value:\s*\d/, "a hardcoded price reached the ad account");
});

test("the value reported is a real price", () => {
  for (const plan of ["pro", "max"] as const) {
    assert.ok(PRICE_USD[plan] > 0, `${plan} would report a checkout worth nothing`);
  }
});

test("the browser never reports the purchase itself", () => {
  // Only the Lemon Squeezy webhook knows a payment settled. A pixel Purchase
  // would count revenue a failed or refunded charge never produced.
  for (const [path, text] of sources()) {
    for (const event of fired(withoutComments(text))) {
      assert.notEqual(event, "purchase", `${path} reports a purchase from a browser`);
    }
  }
});

// ── The denominators ───────────────────────────────────────────────────────

test("every surface that offers a price reports having offered it", () => {
  for (const file of ["components/UpgradePrompt.tsx", "components/UpgradeWall.tsx", "components/UpgradeNudge.tsx"]) {
    const code = withoutComments(src(file));
    assert.ok(fired(code).includes("upgrade_shown"), `${file} offers a price and counts nothing`);
  }
});

test("the nudge counts the render that shows, not the mount that might", () => {
  // `dismissed` is null until a storage read answers and the card draws
  // nothing until then, so a mount-time event counts an offer never made.
  const nudge = withoutComments(src("components/UpgradeNudge.tsx"));
  assert.match(nudge, /const shows = nudgeShows\(/);
  assert.match(nudge, /useFunnelOnce\("upgrade_shown", shows/);
  assert.ok(nudge.indexOf('useFunnelOnce("upgrade_shown"') < nudge.indexOf("if (!shows) return null"),
    "hooks cannot be called after an early return");
});

test("the landing page counts strangers, not returning students", () => {
  // This page renders the signed-in home for anyone with a session. Counting
  // those as landings deflates every rate measured against them, and `null`
  // — auth not yet settled — is not the same answer as `false`.
  assert.match(LANDING, /useFunnelOnce\("page_view", loggedIn === false/,
    "the landing denominator counts visits that were never a landing");
});

// ── One id per event, all the way through ──────────────────────────────────

test("nothing mints its own event id beside a track call", () => {
  // `track` returns the id it minted and hands the same one to the pixel and
  // to the log. A caller that made its own would be reporting two events, and
  // two events do not deduplicate — they double every conversion an ad set is
  // optimising on.
  const offenders = sources()
    .filter(([path]) => !path.startsWith("lib/funnel") && path !== "lib/pixel-boot.ts")
    .filter(([, text]) => /newEventId\(/.test(withoutComments(text)))
    .map(([path]) => path);
  assert.deepEqual(offenders, [], "these mint an event id outside the one place that pairs it");
});
