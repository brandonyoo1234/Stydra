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
 *
 * The rules are functions in lib/paid-return.ts and are tested as functions.
 * The page is held to asking them at the places the browser showed it has to.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { checkoutDraftBox, checkoutStash, isPaid, justPaid, paidPlanName } from "../lib/paid-return";
import { savePendingNotes, readPendingNotes } from "../lib/pending-notes";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const CHECKOUT = "https://stydra.lemonsqueezy.com/buy/863b1269-0000-4000-8000-000000000000?checkout[custom][user_id]=u";
const NOTES =
  "Glycolysis splits glucose into two pyruvate in the cytoplasm, netting 2 ATP and 2 NADH. " +
  "Pyruvate oxidation then feeds acetyl-CoA into the Krebs cycle in the mitochondrial matrix, and the " +
  "electron transport chain on the inner membrane pumps protons that ATP synthase lets back through.";

beforeEach(() => {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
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
  assert.equal(checkoutStash(CHECKOUT, form), NOTES);
  assert.equal(checkoutStash(CHECKOUT, { ...form, topicOpen: true }), "Photosynthesis");
  // Blank is kept as blank, so an older draft isn't restored over a box the
  // student emptied (savePendingNotes clears on it).
  assert.equal(checkoutStash(CHECKOUT, { ...form, notes: "" }), "");
  for (const other of ["/upgrade", "/dashboard", "https://evil-lemonsqueezy.com/buy/x", null, undefined, ""]) {
    assert.equal(checkoutStash(other, form), null, `${other} kept the draft as if it were a checkout`);
  }
});

test("a draft kept at the checkout goes back into the box it came out of", () => {
  for (const topic of ["Photosynthesis", "化学", "The causes of the First World War for IB History HL"]) {
    assert.equal(checkoutDraftBox(topic), "topic", `${topic} came back as notes`);
  }
  assert.equal(checkoutDraftBox(NOTES), "notes");
  // Too long to be a topic is notes, however short it would be as notes.
  assert.equal(checkoutDraftBox("x ".repeat(120)), "notes");
  assert.equal(checkoutDraftBox("x"), "notes", "one character opened the topic box");
});

test("the round trip: kept at the link, read back on the fresh page, into the right box", () => {
  for (const [form, box, text] of [
    [{ topicOpen: false, topic: "", notes: NOTES }, "notes", NOTES],
    [{ topicOpen: true, topic: "Photosynthesis", notes: "" }, "topic", "Photosynthesis"],
  ] as const) {
    const kept = checkoutStash(CHECKOUT, form);
    assert.ok(kept !== null);
    savePendingNotes(kept);
    const back = readPendingNotes();
    assert.equal(back, text, "the fresh page read back something else");
    assert.equal(checkoutDraftBox(back!), box);
  }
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
  assert.match(PAGE, /usePlanRefresh\(userId, plan, onPlanChange\);/, "the plan refresh doesn't go through onPlanChange");
});

test("a fresh page back from the checkout says so too", () => {
  // It has no plan before the read to compare with, so the upgrade mark on the
  // tab is what says this is a return and not every subscriber's visit.
  assert.match(
    PAGE,
    /setPlan\(userPlan\);\s*if \(backFromCheckout\.current && isPaid\(userPlan\)\) setNowPaid\(paidPlanName\(userPlan\)\);/,
    "the mount's plan read doesn't say the plan is paid for"
  );
  assert.match(PAGE, /const backFromCheckout = useRef\(carried\?\.viaCheckout === true\);/);
  assert.match(PAGE, /viaCheckout: !fromDemo/);
});

test("a checkout link pressed on /upload keeps what was typed, before the tab leaves", () => {
  assert.match(
    PAGE,
    /const text = checkoutStash\(target\.closest\("a"\)\?\.getAttribute\("href"\), carryScreen\.current\);\s*if \(text !== null\) savePendingNotes\(text\);/,
    "the checkout link doesn't keep the draft"
  );
  // Capture, or the link's own handler can have the tab gone first.
  assert.match(PAGE, /document\.addEventListener\("click", stashAtCheckout, true\);/, "not a capture listener");
  assert.match(PAGE, /document\.removeEventListener\("click", stashAtCheckout, true\);/, "the listener outlives the page");
  // And carryScreen is the screen as it is, not as it mounted.
  assert.match(PAGE, /carryScreen\.current = \{ mode, topicOpen, topic, notes,/);
});

test("the draft comes back only on a return from the checkout, and is spent by the box it went into", () => {
  const restore = /const \[carried\] = useState\(\(\) => \{([\s\S]*?)\n  \}\);/.exec(PAGE);
  assert.ok(restore, "the carried draft moved");
  assert.match(restore[1], /if \(!fromDemo && upgradeStartedAt\(\) === null\) return null;/, "any visit restores a stale draft");
  assert.match(restore[1], /const text = readPendingNotes\(\);/);
  assert.match(PAGE, /const \[notes, setNotes\] = useState\(carried\?\.box === "notes" \? carried\.text : ""\);/);
  assert.match(PAGE, /const \[topic, setTopic\] = useState\(draftIsTopic \? draftCarried \?\? "" : ""\);/);
  // A pack built from the other box leaves the draft where it is.
  const spends = PAGE.match(/if \(draftCarried && (?:fromTopic|builtFromTopic\.current) === draftIsTopic\) clearPendingNotes\(\);/g) ?? [];
  assert.equal(spends.length, 2, "a pack built from the other box spends the draft, or one save path doesn't spend it");
});

test("the line stands where the wall was, and goes when Generate is pressed", () => {
  const line = PAGE.indexOf("{nowPaid && !error && (");
  // The wall a press raises (tests/free-cap-on-arrival.test.ts has the other).
  const wall = PAGE.indexOf("{!wallAtTop && freeWall}");
  assert.ok(line !== -1 && wall !== -1 && line < wall, "the line isn't where the wall was");
  assert.match(PAGE.slice(line, wall), /t\("upload\.nowPaidGenerate", \{/);
  assert.match(PAGE, /setError\(null\);\s*setNowPaid\(null\);/, "Generate leaves the line up over the new pack");
});
