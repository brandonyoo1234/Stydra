/**
 * The ▶ button that had two jobs and one flag to do them with.
 *
 * `speechSynthesis.paused` describes the document's one synthesiser, not the
 * thing it was last saying, and emptying the queue does not clear it. So on
 * /podcast — pause, then stop — the flag stayed true over nothing, and every ▶
 * after that took the resume branch: `resume()` on an empty queue, which plays
 * nothing and does not even clear the flag. The recap was unplayable for the
 * rest of the visit, ↩ Restart included, since a restart is a stop followed by a
 * play. The only way back was a reload, or generating the recap again — and that
 * one spends a podcast out of the student's monthly allowance for a script they
 * already have on screen.
 *
 * Which makes `paused` a question with no useful answer on its own. `canResume`
 * is the question worth asking, and these check it two ways: the truth table
 * against the states a real engine reports, and that nothing in the app goes
 * back to asking the flag directly.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { canResume } from "../lib/speech";
import { block, blockEnd, closeParen, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/* ── the decision ────────────────────────────────────────────────── */

/** The two flags a caller can see, named the way the API names them. */
const synth = (paused: boolean, speaking: boolean) => ({ paused, speaking });

test("only a paused narration that is still there can be resumed", () => {
  // The four rows are the four a browser actually reports, in the order a
  // student walks through them. Measured in Chrome, one utterance, one tab —
  // rows three and four are the ones that cost a podcast.
  assert.equal(canResume(synth(false, true)), false, "playing: ▶ is not a resume");
  assert.equal(canResume(synth(true, true)), true, "paused mid-sentence: this one, and only this one");
  assert.equal(canResume(synth(true, false)), false, "paused, then stopped — the latched flag");
  assert.equal(canResume(synth(false, false)), false, "idle");
});

test("an engine that isn't there is not a paused one", () => {
  // Safari in a Lockdown profile, and every server render: `window` has no
  // speechSynthesis at all, and reading `.paused` off it throws where a wrong
  // answer would merely be wrong.
  assert.equal(canResume(undefined), false);
  assert.equal(canResume(null), false);
});

/* ── the wiring ──────────────────────────────────────────────────── */

test("nothing asks the synthesiser whether it is paused", () => {
  // Anchored on `speechSynthesis` rather than on a bare `.paused`, for the same
  // reason the sibling rule in tests/speech-left is: this file's own prose says
  // `.paused` a dozen times, and /podcast has a `t("podcast.paused")` that is a
  // translation key and says nothing about an engine. The gap is the same one
  // too — a synthesiser reached through a local alias — and it is the shape
  // nothing in the tree is written in.
  for (const [rel, raw] of sources()) {
    if (rel === "lib/speech.ts") continue;
    assert.ok(
      !/speechSynthesis\s*\??\.\s*paused\b/.test(withoutComments(raw)),
      `${rel} reads speechSynthesis.paused directly. Use canResume() from ` +
      `lib/speech — the flag stays true after the queue is emptied, so on its ` +
      `own it answers a question nobody asked.`,
    );
  }
});

/** Every `x.resume()` in the app, as [file, code, receiver, index]. */
function resumeCalls(): [string, string, string, number][] {
  const out: [string, string, string, number][] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(/([\w$.?[\]]+?)\s*\.\s*resume\s*\(/g)) {
      out.push([rel, code, m[1], m.index]);
    }
  }
  return out;
}

/** The condition of the innermost `if (…)` whose block holds `at`, or null. */
function guardOf(code: string, at: number): string | null {
  let found: string | null = null;
  for (const m of code.matchAll(/\bif\s*\(/g)) {
    const condEnd = closeParen(code, m.index + m[0].length - 1);
    if (condEnd > at) continue;
    const open = code.indexOf("{", condEnd - 1);
    if (open < 0 || open > at) continue;
    // Innermost wins: the last `if` that still closes after the call is the one
    // actually guarding it.
    if (blockEnd(code, open) > at) found = code.slice(m.index, condEnd);
  }
  return found;
}

test("a resume only happens where there is something to resume", () => {
  const calls = resumeCalls();
  // A scan over nothing passes, and this rule exists because one player was
  // written before the flag was understood. If the player is gone, so is the
  // rule — say so rather than keep a green test that reads no code.
  assert.ok(calls.length > 0, "nothing in the app resumes speech; delete this guard or find the caller");

  for (const [rel, code, receiver, at] of calls) {
    const guard = guardOf(code, at);
    assert.ok(guard, `${rel}: resume() runs unconditionally, so ▶ resumes an empty queue`);
    // Follow the value: the thing asked about has to be the thing resumed. A
    // guard on some other synthesiser reads as a check and is not one.
    const asked = new RegExp(`canResume\\s*\\(\\s*${receiver.replace(/[.?[\]$]/g, "\\$&")}\\s*[,)]`);
    assert.match(
      guard, asked,
      `${rel}: resumes \`${receiver}\` behind a guard that doesn't ask canResume(${receiver}) — ` +
      `${guard.slice(0, 120)}`,
    );
  }
});

test("the press that cannot resume starts the recap instead", () => {
  // The other half, and the half a fix is most likely to miss: tightening the
  // guard without an else turns "nothing to resume" into a button that does
  // nothing at all, which is the same dead ▶ arrived at from the other side.
  const code = withoutComments(src("app/podcast/page.tsx"));
  const at = code.indexOf("function playScript(");
  assert.ok(at > 0, "playScript moved or was renamed; this guard now checks nothing");
  const body = block(code, code.indexOf("{", at));

  const guard = body.indexOf("canResume");
  assert.ok(guard > 0, "▶ no longer asks whether there is anything to resume");
  const otherwise = body.slice(blockEnd(body, body.indexOf("{", guard)));
  assert.match(
    otherwise, /^\s*else\b/,
    "▶ resumes when it can and does nothing when it can't — the stopped recap stays unplayable",
  );
  assert.match(
    otherwise, /\bspeak\s*\(/,
    "the else branch doesn't speak, so a recap that has been stopped can never be started again",
  );
});
