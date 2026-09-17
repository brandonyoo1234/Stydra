/**
 * A stranger's one demo, once spent, is not offered again.
 *
 * The demo is one pack per visitor (ANON_PACKS_PER_IP), and after the pack
 * arrived /try left "Get my 6 flashcards" pressable over it. The second press
 * cost the visitor a round trip to be told `demo_ip_used` in red. The primary
 * slot now holds MoreCta for exactly that visitor: no account, a real pack on
 * screen, nothing streaming. The sample is not a spent demo, so it keeps the
 * button, and so does a signed-in student, whose "Try other notes" is real.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DEMO = withoutComments(src("app/try/page.tsx"));

test("the generate button gives way to the account once a stranger's pack is on screen", () => {
  const press = DEMO.indexOf("onClick={() => void generate()}");
  assert.ok(press > 0, "the generate button moved");
  const slot = DEMO.lastIndexOf("{!accountId && realPackOnScreen && !streaming ? (", press);
  assert.ok(slot > 0, "the generate button is drawn whatever the demo has already spent");
  const between = DEMO.slice(slot, press);
  assert.match(between, /<MoreCta\b/, "the spent demo's slot holds something other than the way on");
  assert.match(between, /\) : \(\s*<button\s*$/, "the generate button is not the other side of that question");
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
