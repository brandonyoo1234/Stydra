/**
 * The rule: a free account that owns no pack is not shown a price above the
 * fold — not the home's phone banner, not its header link, not the bottom
 * nav's crown. All three come back the moment it owns one.
 *
 * Eight of September's thirteen sign-ups never made a pack, and four of those
 * were on /upgrade inside a minute of signing up. For a brand-new account the
 * crown and the banner were the first thing on screen, ahead of anything the
 * app does — and the shell painted the crown before it had read anything,
 * because its plan starts at "free".
 *
 * What stays is what measures it: `offersUpgrade` and its `upgrade_shown`
 * event, the nudge, the toolkit and the plan banner at the bottom of the home.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { fifthTab } from "../lib/fifth-tab";

const HOME = "app/signed-in-home.tsx";
const WRAPPER = "app/loading-wrapper.tsx";

// ── the bottom nav's fifth tab ─────────────────────────────────────────────

test("a free account gets no fifth tab until it is seen to own a pack", () => {
  // `null` is a read that has not answered, or failed. Reading it as "owns
  // one" paints the crown on every new account's first screen, which is the
  // thing this exists to stop.
  assert.equal(fifthTab("free", null), null, "an unread ownership shows the crown");
  assert.equal(fifthTab("free", false), null, "an account with no pack is shown the crown");
  assert.equal(fifthTab("free", true), "upgrade", "an account with a pack lost the crown");
});

test("a paid plan gets the tutor whatever it owns", () => {
  assert.equal(fifthTab("pro", null), "tutor");
  assert.equal(fifthTab("max", false), "tutor");
  assert.equal(fifthTab("pro", true), "tutor");
});

test("the bar asks fifthTab, and the account's ownership is reset with its plan", () => {
  const s = withoutComments(src(WRAPPER));
  assert.ok(s.includes("fifthTab(plan, ownsPack)"), "the bottom nav no longer asks fifthTab for its fifth tab");
  assert.ok(
    !s.includes('plan !== "free" ? TUTOR_ITEM : UPGRADE_ITEM'),
    "the bar still picks the crown on the plan alone",
  );
  // Every place the shell settles on signed-out puts the plan back to free,
  // and each has to forget the last account's pack as well — otherwise the
  // next account to sign in on this tab inherits the crown.
  const resets = s.split('setPlan("free")').length - 1;
  assert.ok(resets >= 2, `expected the shell's signed-out resets, found ${resets}`);
  assert.equal(
    s.split("setOwnsPack(null)").length - 1, resets,
    "a signed-out reset puts the plan back to free and leaves the last account's pack standing",
  );
});

test("the crown's read runs again on navigation, so the first pack brings it back", () => {
  const s = withoutComments(src(WRAPPER));
  const call = s.indexOf("ownsAnyPack(");
  assert.notEqual(call, -1, "the shell no longer reads whether the account owns a pack");
  // The effect's dependency list is the first one after the read.
  const deps = /\}, \[([^\]]*)\]\);/.exec(s.slice(call));
  assert.notEqual(deps, null, "no dependency list follows the ownership read");
  assert.ok(
    deps![1].split(",").map((d) => d.trim()).includes("pathname"),
    `the ownership read only runs once, so a first pack needs a reload to earn the crown: [${deps![1]}]`,
  );
});

// ── the home's two price surfaces above the fold ───────────────────────────

/** The last `{… && (` gate in the 200 characters before `anchor`. */
function gateBefore(s: string, anchor: string): string {
  const at = s.indexOf(anchor);
  assert.notEqual(at, -1, `${HOME} no longer has ${anchor}`);
  assert.equal(s.indexOf(anchor, at + 1), -1, `${anchor} appears twice in ${HOME}`);
  const gates = [...s.slice(Math.max(0, at - 200), at).matchAll(/\{([^{}]*?)\s*&&\s*\(/g)];
  assert.ok(gates.length > 0, `nothing gates ${anchor}`);
  return gates[gates.length - 1][1].trim();
}

test("the home sells the plan only to a free account that owns a pack", () => {
  const s = withoutComments(src(HOME));
  const decl = /const sellsPlan = ([^;]+);/.exec(s);
  assert.notEqual(decl, null, "sellsPlan is gone");
  assert.ok(decl![1].includes('plan === "free"'), `sellsPlan stopped asking for the free plan: ${decl![1]}`);
  assert.ok(decl![1].includes("packsCount > 0"), `sellsPlan no longer waits for a pack: ${decl![1]}`);
  for (const anchor of [
    'className="hidden sm:inline-flex btn-glow',
    'className="sm:hidden mb-6 rounded-xl',
  ]) {
    assert.equal(gateBefore(s, anchor), "sellsPlan", `${anchor} is drawn before the account owns a pack`);
  }
});

test("the home still records a free student's arrival, pack or no pack", () => {
  // The event is the home's only arrival record, and the rate every price
  // surface here is judged by. Gating it on a pack would move the measurement
  // along with the thing being measured.
  const s = withoutComments(src(HOME));
  assert.ok(
    s.includes('const offersUpgrade = ready && plan === "free";'),
    "offersUpgrade changed — the home's upgrade_shown no longer counts every free arrival",
  );
});
