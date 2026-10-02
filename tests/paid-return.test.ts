/**
 * A student who pays from /upload's wall comes back to a screen that knows it.
 *
 * Seen in a browser before this, both ways back from the checkout:
 *
 * - The same page: the plan read flipped to Pro within seconds, and the amber
 *   "you've used your free packs" box stayed up, with its buy button, next to a
 *   meter reading "Free packs 3/3 this month" — nine plan reads and nothing on
 *   the screen moved.
 * - A fresh page (Instagram's browser opens the checkout in the same tab and
 *   doesn't always keep the one it left): the notes box was empty and the topic
 *   was gone. The one visit where the student had just paid to build a pack out
 *   of what they typed.
 * - The first fix for that put the draft in the device's pending-notes store,
 *   where /try handed it to the next person to open the demo signed out. A
 *   fresh page whose plan read landed before the webhook raised the free wall,
 *   buy button and all, and kept it up after the plan turned Pro.
 *
 * The rules are functions in lib/paid-return.ts and are tested as functions.
 * The page is held to asking them at the places the browser showed it has to.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { afterMountRead, checkoutStash, isPaid, justPaid, paidPlanName } from "../lib/paid-return";
import { clearCheckoutDraft, saveCheckoutDraft, takeCheckoutDraft } from "../lib/checkout-draft";
import { readPendingNotes } from "../lib/pending-notes";
import { MARK_TTL_MS } from "../lib/plan-refresh";
import { scopedKey } from "../lib/user-scope";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

const CHECKOUT = "https://stydra.lemonsqueezy.com/buy/863b1269-0000-4000-8000-000000000000?checkout[custom][user_id]=u";
const NOTES =
  "Glycolysis splits glucose into two pyruvate in the cytoplasm, netting 2 ATP and 2 NADH. " +
  "Pyruvate oxidation then feeds acetyl-CoA into the Krebs cycle in the mitochondrial matrix, and the " +
  "electron transport chain on the inner membrane pumps protons that ATP synthase lets back through.";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

/** Both stores, fresh for every test, and readable afterwards. */
let local: Map<string, string>;
let session: Map<string, string>;
function storage(store: Map<string, string>) {
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
}
beforeEach(() => {
  local = new Map();
  session = new Map();
  (globalThis as { localStorage?: unknown }).localStorage = storage(local);
  (globalThis as { sessionStorage?: unknown }).sessionStorage = storage(session);
});

// ── Who has just paid ──────────────────────────────────────────────────────

test("free to a paid plan is a purchase; nothing else is", () => {
  assert.equal(justPaid("free", "pro"), true);
  assert.equal(justPaid("free", "max"), true);
  // The first read of a page that has just mounted is not a purchase: it is
  // every subscriber opening /upload, and none of them is owed the line.
  assert.equal(justPaid(null, "pro"), false, "a page's first plan read was taken for a purchase");
  assert.equal(justPaid(null, "max"), false);
  // A Pro student upgrading to Max never saw the free wall this is about.
  assert.equal(justPaid("pro", "max"), false);
  assert.equal(justPaid("free", "free"), false);
  // Down, or to nothing, is not a purchase either.
  assert.equal(justPaid("pro", "free"), false);
  assert.equal(justPaid("free", ""), false);
});

test("a paid plan this app has never heard of still takes the wall down", () => {
  // planRank puts an unknown name above Max, so the route will let them
  // generate — the screen must not keep refusing what the route allows.
  assert.equal(isPaid("team"), true);
  assert.equal(justPaid("free", "team"), true);
  // But it doesn't get a name the app would have to guess.
  assert.equal(paidPlanName("team"), null);
});

test("the line names only the plans the app can name", () => {
  assert.equal(paidPlanName("pro"), "pro");
  assert.equal(paidPlanName("max"), "max");
  assert.equal(paidPlanName("free"), null, "the free plan was congratulated");
  for (const junk of [null, undefined, "", "Pro"]) assert.equal(paidPlanName(junk), null, `${junk} was named`);
  assert.equal(isPaid("free"), false);
  assert.equal(isPaid(null), false);
  assert.equal(isPaid(""), false);
});

// ── What a checkout link keeps ─────────────────────────────────────────────

test("a checkout link keeps the box being typed in; every other link keeps nothing", () => {
  const form = { topicOpen: false, topic: "Photosynthesis", notes: NOTES };
  assert.deepEqual(checkoutStash(CHECKOUT, form), { box: "notes", text: NOTES });
  assert.deepEqual(checkoutStash(CHECKOUT, { ...form, topicOpen: true }), { box: "topic", text: "Photosynthesis" });
  // Blank is kept as blank: it still says the student left for the checkout
  // from this screen, which is what holds back the fresh page's wall.
  assert.deepEqual(checkoutStash(CHECKOUT, { ...form, notes: "" }), { box: "notes", text: "" });
  for (const other of ["/upgrade", "/dashboard", "https://evil-lemonsqueezy.com/buy/x", null, undefined, ""]) {
    assert.equal(checkoutStash(other, form), null, `${other} kept the draft as if it were a checkout`);
  }
});

test("the round trip: kept at the link, taken back on the fresh page, into the box it came out of", () => {
  // Short notes stay notes. When the store held text alone, the box was
  // guessed from the length, and this paragraph came back in the topic box.
  const SHORT_NOTES = "Glycolysis happens in the cytoplasm and splits one glucose into two pyruvate, netting two ATP and two NADH.";
  for (const form of [
    { topicOpen: false, topic: "", notes: NOTES },
    { topicOpen: false, topic: "", notes: SHORT_NOTES },
    { topicOpen: true, topic: "Photosynthesis", notes: "" },
  ]) {
    const kept = checkoutStash(CHECKOUT, form);
    assert.ok(kept !== null);
    saveCheckoutDraft(ALICE, kept);
    assert.deepEqual(takeCheckoutDraft(ALICE), kept, "the fresh page took back something else");
    assert.equal(takeCheckoutDraft(ALICE), null, "the draft was left behind after it was taken");
  }
});

test("a signed-in student's draft is theirs: no other account, no stranger on /try", () => {
  saveCheckoutDraft(ALICE, { box: "notes", text: NOTES });
  // The device's store is what /try restores to whoever opens it signed out,
  // and sign-out doesn't touch it. Nothing of Alice's goes there.
  assert.equal(readPendingNotes(), null, "the checkout draft went into the store /try hands to strangers");
  assert.equal(local.size, 0, "the checkout draft outlives the tab");
  // Bob, signed in on the same tab after her, and nobody at all.
  assert.equal(takeCheckoutDraft(BOB), null, "another account was handed her notes");
  for (const nobody of [null, undefined, ""]) assert.equal(takeCheckoutDraft(nobody), null);
  assert.deepEqual(takeCheckoutDraft(ALICE), { box: "notes", text: NOTES }, "Bob's read took hers away");
  // And without an account nothing is written.
  saveCheckoutDraft(null, { box: "notes", text: NOTES });
  assert.equal(session.size, 0, "a draft was written under no account");
});

test("the draft lasts as long as the upgrade mark, and a saved pack spends it", () => {
  const at = 1_790_000_000_000;
  saveCheckoutDraft(ALICE, { box: "topic", text: "Photosynthesis" }, at);
  assert.equal(takeCheckoutDraft(ALICE, at + MARK_TTL_MS + 1), null, "an hour-old draft came back");
  saveCheckoutDraft(ALICE, { box: "topic", text: "Photosynthesis" }, at);
  assert.deepEqual(takeCheckoutDraft(ALICE, at + MARK_TTL_MS), { box: "topic", text: "Photosynthesis" });
  saveCheckoutDraft(ALICE, { box: "notes", text: NOTES });
  clearCheckoutDraft(ALICE);
  assert.equal(takeCheckoutDraft(ALICE), null, "a spent draft came back");
  const key = scopedKey("stydra-checkout-draft", ALICE);
  assert.ok(key !== null);
  for (const junk of ["{", "null", JSON.stringify({ box: "sidebar", text: "x", savedAt: Date.now() })]) {
    session.set(key, junk);
    assert.equal(takeCheckoutDraft(ALICE), null, `${junk} was taken for a draft`);
    assert.equal(session.has(key), false, `${junk} was left in the store`);
  }
});

// ── What the mount's read may still say ────────────────────────────────────

test("a plan the refresh has reported outlives the mount's older read", () => {
  const capped = { used: 3, quota: 3 };
  // Nothing heard: the read is all there is.
  assert.deepEqual(afterMountRead({ plan: "free", allowance: capped }, null), { plan: "free", allowance: capped });
  // The webhook landed while the count was still being retried: the refresh
  // said Pro, and the mount's "free" from before it must not undo that. Nor
  // may a count read under the free plan be drawn as Pro's.
  assert.deepEqual(afterMountRead({ plan: "free", allowance: capped }, "pro"), { plan: "pro", allowance: null });
  // Heard the same plan the read got: the count was read against it and stands.
  assert.deepEqual(afterMountRead({ plan: "pro", allowance: capped }, "pro"), { plan: "pro", allowance: capped });
});

// ── The page asks them ─────────────────────────────────────────────────────

const PAGE = withoutComments(src("app/upload/page.tsx"));

test("the plan turning paid takes down the wall, the meter and the old count", () => {
  const change = /function onPlanChange\(next: string\) \{([\s\S]*?)\n  \}/.exec(PAGE);
  assert.ok(change, "onPlanChange moved");
  const body = change[1];
  const paid = /if \(justPaid\(plan, next\)\) \{([\s\S]*?)\}\s*setPlan\(next\);\s*$/.exec(body);
  assert.ok(paid, "onPlanChange doesn't ask justPaid before taking the plan");
  // Only the quota refusal: a save error or a network error is still true
  // after paying and must stay on screen.
  assert.match(paid[1], /if \(quota === "free"\) setError\(null\);/, "the quota box stays up after paying");
  assert.match(paid[1], /setUsage\(null\);/, "the free meter stays up after paying");
  assert.match(paid[1], /setNowPaid\(paidPlanName\(next\)\);/, "nothing tells the student what to do now");
  assert.match(body, /^\s*planHeard\.current = next;/, "the mount's later read can undo what the refresh reported");
});

test("the refresh measures against free until the mount's read answers", () => {
  // Given null, the refresh counts its first answer as the plan moving: on a
  // tab back from the checkout, a "free" read before the webhook cleared the
  // upgrade mark and stopped this screen's reads, and the "pro" that followed
  // reached the shell and never this screen.
  assert.match(
    PAGE,
    /usePlanRefresh\(userId, plan \?\? "free", onPlanChange\);/,
    "the plan refresh starts from null again, or doesn't go through onPlanChange",
  );
});

test("a fresh page back from the checkout says so too, from the later of its two plan reads", () => {
  const at = PAGE.indexOf("supabase.auth.getUser().then(");
  assert.ok(at > 0, "the mount's account read moved");
  const mount = block(PAGE, PAGE.indexOf("{", PAGE.indexOf("=>", at)));
  assert.match(
    mount,
    /const now = afterMountRead\(\{ plan: userPlan, allowance \}, planHeard\.current\);\s*setUsage\(now\.allowance\);\s*setPlan\(now\.plan\);\s*if \(backFromCheckout\.current && isPaid\(now\.plan\)\) setNowPaid\(paidPlanName\(now\.plan\)\);/,
    "the mount's plan read overwrites the refresh's, or doesn't say the plan is paid for",
  );
  assert.doesNotMatch(mount, /setPlan\(userPlan\)/, "the mount's own read is written over a later one again");
  assert.match(PAGE, /const backFromCheckout = useRef\(false\);/);
});

test("a checkout link pressed on /upload keeps what was typed, under the account, before the tab leaves", () => {
  assert.match(
    PAGE,
    /const draft = checkoutStash\(target\.closest\("a"\)\?\.getAttribute\("href"\), carryScreen\.current\);\s*if \(draft !== null\) saveCheckoutDraft\(id, draft\);/,
    "the checkout link doesn't keep the draft under the account",
  );
  // Nothing on /upload writes the device's store: that one is /try's, and /try
  // restores it to a stranger.
  assert.doesNotMatch(PAGE, /savePendingNotes\(/, "/upload writes a student's text into the store /try hands to strangers");
  assert.doesNotMatch(src("app/try/page.tsx"), /checkout-draft|CheckoutDraft/, "/try reads a signed-in student's checkout draft");
  // Capture, or the link's own handler can have the tab gone first.
  assert.match(PAGE, /document\.addEventListener\("click", stashAtCheckout, true\);/, "not a capture listener");
  assert.match(PAGE, /document\.removeEventListener\("click", stashAtCheckout, true\);/, "the listener outlives the page");
  // And carryScreen is the screen as it is, not as it mounted.
  assert.match(PAGE, /carryScreen\.current = \{ mode, topicOpen, topic, notes,/);
});

test("the draft comes back for the account that left it, into an empty box, and a saved pack spends it", () => {
  const at = PAGE.indexOf("supabase.auth.getUser().then(");
  const mount = block(PAGE, PAGE.indexOf("{", PAGE.indexOf("=>", at)));
  const noUser = mount.indexOf("if (!uid) return;");
  const take = mount.indexOf("const draft = takeCheckoutDraft(uid);");
  assert.ok(noUser > 0 && take > noUser, "the draft is taken before the account is known");
  assert.ok(take < mount.indexOf("readAllowance("), "the draft waits on the count before it is on screen");
  const restore = block(mount, mount.indexOf("{", mount.indexOf("if (draft !== null)")));
  assert.match(restore, /backFromCheckout\.current = true;/);
  assert.match(restore, /setTopic\(\(typed\) => typed \|\| draft\.text\);/, "the draft types over a topic the student started");
  assert.match(restore, /setNotes\(\(typed\) => typed \|\| draft\.text\);/, "the draft types over notes the student started");
  // The demo's draft is the demo's again: only `?draft=try` reads it.
  assert.match(PAGE, /const \[draftCarried\] = useState\(\(\) =>\s*searchParams\.get\("draft"\) === "try" \? readPendingNotes\(\) : null,\s*\);/);
  const spends = [...PAGE.matchAll(/clearCheckoutDraft\(uid\);/g)];
  // Three saves land a pack on this screen: the generation's insert, the
  // retry, and the mount finding the row a lost insert left behind.
  assert.equal(spends.length, 3, "one save path doesn't spend the checkout draft");
  for (const c of spends) {
    assert.match(PAGE.slice(Math.max(0, c.index - 200), c.index), /setSaved\(true\)/, "the checkout draft is spent somewhere other than a save that landed");
  }
});

test("the line stands where the wall was, and goes when Generate is pressed", () => {
  const line = PAGE.indexOf("{nowPaid && !error && (");
  // The wall a press raises (tests/free-cap-on-arrival.test.ts has the other).
  const wall = PAGE.indexOf("{!wallAtTop && freeWall}");
  assert.ok(line !== -1 && wall !== -1 && line < wall, "the line isn't where the wall was");
  assert.match(PAGE.slice(line, wall), /t\("upload\.nowPaidGenerate", \{/);
  assert.match(PAGE, /setError\(null\);\s*setNowPaid\(null\);/, "Generate leaves the line up over the new pack");
});
