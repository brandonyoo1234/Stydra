/**
 * The rule: a free account that owns no pack it built is not shown a price
 * above the fold — not the home's phone banner, not its header link, not the
 * bottom nav's crown. All three come back the moment it builds one. The
 * ready-made sample is not one: it is a row we wrote for them, and the crown
 * waits for the pack the home's banner waits for (tests/sample-only-home.test.ts,
 * and tests/owns-pack.test.ts for the crown's read).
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

test("a free account gets no fifth tab until it is seen to own a pack it built", () => {
  // `null` is a read that has not answered, or failed. Reading it as "built
  // one" paints the crown on every new account's first screen, which is the
  // thing this exists to stop.
  assert.equal(fifthTab("free", null), null, "an unread ownership shows the crown");
  assert.equal(fifthTab("free", false), null, "an account that has built no pack is shown the crown");
  assert.equal(fifthTab("free", true), "upgrade", "an account with a pack it built lost the crown");
});

test("a paid plan gets the tutor whatever it owns", () => {
  assert.equal(fifthTab("pro", null), "tutor");
  assert.equal(fifthTab("max", false), "tutor");
  assert.equal(fifthTab("pro", true), "tutor");
});

test("the bar asks fifthTab, and the account's ownership is reset with its plan", () => {
  const s = withoutComments(src(WRAPPER));
  assert.ok(s.includes("fifthTab(plan, builtPack)"), "the bottom nav no longer asks fifthTab for its fifth tab");
  assert.ok(s.includes("<BottomNav loggedIn={loggedIn} plan={plan} builtPack={builtPack} />"),
    "the bottom nav is handed something other than the crown's own read");
  assert.ok(
    !s.includes('plan !== "free" ? TUTOR_ITEM : UPGRADE_ITEM'),
    "the bar still picks the crown on the plan alone",
  );
  // Every place the shell settles on signed-out puts the plan back to free,
  // and each has to forget the last account's pack as well — otherwise the
  // next account to sign in on this tab inherits the crown.
  //
  // PREMISE CHANGED (w22): this counted two resets, because the auth listener
  // wrote its own beside settleSignedOut. The listener calls settleSignedOut
  // now, so there is one, and the check is that every way to "out" goes
  // through it: the one settle holds all four writes, none of them is written
  // anywhere else, and nothing sets auth from an expression that could be
  // "out" without them.
  const at = s.indexOf("const settleSignedOut = () => {");
  assert.notEqual(at, -1, "the shell's signed-out settle moved");
  const settle = s.slice(at, s.indexOf("};", at));
  for (const reset of ['setAuth("out")', 'setPlan("free")', "setBuiltPack(null)", "builtPackFor.current = null"]) {
    assert.ok(settle.includes(reset), `the signed-out settle no longer does ${reset}`);
    assert.equal(
      s.split(reset).length - 1, 1,
      `${reset} is written outside the one signed-out settle, and a second reset is one that can forget the pack`,
    );
  }
  assert.doesNotMatch(s, /setAuth\([^"]/,
    "the shell sets auth from an expression, which can be \"out\" without the reset");
});

test("the crown's read runs again on navigation, so the first pack brings it back", () => {
  const s = withoutComments(src(WRAPPER));
  const call = s.indexOf(".then((sb) => ownsBuiltPack(sb, userId))");
  assert.notEqual(call, -1, "the shell no longer reads whether the account has built a pack");
  // The effect's dependency list is the first one after the read.
  const deps = /\}, \[([^\]]*)\]\);/.exec(s.slice(call));
  assert.notEqual(deps, null, "no dependency list follows the ownership read");
  assert.ok(
    deps![1].split(",").map((d) => d.trim()).includes("pathname"),
    `the ownership read only runs once, so a first pack needs a reload to earn the crown: [${deps![1]}]`,
  );
});

test("the crown's read is the one that leaves the sample out", () => {
  // `ownsAnyPack` counts the sample on purpose — it gates the ready-made
  // offer — and read here it put the crown on every screen of a student who
  // had only studied our deck. The home already waited for a pack they built.
  const s = withoutComments(src(WRAPPER));
  assert.match(s, /import \{ ownsBuiltPack \} from "@\/lib\/owns-pack";/);
  assert.doesNotMatch(s, /\bownsAnyPack\b/, "the shell reads a count with the sample in it again");
  // What the read answers is what the bar is handed, and the latch keeps only
  // a `true`.
  assert.match(s, /\.then\(\(built\) => \{\s*if \(!alive\) return;\s*if \(built === true\) builtPackFor\.current = userId;\s*setBuiltPack\(built\);/,
    "the crown's read no longer decides the tab, or a `false` or a failure latches it");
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
  // w38: except the one arrival that is a receipt. A buyer whose webhook is
  // late is offered nothing, so nothing is counted (tests/checkout-pending).
  assert.ok(
    s.includes('const offersUpgrade = ready && plan === "free" && !pending;'),
    "offersUpgrade changed — the home's upgrade_shown no longer counts every free arrival",
  );
});
