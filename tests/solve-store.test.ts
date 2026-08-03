/**
 * The problem the photo solver worked through, and whether it survives the
 * student going away to try it.
 *
 * A solve is one metered model call — app/api/solve/route.ts counts it against
 * the student's month before it spends anything — and the screen's own design
 * asks the student to leave: a hint, "try it yourself first", and the full
 * solution behind a button. Trying it yourself means putting the phone down,
 * and a phone that has been put down evicts the tab. The answer lived in React
 * state and nowhere else, so what they came back to was the camera zone, and
 * the way back to the hint is another photo and another charge.
 *
 * Two things are being pinned here. That an answer comes back whole, which is
 * the ordinary half; and that the photo never goes in — the one field this
 * module promises not to store, because a camera shot is hundreds of kilobytes
 * of base64 in a quota shared with fifty minutes of un-repeatable lecture.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { clearSolve, readSolve, saveSolve, type StoredSolve } from "../lib/solve-store";
import { scopedKey } from "../lib/user-scope";
import { withoutComments } from "./strip-comments";

const USER = "3f2a1c94-77b1-4e0a-9d3c-2b8e1f6a4d05";
const OTHER = "c8e5d0b2-19af-4c76-8a11-5d3e7b0f9c62";
const KEY = scopedKey("stydra-last-solve", USER)!;

/** Fixed rather than `Date.now()`: every age below is counted from here. */
const NOW = Date.UTC(2026, 8, 7, 9, 30);
const DAY = 24 * 60 * 60 * 1000;

/**
 * The week the module gives a worked problem, spelled again here.
 *
 * A second copy rather than an export: the two assertions either side of it are
 * what would fail if the module's week quietly became a fortnight, and a shared
 * constant would move with it and prove nothing.
 */
const MAX_AGE_MS = 7 * DAY;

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

function solved(over: Partial<StoredSolve> = {}): StoredSolve {
  return {
    subject: "Chemistry",
    problem: "Balance the combustion of propane.",
    hint: "Start with the carbons, then the hydrogens, and let oxygen fall out last.",
    solution: "C3H8 + 5 O2 → 3 CO2 + 4 H2O",
    hintTruncated: false,
    solutionTruncated: false,
    showSolution: false,
    at: NOW,
    ...over,
  };
}

/** Put a value in the store by hand, the way a previous version might have. */
function stored(value: unknown): void {
  storage.store.set(KEY, JSON.stringify(value));
}

test("the hint and the solution come back the way they were left", () => {
  saveSolve(USER, solved({ showSolution: true, hintTruncated: true }));
  assert.deepEqual(readSolve(USER, NOW), solved({ showSolution: true, hintTruncated: true }));
});

test("and an answer that is still good is left where it is", () => {
  saveSolve(USER, solved());
  readSolve(USER, NOW + DAY);
  assert.equal(storage.store.has(KEY), true);
});

test("a week is still worth showing; a moment more is not", () => {
  saveSolve(USER, solved());
  assert.ok(readSolve(USER, NOW + MAX_AGE_MS), "on the last day");

  saveSolve(USER, solved());
  assert.equal(readSolve(USER, NOW + MAX_AGE_MS + 1), null, "a moment past it");
  // Deleted rather than left to be re-read: nothing else in the app opens this
  // key, so this is the only sweep it will ever get.
  assert.equal(storage.store.has(KEY), false);
});

test("a clock that went backwards reads as old, not as new", () => {
  saveSolve(USER, solved());
  assert.equal(readSolve(USER, NOW - MAX_AGE_MS - 1), null);
  assert.equal(storage.store.has(KEY), false);
});

test("the hint is what makes it an answer", () => {
  // The panel is drawn on the hint being there; every other field is decoration
  // on it. Without one there is nothing to restore — an empty card under the
  // camera zone is worse than the camera zone alone.
  for (const hint of ["", "   ", null, undefined, 42, ["a hint"], {}] as unknown[]) {
    stored({ ...solved(), hint });
    assert.equal(readSolve(USER, NOW), null, String(hint));
  }
  // And an answer whose hint is only a hint still restores: the model may
  // decline to give a solution, and that is not a broken record.
  saveSolve(USER, solved({ solution: null }));
  assert.equal(readSolve(USER, NOW)?.solution, null);

  // Nor is a blank hint written down in the first place. Reading would drop it
  // anyway, but a key that exists is a key the next student's browser has to
  // be scoped out of, for a record that was never worth having.
  clearSolve(USER);
  saveSolve(USER, solved({ hint: "   " }));
  assert.equal(storage.store.size, 0);
});

test("everything around the hint is optional, and blank means absent", () => {
  for (const blank of ["", "  ", 7, false, [], {}] as unknown[]) {
    stored({ ...solved(), subject: blank, problem: blank, solution: blank });
    const got = readSolve(USER, NOW);
    assert.deepEqual(
      [got?.subject, got?.problem, got?.solution],
      [null, null, null],
      String(blank),
    );
  }
});

test("a cut-short flag that isn't a flag is not one", () => {
  // These three decide whether the student is told the answer stops part-way
  // through, and whether the solution is already on screen. "1" is not somebody
  // saying so — see components/PartialAnswer.tsx.
  for (const flag of ["yes", 1, {}, [], "false"] as unknown[]) {
    stored({ ...solved(), hintTruncated: flag, solutionTruncated: flag, showSolution: flag });
    const got = readSolve(USER, NOW);
    assert.deepEqual(
      [got?.hintTruncated, got?.solutionTruncated, got?.showSolution],
      [false, false, false],
      String(flag),
    );
  }
});

test("an answer with no usable timestamp has no age to check", () => {
  // The string is today's own timestamp rather than some old one, because
  // `now - "1788..."` is arithmetic JavaScript will happily do: a stale string
  // would fall outside the week and be rejected for its age, which proves
  // nothing about the type. Only a current one reaches the check being made.
  for (const at of [String(NOW), null, undefined, {}, [], true] as unknown[]) {
    stored({ ...solved(), at });
    assert.equal(readSolve(USER, NOW), null, String(at));
  }
  // JSON has no literal for infinity, but it has `1e999`, which parses to one.
  // Caught at the boundary rather than downstream: an infinite `at` is an
  // infinite age too and falls outside the week on its own, so this earns
  // nothing today and everything the day somebody reads `at` for anything
  // other than a subtraction.
  storage.store.set(KEY, `{"hint":"Start with the carbons.","at":1e999}`);
  assert.equal(readSolve(USER, NOW), null);
});

test("a stored value that isn't an answer is dropped rather than rendered", () => {
  for (const raw of ["", "not json at all", "null", '"a string"', "42", "[]", "{}"]) {
    storage.store.set(KEY, raw);
    assert.equal(readSolve(USER, NOW), null, raw.slice(0, 40));
    assert.equal(storage.store.has(KEY), false, `${raw.slice(0, 40)}: and cleared`);
  }
});

test("one student's homework is not the next student's on the same browser", () => {
  saveSolve(USER, solved());
  assert.equal(readSolve(OTHER, NOW), null);
  // And reading as somebody else does not throw away the answer that isn't
  // theirs: a shared school computer would otherwise cost the first student
  // their hint every time the second one opened the page.
  assert.equal(storage.store.has(KEY), true);
  assert.ok(readSolve(USER, NOW));
});

test("with no account there is nothing to key an answer to", () => {
  for (const who of [null, undefined, ""]) {
    saveSolve(who, solved());
    assert.equal(readSolve(who, NOW), null);
    clearSolve(who);
  }
  assert.equal(storage.store.size, 0);

  // And an answer under the bare, unscoped name — what a version of this
  // without lib/user-scope.ts would have written — belongs to nobody, so it is
  // handed to nobody, and not swept out from under whoever put it there.
  storage.store.set("stydra-last-solve", JSON.stringify(solved()));
  assert.equal(readSolve(null, NOW), null);
  assert.equal(storage.store.has("stydra-last-solve"), true);
});

test("an answer too big for the shared store is not written", () => {
  // The room this is protecting belongs to the lecture autosave: fifty minutes
  // of transcript that cannot be recorded again, against a hint that can be
  // had again for the price of one request.
  saveSolve(USER, solved({ solution: "x".repeat(20_000) }));
  assert.equal(storage.store.size, 0);
});

test("the photo is not one of the fields it writes down", () => {
  // The caller holds the camera shot as base64 in the same component. Handing
  // this that object instead of these fields would put a few hundred kilobytes
  // of one problem into a quota shared with everything else the app remembers.
  const leaky = { ...solved(), image: "/9j/4AAQSkZJRg".repeat(500), mimeType: "image/jpeg" };
  saveSolve(USER, leaky);
  const written = storage.store.get(KEY)!;
  assert.deepEqual(Object.keys(JSON.parse(written)).sort(), [
    "at",
    "hint",
    "hintTruncated",
    "problem",
    "showSolution",
    "solution",
    "solutionTruncated",
    "subject",
  ]);
  assert.doesNotMatch(written, /9j\/4AAQ/, "and no photo went in under another name");
});

test("clearing forgets it", () => {
  saveSolve(USER, solved());
  clearSolve(USER);
  assert.equal(storage.store.has(KEY), false);
  assert.equal(readSolve(USER, NOW), null);
});

test("a store that refuses to be written to is not an error the student sees", () => {
  storage.fail(/last-solve/);
  assert.doesNotThrow(() => saveSolve(USER, solved()));
  assert.equal(storage.store.size, 0);
});

test("and neither is one that refuses to be read", () => {
  const dead = {
    getItem: () => {
      throw new DOMException("denied", "SecurityError");
    },
    setItem: () => {
      throw new DOMException("denied", "SecurityError");
    },
    removeItem: () => {
      throw new DOMException("denied", "SecurityError");
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: dead, configurable: true });

  assert.equal(readSolve(USER, NOW), null);
  assert.doesNotThrow(() => saveSolve(USER, solved()));
  assert.doesNotThrow(() => clearSolve(USER));
});

const SOLVE_PAGE = withoutComments(
  readFileSync(join(import.meta.dirname, "..", "app/solve/page.tsx"), "utf8"),
);

test("the screen goes through this module rather than spelling a key itself", () => {
  // Two copies of a key is how the scoping in lib/user-scope.ts gets bypassed:
  // the second one is written by hand, without the account in it.
  assert.doesNotMatch(SOLVE_PAGE, /localStorage/);
  assert.match(SOLVE_PAGE, /from "@\/lib\/solve-store"/);
});

test("every moment the answer stops being the answer takes the stored copy", () => {
  // Derived rather than named: dropping the hint is what ends an answer on
  // screen, and there are three places that do it — a new photo, a new
  // analysis, and Clear. A stored copy left behind by any of them comes back
  // underneath the next problem the student photographs.
  const ends = [...SOLVE_PAGE.matchAll(/setHint\(null\)/g)];
  assert.ok(ends.length >= 3, "found the moments an answer ends");
  let cleared = 0;
  for (const [i, end] of ends.entries()) {
    // Up to the *next* one rather than a fixed number of characters. A window
    // wide enough for the furthest of the three reaches past the nearest into
    // the site after it, and then a clear deleted from one is still found —
    // it just belongs to somebody else.
    const own = SOLVE_PAGE.slice(end.index, ends[i + 1]?.index ?? SOLVE_PAGE.length);
    assert.match(own, /clearSolve\(/, "and clears the stored answer");
    cleared++;
  }
  // Counted, because the loop above cannot fail over a site it never found.
  assert.equal(cleared, ends.length, "checked every one of them");
});

test("a restored answer does not take the focus the page opened with", () => {
  // The restore lands after this screen has mounted, so every condition that
  // moves focus on a false-to-true change sees it as an arrival — and a student
  // opening /solve is thrown down to last night's hint, past the page heading
  // and the skip link. Derived from the call sites rather than named, because a
  // third one added later has the same problem and would not be on a list.
  const moves = [...SOLVE_PAGE.matchAll(/useFocusOnArrival<[^>]*>\(([^)]*)\)/g)];
  assert.ok(moves.length >= 2, "found what focus follows");
  let gated = 0;
  for (const move of moves) {
    assert.match(move[1], /arrivedThisVisit/, `${move[1]}: only when the student caused it`);
    gated++;
  }
  assert.equal(gated, moves.length, "checked every one of them");

  // And the flag is set by both things that count as the student causing it:
  // asking for an answer, and asking to see the solution of one already there.
  assert.equal([...SOLVE_PAGE.matchAll(/setArrivedThisVisit\(true\)/g)].length, 2);
});

test("the photo is only ever drawn when there is one", () => {
  // A restored answer has no thumbnail, and an <img> whose src interpolates a
  // null photo is a broken-image icon with the alt text beside it — which is a
  // worse answer than no thumbnail at all.
  const drawn = [...SOLVE_PAGE.matchAll(/base64,\$\{image\}/g)];
  assert.ok(drawn.length >= 2, "found the places the photo is drawn");
  let guarded = 0;
  for (const draw of drawn) {
    assert.match(
      SOLVE_PAGE.slice(Math.max(0, draw.index - 400), draw.index),
      /\bimage &&/,
      "is drawn only when there is a photo",
    );
    guarded++;
  }
  assert.equal(guarded, drawn.length, "checked every one of them");
});
