/**
 * Taking back the room, without taking anybody else's.
 *
 * A sweep is a delete loop over keys nobody authored: the names come out of the
 * store rather than out of the source, and on the shared school computer this
 * app is built for, some of them are the other student's. So the cases that
 * matter here are not "does it remove the dead one". They are the four ways a
 * walk like this quietly does damage — taking a key that belongs to somebody
 * else, taking one that is still in use, skipping half of what it was asked for
 * because it deleted while it walked, and reaching outside the prefix it was
 * given — plus the two ways it can be handed a store that fights back.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { sweepScoped } from "../lib/store-sweep";
import { SCOPE, scopedKey } from "../lib/user-scope";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Two students who share a computer. Real UUID shape: hyphens, no "::". */
const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
/**
 * A third whose id starts with the first's.
 *
 * Not something Supabase issues — every id it hands out is a UUID, and one
 * fixed-length string cannot begin with another. It is here because the rule
 * this file is about is "this account's own", and the cheap way to spell that
 * over a key read out of storage is "the id appears in it somewhere", which is
 * a different rule that happens to agree while the ids are all one length.
 */
const CAROL = `${ALICE}-9`;

/** Not one of the app's own prefixes: this file is about the walk, not a feature. */
const PREFIX = "test-thing-";

/** Node has no Web Storage, and `block` is how Safari's private mode is spelled. */
function installStorage(): { store: Map<string, string>; block: (on: boolean) => void } {
  const store = new Map<string, string>();
  let blocked = false;
  const check = () => {
    if (blocked) throw new DOMException("blocked", "SecurityError");
  };
  const fake = {
    get length() {
      check();
      return store.size;
    },
    key: (i: number) => (check(), [...store.keys()][i] ?? null),
    getItem: (k: string) => (check(), store.get(k) ?? null),
    setItem: (k: string, v: string) => void (check(), store.set(k, String(v))),
    removeItem: (k: string) => void (check(), store.delete(k)),
    clear: () => store.clear(),
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return { store, block: (on) => void (blocked = on) };
}

let storage = installStorage();
beforeEach(() => {
  storage = installStorage();
});

/** Where `base` actually lives for this student. Pins the wire format. */
function keyFor(base: string, userId: string): string {
  return scopedKey(base, userId)!;
}

test("one student's sweep never reaches the other students' keys", () => {
  for (const uid of [ALICE, BOB, CAROL]) {
    for (const n of [1, 2, 3]) storage.store.set(keyFor(PREFIX + n, uid), "finished");
  }
  // Everything here is finished with, so the only thing standing between the
  // other six keys and deletion is whose they are.
  sweepScoped(PREFIX, ALICE, () => true);

  const left = [...storage.store.keys()];
  assert.equal(left.length, 6, "took a key that was not this student's to take");
  assert.ok(
    left.every((k) => k.endsWith(SCOPE + BOB) || k.endsWith(SCOPE + CAROL)),
    left.join(", "),
  );
});

test("what is still in use stays, and every key is asked about", () => {
  storage.store.set(keyFor(PREFIX + 1, ALICE), "in use");
  storage.store.set(keyFor(PREFIX + 2, ALICE), "finished");
  storage.store.set(keyFor(PREFIX + 3, ALICE), "in use");

  // Counted, not just sampled: a sweep that asked about one key and removed
  // what it was told about would pass a check on the outcome alone.
  let asked = 0;
  sweepScoped(PREFIX, ALICE, (_key, value) => {
    asked++;
    return value === "finished";
  });

  assert.equal(asked, 3, "didn't ask about every one of this student's keys");
  assert.deepEqual(
    [...storage.store.keys()].sort(),
    [keyFor(PREFIX + 1, ALICE), keyFor(PREFIX + 3, ALICE)].sort(),
  );
});

test("ten finished keys means ten removed, not every other one", () => {
  // Removing while walking by index shifts every later entry down one, so the
  // naive loop clears half of them and reports itself done. The classic version
  // of this bug, and the reason the walk collects before it removes.
  for (let n = 0; n < 10; n++) storage.store.set(keyFor(`${PREFIX}${n}`, ALICE), "finished");
  sweepScoped(PREFIX, ALICE, () => true);
  assert.deepEqual([...storage.store.keys()], []);
});

test("a key written before the account was in it belongs to nobody", () => {
  // What the versions before lib/user-scope.ts left behind: every account on the
  // machine reads it as its own, which is the bug that file exists for. Nobody
  // is asked whether it is finished with, because there is nobody to ask.
  storage.store.set(`${PREFIX}7`, "legacy");
  storage.store.set(keyFor(PREFIX + 7, BOB), "bob's");

  let asked = 0;
  sweepScoped(PREFIX, ALICE, () => {
    asked++;
    return false;
  });

  assert.equal(asked, 0, "asked whether a key that is nobody's is finished with");
  assert.deepEqual([...storage.store.keys()], [keyFor(PREFIX + 7, BOB)]);
});

test("a prefix is one feature, and the sweep stays inside it", () => {
  storage.store.set(keyFor("test-other-1", ALICE), "another feature's");
  storage.store.set("stydra-theme", "dark");
  storage.store.set(keyFor(PREFIX + 1, ALICE), "finished");

  sweepScoped(PREFIX, ALICE, () => true);

  assert.deepEqual(
    [...storage.store.keys()].sort(),
    ["stydra-theme", keyFor("test-other-1", ALICE)].sort(),
  );
});

test("no signed-in student means nothing is swept at all", () => {
  storage.store.set(`${PREFIX}1`, "legacy");
  storage.store.set(keyFor(PREFIX + 1, ALICE), "finished");
  // Not "sweep the unscoped ones anyway": every caller is behind the sign-in
  // gate, so no account means the caller got ahead of the session rather than
  // that nobody is here. Deleting on that footing is deleting on a guess.
  for (const nobody of [null, undefined, ""]) sweepScoped(PREFIX, nobody, () => true);
  assert.equal(storage.store.size, 2, "swept on behalf of a student who isn't signed in");
});

test("a store that refuses to be read takes nothing and says nothing", () => {
  storage.store.set(keyFor(PREFIX + 1, ALICE), "finished");
  storage.block(true);
  sweepScoped(PREFIX, ALICE, () => true);
  storage.block(false);
  assert.equal(storage.store.size, 1, "removed something through a store that was throwing");
});

test("a caller that throws part-way through leaves the store as it was", () => {
  // On the third key rather than the first, so a walk that removed as it went
  // would already have taken two. The half-swept store is the one outcome worse
  // than not sweeping: nothing records where it stopped.
  for (const n of [1, 2, 3]) storage.store.set(keyFor(`${PREFIX}${n}`, ALICE), "finished");
  let seen = 0;
  sweepScoped(PREFIX, ALICE, () => {
    if (++seen === 3) throw new Error("a coercion that blew up");
    return true;
  });
  assert.equal(storage.store.size, 3, "removed as it walked, so a throw left the store half swept");
});

test("a module that writes a key per pack sweeps the ones it isn't looking at", () => {
  // A key built from a constant plus something that varies is not one key: it is
  // one per pack, or one per day. The screen that owns it only ever knows the
  // name of the one it is looking at, so without a sweep nothing will ever
  // remove the rest — whatever that module's own comments promise about how long
  // it keeps them. A module whose key is a single fixed name has no such
  // problem, and both kinds have to be found for the distinction to mean
  // anything: a scan that saw every file as a family would be met by a sweep
  // everywhere, and one that saw none would be met by silence.
  const families: string[] = [];
  const single: string[] = [];
  for (const [file, source] of sources()) {
    const s = withoutComments(source);
    if (!s.includes("scopedKey(")) continue;
    if (/scopedKey\(\s*[A-Za-z_$][\w$]*\s*\+/.test(s)) {
      families.push(file);
      assert.match(s, /\bsweepScoped\(/, `${file}: writes a key per pack or per day and never takes one back`);
    } else single.push(file);
  }
  assert.ok(families.length >= 3, `only ${families.length} key families found — the scan stopped matching`);
  assert.ok(single.length >= 3, `only ${single.length} single-key modules — the scan can't tell the two apart`);
});
