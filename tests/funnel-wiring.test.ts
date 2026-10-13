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
import { FUNNEL_EVENTS, eventBody, redactPath } from "../lib/funnel";
import { pixelEventName } from "../lib/pixel-boot";
import { PRICE_USD } from "../lib/plan";
import {
  MARK_TTL_MS,
  UPGRADE_KEY,
  clearUpgradeStarted,
  markUpgradeStarted,
  shouldStartSchedule,
  type MarkMemory,
} from "../lib/plan-refresh";
import { loadFailure, loadFailureView } from "../lib/invite-join";
import { closeParen, src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TRY = withoutComments(src("app/try/page.tsx"));
const ONBOARDING = withoutComments(src("app/onboarding/page.tsx"));
const CHECKOUT = withoutComments(src("components/CheckoutLink.tsx"));
const LANDING = withoutComments(src("app/landing-page.tsx"));
const INVITE = withoutComments(src("app/invite/[token]/InviteView.tsx"));
const SHARE = withoutComments(src("app/share/[share_id]/SharePackView.tsx"));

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
  //
  // The claim is made in one closure, `reportLead`, and the shape of that
  // closure is the rule: a signed-in run is not a stranger's demo and claims
  // nothing, and a ref keeps one pack from ever counting twice, because the
  // closure is reachable from two places — the clean end of the stream, and
  // the catch, when the connection dropped after the cards had arrived. Those
  // cards are a finished pack on the screen, and were the one completed demo
  // this page never reported.
  const fetchAt = TRY.indexOf('"/api/try"');
  const guard = TRY.indexOf('if (acc.cards.length === 0) throw');
  assert.ok(fetchAt !== -1, "the demo request moved; this test is now measuring nothing");
  assert.ok(guard !== -1, "the empty-stream guard moved; this test is now measuring nothing");

  const leads = [...TRY.matchAll(/track\("lead"/g)].map((m) => m.index);
  assert.equal(leads.length, 1, "lead is claimed from more than one place, so one pack can count twice");
  const closure = TRY.indexOf("function reportLead()");
  assert.ok(closure !== -1 && closure < leads[0], "/try stopped reporting a completed demo through reportLead");
  const gate = TRY.slice(closure, leads[0]);
  assert.match(gate, /if \(accountId \|\| leadFired\.current\) return;/,
    "a signed-in run, or a second call for the same pack, claims a lead");
  assert.match(gate, /leadFired\.current = true;/, "the ref is read but never set, so the second call still counts");

  // Called after the stream is known to have carried a card, and from the
  // catch only when cards are on the screen. Nothing between the request and
  // the guard claims anything — that is the "around the fetch" this test
  // exists to refuse.
  const clean = TRY.indexOf("reportLead();", guard);
  assert.ok(clean !== -1 && clean > guard, "lead fires before the stream is known to have carried a card");
  assert.match(TRY, /if \(acc\.cards\.length > 0\) reportLead\(\);/,
    "a stream that dropped after the cards arrived is a finished pack that goes unreported");
  assert.doesNotMatch(TRY.slice(fetchAt, guard), /reportLead\(\)|track\("lead"/,
    "lead is claimed around the request, which counts every refusal");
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

test("every checkout branch reports, and none invents a price", () => {
  // Ten checkout entries across the app go through this one component, and it
  // has three branches: the anchor a screen that knows its viewer renders, the
  // button /upload and the walls render, and the copy-the-link button both
  // paid cards on /upgrade render. Two thirds of the instrumentation is a
  // conversion rate over a self-selected two thirds of the buyers.
  //
  // The name and the count changed when the third branch was found reporting
  // nothing. The premise did not: every branch that opens a checkout counts it.
  // Both anchor branches — the new tab and the webview's same-tab — share one
  // `press`, which is the point of it being one.
  //
  // `surface` is the fifth argument on all three, and it is not decoration: it
  // is the other half of shown→checkout. A branch that reports the checkout
  // and drops the label lands a row the rate cannot divide, which is the exact
  // defect the label was added to fix, one step further along.
  //
  // Since w61 the press first asks whether this account has already paid, and
  // a refused press is no checkout: nothing to count. Everything after that
  // refusal is the same three lines, and tests/paid-pending-no-buy.test.ts
  // owns the refusal itself.
  assert.match(CHECKOUT, /const press = \(e: MouseEvent<HTMLAnchorElement>\) => \{\s*if \(buyBlocked\(userId\)\) \{[^{}]*return;\s*\}\s*markUpgradeStarted\(\);\s*recordCheckout\(plan, userId, email, period, surface\);\s*(?:rememberCheckoutOrigin\(userId, hereNow\(\)\);\s*)?\};/,
    "the anchor branch opens a checkout nobody counted, or counted without saying which offer it was");
  assert.equal(CHECKOUT.match(/onClick=\{press\}/g)?.length, 2,
    "one of the two anchor branches opens a checkout nobody counted");
  assert.match(CHECKOUT, /markUpgradeStarted\(\);\s*recordCheckout\(plan, user\.id, user\.email, period, surface\);/,
    "the click-resolve branch opens a checkout nobody counted, or counted without saying which offer it was");
  // The copy-the-link branch, which is the one a student with no card of their
  // own uses. It reports on the successful copy and only then: a clipboard that
  // refused produced nothing to pay with.
  assert.match(CHECKOUT, /const ok = await copyText\(href\);[\s\S]*?\bif \(ok\) recordCheckout\(plan, userId, email, period, surface\);/,
    "the copy-the-link branch opens a checkout nobody counted, or counted without saying which offer it was");
  assert.equal(CHECKOUT.match(/recordCheckout\(/g)?.length, 4,
    "a checkout branch was added or removed without the count here moving");
  // And the label has to survive the hop into the event. `recordCheckout` is
  // the only place it can be dropped silently: every branch above passes it,
  // and a `track` call that never reads the parameter would still compile, lint
  // and pass all four assertions above.
  assert.match(CHECKOUT, /track\("initiate_checkout", \{[\s\S]*?refusalCode: surface,[\s\S]*?\}\);/,
    "the surface label is taken by recordCheckout and never sent — shown\u2192checkout stays undividable");
  // This asked for the bare `PRICE_USD[plan]` until the discount was wired
  // into every checkout the app opens. The premise it was written on — never a
  // number typed here — has not changed; what changed is that the list price
  // stopped being the number the buyer is charged. lib/purchase.ts now reports
  // the Purchase through `firstPaymentUsd`, and Meta reads InitiateCheckout
  // against Purchase for the same buyer, so the pair has to be computed the
  // same way or the funnel reads as a broken integration rather than a cheap
  // product. Still sourced from lib/plan.ts, still nothing typed.
  // `listPriceUsd(plan, billing)` and not the bare `PRICE_USD[plan]` this
  // asked for until Pro could be bought by the year: a yearly button opens a
  // yearly checkout, and reporting the monthly figure against it is the same
  // mismatched pair, one billing period along. Still lib/plan.ts's number,
  // still nothing typed here — and `billingFor` is what puts `period` back on
  // the month wherever no yearly variant is configured, so the value and the
  // href always describe the same purchase.
  assert.match(CHECKOUT, /value: firstPaymentUsd\(listPriceUsd\(plan, billing\)\)/,
    "the checkout reports a price the buyer will not be charged, or one typed here");
  assert.equal(CHECKOUT.match(/billingFor\(plan, billing\)/g)?.length, 2,
    "a checkout branch picks its billing period without asking lib/checkout.ts whether it exists");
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
  // This used to name three components, by hand, and that is precisely how
  // app/signed-in-home.tsx came to draw five checkout buttons and fire nothing
  // while this file stayed green: a list nobody remembers to extend is a list
  // that certifies whatever is on it. The screen every signed-in visit starts
  // on was invisible in the funnel for as long as the list was the test.
  //
  // So the population is the source. `<CheckoutLink` is a price on a screen —
  // it is the only way to reach Lemon Squeezy from this app — and an offer
  // nothing counted is a checkout with no denominator: the rate that decides
  // where the ad budget goes is shown→checkout, and half of it was missing.
  //
  // No exception for app/upgrade/page.tsx. It is the one screen that exists to
  // sell, so it was the obvious candidate for "counts it another way", and it
  // does not: it fires the same `upgrade_shown` from the same hook as the rest.
  // An exclusion written here would be a hole nothing else in this suite closes.
  //
  // One case is not an exclusion but the same rule one level up: a component
  // that only draws a second checkout inside a host's offer
  // (components/YearlyAlt.tsx, the year under the month). Its offer is on the
  // host's render, which the host already counts, and a second `upgrade_shown`
  // there would count one offer twice. So it passes only when it is drawn
  // somewhere, and every file that draws it counts.
  const code = sources().map(([path, text]) => [path, withoutComments(text)] as const);
  const countedByEveryHost = (path: string) => {
    const name = /^components\/(\w+)\.tsx$/.exec(path)?.[1];
    if (!name) return false;
    const hosts = code.filter(([p, c]) => p !== path && new RegExp(`<${name}\\b`).test(c));
    return hosts.length > 0 && hosts.every(([, c]) => fired(c).includes("upgrade_shown"));
  };
  const offenders = code
    .filter(([path]) => path.startsWith("app/") || path.startsWith("components/"))
    .filter(([, c]) => c.includes("<CheckoutLink"))
    .filter(([, c]) => !fired(c).includes("upgrade_shown"))
    .filter(([path]) => !countedByEveryHost(path))
    .map(([path]) => path);
  assert.deepEqual(offenders, [], "these put a price on the screen and count nothing");
});

test("the nudge counts the render that shows, not the mount that might", () => {
  // `dismissed` is null until a storage read answers and the card draws
  // nothing until then, so a mount-time event counts an offer never made.
  const nudge = withoutComments(src("components/UpgradeNudge.tsx"));
  assert.match(nudge, /const shows = nudgeShows\(/);
  // Nor is it drawn until the AI's health route has answered, or while that
  // answer is a down (tests/ai-down-notice.test.ts): `clear` is the second
  // half of what draws it, and so of what counts it.
  // It is counted on `counted`: `clear`, on an answer the route has given.
  assert.match(nudge, /useFunnelOnce\("upgrade_shown", shows && counted\b/);
  const hook = nudge.indexOf('useFunnelOnce("upgrade_shown"');
  const leaves = nudge.indexOf("if (!shows || !clear) return null");
  assert.ok(hook > 0 && leaves > 0 && hook < leaves, "hooks cannot be called after an early return");
  assert.equal(nudge.slice(0, hook).split(/\breturn null\b/).length - 1, 0, "an early return stands before the hook");
});

test("the landing page counts strangers, not returning students", () => {
  // This page renders the signed-in home for anyone with a session. Counting
  // those as landings deflates every rate measured against them, and `null`
  // — auth not yet settled — is not the same answer as `false`.
  assert.match(LANDING, /useFunnelOnce\("page_view", loggedIn === false/,
    "the landing denominator counts visits that were never a landing");
});

test("an invite link reports the classmate who arrived, and only once the invite has loaded", () => {
  // The one URL whose job is turning one account into two, and it wrote
  // nothing to funnel_events: an untagged link records no first touch, so an
  // invite arrival was indistinguishable from nobody arriving at all.
  const calls = [...INVITE.matchAll(/\buseFunnelOnce\(/g)].map((m) => m.index);
  assert.equal(calls.length, 1, "the invite screen reports its arrival from no place, or from two");
  assert.doesNotMatch(INVITE, /\btrack\(/, "a second writer beside the latch can count one arrival twice");

  const open = calls[0] + "useFunnelOnce".length;
  const call = INVITE.slice(calls[0], closeParen(INVITE, open));
  const shape = call.match(/^useFunnelOnce\(\s*"(\w+)",\s*([^,]+?),\s*\{([\s\S]*)\}\s*\)$/);
  assert.ok(shape, `the arrival call changed shape and this test is now reading nothing: ${call}`);
  const [, event, gate, extra] = shape;
  assert.ok((FUNNEL_EVENTS as readonly string[]).includes(event),
    `"${event}" is not in the taxonomy, so the check constraint refuses every row`);
  assert.equal(event, "page_view", "an arrival is reported as something other than an arrival");

  // The gate, as conjuncts. `!loading` — a mount still spinning has not
  // arrived at anything, and firing there would count every link as live
  // before the load said whether it was. `!alreadyIn` — the owner and members
  // opened a link to a pack they already have.
  const conjuncts = gate.split("&&").map((part) => part.trim());
  assert.ok(conjuncts.includes("!loading"), "the arrival fires while the invite is still loading");
  assert.ok(conjuncts.includes("!alreadyIn"), "the pack's owner and its members are counted as arrivals");
  assert.match(INVITE, /const alreadyIn = invite\?\.standing === "owner" \|\| invite\?\.standing === "member";/,
    "`alreadyIn` no longer excludes both the owner and a member, so one of them counts as invited");

  // Live and dead told apart, in a column the route keeps (`refusal_code`),
  // and read off the load's own verdict rather than a second copy of it.
  assert.match(extra, /\blocale\b/, "the arrival lost its locale, which every other page_view carries");
  assert.match(extra, /refusalCode: arrival\b/, "a live invite and a dead link land as the same row");
  assert.match(INVITE,
    /const arrival = invite \? "invite_live" : failure && !failure\.retryable \? "invite_dead" : "invite_unreached";/,
    "the arrival label no longer separates a live invite from a dead link from a load of ours that failed");
  // And `retryable` false means what the label claims: a verdict about the
  // link. A 500 is ours, and must not be filed as a dead invitation.
  assert.equal(loadFailureView(loadFailure(410)).retryable, false, "an expired link would be filed as unreached");
  assert.equal(loadFailureView(loadFailure(404)).retryable, false, "a link that never resolved would be filed as unreached");
  assert.equal(loadFailureView(loadFailure(500)).retryable, true, "a failure of ours would be filed as a dead link");

  // Inside the keyed screen, so "once per mount" is once per token, and above
  // the spinner's early return, where a hook is still called on every render.
  assert.ok(calls[0] > INVITE.indexOf("function InviteScreen("), "the arrival is reported outside the keyed screen");
  const early = INVITE.indexOf("if (loading) {");
  assert.ok(early !== -1 && calls[0] < early, "the hook sits below an early return, so it is not called on every render");
});

test("a shared pack reports who arrived and who kept it, and names nobody's pack", () => {
  // The other URL whose job is turning one account into two. Its only event
  // was `share_saved`, a name the live table's check constraint refuses, so
  // arrivals and saves both read zero whatever happened. Both are now a
  // `page_view` labelled in `refusal_code`, the way the invite link's is.
  const calls = [...SHARE.matchAll(/\btrack\(\s*"page_view"/g)].map((m) => m.index);
  assert.equal(calls.length, 2, "the share page reports an arrival and a save: one call each, no more");
  assert.doesNotMatch(SHARE, /\buseFunnelOnce\(/, "a second writer beside the per-tab claim can count one arrival twice");

  const [arrived, saved] = calls.map((at) => {
    const call = SHARE.slice(at, closeParen(SHARE, at + "track".length));
    const shape = call.match(/^track\(\s*"page_view",\s*\{([\s\S]*)\}\s*\)$/);
    assert.ok(shape, `a share page_view changed shape and this test is now reading nothing: ${call}`);
    return shape[1].trim();
  });
  const keys = (extra: string) => extra.split(",").map((part) => part.split(":")[0].trim()).filter(Boolean).sort();
  // The arrival is a stranger's: no account on it, even when there is one.
  assert.deepEqual(keys(arrived), ["locale", "refusalCode"], "the arrival carries something besides its locale and its label");
  // The save carries the reader's own id, as `share_saved` always has — the
  // account the copy went to — and nothing about the pack or its owner.
  assert.deepEqual(keys(saved), ["locale", "refusalCode", "userId"], "the save carries something besides locale, label and the reader");
  assert.match(arrived, /refusalCode: arrival$/, "the arrival's label is not the one `shareArrival` computed");
  assert.match(saved, /refusalCode: shareSavedLabel\(finishingIntent\.current\)$/, "the save's label is not `shareSavedLabel`'s");
  // The link is the secret: anyone holding a share id can read the pack. No
  // event may carry it, the pack's id, the copy's id, or the owner.
  for (const [name, extra] of [["arrival", arrived], ["save", saved]] as const) {
    assert.doesNotMatch(extra, /share_?id|pack|savedId|backHere|data\b|owner|\.id\b|title|href|pathname/i,
      `the ${name} puts an id or an address in a funnel row`);
  }
  // And the path every row carries is the redacted one, so the row as sent
  // names no pack either.
  const sent = JSON.stringify(eventBody({
    event: "page_view", path: redactPath("/share/abc123def456"), locale: "en", refusalCode: "share_anon",
  }));
  assert.ok(sent.includes('"/share/*"') && sent.includes("share_anon"), `the row lost its path or its label: ${sent}`);
  assert.ok(!sent.includes("abc123def456"), `a share id reached the wire: ${sent}`);

  // Every name fired here is one the taxonomy has; `share_saved` stays for
  // the day the table admits it, and the labels are plain text beside it.
  assert.deepEqual(fired(SHARE), ["page_view", "share_saved", "page_view"]);
  assert.equal(pixelEventName("page_view"), null, "an arrival on a shared pack would be sent to Meta as a standard event");
  const labels = withoutComments(src("app/share/[share_id]/share-arrival.ts"));
  for (const label of ["share_anon", "share_reader", "share_gone", "share_saved", "share_saved_after_signup"]) {
    assert.ok(labels.includes(`"${label}"`), `the label ${label} is gone, and every query reading it now counts zero`);
    assert.match(label, /^[a-z_]{1,64}$/, "a label the events route would not keep whole");
  }
});

test("the three screens after signup each report the account that reached them", () => {
  // Eight of the thirteen accounts made in September made no API call at all,
  // and after `complete_registration` their trail went dark: onboarding's
  // second step, /upload and /dashboard wrote nothing until a pack existed. At
  // a few registrations a week, one account's own trail is the only thing
  // there is to read, so each of these writes one `page_view` per mount,
  // labelled with the screen and tied to the account.
  //
  // `userId !== null` in every gate is the part that is easy to lose: each
  // screen fills the id a round trip after mount, and a row fired before that
  // is an anonymous one — a stranger's landing, as far as the table can tell.
  const screens = [
    { path: "app/onboarding/page.tsx", label: "app_onboarding_step2", gate: ["step === 2", "userId !== null"] },
    { path: "app/upload/page.tsx", label: "app_upload", gate: ["userId !== null"] },
    // "mock" is the dev preview's id, which is no account and not a uuid.
    { path: "app/dashboard/page.tsx", label: "app_dashboard", gate: ["userId !== null", 'userId !== "mock"'] },
  ];
  const labels: string[] = [];
  for (const { path, label, gate: expected } of screens) {
    const code = withoutComments(src(path));
    assert.equal(fired(code).filter((e) => e === "page_view").length, 1,
      `${path} reports its view from no place, or from two`);

    const at = code.search(/\buseFunnelOnce\(\s*"page_view"/);
    assert.ok(at !== -1, `${path} reports its view with something other than the latch`);
    const call = code.slice(at, closeParen(code, at + "useFunnelOnce".length));
    const shape = call.match(/^useFunnelOnce\(\s*"(\w+)",\s*([^,]+?),\s*\{([\s\S]*)\}\s*\)$/);
    assert.ok(shape, `${path}: the view call changed shape and this test is now reading nothing: ${call}`);
    const [, , gate, extra] = shape;
    assert.deepEqual(gate.split("&&").map((part) => part.trim()), expected,
      `${path} reports a view on a render that is not the one it means, or before the account is known`);

    assert.match(extra, /\blocale\b/, `${path}: the view lost its locale, which every other page_view carries`);
    assert.match(extra, /\buserId\b/, `${path}: the view is not tied to the account that made it`);
    const named = extra.match(/\brefusalCode: "(\w+)"/);
    assert.ok(named, `${path}: the view does not say which screen it was`);
    assert.equal(named[1], label, `${path}: the view is filed under another screen's name`);
    labels.push(named[1]);

    // Step 2 is an early return, and a hook below it is called on some renders
    // and not others.
    if (path === "app/onboarding/page.tsx") {
      const early = code.indexOf("if (step === 2) {");
      assert.ok(early !== -1 && at < early, "the step-2 view sits below the step-2 early return");
    }
  }
  assert.equal(new Set(labels).size, labels.length, "two screens file their views under one name");
  for (const label of labels) {
    assert.ok(label.startsWith("app_"), `"${label}" does not read as a signed-in screen beside /invite's labels`);
  }

  // Left out on purpose. The signed-in home already reports every free account
  // through `upgrade_shown` 'home', and a `page_view` on "/" is the stranger-
  // landing count the landing page gates on `loggedIn === false`.
  assert.doesNotMatch(withoutComments(src("app/signed-in-home.tsx")), /page_view/,
    "the signed-in home now reports a view on the path the stranger-landing count reads");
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

// ── The second initiate_checkout that one purchase should never produce ────
//
// This file is about numbers that lie, and there is a way to make the checkout
// count lie that has nothing to do with where a `track` call sits. A student
// pays, comes back, and the screen still says Free with the buy button still
// live. Some of them press it again — a second `initiate_checkout` for one
// purchase, which deflates checkout→purchase on the exact ad set the budget
// follows — and all of them read the first press as a payment that failed.
//
// What was supposed to prevent that is the post-checkout poll in
// lib/use-plan-refresh.ts. It was armed by a mark in sessionStorage that the
// first reader consumed, and app/loading-wrapper.tsx mounts a reader in the
// root layout of every page, resolving its user from a local session read
// while /upgrade, /podcast, /dashboard and /upload resolve theirs over the
// network. The wrapper won every time. The screen with the buy button on it
// polled not at all, and in Instagram's webview there is no second tab whose
// return would have woken it.

/** sessionStorage, in a suite with no DOM. Returns the map behind it. */
function fakeSessionStorage(): Map<string, string> {
  const map = new Map<string, string>();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, String(v)); },
    removeItem: (k: string) => { map.delete(k); },
  };
  return map;
}

test("two screens mounted together both start the post-checkout poll", () => {
  const store = fakeSessionStorage();
  // The root layout's copy, and the screen that took the money, both mounted,
  // each with its own `plan` in its own useState and no way to hear the
  // other's answer.
  const wrapper: MarkMemory = { handled: null };
  const money: MarkMemory = { handled: null };
  markUpgradeStarted(1_000);

  assert.equal(shouldStartSchedule(wrapper, 1_100), true, "the root layout's copy never polled");
  assert.equal(
    shouldStartSchedule(money, 1_100), true,
    "the screen holding the live buy button was starved by whichever reader got there first",
  );
  // Once each per mark, though. Two schedules from one instance over one
  // purchase is two reads per delay and a second that outlives the answer.
  assert.equal(shouldStartSchedule(wrapper, 1_200), false);
  assert.equal(shouldStartSchedule(money, 1_200), false);
  assert.equal(store.has(UPGRADE_KEY), true, "the mark was consumed by whoever looked first");
});

test("a webhook slower than the schedule is picked up by the next mount", () => {
  fakeSessionStorage();
  markUpgradeStarted(1_000);
  const first: MarkMemory = { handled: null };
  assert.equal(shouldStartSchedule(first, 1_000), true);
  // Half a minute of reads and the plan has not moved, so nothing cleared the
  // mark. Coming back from checkout in a webview is a fresh document rather
  // than a tab switch, which means a new instance with an empty memory — and
  // that instance has to be allowed to pick the wait back up.
  const remount: MarkMemory = { handled: null };
  assert.equal(shouldStartSchedule(remount, 40_000), true, "the wait ended with the schedule");
});

test("a second purchase attempt in the same tab is a second schedule", () => {
  fakeSessionStorage();
  const memory: MarkMemory = { handled: null };
  markUpgradeStarted(1_000);
  assert.equal(shouldStartSchedule(memory, 1_000), true);
  markUpgradeStarted(5_000);
  assert.equal(
    shouldStartSchedule(memory, 5_000), true,
    "a memory of yes/no would leave the second attempt unpolled",
  );
});

test("the mark ends when the plan moves, or when it ages out", () => {
  const store = fakeSessionStorage();
  markUpgradeStarted(1_000);
  // What a read that saw the plan change does, and the only thing that should.
  clearUpgradeStarted();
  assert.equal(store.has(UPGRADE_KEY), false);
  assert.equal(
    shouldStartSchedule({ handled: null }, 1_100), false,
    "a purchase that already landed goes on polling",
  );

  markUpgradeStarted(1_000);
  assert.equal(
    shouldStartSchedule({ handled: null }, 1_000 + MARK_TTL_MS + 1), false,
    "an abandoned checkout polls on for ever",
  );
});

test("the hook arms the poll by looking, not by taking", () => {
  const hook = withoutComments(src("lib/use-plan-refresh.ts"));
  // Asked on every look, before the start the home is owed with no mark
  // (tests/paid-arrival.test.ts), so the mark is remembered either way.
  assert.match(hook, /const marked = shouldStartSchedule\(memory\);\s*if \(marked \|\| owed\)/, "the mark is being consumed again");
  assert.ok(!hook.includes("takeUpgradeStarted"), "the one-shot reader is back in the hook");
  assert.match(
    hook, /clearUpgradeStarted\(\);\s*onPlanRef\.current\(next\);/,
    "nothing ends the mark at the moment the purchase is noticed",
  );
});
