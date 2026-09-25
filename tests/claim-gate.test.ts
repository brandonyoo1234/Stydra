/**
 * /claim sends a visitor to sign in on an answer, once, and never on a read
 * that failed.
 *
 * It used to replace itself with /auth?redirect=/claim four seconds after it
 * opened unless somebody had turned up, which counted a session it couldn't
 * read as no session. /auth read it, found it, and sent the student back.
 * Measured in Chrome posing as Instagram's browser, with the stored token
 * unreadable on /claim alone: four trips to /auth in 20 seconds, 45 failed
 * reads, on the first screen of a brand-new account from the demo. After: none, and the page says
 * it couldn't check, with a retry. The signed-out visitor still goes to /auth,
 * exactly once, and a valid session still claims.
 *
 * lib/claim-gate.ts is that decision, and this file walks it through time.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { claimGate } from "../lib/claim-gate";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

function gate() {
  let arrived = false;
  const g = claimGate(() => arrived);
  return { g, arrive: () => { arrived = true; } };
}

test("a read that couldn't tell sends nobody anywhere, before the four seconds or after", () => {
  const { g } = gate();
  assert.equal(g.answered(null), "unchecked", "the page says it couldn't check");
  assert.equal(g.graceOver(), null, "and the timer that used to send them to /auth sends nobody");
  assert.equal(g.answered(null), "unchecked", "a retry that fails again says so again");
  assert.equal(g.graceOver(), null);
});

test("no session goes to sign in after the four seconds, exactly once", () => {
  const { g } = gate();
  assert.equal(g.answered("out"), null, "not yet: the OAuth round trip can still land a session");
  assert.equal(g.graceOver(), "sign-in");
  assert.equal(g.graceOver(), null, "once");
  assert.equal(g.answered("out"), null, "once, whoever asks");
});

test("no session found after the four seconds goes at once, and once", () => {
  const { g } = gate();
  assert.equal(g.graceOver(), null, "nothing is known yet, so nothing happens");
  assert.equal(g.answered(null), "unchecked");
  // The retry on that card asked again, and this time there was an answer.
  assert.equal(g.answered("out"), "sign-in");
  assert.equal(g.answered("out"), null);
});

test("anyone who turned up is never sent to sign in", () => {
  const { g, arrive } = gate();
  assert.equal(g.answered("out"), null);
  arrive(); // the OAuth exchange finished and the listener claimed
  assert.equal(g.graceOver(), null);
  assert.equal(g.answered(null), null, "and a failed read after a claim is not the page's news");

  const late = gate();
  late.arrive();
  assert.equal(late.g.answered("in"), null, "\"in\" is the claim's business");
  assert.equal(late.g.graceOver(), null);
});

/* ------------------------------------------------------- /claim uses it */

const PAGE = withoutComments(src("app/claim/page.tsx"));

test("/claim's one way to sign in is the gate's", () => {
  assert.match(PAGE, /claimGate\(\(\) => arrived\.current\)/, "/claim decides on its own again");
  const sends = [...PAGE.matchAll(/signInHref\(/g)];
  assert.equal(sends.length, 1, `/claim sends to sign in from ${sends.length} places`);
  const at = sends[0].index;
  const before = PAGE.slice(Math.max(0, at - 120), at);
  assert.match(before, /step === "sign-in"/, "the one navigation to /auth is not the gate's step");
  // The read's verdict is the shell's: a read that threw or failed is null.
  assert.match(PAGE, /sessionVerdict\(\{ hasUser: [^}]*error \}, before, authHint\(\)\)/, "a read that came back is not judged the shell's way");
  assert.match(PAGE, /sessionVerdict\(null, before, authHint\(\)\)/, "a read that threw is not judged the shell's way");
  assert.match(PAGE, /setTimeout\(\(\) => act\(gate\.graceOver\(\)\), 4000\)/, "the four seconds ask the gate");
});

test("the card for a read that couldn't tell is an alert with a retry that asks again", () => {
  const card = PAGE.slice(PAGE.indexOf("unchecked ? ("), PAGE.indexOf(") : (", PAGE.indexOf("unchecked ? (")));
  assert.match(card, /role="alert"/);
  assert.match(card, /t\("growth\.claim\.uncheckedHeading"\)/);
  assert.match(card, /t\("growth\.claim\.unchecked"\)/);
  assert.match(card, /ask\.current\(\)/, "the retry doesn't ask again");
});
