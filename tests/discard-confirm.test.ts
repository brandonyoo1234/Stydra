/**
 * The one click that erased a lecture.
 *
 * `/notes` records a lecture in the browser. The transcript exists in exactly
 * one place — this tab, plus the draft copy in localStorage that mirrors it —
 * until a pack is saved, and the lecture it came from is over. The generated
 * study guide, key concepts and flashcards sit beside it unsaved until the
 * student presses Save.
 *
 * Three buttons reached the function that throws all of that away, and two of
 * them did it on a single click with nothing asked. The sharpest is "New
 * recording": it renders directly under the failed-save banner, whose sentence
 * is that the transcript is still here and to try saving again. A student who
 * read that, missed Save, and pressed the button below it lost the recording
 * and the pack in one press — and the button's own name promised a new
 * recording, not the destruction of the old one.
 *
 * /upload had already solved this shape: a derived `asking`, a `confirmNew`
 * flag, and a label that turns into the question. This file holds that screen's
 * version of the rule, and it is derived from the call rather than the buttons:
 * any control wired straight to the function that empties the draft has to be a
 * control whose own name is discarding. Everything else goes through the
 * question. A button added later is covered by that without anybody
 * remembering this file exists.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const NOTES = withoutComments(src("app/notes/page.tsx"));

/**
 * Whether `body` leaves the state `setter` writes empty.
 *
 * Either by calling the setter with nothing, or by calling the function that
 * owns it with nothing to say: the red box on this screen has its sentence and
 * its Upgrade offer written through one writer, so that the offer cannot
 * outlive the sentence that earned it. Resolved from the setter rather than
 * spelled, so renaming that writer does not turn this into a rule about a name.
 */
function clears(body: string, setter: string): boolean {
  const call = new RegExp(`\\b${setter}\\(\\s*null\\s*\\)`);
  if (call.test(body)) return true;
  const found: { name: string; body: string }[] = [];
  for (const m of NOTES.matchAll(/\bfunction (\w+)\s*\([^)]*\)\s*\{/g)) {
    const b = block(NOTES, m.index + m[0].length - 1);
    if (new RegExp(`\\b${setter}\\(`).test(b)) found.push({ name: m[1], body: b });
  }
  return found
    .filter((f) => !found.some((g) => g !== f && f.body.includes(`function ${g.name}(`)))
    .some((f) => new RegExp(`\\b${f.name}\\(\\s*null\\s*\\)`).test(body));
}

/**
 * The function that empties the screen, found by what it does.
 *
 * Not by its name: `reset` is the sort of name that gets a second copy called
 * `clearAll`, and a rule that spells the name stops applying the moment one
 * appears. What identifies it is the pair of writes that leave a student with
 * nothing — the transcript blanked in React and the only other copy, the
 * draft in storage, blanked with it.
 */
function destroyers(): string[] {
  const found: { name: string; body: string }[] = [];
  for (const m of NOTES.matchAll(/\bfunction (\w+)\s*\([^)]*\)\s*\{/g)) {
    const body = block(NOTES, m.index + m[0].length - 1);
    if (body.includes('setTranscript("")') && body.includes('keepDraft("")')) found.push({ name: m[1], body });
  }
  // The component itself qualifies — every one of these lives inside it. What
  // is wanted is the innermost: the one holding no other candidate.
  return found
    .filter((f) => !found.some((g) => g !== f && f.body.includes(`function ${g.name}(`)))
    .map((f) => f.name);
}

/**
 * Whether a button's own name is the thing it does.
 *
 * A control wired straight to the erase is fine when it is the erase the
 * student came to press — the banner offering a recovered draft has a Discard
 * beside a sentence explaining it, and asking twice there is how a
 * confirmation stops being read. What is not fine is a name that promises
 * something else and deletes on the way.
 */
function saysDiscard(button: string): boolean {
  return /t\("\w+\.discard"\)/.test(button);
}

/** Every `onClick={name}` on the screen, with the button element around it. */
function clicks(name: string): string[] {
  const out: string[] = [];
  const needle = `onClick={${name}}`;
  for (let at = NOTES.indexOf(needle); at !== -1; at = NOTES.indexOf(needle, at + 1)) {
    const open = NOTES.lastIndexOf("<button", at);
    const close = NOTES.indexOf("</button>", at);
    assert.ok(open !== -1 && close > open, `${needle} isn't inside a button`);
    out.push(NOTES.slice(open, close));
  }
  return out;
}

const DESTROYER = (() => {
  const found = destroyers();
  assert.equal(found.length, 1, `expected one function that empties this screen, found ${found}`);
  return found[0];
})();

test("the rule can tell a discard button from a button that discards on the side", () => {
  // The rule above is the only thing standing between a fourth button and the
  // click that erases a lecture, so it is checked against both answers rather
  // than trusted to be looking.
  assert.equal(saysDiscard(`<button onClick={${DESTROYER}}>{t("live.discard")}</button>`), true);
  assert.equal(saysDiscard(`<button onClick={${DESTROYER}}>{t("notes.newRecording")}</button>`), false);
  assert.equal(saysDiscard(`<button onClick={${DESTROYER}}>{t("notes.clear")}</button>`), false);
});

test("nothing empties the screen on one click except a button that says discard", () => {
  const bare = clicks(DESTROYER);
  assert.ok(bare.length >= 1, "nothing on the screen discards at all");
  for (const button of bare) {
    assert.ok(
      saysDiscard(button),
      `a button reaches ${DESTROYER}() directly without its own name saying so — ` +
      "route it through the confirming wrapper instead",
    );
  }
});

test("the two buttons that promise something else ask first", () => {
  // "✕ Clear" and "New recording". Named here because their promise is the
  // defect — a student reads the label, not the handler — but the rule that
  // catches a third one is the test above.
  for (const key of ["notes.clear", "notes.newRecording"]) {
    const at = NOTES.indexOf(`t("${key}")`);
    assert.ok(at > 0, `${key} is no longer on this screen`);
    const button = NOTES.slice(NOTES.lastIndexOf("<button", at), NOTES.indexOf("</button>", at));
    assert.doesNotMatch(button, new RegExp(`onClick=\\{${DESTROYER}\\}`), `${key} destroys on one click`);
    assert.match(button, /onClick=\{discard\}/, `${key} doesn't go through the question`);
    assert.match(
      button, /asking && confirmDiscard\s*\?\s*t\("notes\.discardConfirm"\)/,
      `${key} arms silently — the student's second click is the one they didn't know they were confirming`,
    );
  }
});

test("the question is asked before anything is thrown away, and only once", () => {
  const gate = NOTES.slice(NOTES.indexOf("function discard("));
  assert.match(
    gate, /if \(asking && !confirmDiscard\) \{ setConfirmDiscard\(true\); return; \}/,
    "the first click no longer stops at the question",
  );
  assert.ok(
    gate.indexOf(`${DESTROYER}()`) > gate.indexOf("setConfirmDiscard(true)"),
    "the question is asked and the screen is emptied anyway",
  );
});

test("what would be lost is asked at the moment of the click, not remembered from before", () => {
  // Derived, so a pack that finishes saving while the question is on screen
  // takes the question away with it — and so a transcript with no pack yet
  // still counts, because the lecture cannot be recorded twice.
  const at = NOTES.indexOf("const asking =");
  assert.ok(at > 0, "the screen no longer works out whether anything would be lost");
  const line = NOTES.slice(at, NOTES.indexOf("\n", at));
  assert.match(line, /!saved/, "a saved pack still asks, which teaches the student to click through it");
  assert.match(line, /hasResults/, "an unsaved pack is thrown away without a word");
  assert.match(line, /transcript\.trim\(\)\.length > 0/, "a recording with no pack yet is thrown away without a word");
});

test("emptying the screen leaves nothing armed and no message about what is gone", () => {
  const body = block(NOTES, NOTES.indexOf("{", NOTES.indexOf(`function ${DESTROYER}(`)));
  assert.match(body, /setConfirmDiscard\(false\)/, "the next Clear is a one-click erase");
  // The refusal that stopped the last generation was about a transcript this
  // just deleted; left up, it pins a red box and an Upgrade button over an
  // empty recorder.
  assert.ok(clears(body, "setError"), "an error about the old transcript outlives it");
  assert.ok(clears(body, "setQuota"), "a quota refusal outlives the transcript it refused");
});
