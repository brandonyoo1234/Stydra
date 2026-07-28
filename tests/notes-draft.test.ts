/**
 * The autosave for fifty minutes of unrepeatable audio.
 *
 * A student records a lecture in /notes. The transcript exists in exactly two
 * places — the React state on screen, and one localStorage key — and the state
 * dies with the tab. So every failure mode here is measured in lectures, not in
 * error messages: nothing on this screen can be recorded a second time.
 *
 * The one that mattered: the migration onto per-account keys removed the old
 * shared key *before* writing the account-scoped copy. Storage quota is
 * per-origin and shared with every other key this app writes, so a `setItem`
 * that throws is not hypothetical — and it throws after the delete, from
 * inside a `catch {}`, which is silence. The lecture is gone from storage and
 * never even reaches the screen, because the throw took the `return` with it.
 *
 * Ordering is the whole fix, and ordering is invisible in a type check.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DRAFT_KEY, readDraft, persistDraft } from "../lib/notes-draft";
import { scopedKey } from "../lib/user-scope";

const USER = "8f14e45f-ceea-467a-9f4d-4e0b3f0a1a11";
const OTHER = "b1946ac9-2eb1-4a7d-9c6e-9f1a7a2b3c4d";
const MINE = scopedKey(DRAFT_KEY, USER)!;
const LECTURE = "Photolysis splits water in the thylakoid membrane. The Calvin cycle…";

/** Node has no Web Storage, and `fail` is how a full disk is spelled. */
function installStorage(): { store: Map<string, string>; fail: (on: RegExp | null) => void } {
  const store = new Map<string, string>();
  let failOn: RegExp | null = null;
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failOn?.test(k)) throw new DOMException("quota", "QuotaExceededError");
      store.set(k, String(v));
    },
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return { store, fail: (on) => void (failOn = on) };
}

let storage = installStorage();
beforeEach(() => {
  storage = installStorage();
});

test("a draft from before per-account keys is carried over to its owner", () => {
  storage.store.set(DRAFT_KEY, LECTURE);

  assert.equal(readDraft(USER), LECTURE);
  assert.equal(storage.store.get(MINE), LECTURE, "the account-scoped copy");
  assert.equal(storage.store.has(DRAFT_KEY), false, "and the shared key is gone");
});

test("a copy that fails leaves the lecture where it was", () => {
  // The bug this file exists for. `setItem` throws, and the question is only
  // whether the transcript still exists afterwards.
  storage.store.set(DRAFT_KEY, LECTURE);
  storage.fail(/./);

  assert.equal(readDraft(USER), null, "nothing to restore, because nothing was stored");
  assert.equal(storage.store.get(DRAFT_KEY), LECTURE, "but the lecture is still there");
});

test("a claim that fails can be retried on the next visit", () => {
  // Which is the point of not deleting: the disk is full now, not forever.
  storage.store.set(DRAFT_KEY, LECTURE);
  storage.fail(/./);
  readDraft(USER);

  storage.fail(null);
  assert.equal(readDraft(USER), LECTURE);
  assert.equal(storage.store.get(MINE), LECTURE);
});

test("an empty legacy draft is dropped rather than carried", () => {
  // Nothing to restore, but still something to stop offering to the next
  // account that opens this screen.
  storage.store.set(DRAFT_KEY, "   \n  ");

  assert.equal(readDraft(USER), null);
  assert.equal(storage.store.has(DRAFT_KEY), false);
  assert.equal(storage.store.has(MINE), false, "and no blank draft written under the account");
});

test("your own draft wins over one left behind by somebody else", () => {
  storage.store.set(MINE, LECTURE);
  storage.store.set(DRAFT_KEY, "someone else's lecture");

  assert.equal(readDraft(USER), LECTURE);
});

test("one student's transcript is never handed to the next", () => {
  persistDraft(USER, LECTURE);

  assert.equal(readDraft(OTHER), null);
  assert.equal(storage.store.has(DRAFT_KEY), false, "nothing written to a browser-wide key");
});

test("no user means no write, rather than a write everyone can read", () => {
  // The session resolves a beat after this screen mounts. A draft saved in that
  // beat has no owner, and the shared key is the whole bug.
  persistDraft(null, LECTURE);
  persistDraft(undefined, LECTURE);

  assert.equal(storage.store.size, 0);
  assert.equal(readDraft(null), null);
});

test("clearing the draft removes the key instead of storing an empty one", () => {
  persistDraft(USER, LECTURE);
  persistDraft(USER, "  ");

  assert.equal(storage.store.has(MINE), false);
  assert.equal(readDraft(USER), null);
});

test("storage being off costs the autosave, not the recording", () => {
  // Private mode, a blocked third-party context, a full disk. The transcript on
  // screen is unaffected and the student is told nothing, because there is
  // nothing they could do — but neither call may throw into the recognition
  // event handler that made it.
  storage.fail(/./);
  assert.doesNotThrow(() => persistDraft(USER, LECTURE));
  assert.doesNotThrow(() => readDraft(USER));
});

test("the copy is written before the original is removed", () => {
  // Ordering is the fix, and the tests above only see it through a stub. This
  // reads the source, so reversing the two lines fails here even if someone
  // reworks how the failure is simulated.
  const src = readFileSync(join(import.meta.dirname, "..", "lib/notes-draft.ts"), "utf8");
  const body = src.slice(src.indexOf("function claimLegacyDraft"));
  const set = body.indexOf("localStorage.setItem");
  const remove = body.indexOf("localStorage.removeItem");
  assert.ok(set > 0 && remove > 0, "claimLegacyDraft stopped doing both");
  assert.ok(set < remove, "the legacy key is removed before its copy is written");
});

test("the notes screen owns no storage of its own", () => {
  // Three call sites for one key, in a 600-line component, is how the ordering
  // bug got in. The module above is the only thing that touches it now.
  const page = readFileSync(join(import.meta.dirname, "..", "app/notes/page.tsx"), "utf8");
  assert.equal(/\b(local|session)Storage\b/.test(page), false);
});
