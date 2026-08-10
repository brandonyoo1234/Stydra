/**
 * A pack the student was told didn't generate is not one they paid for.
 *
 * /api/generate spends one of a free account's three monthly packs the moment
 * it accepts the request, and — since the rule became one function — hands it
 * back when nothing worth keeping reached the browser. /upload draws the meter
 * beside the button from a count taken before the press, so it adds the spend
 * itself rather than paying for another round trip to learn a number it
 * already knows.
 *
 * It added it and never took it back. The one case the route refunds after
 * having already answered 200 is the streaming generation that carried no step
 * and no card, which is the same case the screen throws the whole attempt away
 * on — so the student read "we couldn't build a pack from that" and, directly
 * underneath it, that they had two of three packs left. The number was wrong
 * until something reloaded the page, which on a phone is not soon, and it was
 * wrong in the direction that sells an upgrade.
 *
 * What is held here: that the two halves of the meter's arithmetic are one
 * function each rather than an expression copied onto every screen, that they
 * behave (including the floor a refund needs and the null a failed count
 * keeps), and that the screen takes its spend back on exactly the branch the
 * route refunds on — no earlier, and not on the failures where the client
 * genuinely can't know what the server saw.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { refundOne, spendOne, type Allowance } from "../lib/usage-month";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = "app/upload/page.tsx";
const page = () => withoutComments(src(PAGE));

test("a spend is one more used, against the same ceiling", () => {
  assert.deepEqual(spendOne({ used: 1, quota: 3 }), { used: 2, quota: 3 });
});

test("a refund is one fewer used, against the same ceiling", () => {
  assert.deepEqual(refundOne({ used: 2, quota: 3 }), { used: 1, quota: 3 });
});

test("a spend and its refund leave the meter where they found it", () => {
  const before: Allowance = { used: 2, quota: 3 };
  assert.deepEqual(refundOne(spendOne(before)), before);
});

test("neither half edits the allowance it was handed", () => {
  // The state object is what React compares against to decide whether to
  // re-render. Mutating it in place and returning it hands back the same
  // reference, and the meter stays on screen showing the old number.
  const before: Allowance = { used: 1, quota: 3 };
  const after = spendOne(before);
  assert.deepEqual(before, { used: 1, quota: 3 });
  assert.notEqual(after, before);
  assert.notEqual(refundOne(before), before);
});

test("a count that couldn't be taken stays a count that couldn't be taken", () => {
  // Null is the three ways there is nothing honest to draw — unknown plan,
  // unlimited plan, failed count. A spend that turned one of those into a
  // number would invent a meter out of a read that never happened.
  assert.equal(spendOne(null), null);
  assert.equal(refundOne(null), null);
});

test("a refund with nothing to refund doesn't drive the meter below empty", () => {
  // Not decoration. The sentence would read "-1 of 3 packs used", and the bar
  // is drawn at `used / quota` of its width — a negative percentage is not a
  // CSS length, so the bar stops rendering rather than merely looking wrong.
  assert.deepEqual(refundOne({ used: 0, quota: 3 }), { used: 0, quota: 3 });
});

test("the quota is never what moves", () => {
  // A plan's ceiling changes when the plan changes, which is a read from the
  // server, not arithmetic on a screen.
  for (const f of [spendOne, refundOne]) {
    assert.equal(f({ used: 1, quota: 3 })?.quota, 3);
    assert.equal(f({ used: 1, quota: 5 })?.quota, 5);
  }
});

test("the screen takes the pack back off the meter when it says the pack failed", () => {
  const s = page();
  const spend = s.indexOf("setUsage(spendOne)");
  assert.ok(spend > 0, "/upload stopped adding the pack it just asked for");

  // The refund and the sentence are one branch, in that order: the student is
  // told the generation didn't work, and the meter agrees before they read it.
  const branch = /if \(isEmptyPack\(pack\)\) \{([\s\S]*?)\n {6}\}/.exec(s);
  assert.ok(branch, "the empty-pack branch this refund belongs to is gone");
  assert.match(branch[1], /setUsage\(refundOne\)/, "the empty pack still counts against the month");
  assert.ok(
    branch[1].indexOf("setUsage(refundOne)") < branch[1].indexOf("throw new UserFacingError"),
    "the throw leaves before the meter is corrected",
  );
  assert.ok(s.indexOf(branch[0]) > spend, "the meter is corrected before it is moved");
});

test("nothing else on the screen quietly gives a pack back", () => {
  // The other ways a generation ends badly are not ones the browser can
  // answer for. A stall or a dropped connection mid-stream leaves the server
  // holding a generation it may well have finished and billed correctly; a
  // save that fails is a pack that exists and was paid for. Refunding the
  // meter on any of those would be a guess, and a guess in the direction of
  // telling the student they have packs they don't.
  const refunds = [...page().matchAll(/setUsage\(refundOne\)/g)];
  assert.equal(refunds.length, 1, "a second refund appeared — check the client can actually know");
});

test("every screen that spends says it the same way", () => {
  // Three screens held the same expression. The one that then needed a
  // refund had to be able to reach for its other half rather than write a
  // fourth copy of the arithmetic — which is how the two ended up disagreeing
  // about the floor in the first place.
  for (const rel of ["app/upload/page.tsx", "app/notes/page.tsx", "app/solve/page.tsx"]) {
    const s = withoutComments(src(rel));
    assert.match(s, /setUsage\(spendOne\)/, `${rel} moves its meter by hand again`);
    assert.doesNotMatch(
      s,
      /setUsage\(\s*\(\w+\)\s*=>/,
      `${rel} kept a hand-written updater beside the shared one`,
    );
  }
});

test("the meter arithmetic lives with the count it belongs to", () => {
  // Beside `readAllowance` and `Allowance`, not in a screen — a copy in the
  // one place that needed a refund is exactly the shape of the bug.
  const home = withoutComments(src("lib/usage-month.ts"));
  assert.match(home, /export function spendOne\(/);
  assert.match(home, /export function refundOne\(/);
});
