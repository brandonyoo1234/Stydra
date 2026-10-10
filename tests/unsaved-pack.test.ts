/**
 * A pack /upload is holding survives the page going away, until it is saved.
 *
 * /api/generate writes no row: this screen inserts the pack after the stream
 * ends. So while a pack streamed, and for as long as a failed save sat under
 * "This pack isn't saved yet", the cards were in React state and nowhere else —
 * a reload, the "My packs" link or a dropped tab opened /upload on an empty
 * form with the month's generation spent. lib/unsaved-pack.ts keeps the pack
 * on the device, per account, for a day.
 *
 * Pinned here: it comes back for the account it was made for and no other; a
 * day-old one is not offered; saving or discarding it removes it; a store that
 * throws or keeps nothing, and a string that is not a pack, degrade to what
 * the screen did before; what comes out of storage is coerced like a line from
 * the model; and it never goes over a pack that is on screen or arriving.
 *
 * And the page is held to it by source, because this suite has no DOM: the
 * pack stays on the device through both saves, marked with the title its
 * insert went out under, and comes off only when an id comes back; a pack that
 * carries the mark is looked for in the library before it is inserted again or
 * offered as unsaved, so "Save again" and a reload never make a second copy of
 * a pack that landed; and a subject carried in from onboarding is held, not
 * started, beside a pack this visit put back.
 *
 * And a second /upload tab: the record is one per account and every tab reads
 * it, so a pack still streaming in the first tab was put on the second as
 * "That pack stopped partway" — Keep saved an empty copy beside the real one,
 * Try again bought the pack twice. The streaming tab now stamps each write
 * (`writtenAt`) and keeps stamping between items; a pack stamped inside the
 * window is nobody else's to offer, and one whose tab died is offered when the
 * window has passed.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  saveUnsavedPack, readUnsavedPack, clearUnsavedPack, restorableUnsavedPack, unsavedWriteDue,
  savedLookupFor, carryBesideHeldPack, topicBoxAfterNewPack, unsavedPackFresh, unsavedPackWritten,
  UNSAVED_PACK_KEY, UNSAVED_PACK_MAX_AGE_MS, UNSAVED_PACK_WRITE_EVERY_MS,
  UNSAVED_PACK_FRESH_MS, UNSAVED_PACK_BEAT_MS, UNSAVED_PACK_RECHECK_MS, type UnsavedPack,
} from "../lib/unsaved-pack";
import { scopedKey } from "../lib/user-scope";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

/** A Storage-shaped Map, so the module runs against something real-ish. */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
  };
}

function use(storage: Storage) {
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
}

beforeEach(() => use(memoryStorage()));

const ALICE = "0b6f1d0e-1111-4c2a-9a55-aaaaaaaaaaaa";
const BOB = "7c2e9f3a-2222-4d1b-8b66-bbbbbbbbbbbb";
const NOW = Date.UTC(2026, 9, 1, 12, 0, 0);

function pack(over: Partial<UnsavedPack> = {}): UnsavedPack {
  return {
    title: "Enzymes, week 3",
    steps: [{ step: 1, heading: "Start with the active site", content: "Substrates bind there." }],
    concepts: [{ term: "Active site", definition: "Where the substrate binds." }],
    cards: [
      { question: "What do enzymes lower?", answer: "Activation energy." },
      { question: "Where do substrates bind?", answer: "The active site." },
      { question: "What blocks the active site?", answer: "A competitive inhibitor." },
    ],
    fromTopic: false,
    complete: false,
    startedAt: NOW,
    ...over,
  };
}

const key = (uid: string) => scopedKey(UNSAVED_PACK_KEY, uid)!;

test("an unsaved pack comes back whole for the account it was made for", () => {
  assert.equal(saveUnsavedPack(ALICE, pack()), true, "the save says it kept nothing");
  assert.deepEqual(readUnsavedPack(ALICE, NOW + 60_000), pack());
  // Which panel it returns to, and whether it has source notes, travel with it.
  saveUnsavedPack(ALICE, pack({ complete: true, fromTopic: true }));
  const back = readUnsavedPack(ALICE, NOW + 60_000);
  assert.equal(back?.complete, true);
  assert.equal(back?.fromTopic, true);
});

test("another account on the same browser is not shown it", () => {
  saveUnsavedPack(ALICE, pack());
  assert.equal(readUnsavedPack(BOB, NOW), null);
  assert.equal(localStorage.getItem(UNSAVED_PACK_KEY), null, "written to a key every account reads");
  assert.notEqual(localStorage.getItem(key(ALICE)), null);
  // And one account's save or discard does not touch the other's.
  saveUnsavedPack(BOB, pack({ title: "Bob's" }));
  clearUnsavedPack(BOB);
  assert.equal(readUnsavedPack(ALICE, NOW)?.title, "Enzymes, week 3");
});

test("without an account nothing is written and nothing is read", () => {
  for (const nobody of [null, undefined, ""]) {
    assert.equal(saveUnsavedPack(nobody, pack()), false);
    assert.equal(readUnsavedPack(nobody, NOW), null);
    assert.doesNotThrow(() => clearUnsavedPack(nobody));
  }
  assert.equal(localStorage.length, 0);
});

test("a pack older than a day is not offered, and is removed", () => {
  saveUnsavedPack(ALICE, pack());
  assert.notEqual(readUnsavedPack(ALICE, NOW + UNSAVED_PACK_MAX_AGE_MS - 1), null, "dropped inside the day");
  assert.equal(readUnsavedPack(ALICE, NOW + UNSAVED_PACK_MAX_AGE_MS), null, "offered at a day old");
  assert.equal(localStorage.getItem(key(ALICE)), null, "a stale pack was left to be parsed on every visit");
  assert.equal(UNSAVED_PACK_MAX_AGE_MS, 24 * 60 * 60 * 1000);
});

test("a pack dated after now is not offered: its age can't be vouched for", () => {
  saveUnsavedPack(ALICE, pack({ startedAt: NOW + 60_000 }));
  assert.equal(readUnsavedPack(ALICE, NOW), null);
});

test("saved or discarded, it is gone", () => {
  saveUnsavedPack(ALICE, pack());
  clearUnsavedPack(ALICE);
  assert.equal(readUnsavedPack(ALICE, NOW), null);
  assert.equal(localStorage.length, 0);
});

test("a full or blocked store is swallowed on every operation", () => {
  const quota = memoryStorage();
  quota.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
  use(quota);
  assert.equal(saveUnsavedPack(ALICE, pack()), false);

  const blocked = memoryStorage();
  blocked.getItem = () => { throw new DOMException("denied", "SecurityError"); };
  blocked.removeItem = () => { throw new DOMException("denied", "SecurityError"); };
  use(blocked);
  assert.equal(readUnsavedPack(ALICE, NOW), null);
  assert.doesNotThrow(() => clearUnsavedPack(ALICE));
  assert.equal(saveUnsavedPack(ALICE, pack()), false, "a write that can't be read back is not a kept pack");
});

test("a store that takes the write and keeps nothing is not reported as kept", () => {
  const hollow = memoryStorage();
  hollow.setItem = () => {};
  use(hollow);
  assert.equal(saveUnsavedPack(ALICE, pack()), false);
});

test("a string that is not a pack is ignored and removed", () => {
  const cases = [
    "{not json",
    "null",
    "42",
    "[]",
    JSON.stringify({ title: "No date", cards: pack().cards }),
    JSON.stringify({ ...pack(), startedAt: "yesterday" }),
    JSON.stringify({ ...pack(), steps: [], concepts: [], cards: [] }),
    JSON.stringify({ ...pack(), steps: "x", concepts: 7, cards: null }),
  ];
  for (const raw of cases) {
    localStorage.setItem(key(ALICE), raw);
    assert.equal(readUnsavedPack(ALICE, NOW), null, raw);
    assert.equal(localStorage.getItem(key(ALICE)), null, `left in the store: ${raw}`);
  }
});

test("what comes out of storage is coerced like a line from the model", () => {
  localStorage.setItem(key(ALICE), JSON.stringify({
    title: { a: 1 },
    steps: [{ heading: "Kept", content: "Yes." }, { heading: "No content", content: { a: 1 } }],
    concepts: [{ term: "Kept", definition: "Yes." }, { term: "Half" }],
    cards: [
      { question: "Kept?", answer: "Yes." },
      { question: { a: 1 }, answer: "An object can't be drawn." },
      { question: "No answer" },
      "a string",
      { question: "A year?", answer: 1859 },
    ],
    fromTopic: "yes",
    complete: 1,
    startedAt: NOW,
  }));
  const back = readUnsavedPack(ALICE, NOW);
  assert.ok(back);
  assert.equal(back.title, "");
  assert.deepEqual(back.cards, [
    { question: "Kept?", answer: "Yes." },
    { question: "A year?", answer: "1859" },
  ]);
  assert.equal(back.steps.length, 1);
  assert.equal(typeof back.steps[0].step, "number");
  assert.deepEqual(back.concepts, [{ term: "Kept", definition: "Yes." }]);
  assert.equal(back.fromTopic, false, "only `true` is a topic pack");
  assert.equal(back.complete, false, "only `true` is a whole pack");
});

test("a run with nothing in it yet is not written over a pack that has cards", () => {
  saveUnsavedPack(ALICE, pack());
  assert.equal(saveUnsavedPack(ALICE, pack({ title: "Only a title", steps: [], concepts: [], cards: [] })), false);
  assert.equal(readUnsavedPack(ALICE, NOW)?.cards.length, 3);
});

test("never restored over a pack that is streaming in or already on screen", () => {
  const p = pack();
  assert.equal(restorableUnsavedPack({ pack: p, streaming: false, onScreen: false, now: NOW }), p);
  assert.equal(restorableUnsavedPack({ pack: p, streaming: true, onScreen: false, now: NOW }), null);
  assert.equal(restorableUnsavedPack({ pack: p, streaming: false, onScreen: true, now: NOW }), null);
  assert.equal(restorableUnsavedPack({ pack: null, streaming: false, onScreen: false, now: NOW }), null);
  // Whatever the stamp says: a stale one does not put it over this tab's pack.
  const old = pack({ writtenAt: NOW - 60_000 });
  assert.equal(restorableUnsavedPack({ pack: old, streaming: true, onScreen: false, now: NOW }), null);
  assert.equal(restorableUnsavedPack({ pack: old, streaming: false, onScreen: true, now: NOW }), null);
});

// ---- a pack another tab is still writing -------------------------------------

test("a pack another tab wrote a second ago is still arriving there, and is not offered here", () => {
  const idle = { streaming: false, onScreen: false };
  // Written a second ago by a stream that is open somewhere: not this tab's to offer.
  assert.equal(restorableUnsavedPack({ pack: pack({ writtenAt: NOW - 1000 }), ...idle, now: NOW }), null);
  assert.equal(restorableUnsavedPack({ pack: pack({ writtenAt: NOW }), ...idle, now: NOW }), null);
  assert.equal(restorableUnsavedPack({ pack: pack({ writtenAt: NOW - UNSAVED_PACK_FRESH_MS + 1 }), ...idle, now: NOW }), null);
  // Ten seconds of silence is a tab that died: what arrived is offered.
  const dead = pack({ writtenAt: NOW - 10_000 });
  assert.equal(restorableUnsavedPack({ pack: dead, ...idle, now: NOW }), dead);
  const edge = pack({ writtenAt: NOW - UNSAVED_PACK_FRESH_MS });
  assert.equal(restorableUnsavedPack({ pack: edge, ...idle, now: NOW }), edge);
  // No stamp — a pack that stopped, a page that was left, a record from before
  // the stamp existed — is offered as it always was.
  const plain = pack();
  assert.equal("writtenAt" in plain, false);
  assert.equal(restorableUnsavedPack({ pack: plain, ...idle, now: NOW }), plain);
  // A whole pack is answered whatever its age: its panel looks before it inserts.
  for (const writtenAt of [NOW, NOW - 1000, NOW - 10_000, undefined]) {
    const whole = pack({ complete: true, sentAs: "Enzymes, week 3", ...(writtenAt === undefined ? {} : { writtenAt }) });
    assert.equal(restorableUnsavedPack({ pack: whole, ...idle, now: NOW }), whole, String(writtenAt));
  }
  // A stamp from the future is a clock that was set back, not a live stream:
  // without this the pack is held back for as long as the clock is behind.
  const ahead = pack({ writtenAt: NOW + 3_600_000 });
  assert.equal(restorableUnsavedPack({ pack: ahead, ...idle, now: NOW }), ahead);
});

test("the window outlasts the beat, and a dead tab's pack is back within seconds", () => {
  // A background tab's timers run about once a second; two missed beats and a
  // slow write still land inside the window.
  assert.ok(UNSAVED_PACK_BEAT_MS <= 1000);
  assert.ok(UNSAVED_PACK_FRESH_MS >= 3 * UNSAVED_PACK_BEAT_MS + UNSAVED_PACK_WRITE_EVERY_MS);
  // And the tab that waits is told inside six seconds of the last write.
  assert.ok(UNSAVED_PACK_FRESH_MS + UNSAVED_PACK_RECHECK_MS <= 6000);
  assert.equal(unsavedPackFresh(pack({ writtenAt: NOW - 1000 }), NOW), true);
  assert.equal(unsavedPackFresh(pack({ writtenAt: NOW - UNSAVED_PACK_FRESH_MS }), NOW), false);
  assert.equal(unsavedPackFresh(pack({ writtenAt: NOW + 1 }), NOW), false);
  assert.equal(unsavedPackFresh(pack(), NOW), false);
  assert.equal(unsavedPackFresh(null, NOW), false);
});

test("the stamp survives the device only as a number, and comes off a pack nobody is writing", () => {
  saveUnsavedPack(ALICE, pack({ writtenAt: NOW - 250 }));
  assert.equal(readUnsavedPack(ALICE, NOW)?.writtenAt, NOW - 250);
  for (const junk of ["1700000000000", true, null, {}, Number.NaN]) {
    localStorage.setItem(key(ALICE), JSON.stringify({ ...pack(), writtenAt: junk }));
    assert.equal("writtenAt" in readUnsavedPack(ALICE, NOW)!, false, JSON.stringify(junk));
  }
  // What a tab writes: the time while its stream is open, nothing once it is not.
  const live = unsavedPackWritten(pack(), NOW);
  assert.equal(live.writtenAt, NOW);
  assert.equal(unsavedPackWritten(live, NOW + 900).writtenAt, NOW + 900);
  const released = unsavedPackWritten(live, null);
  assert.equal("writtenAt" in released, false);
  assert.deepEqual(released, pack());
  // So a reload of the streaming tab, whose way out writes it released, gets
  // its pack back at once and not after the window.
  saveUnsavedPack(ALICE, released);
  const back = readUnsavedPack(ALICE, NOW);
  assert.deepEqual(restorableUnsavedPack({ pack: back, streaming: false, onScreen: false, now: NOW }), pack());
});

test("a streaming pack is written on its first item and then once a second at most", () => {
  assert.equal(unsavedWriteDue(null, NOW), true);
  assert.equal(unsavedWriteDue(NOW, NOW + UNSAVED_PACK_WRITE_EVERY_MS - 1), false);
  assert.equal(unsavedWriteDue(NOW, NOW + UNSAVED_PACK_WRITE_EVERY_MS), true);
  assert.ok(UNSAVED_PACK_WRITE_EVERY_MS <= 2000, "more than a couple of cards can be lost to a dropped tab");
});

// ---- a pack whose insert went out ------------------------------------------

test("the title an insert went out under survives the device, and only as a string", () => {
  assert.equal(saveUnsavedPack(ALICE, pack({ complete: true, sentAs: "Enzymes, week 3" })), true);
  assert.equal(readUnsavedPack(ALICE, NOW)?.sentAs, "Enzymes, week 3");
  // An empty title is still a title that was sent.
  saveUnsavedPack(ALICE, pack({ sentAs: "" }));
  assert.equal(readUnsavedPack(ALICE, NOW)?.sentAs, "");
  // A pack no insert went out for has no mark, and neither has one whose mark is not a string.
  saveUnsavedPack(ALICE, pack());
  assert.equal("sentAs" in readUnsavedPack(ALICE, NOW)!, false);
  for (const junk of [true, 1, null, { title: "x" }]) {
    localStorage.setItem(key(ALICE), JSON.stringify({ ...pack(), sentAs: junk }));
    assert.equal("sentAs" in readUnsavedPack(ALICE, NOW)!, false, JSON.stringify(junk));
  }
});

test("a restored pack is looked for in the library only when its insert went out", () => {
  // Stopped partway, or still arriving: never sent, so nothing to look for.
  assert.equal(savedLookupFor(ALICE, pack()), null);
  assert.equal(savedLookupFor(ALICE, pack({ complete: true })), null);
  assert.equal(savedLookupFor(ALICE, null), null);
  // Sent: looked for under the title that was sent, not the one on screen
  // now, for this account, since the run began.
  assert.deepEqual(
    savedLookupFor(ALICE, pack({ title: "Renamed since", sentAs: "Enzymes, week 3", startedAt: NOW - 40_000 })),
    { userId: ALICE, title: "Enzymes, week 3", startedAt: NOW - 40_000 },
  );
  assert.deepEqual(savedLookupFor(ALICE, pack({ sentAs: "" })), { userId: ALICE, title: "", startedAt: NOW });
  // And for nobody when nobody is signed in.
  assert.equal(savedLookupFor(null, pack({ sentAs: "Enzymes, week 3" })), null);
  assert.equal(savedLookupFor("", pack({ sentAs: "Enzymes, week 3" })), null);
});

test("a carried subject is held, never started, beside a pack that was put back", () => {
  assert.equal(carryBesideHeldPack("start", true), "hold");
  assert.equal(carryBesideHeldPack("hold", true), "hold");
  // With no pack held it does what the reads said, as before.
  assert.equal(carryBesideHeldPack("start", false), "start");
  assert.equal(carryBesideHeldPack("hold", false), "hold");
});

test("New pack opens the subject box on a subject that waited behind a pack, and empties it otherwise", () => {
  assert.deepEqual(topicBoxAfterNewPack("Photosynthesis light reactions"), { topic: "Photosynthesis light reactions", open: true });
  assert.deepEqual(topicBoxAfterNewPack(null), { topic: "", open: false });
  assert.deepEqual(topicBoxAfterNewPack(""), { topic: "", open: false });
  assert.deepEqual(topicBoxAfterNewPack("   "), { topic: "", open: false });
});

// ---- the page, by source ---------------------------------------------------

const page = withoutComments(readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8"));

test("the first save keeps the pack on the device, marked as sent, until an id comes back", () => {
  const marker = ".insert({ user_id: uid, ...";
  const at = page.indexOf(marker);
  assert.notEqual(at, -1);
  assert.equal(page.indexOf(marker, at + 1), -1,
    "one insert is written on /upload; the retry goes through savePackOnce, which looks first");
  const before = page.slice(Math.max(0, at - 700), at);
  const after = page.slice(at, at + 2600);
  // Written with the title it is sent under, after the last clear, and the ref
  // goes so the flush on the way out does not write over the mark.
  assert.match(before, /const whole: HeldPack = \{ uid, pack: \{ \.\.\.holding\(true\), title: pack\.title, sentAs: pack\.title \} \};/);
  assert.match(before, /if \(abandoned\(\)\) clearUnsavedPack\(uid\);\s*else \{\s*unsaved\.current = null;\s*saveUnsavedPack\(uid, unsavedPackWritten\(whole\.pack, Date\.now\(\)\)\);\s*\}\s*const \{ data: savedData, error: saveError \} = await supabase\.from\("packs"\)\s*$/,
    "the pack is off the device, or unmarked, while its insert is in the air");
  const fail = after.slice(after.indexOf("if (saveError)"), after.indexOf("else if (savedData)"));
  assert.match(fail, /saveUnsavedPack\(uid, whole\.pack\);\s*if \(!abandoned\(\)\) unsaved\.current = whole;/,
    "a failed first save leaves nothing for a reload, or leaves it unmarked");
  assert.doesNotMatch(fail, /clearUnsavedPack\(/);
  const ok = after.slice(after.indexOf("else if (savedData)"), after.indexOf("} catch"));
  assert.match(ok, /if \(!abandoned\(\)\) \{\s*setPackId\(savedData\.id\);\s*clearUnsavedPack\(uid\);/,
    "a pack that saved stays on the device and is offered again");
  assert.doesNotMatch(ok, /saveUnsavedPack\(|keepHeld\(|keepAgain\(\)/, "a pack that saved is written back to the device");
});

test("Save again looks for the row the earlier insert left before it writes another", () => {
  const retry = page.slice(page.indexOf("async function runRetrySave()"), page.indexOf("const hasContent = "));
  assert.doesNotMatch(retry, /\.insert\(/, "the retry inserts without looking first");
  assert.doesNotMatch(retry, /clearUnsavedPack\(uid\);[\s\S]*savePackOnce\(/, "the retry takes the pack off the device before its save");
  // What it looks for is read off the held pack before the ref is let go.
  const lookup = retry.indexOf("const sent = savedLookupFor(uid, unsaved.current?.pack);");
  const letGo = retry.indexOf("unsaved.current = null;");
  const save = retry.indexOf("await savePackOnce(supabase, {");
  assert.ok(lookup !== -1 && letGo !== -1 && save !== -1 && lookup < letGo && letGo < save);
  assert.match(retry.slice(save, save + 160), /userId: uid, row, sent, beforeInsert: \(\) => \{ saveUnsavedPack\(uid, held\.pack\); \}/);
  // On the device while the library is asked: under the earlier title when one was sent.
  assert.match(retry.slice(letGo, save), /saveUnsavedPack\(uid, sent \? \{ \.\.\.shown, sentAs: sent\.title \} : shown\);/);
  assert.match(retry, /const held: HeldPack = \{ uid, pack: \{ \.\.\.shown, sentAs: row\.title \} \};/);
  const fail = retry.slice(retry.indexOf("if (!once.ok)"), retry.indexOf("} else {"));
  assert.match(fail, /keepAgain\(\)/, "a failed retry leaves nothing for a reload");
  const thrown = retry.slice(retry.indexOf("} catch"), retry.indexOf("} finally"));
  assert.match(thrown, /keepAgain\(\)/, "a retry that throws leaves nothing for a reload");
  const ok = retry.slice(retry.indexOf("} else {"), retry.indexOf("} catch"));
  assert.match(ok, /clearUnsavedPack\(uid\);\s*setPackId\(once\.id\);/);
  assert.doesNotMatch(ok, /saveUnsavedPack\(|keepHeld\(|keepAgain\(\)/, "a pack that saved is written back to the device");
  // A row that was found is the pack as first sent: no stamp, so the autosave sends the screen.
  assert.match(ok, /written\.current = once\.adopted \? null : stamp\(row\);/);
});

test("the retry save is still one insert per press", () => {
  assert.match(page, /const retrySave = useSingleFlight\(runRetrySave\)/);
  assert.match(page, /<button onClick=\{retrySave\}/);
});

test("the pack is written as it streams, when the stream stops, and on the way out", () => {
  const run = page.slice(page.indexOf("const handleItem = "), page.indexOf("async function saveEdits"));
  // Each of the four kinds of item that land on screen.
  for (const kind of ["setTitle(title);", "setStudyGuide([...acc.steps]);", "setKeyConcepts([...acc.concepts]);", "setFlashcards([...acc.cards]);"]) {
    const at = run.indexOf(kind);
    assert.notEqual(at, -1, kind);
    assert.match(run.slice(at, at + kind.length + 40), /keepArrived\(\);/, `nothing is kept after ${kind}`);
  }
  const caught = run.slice(run.indexOf("} catch (err)"));
  assert.match(caught, /if \(uid && partway\) \{\s*unsaved\.current = \{ uid, pack: holding\(false\) \};\s*keepHeld\(unsaved, null\);/,
    "a stream that stopped partway is not kept for a reload, or is kept as one still arriving");
  assert.ok(caught.indexOf("keepHeld(unsaved, null)") !== -1
    && caught.indexOf("if (abandoned()) return;") < caught.indexOf("keepHeld(unsaved, null)"),
    "a run the student threw away is written back");
  // pagehide, a hidden tab, and unmount — the "My packs" link.
  assert.match(page, /const flush = \(\) => \{\s*liveRun\.current = null;\s*keepHeld\(unsaved, null\);\s*\};[\s\S]{0,360}addEventListener\("pagehide", flush\)[\s\S]{0,400}removeEventListener\("visibilitychange", onHide\);\s*stopWaiting\.current\?\.\(\);\s*flush\(\);/);
  assert.match(page, /function keepHeld\(held: \{ current: HeldPack \| null \}, liveAt: number \| null\): void \{\s*if \(held\.current\) saveUnsavedPack\(held\.current\.uid, unsavedPackWritten\(held\.current\.pack, liveAt\)\);/);
});

test("the streaming tab stamps what it writes, between items too, and stops on every way out of the run", () => {
  const run = page.slice(page.indexOf("const run = ++runSeq.current;"), page.indexOf("async function saveEdits"));
  // The run is the live one from the busy flag on.
  assert.match(run, /setStreaming\(true\);\s*stopWaiting\.current\?\.\(\);\s*liveRun\.current = run;/);
  // Every item's write carries the time while this run's stream is open.
  assert.match(run, /unsavedWrittenAt\.current = now;\s*keepHeld\(unsaved, liveRun\.current === run \? now : null\);/);
  // One beat, started before the `try`, writing only this run's pack.
  assert.equal(run.split("window.setInterval(").length - 1, 1, "one beat per run");
  const beatAt = run.indexOf("const beat = window.setInterval(() => {");
  const tryAt = run.indexOf("\n    try {");
  assert.ok(beatAt !== -1 && tryAt !== -1 && beatAt < tryAt, "the beat is started where the finally cannot see it");
  assert.match(run.slice(beatAt, beatAt + 420),
    /if \(abandoned\(\) \|\| liveRun\.current !== run \|\| unsaved\.current === null\) return;[\s\S]{0,200}keepHeld\(unsaved, now\);\s*\}, UNSAVED_PACK_BEAT_MS\);/);
  // Nothing between the beat and the `try` waits or leaves: from the beat on,
  // every way out of the run is the `finally`.
  const between = run.slice(run.indexOf("}, UNSAVED_PACK_BEAT_MS);"), tryAt);
  assert.doesNotMatch(between, /\bawait\b/);
  assert.doesNotMatch(between, /^ {4}(return|throw)\b/m);
  assert.equal(run.split("\n    try {").length - 1, 1);
  assert.match(run, /\n    \} finally \{\s*window\.clearInterval\(beat\);\s*if \(liveRun\.current === run\) liveRun\.current = null;\s*setStreaming\(false\);/,
    "a run that ended goes on telling other tabs its pack is arriving");
  assert.equal(run.split("window.clearInterval(beat)").length - 1, 1);
  // A hidden tab is still streaming; a page that is leaving is not.
  assert.match(page, /if \(document\.visibilityState === "hidden"\) keepHeld\(unsaved, liveRun\.current === null \? null : Date\.now\(\)\);/);
  // Every other write of a held pack is of one nobody is streaming.
  const stamped = page.match(/keepHeld\(unsaved, [^)]*\)/g) ?? [];
  assert.deepEqual(stamped.filter((c) => c !== "keepHeld(unsaved, null)").sort(), [
    "keepHeld(unsaved, liveRun.current === null ? null : Date.now()",
    "keepHeld(unsaved, liveRun.current === run ? now : null)",
    "keepHeld(unsaved, now)",
  ]);
});

test("a second tab waits on a pack that is arriving elsewhere, and both first answers ask the same question", () => {
  const mount = page.slice(page.indexOf("sharedGetUser(supabase).then("), page.indexOf(".catch(carry.lookupFailed)"));
  // The arrival's question carries the time.
  assert.match(mount, /streaming: arriving,\s*onScreen: [^\n]*\n\s*now: Date\.now\(\),/);
  // Nothing offered and a fresh pack on the device: look again.
  assert.match(mount, /if \(lost === null && unsavedPackFresh\(readUnsavedPack\(uid\), Date\.now\(\)\)\) waitForOtherTab\(\);/);
  const wait = mount.slice(mount.indexOf("const waitForOtherTab = "), mount.indexOf("if (sent !== null) {"));
  assert.match(wait, /const id = window\.setInterval\(look, UNSAVED_PACK_RECHECK_MS\);\s*document\.addEventListener\("visibilitychange", look\);\s*stopWaiting\.current = stop;/);
  assert.match(wait, /const stop = \(\) => \{\s*window\.clearInterval\(id\);\s*document\.removeEventListener\("visibilitychange", look\);/);
  // It stops when the pack is gone or this tab has one of its own, and offers
  // through the arrival's own two doors: `restorable` and `putBack`.
  assert.match(wait, /if \(held === null \|\| arriving \|\| [^\n]*\) \{\s*stop\(\);\s*return;\s*\}\s*const still = restorable\(\);\s*if \(still === null \|\| asking\) return;/);
  assert.match(wait, /const offer = \(pack: UnsavedPack, row: SavedPackRow \| null\) => \{\s*stop\(\);\s*putBack\(pack, row\);/);
  assert.doesNotMatch(wait, /\.insert\(|savePackOnce\(|saveUnsavedPack\(|clearUnsavedPack\(|keepHeld\(/, "the waiting tab writes");
  // The row drawn at first paint is decided on the same answer.
  assert.match(page, /lastSavedAtFirstPaint\(\{\s*unsavedHeld: \(uid\) => restorableUnsavedPack\(\{\s*pack: readUnsavedPack\(uid\), streaming: false, onScreen: false, now: Date\.now\(\),\s*\}\) !== null,\s*\}\)/);
  assert.doesNotMatch(page, /readUnsavedPack\(uid\) !== null/);
});

test("it is restored on mount for the account that was read, into the stopped-pack panel", () => {
  const mount = page.slice(page.indexOf("sharedGetUser(supabase).then("), page.indexOf(".catch(carry.lookupFailed)"));
  assert.match(mount, /const uid = data\.user\?\.id \?\? null;/);
  assert.match(mount, /restorableUnsavedPack\(\{\s*pack: readUnsavedPack\(uid\),\s*streaming: arriving,\s*onScreen: /);
  const restore = mount.slice(mount.indexOf("const putBack = "), mount.indexOf("const sent = "));
  // What is shown comes through `savedPackOnArrival`, which answers the copy
  // itself when the library has no row for it (tests/upload-retry-save).
  for (const set of [
    "const arriving = savedPackOnArrival(pack, row);",
    "unsaved.current = { uid, pack }", "setStudyGuide(arriving.steps)", "setKeyConcepts(arriving.concepts)",
    "setFlashcards(arriving.cards)", "setSaved(false)", "setPackId(null)", "setGenFailed(!pack.complete)",
    "builtFromTopic.current = pack.fromTopic",
  ]) assert.ok(restore.includes(set), `the restore does not ${set}`);
  // A pack no insert went out for goes straight back as unsaved.
  assert.match(mount, /const sent = savedLookupFor\(uid, lost\);\s*if \(lost !== null && sent === null\) putBack\(lost, null\);/);
  // The panel's button is the single-flighted save, and its sentence is the
  // panel's own, not the arrival wall's.
  assert.match(page, /\(quota && wallAtTop \? null : error\)\s*\?\? \(genFailed \? t\("upload\.genStoppedBody"\) : t\("upload\.notSavedBody"\)\)/);
});

test("a restored pack whose insert went out is looked for before it is called unsaved", () => {
  const mount = page.slice(page.indexOf("sharedGetUser(supabase).then("), page.indexOf(".catch(carry.lookupFailed)"));
  // Decided again when the library answers, on what the screen holds by then.
  // Unless it is whole and another tab's insert is in the air: then it is not
  // "isn't saved yet", and this tab looks again.
  assert.match(mount, /if \(sent !== null\) \{\s*void findSavedPackRow\(supabase, sent\)\.then\(\(row\) => \{\s*const still = restorable\(\);\s*if \(still !== null && inTheAir\(still, row\)\) waitForOtherTab\(\);\s*else if \(still !== null\) putBack\(still, row\);/);
  assert.match(mount, /const inTheAir = \(pack: UnsavedPack, row: SavedPackRow \| null\) =>\s*row === null && unsavedPackFresh\(pack, Date\.now\(\)\);/);
  const adopted = mount.slice(mount.indexOf("if (arriving.savedAs === null)"), mount.indexOf("const sent = "));
  for (const set of ["clearUnsavedPack(uid)", "setPackId(arriving.savedAs)", "setSaved(true)", "setOwnsPack(true)", "clearUploadDraft(uid)"]) {
    assert.ok(adopted.includes(set), `a pack found in the library does not ${set}`);
  }
});

test("a pack found in the library on arrival is the row on screen, stamped, so opening the page writes nothing", () => {
  // The copy is kept a day and the row can be edited on its own page in that
  // day. With the copy on screen as the saved pack and no stamp, the autosave
  // PATCHed the copy over those edits with no button pressed.
  const mount = page.slice(page.indexOf("sharedGetUser(supabase).then("), page.indexOf(".catch(carry.lookupFailed)"));
  const restore = mount.slice(mount.indexOf("const putBack = "), mount.indexOf("const sent = "));
  // Nothing of the copy's content reaches the screen except through the helper.
  assert.doesNotMatch(restore, /pack\.(steps|concepts|cards|title)\b/, "the device copy's content is put on screen directly");
  assert.ok(restore.includes('const shownTitle = arriving.title || tRef.current("upload.untitledPack");'));
  assert.ok(restore.includes("setTitle(shownTitle)"));
  const adopted = restore.slice(restore.indexOf("if (arriving.savedAs === null)"));
  // Stamped with the payload the autosave will build from what was just set:
  // the same four values through the same helper.
  const stampAt = adopted.indexOf("written.current = stamp(packUpdate(shownTitle, arriving.steps, arriving.concepts, arriving.cards));");
  assert.notEqual(stampAt, -1, "a pack adopted on arrival is not stamped as written");
  assert.ok(stampAt < adopted.indexOf("setPackId(arriving.savedAs)"), "the row gets its id before its stamp");
  // And the unsaved branch leaves before the stamp: a copy has no row to match.
  assert.ok(adopted.indexOf("return;") < stampAt && adopted.indexOf("return;") !== -1);
});

test("a carried subject no longer wins over a pack on the device", () => {
  const mount = page.slice(page.indexOf("sharedGetUser(supabase).then("), page.indexOf(".catch(carry.lookupFailed)"));
  assert.doesNotMatch(mount, /carriedTopic !== null \? null/, "the unsaved pack is skipped when a subject arrives");
  assert.match(mount, /const lost = restorable\(\);/);
  // The subject waits behind the pack, is handed over by "+ New pack", and is spent by a run.
  assert.match(mount, /if \(lost !== null\) topicBehindPack\.current = carriedTopic;/);
  assert.match(page, /const box = topicBoxAfterNewPack\(topicBehindPack\.current\);\s*topicBehindPack\.current = null;\s*setTopic\(box\.topic\); setTopicOpen\(box\.open\);/);
  assert.match(page, /topicBehindPack\.current = null;\s*builtFromTopic\.current = fromTopic;/);
  assert.match(mount, /settleCarriedTopic\(\s*readAllowance\(supabase, uid, "generate", PLAN_PACK_QUOTA\),\s*carriedTopic,\s*\(carry\) => setTopicCarry\(carryBesideHeldPack\(carry, lost !== null\)\),\s*\)/);
});

test("a new run and New pack both throw the stored pack away", () => {
  const start = page.slice(page.indexOf("const run = ++runSeq.current;"), page.indexOf("const handleItem = "));
  assert.match(start, /unsaved\.current = null;[\s\S]{0,120}if \(uid\) clearUnsavedPack\(uid\);[\s\S]{0,80}setStreaming\(true\);/);
  const newPack = page.slice(page.indexOf("if (asking && !confirmNew)"), page.indexOf('t("dashboard.newPack")'));
  assert.match(newPack, /clearUnsavedPack\(unsaved\.current\?\.uid \?\? userId\);\s*unsaved\.current = null;/);
});

test("no new strings: the panel's words already exist in every locale", () => {
  const dict = readFileSync(join(ROOT, "lib/i18n/dictionaries/en.ts"), "utf8");
  for (const k of ["genStoppedTitle", "genStoppedBody", "notSavedTitle", "notSavedBody", "keepCards", "retrySave"]) {
    assert.match(dict, new RegExp(`\\b${k}:`), k);
  }
});
