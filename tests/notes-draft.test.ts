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
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { withoutComments } from "./strip-comments";

const PAGE = () =>
  withoutComments(readFileSync(join(import.meta.dirname, "..", "app/notes/page.tsx"), "utf8"));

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
  // screen is unaffected — neither call may throw into the recognition event
  // handler that made it, because a throw there ends the transcription and the
  // lecture is still going on. The student is told, but by the screen reading
  // the answer below, not by an exception thrown up through the microphone.
  storage.fail(/./);
  assert.doesNotThrow(() => persistDraft(USER, LECTURE));
  assert.doesNotThrow(() => readDraft(USER));
});

test("a write that was refused says so instead of returning quietly", () => {
  // The whole point of the return value. Silence here is a student closing a
  // tab they were told was safe, holding the only copy of a lecture that
  // happened once.
  storage.fail(/./);

  assert.equal(persistDraft(USER, LECTURE), false);
  assert.equal(storage.store.has(MINE), false, "and nothing was stored, which is the fact it reports");
});

test("a write that landed says so", () => {
  assert.equal(persistDraft(USER, LECTURE), true);
  assert.equal(storage.store.get(MINE), LECTURE);
});

test("clearing counts as storage holding what it was handed", () => {
  // An empty transcript asks for the key to be gone, and a gone key is that
  // request honoured. Answering false here would put a warning about losing a
  // lecture on a screen with no lecture on it.
  persistDraft(USER, LECTURE);

  assert.equal(persistDraft(USER, "  "), true);
  assert.equal(storage.store.has(MINE), false);
});

test("no account to key the draft to is a refused write, not a silent one", () => {
  // The session resolves a beat after this screen mounts, and on /notes — which
  // has no auth gate — it may never resolve at all. Either way the words on
  // screen are the only copy, which is the same fact as a full disk.
  assert.equal(persistDraft(null, LECTURE), false);
  assert.equal(persistDraft(undefined, LECTURE), false);
});

test("a disk that frees up is a draft that saves again", () => {
  // The warning this drives has to come back down. Quota is shared with every
  // other key this app writes — see lib/store-sweep.ts — so "full" is a state
  // the app itself can leave, mid-lecture, without a reload.
  storage.fail(/./);
  assert.equal(persistDraft(USER, LECTURE), false);

  storage.fail(null);
  assert.equal(persistDraft(USER, LECTURE), true);
  assert.equal(storage.store.get(MINE), LECTURE);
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

/*
 * The answer above is only worth returning if the screen reads it. Below is the
 * half of this contract that lives in the page: five places write the draft,
 * and every one of them has to leave the screen telling the truth about whether
 * the lecture is backed up. There is no DOM here, so the wiring is read.
 */

test("every write to the draft goes through the one place that reads the answer", () => {
  // Five call sites, one of them inside a speech-recognition handler firing
  // every few seconds. A sixth that called persistDraft directly would save
  // fine and leave the warning saying whatever it said last — which on this
  // screen means "your lecture is safe" while it isn't.
  const page = PAGE();
  const calls = [...page.matchAll(/persistDraft\(/g)].map((m) => m.index!);
  const body = page.indexOf("function keepDraft(");
  assert.ok(body > 0, "the one writer was renamed");
  const end = page.indexOf("\n  }", body);
  const inside = calls.filter((at) => at > body && at < end);
  assert.equal(inside.length, 1, "keepDraft stopped writing the draft");
  assert.equal(calls.length, 1, "persistDraft is called somewhere that never reads the answer");
  // And it sets the warning from the answer it got, not from a constant. This
  // is two lines of a client component, so there is nothing to import and call;
  // what a test can still see is that the flag descends from the return value.
  const keep = page.slice(body, end);
  const answer = /const (\w+) = persistDraft\(/.exec(keep);
  assert.ok(answer, "keepDraft stopped keeping the answer");
  assert.match(
    keep,
    new RegExp(`setBackupFailed\\(!${answer[1]}\\b`),
    "the warning is set from something other than whether the write landed",
  );
  // A failed clear is not a lecture at risk — there is nothing left to lose,
  // and a warning over an empty screen is noise on the one screen where a
  // warning has to mean something.
  assert.match(keep, /text\.trim\(\)\.length > 0/, "an empty transcript warns about losing itself");
  // And the writes really do come here: the appender that runs every few
  // seconds, the two that clear on a finished pack, and the trim.
  assert.equal(
    [...page.matchAll(/(?<!function )\bkeepDraft\(/g)].length,
    5,
    "a draft write was added or dropped — check the new one leaves the screen honest",
  );
});

test("the screen stops promising a backup while the backup is failing", () => {
  // The sentence is "Saved on this device as you speak, so a refresh won't lose
  // it", and it was printed unconditionally under a transcript that might exist
  // nowhere but this tab. Whatever else that paragraph does, it may not say
  // that while the write is being refused.
  const page = PAGE();
  const at = page.indexOf('id="notes-transcript-hint"');
  assert.ok(at > 0, "the hint paragraph was renamed — the promise moved with it");
  const hint = page.slice(at, page.indexOf("</p>", at));
  assert.match(hint, /t\("live\.autosaved"\)/, "the promise left this paragraph");
  const promise = hint.indexOf('t("live.autosaved")');
  const guard = hint.indexOf("backupFailed");
  assert.ok(guard > 0 && guard < promise, "the promise is printed without checking the write");
});

test("the failed write is announced rather than left to be noticed", () => {
  // During a lecture nobody is watching this panel — they are listening, and
  // the phone is face down. A warning that has to be looked at to be seen is
  // read after the tab is closed.
  const page = PAGE();
  const at = page.indexOf("{backupFailed && (");
  assert.ok(at > 0, "the warning is gone");
  const block = page.slice(at, page.indexOf("\n                )}", at));
  assert.match(block, /role="alert"/, "the warning waits to be looked at");
  assert.match(block, /t\("live\.notAutosaved"\)/, "the warning is not translated");
  assert.doesNotMatch(block, /"[A-Z][a-z]+ [a-z]+ [a-z]+/, "an English sentence is spelled into the JSX");
});

test("the warning comes with a way out of the tab", () => {
  // A warning about a lecture you are about to lose, with nothing to press, is
  // the loss said earlier.
  const page = PAGE();
  const at = page.indexOf("{backupFailed && (");
  const block = page.slice(at, page.indexOf("\n                )}", at));
  assert.match(block, /<button onClick=\{copyTranscript\}/, "nothing to press");
  assert.match(block, /t\("live\.copyTranscript"\)/);
  // Copy, not download: this is a phone in a lecture hall, and a .txt in the
  // downloads folder is harder to find again than the notes app it is going to
  // be pasted into.
  const copy = page.indexOf("async function copyTranscript()");
  assert.ok(copy > 0, "the copy button's handler is gone");
  const fn = page.slice(copy, page.indexOf("\n  }", copy));
  // From the ref, not from `transcript`: a phrase the microphone resolved
  // between the last render and the press belongs in what gets copied.
  assert.match(fn, /copyText\(transcriptRef\.current\)/, "the copy can be a render behind the lecture");
});

test("the two new sentences exist in every language, translated", async () => {
  for (const key of ["live.notAutosaved", "live.copyTranscript"]) {
    await loadDictionary("en");
    const english = translate("en", key);
    for (const locale of LOCALES) {
      await loadDictionary(locale);
      const out = translate(locale, key);
      assert.notEqual(out, key, `${locale} has no ${key}`);
      assert.ok(out.trim().length > 0, `${locale} ${key} is blank`);
      // The warning is announced, so a placeholder left in would be read out as
      // a brace and a word to someone who cannot see the screen.
      assert.doesNotMatch(out, /\{\w+\}/, `${locale} ${key} takes a variable nothing supplies`);
      if (locale !== "en") {
        assert.notEqual(out, english, `${locale} ${key} was copied from English rather than translated`);
      }
    }
  }
});
