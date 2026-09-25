/**
 * A stranger's one demo, once spent, is not offered again.
 *
 * The demo is one pack per visitor (ANON_PACKS_PER_IP), and after the pack
 * arrived /try left "Get my 6 flashcards" pressable over it. The second press
 * cost the visitor a round trip to be told `demo_ip_used` in red. The primary
 * slot now holds MoreCta for exactly that visitor: no account, a real pack on
 * screen, nothing streaming. The sample is not a spent demo, so it keeps the
 * button, and so does a signed-in student, whose "Try other notes" is real.
 *
 * That covered the second press and missed the second *visit*. The pack is
 * what MoreCta is drawn over, lib/pending-pack.ts keeps one for seven days,
 * and the cap keeps its answer for life — so a stranger who came back later
 * than that was shown the live button again, with nothing on the page saying
 * the route had already refused them, and found out by retyping their notes
 * and pressing it. lib/demo-spent.ts is what the page reads on mount to know
 * that before the press; the rest of this file is the shape of the answer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DEMO = withoutComments(src("app/try/page.tsx"));

/**
 * The generate button's own handler. It sits in a form of its own, the one that
 * keeps a tap made before hydration (tests/try-early-press.test.ts), so the
 * slot's third branch is that form opening straight onto this button.
 */
const PRESS_CLICK = "onClick={(e) => { e.preventDefault(); void generate(); }}";

test("the generate button gives way to the account once a stranger's pack is on screen", () => {
  const press = DEMO.indexOf(PRESS_CLICK);
  assert.ok(press > 0, "the generate button moved");
  // Not anchored on the `{` that opens the row: the spent-demo branch is asked
  // first now, so this question is the middle of a chain rather than the head
  // of one, and the two spellings differ only in which of `{` and `) : `
  // precedes them.
  const slot = DEMO.lastIndexOf("!accountId && realPackOnScreen && !streaming ? (", press);
  assert.ok(slot > 0, "the generate button is drawn whatever the demo has already spent");
  const between = DEMO.slice(slot, press);
  assert.match(between, /<MoreCta\b/, "the spent demo's slot holds something other than the way on");
  assert.match(between, /\) : \(\s*<form\b/, "the generate button is not the other side of that question");
  const form = slot + between.lastIndexOf("<form");
  assert.match(DEMO.slice(tagEnd(DEMO, form), press), /^\s*<button\s*$/, "the form holds something besides the generate button");
});

test("the spent demo's way on keeps the pack or says how to", () => {
  const start = DEMO.indexOf("function MoreCta(");
  assert.ok(start > 0, "MoreCta moved");
  const body = DEMO.slice(start, DEMO.indexOf("\nfunction ", start + 1));
  // /claim is the route that saves the pack on screen to the new account.
  assert.match(body, /href=\{carry\(signupPath\("\/claim"\)\)\}/);
  // A refused stash has nothing for /claim to find, so that browser is not
  // sent there: it goes to the panel that says to copy the cards first.
  assert.match(body, /if \(carryBlocked\) \{[\s\S]*?onClick=\{onBlocked\}/);
  assert.match(DEMO, /onBlocked=\{\(\) => askRef\.current\?\.scrollIntoView\(/);
  assert.equal((body.match(/t\("growth\.try\.moreCta"\)/g) ?? []).length, 2);
});

// ── The visit after the one that spent it ──────────────────────────────────

const SPENT = withoutComments(src("lib/demo-spent.ts"));

test("the demo's slot holds the signup for a visitor the route has already refused", () => {
  const press = DEMO.indexOf(PRESS_CLICK);
  const slot = DEMO.lastIndexOf("{!accountId && spentSlot ? (", press);
  assert.ok(slot > 0 && slot < press, "the spent demo no longer stands in the button's slot");
  const between = DEMO.slice(slot, press);
  assert.match(between, /<SpentCta draftStashed=\{draftStashed\} \/>/);
  // Ahead of MoreCta in the source and behind it in fact: the two cannot both
  // be true, so a visitor with a pack on screen is offered the pack they can
  // keep rather than this, whichever branch is written first.
  assert.ok(between.indexOf("<MoreCta") > 0, "the branch for a pack on screen left with it");
  const cta = DEMO.indexOf("function SpentCta(");
  assert.ok(cta > 0, "SpentCta moved");
  const decl = DEMO.slice(cta, DEMO.indexOf("\nfunction ", cta + 1));
  assert.match(decl, /t\("growth\.try\.errIpUsed"\)/, "the refusal is not said before the press");
  assert.match(decl, /href=\{carry\(draftStashed \? DRAFT_SIGNUP : signupPath\(\)\)\}/);
  assert.match(decl, /t\("growth\.try\.createAccount"\)/);
});

test("only a refusal from an earlier visit moves the page around", () => {
  // A press that has just been refused has an alert on screen carrying the
  // signup, and `revealError` scrolls to it. Moving the offer up into the slot
  // would leave that scroll landing on a red sentence with nothing under it.
  assert.match(
    DEMO,
    /const spentSlot = spent === "mount" && !realPackOnScreen && !streaming;/,
  );
  // Set for a visitor with no session and no other: the offer in that slot is
  // an account, and the const above deliberately does not say so.
  const settle = DEMO.slice(DEMO.indexOf("if (!id) {"));
  assert.match(settle.slice(0, 400), /if \(demoSpent\(\)\) setSpent\("mount"\);/);
  assert.equal((DEMO.match(/setSpent\("mount"\)/g) ?? []).length, 1);
  // And the press still gets the one thing it owes: a button that stops
  // offering what was refused a moment ago.
  assert.match(DEMO, /const justRefused = spent === "press";/);
  assert.match(DEMO, /disabled=\{streaming \|\| reading \|\| justRefused \|\|/);
});

test("only the refusal that never expires is remembered", () => {
  const at = DEMO.indexOf('if (failure.code === "demo_ip_used") {');
  assert.ok(at > 0, "the latch is not keyed on the lifetime cap's own code");
  const body = DEMO.slice(at, at + 200);
  assert.match(body, /markDemoSpent\(\);/);
  assert.match(body, /setSpent\("press"\);/);
  // The two that do expire: a day's global ceiling and an outage. Latching
  // either would retire the demo for a browser that is still owed one.
  for (const code of ["demo_day_global", "demo_unavailable"]) {
    assert.ok(!DEMO.includes(`markDemoSpent(${code}`), `${code} reaches the latch`);
    assert.ok(!DEMO.includes(`=== "${code}"`), `${code} is branched on in /try`);
  }
  assert.equal((DEMO.match(/markDemoSpent\(\)/g) ?? []).length, 2);
});

test("the demo is spent where the pack lands, not where the next press is refused", () => {
  // The refusal latch above is one press too late for the visitor this flag
  // was written for. lib/pending-pack.ts keeps the cards seven days and the
  // cap's cookie lasts 400, so the stranger who comes back a fortnight later
  // has an empty box, a live primary button, and a refusal waiting behind it.
  // The demo is spent when a pack exists, and that is the clean end of the
  // stream — after the guard that turns a card-less stream into a failure.
  const end = DEMO.indexOf('if (acc.cards.length === 0) throw new Error("stream carried no usable card");');
  assert.ok(end > 0, "the clean end of the stream moved");
  const after = DEMO.slice(end, DEMO.indexOf("revealResult();", end));
  assert.match(after, /markDemoSpent\(\);/, "a finished pack does not spend the demo");

  // And not in the catch. Cards there mean the read stalled, the connection
  // went, or the provider stopped partway, which are the cases
  // app/api/try/route.ts answers by releasing the demo —
  // `if (!kept || lost || stopped) await releaseDemo(...)`. A flag written
  // there takes away a demo the visitor still has.
  const caught = DEMO.indexOf("if (acc.cards.length > 0) reportLead();");
  assert.ok(caught > 0, "the dropped-stream lead moved");
  assert.ok(
    !/markDemoSpent\(\)/.test(DEMO.slice(caught, caught + 120)),
    "a released demo is latched as spent",
  );

  // The state is left alone: `spent === \"press\"` draws the just-refused
  // alert, and a finished pack has nothing to apologise for.
  assert.equal((DEMO.match(/setSpent\("press"\)/g) ?? []).length, 1);
});

test("the photo path is retired with the press it feeds", () => {
  // It fills the box, and the box is read by the one press `spentSlot` has
  // just established cannot happen — so a photograph here is a vision call
  // spent on a dead end. The sample is not: it never reaches /api/try.
  assert.match(DEMO, /\{!realPackOnScreen && !spentSlot && \(\s*<>\s*<input\s*ref=\{photoRef\}/);
  assert.match(DEMO, /\{!realPackOnScreen && notes\.trim\(\)\.length === 0 && \(/);
});

test("the flag is a hint and never the cap", () => {
  // The cap is a row and an HttpOnly cookie the page cannot mint. If this
  // module ever grew a reader on the server, clearing one localStorage key
  // would buy a second paid model call.
  assert.ok(!SPENT.includes("supabase"), "the hint module talks to the database");
  assert.ok(!SPENT.includes("fetch("), "the hint module makes a request");
  // Fails open, both ways: a browser that refuses storage reads false and gets
  // exactly today's behaviour, which is the refusal it was already getting.
  assert.match(SPENT, /catch \{\s*return false;\s*\}/);
  assert.match(SPENT, /localStorage\.getItem\(SPENT_KEY\) === "1"/);
  // No expiry. The cap it mirrors has none — one per visitor for life — and a
  // flag that timed out would put the dead button back exactly as it was.
  assert.ok(!/MAX_AGE|savedAt|Date\.now/.test(SPENT), "the hint expires and the cap does not");
});
