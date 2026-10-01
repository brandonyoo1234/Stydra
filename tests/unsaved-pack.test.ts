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
 * And the page is held to it by source, because this suite has no DOM: both
 * inserts take the pack off the device before they go out and put it back when
 * they fail, so a reload never offers a second copy of a pack that landed.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  saveUnsavedPack, readUnsavedPack, clearUnsavedPack, restorableUnsavedPack, unsavedWriteDue,
  UNSAVED_PACK_KEY, UNSAVED_PACK_MAX_AGE_MS, UNSAVED_PACK_WRITE_EVERY_MS, type UnsavedPack,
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
  assert.equal(restorableUnsavedPack({ pack: p, streaming: false, onScreen: false }), p);
  assert.equal(restorableUnsavedPack({ pack: p, streaming: true, onScreen: false }), null);
  assert.equal(restorableUnsavedPack({ pack: p, streaming: false, onScreen: true }), null);
  assert.equal(restorableUnsavedPack({ pack: null, streaming: false, onScreen: false }), null);
});

test("a streaming pack is written on its first item and then once a second at most", () => {
  assert.equal(unsavedWriteDue(null, NOW), true);
  assert.equal(unsavedWriteDue(NOW, NOW + UNSAVED_PACK_WRITE_EVERY_MS - 1), false);
  assert.equal(unsavedWriteDue(NOW, NOW + UNSAVED_PACK_WRITE_EVERY_MS), true);
  assert.ok(UNSAVED_PACK_WRITE_EVERY_MS <= 2000, "more than a couple of cards can be lost to a dropped tab");
});

// ---- the page, by source ---------------------------------------------------

const page = withoutComments(readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8"));

/** The page's two pack inserts, each with the code that leads up to and follows it. */
function insertSites(): { before: string; after: string }[] {
  const marker = ".insert({ user_id: uid, ...";
  const sites: { before: string; after: string }[] = [];
  for (let at = page.indexOf(marker); at !== -1; at = page.indexOf(marker, at + 1)) {
    sites.push({ before: page.slice(Math.max(0, at - 900), at), after: page.slice(at, at + 2600) });
  }
  return sites;
}

test("both inserts take the pack off the device before they go out", () => {
  const sites = insertSites();
  assert.equal(sites.length, 2, "this test knows two inserts on /upload; a third needs the same care");
  for (const [i, site] of sites.entries()) {
    const cleared = site.before.lastIndexOf("clearUnsavedPack(uid)");
    assert.notEqual(cleared, -1, `insert ${i + 1} leaves the pack on the device while it is in the air`);
    // And nothing puts it back between the clear and the insert.
    assert.doesNotMatch(site.before.slice(cleared), /saveUnsavedPack\(|keepHeld\(|keepAgain\(\)/,
      `insert ${i + 1} writes the pack back before the insert`);
    // The ref goes with it, so the flush on the way out has nothing to write.
    assert.match(site.before, /unsaved\.current = null/, `insert ${i + 1} leaves the ref for pagehide to write`);
  }
});

test("both inserts put the pack back on the device when the save fails", () => {
  const [first, retry] = insertSites();
  const firstFail = first.after.slice(first.after.indexOf("if (saveError)"), first.after.indexOf("else if (savedData)"));
  assert.match(firstFail, /saveUnsavedPack\(uid,/, "a failed first save leaves nothing for a reload");
  assert.match(firstFail, /holding\(true\)/, "a whole pack whose save failed comes back as stopped partway");
  const retryFail = retry.after.slice(retry.after.indexOf("if (saveError)"), retry.after.indexOf("else if (savedData)"));
  assert.match(retryFail, /keepAgain\(\)/, "a failed retry leaves nothing for a reload");
  const thrown = retry.after.slice(retry.after.indexOf("} catch"), retry.after.indexOf("} finally"));
  assert.match(thrown, /keepAgain\(\)/, "a retry that throws leaves nothing for a reload");
  // And a saved pack is not written again by either branch.
  for (const site of [first, retry]) {
    const ok = site.after.slice(site.after.indexOf("else if (savedData)"), site.after.indexOf("} catch"));
    assert.doesNotMatch(ok, /saveUnsavedPack\(|keepHeld\(|keepAgain\(\)/, "a pack that saved is written back to the device");
  }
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
  assert.match(caught, /if \(uid && partway\) \{\s*unsaved\.current = \{ uid, pack: holding\(false\) \};\s*keepHeld\(unsaved\);/,
    "a stream that stopped partway is not kept for a reload");
  assert.ok(caught.indexOf("if (abandoned()) return;") < caught.indexOf("keepHeld(unsaved)"),
    "a run the student threw away is written back");
  // pagehide, a hidden tab, and unmount — the "My packs" link.
  assert.match(page, /const flush = \(\) => keepHeld\(unsaved\);[\s\S]{0,260}addEventListener\("pagehide", flush\)[\s\S]{0,400}removeEventListener\("visibilitychange", onHide\);\s*flush\(\);/);
  assert.match(page, /function keepHeld\(held: \{ current: HeldPack \| null \}\): void \{\s*if \(held\.current\) saveUnsavedPack\(held\.current\.uid, held\.current\.pack\);/);
});

test("it is restored on mount for the account that was read, into the stopped-pack panel", () => {
  const mount = page.slice(page.indexOf("supabase.auth.getUser().then("), page.indexOf(".catch(carry.lookupFailed)"));
  assert.match(mount, /const uid = data\.user\?\.id \?\? null;/);
  assert.match(mount, /restorableUnsavedPack\(\{\s*pack: readUnsavedPack\(uid\),\s*streaming: arriving,\s*onScreen: /);
  const restore = mount.slice(mount.indexOf("if (lost !== null)"));
  for (const set of [
    "unsaved.current = { uid, pack: lost }", "setStudyGuide(lost.steps)", "setKeyConcepts(lost.concepts)",
    "setFlashcards(lost.cards)", "setSaved(false)", "setPackId(null)", "setGenFailed(!lost.complete)",
    "builtFromTopic.current = lost.fromTopic",
  ]) assert.ok(restore.includes(set), `the restore does not ${set}`);
  // The panel's button is the single-flighted save, and its sentence is the
  // panel's own, not the arrival wall's.
  assert.match(page, /\(quota && wallAtTop \? null : error\)\s*\?\? \(genFailed \? t\("upload\.genStoppedBody"\) : t\("upload\.notSavedBody"\)\)/);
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
