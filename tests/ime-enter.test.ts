/**
 * The Enter that chooses a character is not the Enter that sends the message.
 *
 * Typing Japanese, Chinese or Korean means typing a reading, seeing a list of
 * candidate characters, and pressing Enter to choose one. Three of this app's
 * ten locales are typed that way, and it is the only way to type them. That
 * Enter belongs to the candidate list, but it still arrives as a keydown with
 * `key === "Enter"`, and nine handlers in this app asked exactly that and
 * acted: the tutor box on every route, both username fields, the email field,
 * friend search, the YouTube URL, the recall answer.
 *
 * So the tutor sent a half-composed question, /onboarding saved a username
 * that was still a romanisation, /settings tried to move the account to
 * whatever address was on screen mid-word, and there was no way to type a
 * sentence in your own language without submitting it a syllable at a time.
 *
 * `tests/enter-submits.test.ts` is the other half of this and was written
 * first: a field with a Save button beside it has to submit when you press
 * Enter. This is the same rule finishing its sentence — *when the student
 * presses Enter*. Native form submission already knows the difference; a hand
 * written `onKeyDown` is the only place it has to be said out loud.
 *
 * The rule held here is not "those nine handlers were fixed". It is: **the
 * difference between the student's Enter and the input method's is not visible
 * in `e.key`, so no screen decides it from `e.key`.** It asks
 * `isSubmitEnter()`, the one function that knows — which is why the check
 * below is written over every source file rather than over a list, so the
 * tenth field is covered on the day it is written.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { isSubmitEnter } from "../lib/keyboard";

/**
 * Every way a keystroke can be identified as Enter without asking anyone.
 *
 * `e.key` is the spelling all nine handlers used, `e.code` is the physical-key
 * spelling this codebase already prefers for the rating shortcuts, and 13 is
 * the legacy one. All three are visible to a scan and none of them can tell an
 * IME's Enter from a student's.
 */
const SPOTS_ENTER = /"Enter"|\b(keyCode|which)\s*===?\s*13\b/g;

/** The one function allowed to answer the question. */
const ASKS = /\bisSubmitEnter\s*\(/;

/** Where the answer lives, and so the one file exempt from asking it. */
const OWNER = "lib/keyboard.ts";

const SEEN: { rel: string; line: number; text: string }[] = [];
const ASKING = new Set<string>();

for (const [rel, raw] of sources()) {
  const code = withoutComments(raw);
  if (ASKS.test(code)) ASKING.add(rel);
  for (const m of code.matchAll(SPOTS_ENTER)) {
    SEEN.push({ rel, line: code.slice(0, m.index).split("\n").length, text: m[0] });
  }
}

test("the scan can still see how this app spots the Enter key", () => {
  // Both numbers are the scan's own job rather than a remembered tally. After
  // the fix the interesting clause below matches nothing at all, which is the
  // shape a source scan fails in: it goes quiet and reports that every handler
  // in the app is well behaved. These two say the quiet is real.
  const owner = SEEN.filter((s) => s.rel === OWNER);
  assert.ok(owner.length >= 2, `only ${owner.length} Enter checks found in ${OWNER} — the scan has stopped matching`);
  assert.ok(ASKING.size >= 6, `only ${ASKING.size} file(s) call isSubmitEnter — the scan has narrowed`);
});

test("no screen decides for itself that a keystroke is Enter", () => {
  const deciding = SEEN.filter((s) => s.rel !== OWNER).map(
    (s) => `${s.rel}:${s.line} spots Enter itself (${s.text})`,
  );
  assert.deepEqual(
    deciding,
    [],
    `an Enter read straight off the event is the Enter that closed an IME candidate list too — ` +
      `ask isSubmitEnter() from @/${OWNER.replace(/\.ts$/, "")} instead`,
  );
});

test("a screen that asks imports the one function that knows", () => {
  // The rule above is satisfied by the *text* `isSubmitEnter(`. A file with a
  // local one of its own would read as compliant and answer whatever it liked.
  for (const rel of ASKING) {
    if (rel === OWNER) continue;
    const code = withoutComments(sources().find(([r]) => r === rel)![1]);
    assert.match(
      code,
      /import \{[^}]*\bisSubmitEnter\b[^}]*\} from "@\/lib\/keyboard"/,
      `${rel} calls isSubmitEnter() without importing the one everything else asks`,
    );
  }
});

test("a student pressing Enter has pressed Enter", () => {
  // The whole point of the guard is that it stays out of the way for everyone
  // not using an input method, which is most of the app's readers and all of
  // its Latin-script locales.
  assert.equal(isSubmitEnter({ key: "Enter" }), true);
  assert.equal(isSubmitEnter({ key: "Enter", keyCode: 13, isComposing: false }), true);
  assert.equal(isSubmitEnter({ key: "Enter", nativeEvent: { isComposing: false } }), true);
});

test("no other key is Enter", () => {
  assert.equal(isSubmitEnter({ key: "a" }), false);
  assert.equal(isSubmitEnter({ key: "Escape" }), false);
  // Not "any key at all, while composing". A handler that swallowed everything
  // mid-composition would look like it worked and would pass the case above.
  assert.equal(isSubmitEnter({ key: " ", isComposing: false }), false);
});

test("the Enter that chooses a character does not send the message", () => {
  assert.equal(isSubmitEnter({ key: "Enter", isComposing: true }), false);
});

test("React's Enter is asked the same question as the browser's", () => {
  // `isComposing` is not on React's synthetic keyboard event — @types/react
  // does not declare it — which is most of why none of the nine handlers had
  // this. `e.isComposing` does not compile there; it lives on the native event
  // React wraps, and a caller should not have to know which shape it holds.
  assert.equal(isSubmitEnter({ key: "Enter", nativeEvent: { isComposing: true } }), false);
  assert.equal(
    isSubmitEnter({ key: "Enter", isComposing: undefined, nativeEvent: { isComposing: true } }),
    false,
    "the native event said the student was composing and the synthetic one was believed instead",
  );
});

test("Safari's Enter, which says it is not composing, does not send the message either", () => {
  // Safari fires `compositionend` *before* the keydown that caused it, so
  // `isComposing` is already false on the very Enter that closed the candidate
  // list. That keydown still reports the legacy "the IME is handling this" code
  // and a key a student actually pressed never does, which is the only thing
  // 229 is still good for.
  assert.equal(isSubmitEnter({ key: "Enter", keyCode: 229 }), false);
  assert.equal(
    isSubmitEnter({ key: "Enter", keyCode: 229, isComposing: false, nativeEvent: { isComposing: false } }),
    false,
    "both composing flags were false, which is exactly what Safari reports, and the message went anyway",
  );
});
