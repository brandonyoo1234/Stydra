/**
 * Live Notes after a dropped stream: the rest can be made again, and the
 * lecture is not erased without a question.
 *
 * When /api/generate's stream drops partway, the screen keeps and saves what
 * arrived and says, in amber, that the transcript is still here "so you can
 * make the rest again". Measured in headless Chrome on main (390x844 in
 * English, 320x568 in Korean), two things under that sentence were false:
 *
 *  - Nothing on the screen made anything. The transcript and its Generate
 *    button are drawn only while there is no pack up, and half a pack is a
 *    pack. The controls were Start studying, Open pack and New recording.
 *  - New recording, the one button that looked like the way forward, emptied
 *    the draft on a single tap. The question it asks elsewhere was gated on
 *    `!saved`, and the half pack had saved. The draft went from 495
 *    characters to none.
 *
 * The suite has no DOM, so the notice's button is pinned against the source,
 * and the rule for the question is lifted out of the source and run.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const NOTES = withoutComments(src("app/notes/page.tsx"));

/** The cut-off notice: from its own condition to the row that follows it. */
function notice(): string {
  const start = NOTES.indexOf("{cutOff && !generating && (");
  assert.notEqual(start, -1, "the cut-off notice is no longer drawn on its own condition");
  const end = NOTES.indexOf("data-saved-row", start);
  assert.notEqual(end, -1, "the saved row follows the cut-off notice");
  const body = NOTES.slice(start, end);
  assert.match(body, /t\("notes\.noticeCutOff"\)/, "the notice lost its sentence");
  return body;
}

/** The button inside the notice that makes the pack again, as its opening tag. */
function retryButton(): { opening: string; before: string; label: string } {
  const body = notice();
  const at = body.indexOf("<button");
  assert.notEqual(at, -1, "the notice says the rest can be made again and offers nothing to make it with");
  const opening = tag(body, at);
  const close = body.indexOf("</button>", at);
  return { opening, before: body.slice(0, at), label: body.slice(at + opening.length, close) };
}

test("the cut-off notice carries a button that makes the pack again", () => {
  const { opening, label } = retryButton();
  assert.match(
    opening, /onClick=\{generateFromTranscript\}/,
    "the notice's button does not run the generation",
  );
  assert.match(label, /t\("common\.retry"\)/, "the button is not labelled Try again");
  assert.match(opening, /\bmin-h-11\b/, "the button is under 44 px tall");
});

test("that button is the single-flight run, so a double tap is one pack", () => {
  // The wrapped name, not `runGenerateFromTranscript`: a second tap inside the
  // frame before `generating` lands would spend a second pack of the month.
  assert.match(
    NOTES, /const generateFromTranscript = useSingleFlight\(runGenerateFromTranscript\);/,
    "the generation is no longer one run at a time",
  );
  assert.doesNotMatch(
    notice(), /runGenerateFromTranscript/,
    "the notice calls the unguarded run",
  );
});

test("the button is offered only for a transcript that can be sent and a half that is saved", () => {
  const { before } = retryButton();
  const guard = before.slice(before.lastIndexOf("</p>"));
  assert.match(guard, /canGenerate\(transcript\)/, "Try again is offered for a transcript the route would refuse");
  // The run empties the screen before it asks for anything. On a half pack
  // whose save failed that would erase the only copy, and the run can still
  // be refused; that half has Save again in the row below.
  // The whole condition, from its brace: `\bsaved &&` alone also matched
  // `!saved &&`, which offers the button on exactly the half it must not.
  assert.match(
    guard, /\{saved && canGenerate\(transcript\) && \(\s*$/,
    "Try again can erase a half pack that is saved nowhere",
  );
});

test("saving the cut-off half on the second try keeps the lecture's draft", () => {
  // Try again appears only once the half is saved, so when the first save
  // failed the way to it is Save again. That save used to empty the draft,
  // leaving the notice's "your transcript is still here" true of this tab's
  // memory and nothing else.
  const at = NOTES.indexOf("async function runRetrySave()");
  assert.notEqual(at, -1);
  const body = NOTES.slice(at, NOTES.indexOf("finally {", at));
  const clears = body.match(/^.*keepDraft\(""\).*$/gm) ?? [];
  assert.equal(clears.length, 1, "Save again clears the draft in one place");
  assert.match(
    clears[0], /^\s*if \(stored && !cutOff\) keepDraft\(""\);$/,
    "Save again erases the draft of a lecture only half of which is in the library",
  );
  // And a save that still fails says so, cut off or not.
  assert.match(body, /else if \(!stored\) setSaveFailed\(true\);/, "a second failed save says nothing");
  // The generation's own cut-off path makes the same promise.
  const cut = NOTES.slice(NOTES.indexOf("setCutOff(true);"), NOTES.indexOf("say(userMessage(err"));
  assert.doesNotMatch(cut, /keepDraft\(/, "the cut-off path clears the draft it says is still here");
});

test("a second run starts by taking the cut-off notice down", () => {
  const at = NOTES.indexOf("async function runGenerateFromTranscript()");
  assert.notEqual(at, -1);
  const head = NOTES.slice(at, NOTES.indexOf("try {", at));
  assert.match(head, /setCutOff\(false\)/, "a whole pack would be drawn under 'the connection dropped'");
  assert.match(head, /setSaved\(false\)/, "the new pack would be drawn as already saved");
  assert.match(head, /setPackId\(null\)/, "Start studying would open the half pack while the new one arrives");
});

/**
 * `asking`, as the page computes it: the right-hand side of the declaration,
 * run over the four things it reads.
 */
function asking(s: { saved: boolean; hasResults: boolean; transcript: string; cutOff: boolean }): boolean {
  const m = /const asking = (.+);\n/.exec(NOTES);
  assert.ok(m, "the screen no longer works out whether anything would be lost");
  const names = (m[1].match(/[A-Za-z_]\w*/g) ?? []).filter((n) => !["trim", "length"].includes(n));
  for (const n of names) {
    assert.ok(["saved", "hasResults", "transcript", "cutOff"].includes(n), `asking reads ${n}, which this test does not know`);
  }
  const fn = new Function("saved", "hasResults", "transcript", "cutOff", `return Boolean(${m[1]});`);
  return fn(s.saved, s.hasResults, s.transcript, s.cutOff) as boolean;
}

test("New recording asks before erasing a lecture whose pack was cut off", () => {
  // The state the screen is in after a dropped stream whose half saved.
  assert.equal(
    asking({ saved: true, hasResults: true, transcript: "the lecture", cutOff: true }), true,
    "half a pack saved, the rest of the lecture only in the draft, and one tap erases it",
  );
  // And when the half did not save.
  assert.equal(asking({ saved: false, hasResults: true, transcript: "the lecture", cutOff: true }), true);
});

test("a whole saved pack still starts a new recording on one tap", () => {
  // Asking where nothing is lost is how a confirmation stops being read.
  assert.equal(asking({ saved: true, hasResults: true, transcript: "the lecture", cutOff: false }), false);
  assert.equal(asking({ saved: true, hasResults: true, transcript: "   ", cutOff: true }), false, "a cut-off pack with no transcript left has nothing more to lose");
});

test("what already asked still asks", () => {
  assert.equal(asking({ saved: false, hasResults: true, transcript: "", cutOff: false }), true, "an unsaved pack");
  assert.equal(asking({ saved: false, hasResults: false, transcript: "a recording", cutOff: false }), true, "a recording with no pack yet");
  assert.equal(asking({ saved: false, hasResults: false, transcript: "", cutOff: false }), false, "an empty screen");
});

test("the question is asked by the button under the notice, and the erase waits for the second tap", () => {
  const row = NOTES.slice(NOTES.indexOf("data-saved-row"));
  assert.match(
    row, /<button onClick=\{discard\}[\s\S]*?asking && confirmDiscard \? t\("notes\.discardConfirm"\) : t\("notes\.newRecording"\)/,
    "New recording no longer goes through the question",
  );
  assert.match(
    NOTES, /function discard\(\) \{\s*if \(asking && !confirmDiscard\) \{ setConfirmDiscard\(true\); return; \}\s*reset\(\);/,
    "the first tap reaches reset()",
  );
});
