/**
 * The screen stops selling Pro the moment it learns Pro was bought.
 *
 * `usePlanRefresh` exists for one situation: the student clicked an upgrade
 * link, paid on Lemon Squeezy in the tab that opened beside this one, and came
 * back. It notices by re-reading the plan and calling `setPlan` on
 * app/signed-in-home.tsx — the screen the upgrade nudge is mounted on, with no
 * key and no remount. Every other piece of plan-shaped chrome there is a
 * comparison against the current value, so the badge flips to Pro.
 *
 * The nudge did not. It kept the answer instead of the question: an effect
 * turned a `hidden` flag off once, and nothing turned it back on. So the panel
 * headed "you've built 5 packs — you're in a groove", carrying a live checkout
 * link reading "Upgrade to Pro — $7.99/mo", stayed on screen for a reader who
 * had just bought Pro, one click from a second subscription to the thing they
 * had already paid for, next to a badge that by then said Pro. The same latch
 * left the engagement claim standing over a library the student had since
 * deleted.
 *
 * So the rule is that whether this nudge belongs on the screen is a function of
 * what is true now, and it is checked here in both halves: over every plan name
 * the app can hold rather than over the two that would occur to someone writing
 * examples, and over the shape of the gate, because a function that answers
 * correctly and is consulted once is the same defect.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { nudgeShows } from "../lib/upgrade-nudge";
import { PLANS } from "../lib/plan";
import { src, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const THRESHOLD = 3;

/**
 * Every plan name that can reach this component, which is not the same as
 * every plan this build knows: `plan` is whatever Lemon Squeezy wrote on the
 * profile row, so a tier sold before it is named here arrives as a string
 * nothing recognises — and the account behind it is paying.
 */
function plansThatArePaidFor(): string[] {
  const known = PLANS.filter((p) => p !== "free");
  assert.ok(known.length > 0, "lib/plan.ts no longer lists a paid plan");
  return [...known, "ultra-2027"];
}

/** Every state the dismissal read can be in, including "not read yet". */
const DISMISSALS: (boolean | null)[] = [true, false, null];

test("nothing on a paid plan is offered the upgrade", () => {
  for (const plan of plansThatArePaidFor()) {
    for (const dismissed of DISMISSALS) {
      // Deliberately the most eligible-looking reader otherwise: well over the
      // engagement threshold, dismissal read and expired. The plan alone has
      // to be enough to take the panel off the screen.
      assert.equal(
        nudgeShows(plan, THRESHOLD * 10, THRESHOLD, dismissed),
        false,
        `"${plan}" is sold an upgrade it is already paying for (dismissed=${dismissed})`,
      );
    }
  }
});

test("a free account over the threshold is who it is for", () => {
  // The other direction, so "return false" is not a way to pass this file.
  assert.equal(nudgeShows("free", THRESHOLD, THRESHOLD, false), true);
});

test("it stands down when the library it is talking about does", () => {
  // The heading counts the student's packs. Below the threshold there is no
  // engagement claim left to make.
  for (let packs = 0; packs < THRESHOLD; packs++) {
    assert.equal(
      nudgeShows("free", packs, THRESHOLD, false),
      false,
      `${packs} packs is under the threshold and still gets the "you're in a groove" panel`,
    );
  }
});

test("an unread dismissal is not a dismissal that expired", () => {
  // `!dismissed` is true for null, which would flash the panel at everyone for
  // the frame before localStorage is read — including the student who put it
  // away yesterday.
  assert.equal(nudgeShows("free", THRESHOLD, THRESHOLD, null), false);
  assert.equal(nudgeShows("free", THRESHOLD, THRESHOLD, true), false);
});

test("the gate that removes the nudge reads the reader, not a remembered answer", () => {
  const code = withoutComments(src("components/UpgradeNudge.tsx"));
  const at = code.indexOf("export default function UpgradeNudge");
  assert.ok(at > 0, "components/UpgradeNudge.tsx no longer exports the component");

  // The one `return null` in the component is what takes it off the screen.
  const gone = code.indexOf("return null", at);
  assert.ok(gone > at, "nothing takes the nudge off the screen");
  const open = code.indexOf("(", code.lastIndexOf("if ", gone));
  assert.ok(open > at && open < gone, "the removal is not behind a condition");
  const condition = code.slice(open, closeParen(code, open));

  // Every plain name in the condition, replaced by what the same render bound
  // it to. `if (!shows)` where `shows` is a const holding the call is the same
  // question asked once and used twice; `if (hidden)` where `hidden` came out
  // of a useState is not, and still fails below.
  const resolved = condition.replace(/[A-Za-z_$][\w$]*/g, (name) => {
    const bound = new RegExp(`\\bconst ${name}\\s*=([^;]*);`).exec(code.slice(at));
    return bound ? `${name} ${bound[1]}` : name;
  });

  // A condition over state — `if (hidden)` — is an answer worked out once. A
  // condition over the props is the question, and React re-asks it for free
  // every time one of them changes.
  for (const prop of ["plan", "packsCount"]) {
    assert.ok(
      new RegExp(`\\b${prop}\\b`).test(resolved),
      `the nudge is drawn or not without consulting ${prop}: "${condition}" — ` +
      `so it outlives the change to ${prop} that should have removed it`,
    );
  }
});

test("the screen that changes the plan under it keeps it mounted", () => {
  // The premise of all of the above. If the home screen ever remounted this on
  // a plan change, the latch would be invisible and this file would be testing
  // nothing — so the arrangement it is written against is asserted, not assumed.
  const home = withoutComments(src("app/signed-in-home.tsx"));
  // w24: on an arrival from checkout home hands the hook Free until its own
  // read answers (tests/checkout-arrival.test.ts says why); it is still home's
  // plan, and still home's setPlan the answer lands in.
  assert.match(
    home,
    /usePlanRefresh\(userId, plan(?: \?\? \(fromCheckout \? "free" : null\))?, setPlan[,)]/,
    "the home screen no longer re-reads the plan after a checkout",
  );
  assert.match(
    home,
    /<UpgradeNudge plan=\{plan\}/,
    "the nudge is no longer handed the plan the refresh above updates",
  );
  assert.doesNotMatch(
    home,
    /<UpgradeNudge[^>]*\bkey=/,
    "a key here would remount the nudge and hide whether it re-asks",
  );
});
