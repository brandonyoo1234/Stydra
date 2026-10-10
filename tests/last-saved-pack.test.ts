/**
 * A pack just built stays reachable on /upload after a reload or Back.
 *
 * Once a pack was saved, /upload held nothing about it: the device copy is
 * cleared when the id comes back, and arrival restores only a pack that is not
 * saved. A pull-to-refresh on the finished pack, a webview reload, or Back out
 * of the first study session opened the screen on an empty notes box with
 * Generate greyed out — which reads as "your pack is gone" to somebody who made
 * their first one a minute ago. lib/last-saved-pack.ts keeps a marker in the
 * tab (id, title, account, time), and the screen draws one row from it.
 *
 * Pinned here: the marker comes back for the account that saved the pack and
 * for nobody else (it is kept under that account's own key); after half an hour it is not offered; clearing removes it;
 * a store that throws, keeps nothing or holds something else degrades to no
 * row; the row is never drawn beside a pack on screen, arriving, or held
 * unsaved; and a pack deleted or renamed on its own page is not misdescribed.
 *
 * And the page is held to it by source, because this suite has no DOM: every
 * place a save lands writes the marker, a new run takes the row down and a run
 * that brings no pack puts it back with the marker untouched, the row sits in
 * the empty-form view with a working Start studying link, and its dismiss
 * removes the marker as well as the row.
 *
 * And the row is on screen at the FIRST paint, not after the account read: it
 * used to be inserted above a form already painted, which moved the heading
 * 130 px (206 px in Sinhala at 320 px) once the auth server answered. The
 * account is read off the device for that one frame — the session supabase-js
 * stores — and the auth server's answer then confirms the row or removes it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  writeLastSavedPack, readLastSavedPack, clearLastSavedPack, lastSavedRowOnArrival, lastSavedAfterLookup,
  localSessionUid, lastSavedAtFirstPaint, lastSavedForAccount, lastSavedAfterRun,
  LAST_SAVED_PACK_KEY, LAST_SAVED_PACK_MAX_AGE_MS, type LastSavedPack,
} from "../lib/last-saved-pack";
import { scopedKey } from "../lib/user-scope";
import { LOCALES } from "../lib/i18n/config";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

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

const ALICE = "0b6f1d0e-1111-4c2a-9a55-aaaaaaaaaaaa";
const BOB = "7c2e9f3a-2222-4d1b-8b66-bbbbbbbbbbbb";
const NOW = Date.UTC(2026, 9, 2, 12, 0, 0);
const KEY_ALICE = scopedKey(LAST_SAVED_PACK_KEY, ALICE)!;

// ── The marker ───────────────────────────────────────────────────────────────

test("a saved pack's marker comes back for the account that saved it", () => {
  const storage = memoryStorage();
  assert.equal(writeLastSavedPack(ALICE, 412, "Enzymes, week 3", { storage, now: NOW }), true);
  assert.deepEqual(
    readLastSavedPack(ALICE, { storage, now: NOW + 60_000 }),
    { uid: ALICE, packId: 412, title: "Enzymes, week 3", at: NOW },
  );
  // Reading it does not spend it: a second reload finds the row again.
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW + 120_000 })?.packId, 412);
});

test("another account on the same tab reads nothing", () => {
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "Enzymes, week 3", { storage, now: NOW });
  assert.equal(readLastSavedPack(BOB, { storage, now: NOW + 1000 }), null);
  // Kept under the account's own key, like every other piece of one student's
  // state, and under nothing a second account would read.
  assert.notEqual(storage.getItem(KEY_ALICE), null);
  assert.equal(storage.length, 1);
  assert.equal(storage.getItem(LAST_SAVED_PACK_KEY), null);
  // Each account has its own last pack; neither write disturbs the other.
  writeLastSavedPack(BOB, 77, "Mitosis", { storage, now: NOW + 2000 });
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW + 3000 })?.packId, 412);
  assert.equal(readLastSavedPack(BOB, { storage, now: NOW + 3000 })?.packId, 77);
  clearLastSavedPack(BOB, { storage });
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW + 3000 })?.packId, 412);
});

test("a marker that names somebody else is removed unread, wherever it was found", () => {
  const storage = memoryStorage();
  storage.setItem(KEY_ALICE, JSON.stringify({ uid: BOB, packId: 77, title: "Mitosis", at: NOW }));
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW }), null);
  assert.equal(storage.length, 0);
});

test("no account reads nothing and writes nothing", () => {
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "Enzymes", { storage, now: NOW });
  assert.equal(readLastSavedPack(null, { storage, now: NOW }), null);
  assert.equal(readLastSavedPack(undefined, { storage, now: NOW }), null);
  // The session had not resolved: Alice's marker is not thrown away on that.
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW })?.packId, 412);
  const empty = memoryStorage();
  assert.equal(writeLastSavedPack(null, 412, "Enzymes", { storage: empty, now: NOW }), false);
  assert.equal(empty.length, 0);
});

test("after half an hour the marker is not offered, and is removed", () => {
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "Enzymes", { storage, now: NOW });
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW + LAST_SAVED_PACK_MAX_AGE_MS })?.packId, 412);
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW + LAST_SAVED_PACK_MAX_AGE_MS + 1 }), null);
  assert.equal(storage.getItem(KEY_ALICE), null);
  assert.equal(LAST_SAVED_PACK_MAX_AGE_MS, 30 * 60 * 1000);
});

test("a marker from a clock that has since gone backwards is not offered", () => {
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "Enzymes", { storage, now: NOW });
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW - 5000 }), null);
});

test("clearing removes it", () => {
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "Enzymes", { storage, now: NOW });
  clearLastSavedPack(ALICE, { storage });
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW }), null);
  assert.equal(storage.length, 0);
  // No account, nothing to clear — and nothing thrown.
  writeLastSavedPack(ALICE, 412, "Enzymes", { storage, now: NOW });
  clearLastSavedPack(null, { storage });
  assert.equal(storage.length, 1);
});

test("a later save replaces the earlier marker: there is one last pack per tab", () => {
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "Enzymes", { storage, now: NOW });
  writeLastSavedPack(ALICE, 413, "Mitosis", { storage, now: NOW + 1000 });
  assert.deepEqual(readLastSavedPack(ALICE, { storage, now: NOW + 2000 }), { uid: ALICE, packId: 413, title: "Mitosis", at: NOW + 1000 });
});

test("only a real row id is remembered", () => {
  const storage = memoryStorage();
  for (const id of [0, -1, 1.5, Number.NaN, null, undefined]) {
    assert.equal(writeLastSavedPack(ALICE, id as number, "Enzymes", { storage, now: NOW }), false, String(id));
  }
  assert.equal(storage.length, 0);
});

test("what is under the key but is not a marker reads as nothing and is removed", () => {
  const bad = [
    "not json", "null", "[]", "42", "\"a string\"",
    JSON.stringify({ uid: ALICE, packId: "412", title: "x", at: NOW }),
    JSON.stringify({ uid: ALICE, packId: 412, title: "x", at: "now" }),
    JSON.stringify({ uid: ALICE, packId: -3, title: "x", at: NOW }),
    JSON.stringify({ packId: 412, title: "x", at: NOW }),
  ];
  for (const raw of bad) {
    const storage = memoryStorage();
    storage.setItem(KEY_ALICE, raw);
    assert.equal(readLastSavedPack(ALICE, { storage, now: NOW }), null, raw);
    assert.equal(storage.getItem(KEY_ALICE), null, raw);
  }
  // A title that is not a string is an untitled pack, not a reason to hide a saved one.
  const storage = memoryStorage();
  storage.setItem(KEY_ALICE, JSON.stringify({ uid: ALICE, packId: 412, title: { a: 1 }, at: NOW }));
  assert.deepEqual(readLastSavedPack(ALICE, { storage, now: NOW }), { uid: ALICE, packId: 412, title: "", at: NOW });
});

test("a store that throws degrades to no row, and never throws at the caller", () => {
  const boom = () => { throw new Error("SecurityError"); };
  const storage = { getItem: boom, setItem: boom, removeItem: boom };
  assert.equal(writeLastSavedPack(ALICE, 412, "Enzymes", { storage, now: NOW }), false);
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW }), null);
  assert.doesNotThrow(() => clearLastSavedPack(ALICE, { storage }));
});

test("a store that takes the write and keeps nothing answers false", () => {
  const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  assert.equal(writeLastSavedPack(ALICE, 412, "Enzymes", { storage, now: NOW }), false);
});

test("no store at all — a server render, a blocked context — is no row", () => {
  assert.equal(writeLastSavedPack(ALICE, 412, "Enzymes", { storage: null, now: NOW }), false);
  assert.equal(readLastSavedPack(ALICE, { storage: null, now: NOW }), null);
  assert.doesNotThrow(() => clearLastSavedPack(ALICE, { storage: null }));
  // And with nothing handed in, off a browser: there is no sessionStorage here.
  const had = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  try {
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw new Error("blocked"); } });
    assert.equal(writeLastSavedPack(ALICE, 412, "Enzymes"), false);
    assert.equal(readLastSavedPack(ALICE), null);
    assert.doesNotThrow(() => clearLastSavedPack(ALICE));
  } finally {
    if (had) Object.defineProperty(globalThis, "sessionStorage", had);
    else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  }
});

test("left to itself it uses the tab's sessionStorage, not localStorage", () => {
  const tab = memoryStorage();
  const device = memoryStorage();
  const hadS = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const hadL = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "sessionStorage", { value: tab, configurable: true, writable: true });
    Object.defineProperty(globalThis, "localStorage", { value: device, configurable: true, writable: true });
    assert.equal(writeLastSavedPack(ALICE, 412, "Enzymes"), true);
    assert.notEqual(tab.getItem(KEY_ALICE), null);
    assert.equal(device.length, 0);
    assert.equal(readLastSavedPack(ALICE)?.packId, 412);
    clearLastSavedPack(ALICE);
    assert.equal(tab.length, 0);
  } finally {
    for (const [name, had] of [["sessionStorage", hadS], ["localStorage", hadL]] as const) {
      if (had) Object.defineProperty(globalThis, name, had);
      else delete (globalThis as Record<string, unknown>)[name];
    }
  }
});

test("a very long title is bounded, so the marker stays a marker", () => {
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "x".repeat(5000), { storage, now: NOW });
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW })?.title.length, 200);
});

// ── When the row is drawn ────────────────────────────────────────────────────

const MARKER: LastSavedPack = { uid: ALICE, packId: 412, title: "Enzymes, week 3", at: NOW };

test("the row is for an empty form: never beside a pack on screen, arriving, or held unsaved", () => {
  const empty = { marker: MARKER, unsavedHeld: false, onScreen: false, streaming: false };
  assert.equal(lastSavedRowOnArrival(empty), MARKER);
  assert.equal(lastSavedRowOnArrival({ ...empty, unsavedHeld: true }), null);
  assert.equal(lastSavedRowOnArrival({ ...empty, onScreen: true }), null);
  assert.equal(lastSavedRowOnArrival({ ...empty, streaming: true }), null);
  assert.equal(lastSavedRowOnArrival({ ...empty, marker: null }), null);
});

test("a run that brought nothing puts the row back; a run that brought a pack does not", () => {
  // Refused (429, a spent quota), an overloaded provider, a stream that dropped
  // before its first card: the form is back, and so is the row.
  assert.equal(lastSavedAfterRun({ marker: MARKER, arrived: false, unsavedHeld: false }), MARKER);
  // Part of a pack on screen, held unsaved, or a whole one whose save failed.
  assert.equal(lastSavedAfterRun({ marker: MARKER, arrived: true, unsavedHeld: true }), null);
  assert.equal(lastSavedAfterRun({ marker: MARKER, arrived: false, unsavedHeld: true }), null);
  // A saved run: its pack is on screen and the marker is its own by now.
  assert.equal(lastSavedAfterRun({ marker: { ...MARKER, packId: 413 }, arrived: true, unsavedHeld: false }), null);
  // Nothing was saved here before the run either.
  assert.equal(lastSavedAfterRun({ marker: null, arrived: false, unsavedHeld: false }), null);
});

test("a failed run leaves the marker where a reload finds it; a saved run names the new pack", () => {
  // The run as the screen makes it: nothing is removed at the start, the row is
  // decided from the tab again at the end, and only a save writes.
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "Enzymes, week 3", { storage, now: NOW });
  const afterRun = (arrived: boolean, unsavedHeld: boolean, now: number) =>
    lastSavedAfterRun({ marker: readLastSavedPack(ALICE, { storage, now }), arrived, unsavedHeld });

  // A 429 a minute later.
  assert.equal(afterRun(false, false, NOW + 60_000)?.packId, 412);
  // A stream cut midway: no row beside the half pack, and the marker still there
  // for the reload after it is saved or thrown away.
  assert.equal(afterRun(true, true, NOW + 120_000), null);
  assert.equal(readLastSavedPack(ALICE, { storage, now: NOW + 120_000 })?.packId, 412);
  // Then one that saves.
  writeLastSavedPack(ALICE, 413, "Enzymes, week 4", { storage, now: NOW + 180_000 });
  assert.equal(afterRun(true, false, NOW + 180_000), null);
  assert.deepEqual(readLastSavedPack(ALICE, { storage, now: NOW + 181_000 }),
    { uid: ALICE, packId: 413, title: "Enzymes, week 4", at: NOW + 180_000 });
  // Half an hour is still half an hour: a failed run does not renew it.
  assert.equal(afterRun(false, false, NOW + 180_000 + LAST_SAVED_PACK_MAX_AGE_MS + 1), null);
});

test("a pack deleted on its own page is not called saved; a failed read changes nothing", () => {
  assert.equal(lastSavedAfterLookup(MARKER, null), null);
  assert.equal(lastSavedAfterLookup(MARKER, undefined), MARKER);
  assert.equal(lastSavedAfterLookup(MARKER, { id: 412, title: "Enzymes, week 3" }), MARKER);
});

test("a pack renamed on its own page is shown under the name it has now", () => {
  assert.deepEqual(lastSavedAfterLookup(MARKER, { id: 412, title: "Enzymes (final)" }), { ...MARKER, title: "Enzymes (final)" });
  // A row with no usable title keeps the one the device has.
  assert.equal(lastSavedAfterLookup(MARKER, { id: 412, title: "  " }), MARKER);
  assert.equal(lastSavedAfterLookup(MARKER, { id: 412 }), MARKER);
});

// ── The first paint ──────────────────────────────────────────────────────────

const SESSION_KEY = "sb-abcdefghijklmnopqrst-auth-token";
const session = (uid: string) => JSON.stringify({ access_token: "a.b.c", refresh_token: "r", user: { id: uid, email: "x@example.test" } });

function deviceWith(entries: Record<string, string>): Storage {
  const device = memoryStorage();
  for (const [k, v] of Object.entries(entries)) device.setItem(k, v);
  return device;
}

test("the account for the first paint is read off the device's own session", () => {
  assert.equal(localSessionUid(deviceWith({ "stydra-lang": "si", [SESSION_KEY]: session(ALICE) })), ALICE);
  // Nobody signed in, and nothing to read with.
  assert.equal(localSessionUid(deviceWith({ "stydra-lang": "si" })), null);
  assert.equal(localSessionUid(null), null);
});

test("anything short of one readable session is nobody", () => {
  // Not the PKCE verifier beside the session, and not a chunk of one.
  assert.equal(localSessionUid(deviceWith({ [`${SESSION_KEY}-code-verifier`]: session(ALICE) })), null);
  assert.equal(localSessionUid(deviceWith({ [`${SESSION_KEY}.0`]: session(ALICE) })), null);
  // Not a key of this app's that happens to hold a user.
  assert.equal(localSessionUid(deviceWith({ "stydra-profile": session(ALICE) })), null);
  for (const raw of ["not json", "null", "[]", "{}", JSON.stringify({ user: null }), JSON.stringify({ user: { id: 7 } }), JSON.stringify({ user: { id: "" } })]) {
    assert.equal(localSessionUid(deviceWith({ [SESSION_KEY]: raw })), null, raw);
  }
  // Two projects' sessions naming two accounts: the device does not say which.
  assert.equal(localSessionUid(deviceWith({ [SESSION_KEY]: session(ALICE), "sb-other-auth-token": session(BOB) })), null);
  // Naming the same one, it does — and a broken entry beside a good one is skipped.
  assert.equal(localSessionUid(deviceWith({ [SESSION_KEY]: session(ALICE), "sb-other-auth-token": session(ALICE) })), ALICE);
  assert.equal(localSessionUid(deviceWith({ "sb-other-auth-token": "not json", [SESSION_KEY]: session(BOB) })), BOB);
  // A store that will not be read.
  const boom = () => { throw new Error("SecurityError"); };
  assert.equal(localSessionUid({ get length(): number { return boom(); }, key: boom, getItem: boom }), null);
  assert.equal(localSessionUid({ length: 1, key: () => SESSION_KEY, getItem: boom }), null);
});

test("the first paint draws the row for the account the device holds, with no account read", () => {
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "Enzymes, week 3", { storage, now: NOW });
  const local = deviceWith({ [SESSION_KEY]: session(ALICE) });
  assert.deepEqual(
    lastSavedAtFirstPaint({ local, storage, now: NOW + 60_000 }),
    { uid: ALICE, packId: 412, title: "Enzymes, week 3", at: NOW },
  );
  // The same clock as every other read: past half an hour there is no row.
  assert.equal(lastSavedAtFirstPaint({ local, storage, now: NOW + LAST_SAVED_PACK_MAX_AGE_MS + 1 }), null);
});

test("the first paint shows nobody another account's pack", () => {
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "Enzymes, week 3", { storage, now: NOW });
  // Bob signed in on the tab Alice saved in: his key is empty.
  assert.equal(lastSavedAtFirstPaint({ local: deviceWith({ [SESSION_KEY]: session(BOB) }), storage, now: NOW }), null);
  // Signed out, or a device that does not say: no row, and Alice's marker is left alone.
  assert.equal(lastSavedAtFirstPaint({ local: deviceWith({}), storage, now: NOW }), null);
  assert.equal(lastSavedAtFirstPaint({ local: null, storage, now: NOW }), null);
  assert.notEqual(storage.getItem(KEY_ALICE), null);
});

test("the first paint draws no row over a pack that is about to be put back", () => {
  const storage = memoryStorage();
  writeLastSavedPack(ALICE, 412, "Enzymes, week 3", { storage, now: NOW });
  const local = deviceWith({ [SESSION_KEY]: session(ALICE) });
  const asked: string[] = [];
  assert.equal(lastSavedAtFirstPaint({ local, storage, now: NOW, unsavedHeld: (uid) => { asked.push(uid); return true; } }), null);
  assert.deepEqual(asked, [ALICE]);
  assert.equal(lastSavedAtFirstPaint({ local, storage, now: NOW, unsavedHeld: () => false })?.packId, 412);
  // A read of the held pack that throws is treated as one held: no row for a frame.
  assert.equal(lastSavedAtFirstPaint({ local, storage, now: NOW, unsavedHeld: () => { throw new Error("blocked"); } }), null);
  // With no marker the held pack is not read at all.
  const none: string[] = [];
  lastSavedAtFirstPaint({ local, storage: memoryStorage(), now: NOW, unsavedHeld: (uid) => { none.push(uid); return false; } });
  assert.deepEqual(none, []);
});

test("the row drawn at first paint stays only for the account the auth server names", () => {
  assert.equal(lastSavedForAccount(MARKER, ALICE), MARKER);
  assert.equal(lastSavedForAccount(MARKER, BOB), null);
  assert.equal(lastSavedForAccount(MARKER, null), null);
  assert.equal(lastSavedForAccount(MARKER, undefined), null);
  assert.equal(lastSavedForAccount(null, ALICE), null);
});

// ── The page, by source ──────────────────────────────────────────────────────

const page = withoutComments(readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8"));
const flat = page.replace(/\s+/g, " ");

test("every place a save lands writes the marker", () => {
  // The first save: the insert's own id, under the title the row was sent with.
  assert.match(flat, /setPackId\(savedData\.id\); clearUnsavedPack\(uid\); writeLastSavedPack\(uid, savedData\.id, pack\.title\);/);
  // Save again — a row written now or one found in the library (`once.adopted`).
  assert.match(flat, /\} else \{ clearUnsavedPack\(uid\); setPackId\(once\.id\); writeLastSavedPack\(uid, once\.id, row\.title\);/);
  // Arrival, when the insert a held copy was waiting on turns out to have landed.
  assert.match(flat, /clearUnsavedPack\(uid\); writeLastSavedPack\(uid, arriving\.savedAs, shownTitle\); trackFirstPack\(uid\); setPackId\(arriving\.savedAs\);/);
  assert.equal(page.match(/writeLastSavedPack\(/g)?.length, 3);
});

test("the first save writes it only for a run the screen is still on", () => {
  // An abandoned run's pack is not this screen's any more: the marker is the
  // newer run's to write, or stays the pack that was saved before both.
  const at = flat.indexOf("writeLastSavedPack(uid, savedData.id, pack.title)");
  const guard = flat.lastIndexOf("if (!abandoned()) {", at);
  assert.ok(guard > 0 && at - guard < 120, "the write sits directly inside `if (!abandoned())`");
});

test("a new run takes the row down before it streams, and leaves the marker in the tab", () => {
  const start = flat.match(/const abandoned = \(\) => run !== runSeq\.current;(.{0,400}?)setStreaming\(true\);/);
  assert.ok(start, "the run's start, from its `abandoned` to the streaming flag");
  assert.match(start[1], / setLastSaved\(null\); /);
  // Removing it here is what left a refused or failed run with no row and
  // nothing for a reload to read.
  assert.doesNotMatch(start[1], /clearLastSavedPack/);
  // The two that remain: the library says the pack is gone, and the dismiss.
  assert.equal(page.match(/clearLastSavedPack\(/g)?.length, 2);
  assert.match(flat, /if \(now === null && readLastSavedPack\(uid\)\?\.packId === justSaved\.packId\) clearLastSavedPack\(uid\);/);
  assert.match(flat, /onClick=\{\(\) => \{ clearLastSavedPack\(lastSaved\.uid\); setLastSaved\(null\); \}\}/);
});

test("every way out of a run decides the row again: the refusals, the catch and a save alike", () => {
  // In the `finally`, so the quota refusal that returns from inside the `try`
  // is covered along with every throw; from the tab's marker as it is now, so
  // a save made by this run is the one read; and never for a run the screen
  // has walked away from.
  assert.match(flat, /\} finally \{ window\.clearInterval\(beat\); if \(liveRun\.current === run\) liveRun\.current = null; setStreaming\(false\); if \(!abandoned\(\)\) \{ setLastSaved\(lastSavedAfterRun\(\{ marker: readLastSavedPack\(uid\), arrived: acc\.steps\.length > 0 \|\| acc\.concepts\.length > 0 \|\| acc\.cards\.length > 0, unsavedHeld: unsaved\.current !== null, \}\)\); \} \} \}/);
  // The refusal is a `return` inside that `try`, not a path of its own.
  const refusal = flat.indexOf('if (!r.ok && r.code === "quota_packs_free") { setError(message, "free"); setStreaming(false); return; }');
  const finallyAt = flat.indexOf("setStreaming(false); if (!abandoned()) { setLastSaved(lastSavedAfterRun(");
  const startAt = flat.indexOf("const abandoned = () => run !== runSeq.current;");
  assert.ok(startAt > 0 && refusal > startAt && finallyAt > refusal, "run start, then the refusal, then the finally");
  assert.equal(page.match(/lastSavedAfterRun\(/g)?.length, 1);
});

test("arrival reads the marker for this account and offers it only over an empty form", () => {
  assert.match(flat, /lastSavedRowOnArrival\(\{ marker: readLastSavedPack\(uid\), unsavedHeld: lost !== null, streaming: arrived\.streaming, onScreen: /);
  // Set whether or not there is one: a row the first render drew that this
  // arrival does not offer comes down.
  assert.match(flat, /\}\); setLastSaved\(justSaved\); if \(justSaved !== null\) \{ void supabase\.from\("packs"\)/);
  // Nothing else puts a row on screen: not a save, not New pack. The six are
  // the account check, this, the library's answer, a new run's start, its end
  // and the dismiss.
  assert.equal(page.match(/setLastSaved\(/g)?.length, 6);
});

test("the row is in the first render, not inserted above a form already painted", () => {
  // From an effect or from the account read, the empty form painted first and
  // the row then pushed the heading, the notes box and Generate down by its
  // own height: 130 px at 390x844, 206 px in Sinhala at 320x568.
  assert.match(
    flat,
    /const \[lastSaved, setLastSaved\] = useState<LastSavedPack \| null>\(\(\) => lastSavedAtFirstPaint\(\{ unsavedHeld: \(uid\) => restorableUnsavedPack\(\{ pack: readUnsavedPack\(uid\), streaming: false, onScreen: false, now: Date\.now\(\), \}\) !== null, \}\), \);/,
  );
  // Read with the device's own stores: the page hands in nothing that would
  // make it wait, and no storage of its own choosing.
  assert.equal(page.match(/lastSavedAtFirstPaint\(/g)?.length, 1);
});

test("the auth server's answer takes the first-paint row down for anybody else, signed out included", () => {
  // Ahead of the early return for no account, or a signed-out arrival keeps it.
  assert.match(
    flat,
    /const carriedTopic = carry\.forUser\(uid\); setLastSaved\(\(shown\) => lastSavedForAccount\(shown, uid\)\); if \(!uid\) return;/,
  );
});

test("the library is asked for that row by id and owner, and only its id and title", () => {
  assert.match(flat, /\.from\("packs"\)\.select\("id, title"\)\.eq\("id", justSaved\.packId\)\.eq\("user_id", uid\)\.maybeSingle\(\)/);
  assert.match(flat, /lastSavedAfterLookup\(justSaved, error \? undefined : data\)/);
});

test("the row is drawn in the empty-form view, with Start studying, Open pack and a dismiss", () => {
  const form = flat.indexOf("{!hasContent && !streaming && ( <>");
  const row = flat.indexOf("{lastSaved && (");
  const heading = flat.indexOf('{t("upload.heading")}');
  assert.ok(form > 0 && row > form && row < heading, "inside the form view, above its heading");
  const jsx = flat.slice(row, heading);
  assert.match(jsx, /t\("upload\.savedRow", \{ title: lastSaved\.title \|\| t\("upload\.untitledPack"\) \}\)/);
  assert.match(jsx, /href=\{`\/pack\/\$\{lastSaved\.packId\}\?study=1`\}[^>]*> \{t\("pack\.startStudying"\)\}/);
  assert.match(jsx, /href=\{`\/pack\/\$\{lastSaved\.packId\}`\}[^>]*> \{t\("upload\.savedRowOpen"\)\}/);
  assert.match(jsx, /aria-label=\{t\("common\.dismiss"\)\} onClick=\{\(\) => \{ clearLastSavedPack\(lastSaved\.uid\); setLastSaved\(null\); \}\}/);
});

test("the row is brought to the top of the screen when it is drawn, once", () => {
  // A reload or Back restores the scroll the pack was read at; at 320x568 that
  // left the row above the top edge and the empty notes box on screen.
  assert.match(flat, /<div data-last-saved-pack ref=\{showFromTop\}/);
  // And the browser is told not to put the old scroll back while the row is
  // up: the row mounts in the first render now, which on a reload is before
  // the browser restores the scroll, and at 320x568 that restore left the row
  // 328 px above the top edge. Handed back when the row goes.
  assert.match(
    flat,
    /function showFromTop\(row: HTMLElement \| null\): void \{ try \{ window\.history\.scrollRestoration = row \? "manual" : "auto"; \} catch \{ \} if \(row\) window\.scrollTo\(0, 0\); \}/,
  );
  // Declared outside the component, so it runs on mount and not on every render.
  assert.ok(flat.indexOf("function showFromTop(") < flat.indexOf("function UploadForm("));
});

test("every control in the row is 44px tall", () => {
  const row = flat.indexOf("{lastSaved && (");
  const jsx = flat.slice(row, flat.indexOf('{t("upload.heading")}'));
  // Each control, from its opening tag to its closing one (an arrow function in
  // onClick has a `>` of its own, so the tag cannot be cut at the first one).
  const controls = jsx.match(/<(Link|button)\b.*?<\/\1>/g) ?? [];
  assert.equal(controls.length, 3);
  for (const c of controls) assert.match(c, /className="[^"]*(?<![\w-])(?:min-h-11|h-11)(?![\w-])[^"]*"/, c);
});

test("the row's words exist in every locale and carry the title", async () => {
  for (const locale of LOCALES) {
    const mod = await import(`../lib/i18n/dictionaries/${locale}.ts`);
    const upload = (mod.default ?? mod[locale]).upload as Record<string, unknown>;
    assert.equal(typeof upload.savedRow, "string", locale);
    assert.match(upload.savedRow as string, /\{title\}/, locale);
    assert.ok((upload.savedRowOpen as string)?.length > 0, locale);
  }
});
