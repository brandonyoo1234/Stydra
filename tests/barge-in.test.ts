/**
 * Whether the tutor stops talking when it should, and only when it should.
 *
 * Two halves, and they fail differently. `classifyBargeIn` is the judgement and
 * is checked here directly. The other half is that the judgement is *reached*:
 * before this change the screen had a handler for "the student spoke while the
 * tutor was speaking" and no microphone open at that moment, so the handler had
 * never run once. A perfect classifier wired to nothing looks exactly like a
 * working feature from inside a unit test, which is why the last tests in this
 * file read the screen instead.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { classifyBargeIn, FILLERS, type BargeIn } from "../lib/barge-in";
import { block, closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * The screen, with its prose taken out.
 *
 * Not an optimisation. `blockEnd` skips string literals so a `}` inside one
 * can't end a block early, and it has no way to know a comment isn't code — so
 * the apostrophe in "the screen's own handler" opens a string that runs until
 * the next apostrophe, and the block it hands back covers a third of the file.
 * A scan reading that block finds every name it looks for, whether or not the
 * handler contains it, and passes by looking in the wrong place.
 */
const screen = () => withoutComments(src("app/voice-tutor/page.tsx"));

/** The body of the handler that opens at `anchor`, braces balanced. */
function handler(source: string, anchor: string): string {
  const at = source.indexOf(anchor);
  assert.ok(at > 0, `${anchor.trim()} is gone from the screen — this test is checking nothing`);
  return block(source, source.indexOf("{", at));
}

/** A reply of the kind the tutor actually produces, for the echo tests. */
const REPLY =
  "Photosynthesis is how a plant turns light into sugar. The leaf takes in " +
  "carbon dioxide, the roots bring up water, and chlorophyll uses sunlight to " +
  "put them together. What comes out is glucose and the oxygen you breathe.";

test("every fragment of the reply in the air is echo, not the student", () => {
  // Word-aligned substrings rather than a handful of quoted phrases: what comes
  // back through a speaker is cut wherever the recogniser happened to cut it,
  // so the check has to hold for every cut, not the ones someone thought of.
  const words = REPLY.split(" ");
  const wrong: string[] = [];
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j <= words.length; j++) {
      const heard = words.slice(i, j).join(" ");
      const verdict = classifyBargeIn({ heard, spoken: REPLY });
      if (verdict !== "echo") wrong.push(`"${heard}" read as ${verdict}`);
    }
  }
  assert.deepEqual(wrong, [], "the tutor would cut itself off on its own voice");
});

test("a fragment of the reply is only echo while that reply is being spoken", () => {
  // The same words with nothing in the air are the student saying them. If this
  // ever came back "echo" it would mean the screen forgot to clear the
  // reference when the voice stopped, and the student's next question would be
  // ignored for repeating a word the tutor used a minute ago.
  assert.equal(classifyBargeIn({ heard: "the roots bring up water" }), "speech");
  assert.equal(classifyBargeIn({ heard: "the roots bring up water", spoken: "" }), "speech");
});

test("a question interrupts, whatever the tutor happens to be saying", () => {
  // Crossed against several replies rather than checked against one: a word
  // that stops the tutor has to stop it during any reply, and a rule that only
  // works when the reply is short — or is in the same language — is not the
  // rule the status line promises.
  const asks = ["wait", "stop", "no", "why", "say that again", "espera", "warte"];
  const replies = [REPLY, "Yes.", "Let me take that from the top, slowly.", ""];
  const wrong: string[] = [];
  for (const heard of asks) {
    for (const spoken of replies) {
      const verdict = classifyBargeIn({ heard, spoken });
      if (verdict !== "speech") wrong.push(`"${heard}" during "${spoken.slice(0, 20)}" → ${verdict}`);
    }
  }
  assert.deepEqual(wrong, [], "the student asked and the tutor talked over them");
});

test("a single character is never an interruption", () => {
  // Swept across scripts, because the recogniser emits a stray token for a
  // cough or a chair in whatever alphabet it is listening in, and a rule that
  // only holds for a–z stops the tutor for every Greek or Cyrillic student.
  const alphabets = ["abcdefghijklmnopqrstuvwxyz", "αβγδε", "абвгд", "אבגד"];
  const heard = [...alphabets.join("")].flatMap((c) => [c, ` ${c} `, `${c}.`, `${c}?`]);
  const wrong = heard.filter((h) => classifyBargeIn({ heard: h }) !== "noise");
  assert.deepEqual(wrong, [], "a stray syllable would cut the lecture off");
});

test("nothing to hear is noise, however it is spelled", () => {
  const empty = ["", " ", "\n", "\t  \n", ".", "?!", "…", "-- ,", "  ...  "];
  const wrong = empty.filter((h) => classifyBargeIn({ heard: h }) !== "noise");
  assert.deepEqual(wrong, []);

  // Same answer while the tutor is talking, and this is the half that has to be
  // said out loud: an empty transcript is a substring of every reply, so the
  // echo rule will happily call silence the tutor's own voice unless something
  // answers first. Both verdicts keep the reply playing, so nothing looks wrong
  // today — it is the meaning that would be wrong, and `echo` is the one
  // verdict that says "this text came from us", which silence didn't.
  const during = empty.filter((h) => classifyBargeIn({ heard: h, spoken: REPLY }) !== "noise");
  assert.deepEqual(during, [], "silence during a reply is not the reply echoing back");
});

test("every filler is noise alone, and none of them silences a real question", () => {
  // Over the whole set, not a sample. The failure being guarded is a typo in
  // one entry — it stops matching, and that one sound starts stopping the
  // tutor while the other seventeen still don't, which nobody would reproduce.
  const wrong: string[] = [];
  for (const filler of FILLERS) {
    for (const heard of [filler, filler.toUpperCase(), `${filler}...`, `${filler} ${filler}`]) {
      if (classifyBargeIn({ heard }) !== "noise") wrong.push(`"${heard}" stopped the tutor`);
    }
    // The other direction, and the one that matters more: hesitating before a
    // question is how people talk, and "um, wait" is a student interrupting.
    if (classifyBargeIn({ heard: `${filler} wait stop` }) !== "speech") {
      wrong.push(`"${filler} wait stop" was ignored`);
    }
  }
  assert.deepEqual(wrong, [], "");
});

test("a result the browser scored badly is noise, and an unscored one is not", () => {
  // Zero is the case this turns on. Chrome reports `confidence: 0` on interim
  // results — "not scored yet", not "no confidence" — and interim results are
  // the entire point, since waiting for a final one means waiting for the
  // student to stop talking before the tutor does. So the sweep has to show
  // one flip, from noise up to speech, with 0 on the speech side of it.
  const heard = "wait stop";
  const verdicts: BargeIn[] = [];
  for (let c = 0; c <= 100; c++) verdicts.push(classifyBargeIn({ heard, confidence: c / 100 }));

  assert.equal(verdicts[0], "speech", "an unscored interim result must still interrupt");
  assert.equal(verdicts[100], "speech", "a confident result must interrupt");
  const flips = verdicts.filter((v, i) => i > 1 && v !== verdicts[i - 1]).length;
  assert.equal(flips, 1, "confidence should have one threshold, not a band of them");
  assert.equal(classifyBargeIn({ heard, confidence: 0.05 }), "noise");
});

test("the microphone is open while the tutor is speaking", () => {
  // The defect itself, and the only one of these tests that would have failed
  // before the fix. `classifyBargeIn` is asked nothing if no recogniser is
  // running during the reply, and the screen's status line has always told the
  // student to speak anyway. Two facts make the mic live across a reply, and
  // both are load-bearing: it is started when the voice starts, and it is
  // restarted when it ends — a recogniser handles one utterance and stops, so
  // without the restart the mic closes seconds into the first sentence.
  const page = screen();

  assert.match(
    handler(page, "onStart: () => {"),
    /startListening/,
    "the reply starts without opening a microphone, so nothing can interrupt it",
  );

  assert.match(
    handler(page, "rec.onend = () => {"),
    /"speaking"[\s\S]*?startListening/,
    "the microphone is not reopened during a reply, so it closes after one utterance",
  );
});

test("what the screen hears during a reply is judged before it acts on it", () => {
  // The mic being open during a reply is what makes room noise and the tutor's
  // own voice reach this code at all. A `stopSpeaking()` there that isn't gated
  // on the judgement is worse than the bug it replaced: the lecture now stops
  // on a cough, and on a phone speaker it stops on the tutor's own first word,
  // every time, with no way to ask for the sentence back.
  const body = handler(screen(), "rec.onresult = ");

  const speaking = body.indexOf('phaseRef.current === "speaking"');
  assert.ok(speaking > 0, "nothing in onresult treats a reply-in-progress differently");

  // Three positions in order, because calling the classifier is not the same as
  // obeying it: a `stopSpeaking()` that runs whatever came back is the version
  // of this code that looks right in review and stops the lecture on a cough.
  const asked = body.indexOf("classifyBargeIn");
  const acted = body.search(/verdict\s*!==\s*"speech"[^;]*return/);
  // Whatever it is called: this branch used to call `stopSpeaking` itself and
  // now calls the one helper that means "the reply is no longer in the air",
  // which is the same event a tap on the orb is. What matters here is unchanged
  // and is about position, not name — see tests/reply-stopped.test.ts.
  const stopped = body.search(/\bstop[A-Z][\w$]*\s*\(/);
  assert.ok(asked > speaking, "the reply-in-progress branch never asks what it heard");
  assert.ok(acted > asked, "nothing acts on the verdict");
  assert.ok(stopped > acted, "the reply is stopped before the verdict can stop it");
});

test("a reply doesn't promise the student a microphone this browser can't build", () => {
  // The other side of opening the mic during the reply, and a regression that
  // arrived with it. `startListening` announces the failure it can't recover
  // from — "speech recognition not supported in this browser" — which is the
  // right thing to say to a student who has just been handed the mic and is
  // waiting to be heard. It became the wrong thing the moment a reply started
  // calling it: on Firefox, and on every non-Safari browser on iOS, that line
  // landed one statement after the reply set its own status and replaced it for
  // as long as the tutor talked. A lecture reaches `speak` without a mic ever
  // being needed, so this was not a corner — it was every reply of it.
  //
  // Both facts below are the fix, and neither is sufficient alone. Skipping the
  // call keeps the reply's status on screen; without choosing that status by
  // what the browser can do, what stays on screen is "speak anytime", to a
  // student whose browser cannot hear a word of it.
  const page = screen();

  assert.match(
    handler(page, "const startListening = useCallback("),
    /if \(!rec\)[\s\S]{0,200}?setStatusText/,
    "startListening no longer relabels the screen when there's no recogniser, so the reply has nothing to guard against",
  );

  const onStart = handler(page, "onStart: () => {");
  // Follow the value, not the name: whatever the reply binds the support check
  // to has to reach both decisions, and a test that spelled the identifier
  // would pass for a second `speechRecognitionSupported()` call that nothing
  // reads.
  const bound = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*speechRecognitionSupported\(\)/.exec(onStart);
  assert.ok(bound, "the reply never asks whether this browser can transcribe");
  const canHear = bound[1];

  const saidAt = onStart.indexOf("setStatusText(");
  assert.ok(saidAt > 0, "the reply sets no status at all");
  const said = closeParen(onStart, onStart.indexOf("(", saidAt));
  assert.ok(
    new RegExp(`\\b${canHear}\\b`).test(onStart.slice(saidAt, said)),
    "the reply's status doesn't depend on whether the browser can hear, so it promises a mic that isn't there",
  );

  const opened = onStart.search(/\bstartListening/);
  assert.ok(opened > 0, "the reply opens no microphone, so nothing can interrupt it");
  const guard = onStart.slice(onStart.lastIndexOf(";", opened) + 1, opened);
  assert.ok(
    new RegExp(`\\b${canHear}\\b`).test(guard),
    "the reply opens a microphone unconditionally, and the failure to build one overwrites the line above",
  );
});
