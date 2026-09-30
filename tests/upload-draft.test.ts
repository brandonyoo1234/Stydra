/**
 * What a student typed into /upload survives the page going away.
 *
 * The notes box held its text in React state and nowhere else, so a reload,
 * the dashboard link and back, or a phone that dropped the tab while the
 * student went to copy the next slide each opened /upload on an empty box.
 * lib/upload-draft.ts keeps it on the device, per account, until it becomes a
 * pack.
 *
 * Four things are pinned here. It comes back for the account that typed it and
 * for no other — a school computer is shared. A store that throws, or takes a
 * write and keeps nothing (a webview's does), degrades to what the screen did
 * before instead of breaking it. The sample notes are never kept. And a draft
 * is last in line: notes carried in from /try, a subject from onboarding and
 * what was typed before a checkout are each the student's latest act, and a
 * draft from last week does not overwrite them.
 *
 * And the page is held to it by source, because this suite has no DOM.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  saveUploadDraft, readUploadDraft, clearUploadDraft, restorableDraft,
  UPLOAD_DRAFT_KEY, type UploadDraft,
} from "../lib/upload-draft";
import { scopedKey } from "../lib/user-scope";
import { EN_SAMPLE_NOTES } from "../lib/demo-packs/sample-notes";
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
const notes = "Glycolysis splits glucose into two pyruvate in the cytoplasm.\nThe Krebs cycle runs in the matrix.";

test("a draft comes back for the account that typed it", () => {
  const draft: UploadDraft = { notes, topic: "", topicOpen: false };
  assert.equal(saveUploadDraft(ALICE, draft), true, "the save says it kept nothing");
  assert.deepEqual(readUploadDraft(ALICE), draft);
  // Stored under the account's own key, not a key the machine shares.
  assert.ok(localStorage.getItem(scopedKey(UPLOAD_DRAFT_KEY, ALICE)!));

  const topic: UploadDraft = { notes: "", topic: "cell respiration", topicOpen: true };
  assert.equal(saveUploadDraft(ALICE, topic), true);
  assert.deepEqual(readUploadDraft(ALICE), topic, "the topic and which field was open come back too");
});

test("the next account on the same browser sees nothing", () => {
  saveUploadDraft(ALICE, { notes, topic: "", topicOpen: false });
  assert.equal(readUploadDraft(BOB), null, "one student's notes were put in front of the next");
  // And with no account at all there is no key to use — not a shared fallback.
  assert.equal(saveUploadDraft(null, { notes, topic: "", topicOpen: false }), false);
  assert.equal(readUploadDraft(undefined), null);
  assert.equal(localStorage.length, 1);
});

test("an emptied box stays empty, and a spent draft is gone", () => {
  saveUploadDraft(ALICE, { notes, topic: "", topicOpen: false });
  assert.equal(saveUploadDraft(ALICE, { notes: "   ", topic: "", topicOpen: false }), true);
  assert.equal(readUploadDraft(ALICE), null, "clearing the box by hand brought the old notes back");

  saveUploadDraft(ALICE, { notes, topic: "", topicOpen: false });
  clearUploadDraft(ALICE);
  assert.equal(readUploadDraft(ALICE), null, "a pack saved and its notes came back on the next visit");
});

test("the sample notes are never kept as the student's", () => {
  const sample = EN_SAMPLE_NOTES;
  assert.ok(sample.length > 200);
  saveUploadDraft(ALICE, { notes: sample, topic: "", topicOpen: false });
  assert.equal(readUploadDraft(ALICE), null, "the sample was restored into the box as if typed");
  // Even when an older build wrote it there.
  localStorage.setItem(scopedKey(UPLOAD_DRAFT_KEY, ALICE)!, JSON.stringify({ notes: sample, topic: "", topicOpen: false }));
  assert.equal(readUploadDraft(ALICE), null);
});

test("a store that throws or keeps nothing degrades to no draft, without throwing", () => {
  const throwing: Storage = {
    length: 0,
    key: () => null,
    getItem: () => { throw new Error("SecurityError"); },
    setItem: () => { throw new Error("QuotaExceededError"); },
    removeItem: () => { throw new Error("SecurityError"); },
    clear: () => {},
  };
  use(throwing);
  assert.doesNotThrow(() => {
    assert.equal(saveUploadDraft(ALICE, { notes, topic: "", topicOpen: false }), false);
    assert.equal(saveUploadDraft(ALICE, { notes: "", topic: "", topicOpen: false }), false);
    assert.equal(readUploadDraft(ALICE), null);
    clearUploadDraft(ALICE);
  });

  // Takes the write, holds nothing: "saved" is only worth saying about a
  // draft that is there.
  const forgetful: Storage = { ...memoryStorage(), getItem: () => null, setItem: () => {} };
  use(forgetful);
  assert.equal(saveUploadDraft(ALICE, { notes, topic: "", topicOpen: false }), false);
  assert.equal(readUploadDraft(ALICE), null);

  // And garbage under the key is no draft rather than a crash.
  use(memoryStorage());
  localStorage.setItem(scopedKey(UPLOAD_DRAFT_KEY, ALICE)!, "{not json");
  assert.equal(readUploadDraft(ALICE), null);
  localStorage.setItem(scopedKey(UPLOAD_DRAFT_KEY, ALICE)!, JSON.stringify({ notes: 42, topic: ["x"] }));
  assert.equal(readUploadDraft(ALICE), null);
});

test("a draft is last in line behind everything the student arrived with", () => {
  const draft: UploadDraft = { notes, topic: "", topicOpen: false };
  const quiet = { draft, carriedFromTry: false, topicArrival: false, fromCheckout: false, notesNow: "", topicNow: "" };

  assert.deepEqual(restorableDraft(quiet), draft, "an ordinary return did not restore");
  assert.equal(restorableDraft({ ...quiet, carriedFromTry: true }), null, "restore beat ?draft=try");
  assert.equal(restorableDraft({ ...quiet, topicArrival: true }), null, "restore beat ?draft=topic");
  assert.equal(restorableDraft({ ...quiet, fromCheckout: true }), null, "restore beat the checkout draft");
  assert.equal(restorableDraft({ ...quiet, notesNow: "typed while the account loaded" }), null,
    "restore replaced what the student had started typing");
  assert.equal(restorableDraft({ ...quiet, topicNow: "osmosis" }), null);
  assert.equal(restorableDraft({ ...quiet, draft: null }), null);
  assert.equal(restorableDraft({ ...quiet, draft: { notes: " ", topic: "", topicOpen: true } }), null);
});

test("/upload restores after the account read, saves as they type and on the way out, and clears when spent", () => {
  const page = withoutComments(readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8"));
  const restoreAt = page.indexOf("restorableDraft(");
  const checkoutAt = page.indexOf("takeCheckoutDraft(");
  assert.ok(restoreAt > 0, "/upload no longer restores a draft");
  assert.ok(checkoutAt > 0 && checkoutAt < restoreAt, "the draft is decided before the checkout draft has had its turn");
  assert.match(page, /readUploadDraft\(uid\)/, "the draft is not read under the signed-in account");
  assert.match(page, /saveUploadDraft\(/);
  assert.match(page, /addEventListener\("pagehide"/, "nothing is saved when the page goes away");
  assert.match(page, /visibilityState === "hidden"/, "nothing is saved when the tab is backgrounded");
  // Both save sites and New pack clear it.
  const clears = page.match(/clearUploadDraft\(/g) ?? [];
  assert.ok(clears.length >= 4, `only ${clears.length} places clear the draft`);
  assert.match(page, /t\("upload\.restoredNotes"\)/, "a restored box does not say so");
  assert.match(page, /t\("upload\.clearRestored"\)/);
  // The line and its Clear stand only beside the text they put back: once the
  // box holds anything else, Clear would throw away what was typed since.
  assert.match(
    page,
    /const restored = restoredForm !== null && restoredForm\.notes === notes && restoredForm\.topic === topic;/,
    "the restored line outlives the text it restored",
  );
  // "?draft=topic supplied nothing" is the carrier's answer, not the mark: a
  // reload of that address finds the stash already taken.
  assert.match(page, /topicArrival: carriedTopic !== null,/);
});
