/**
 * The step between a file and a pack, saying what it does.
 *
 * /upload's file tab and its YouTube tab both ended in a button labelled
 * "Extract & generate pack →". Neither has ever generated a pack. Both read the
 * material, write the text into the notes box, and switch to the notes tab,
 * where Generate is a second press — which is the right flow, because extracted
 * text can be the wrong pages or stop partway and a free account has three
 * packs a month to spend on it. The label was the part that was wrong.
 *
 * Two things went with it, both of them the same shape: a screen that changed
 * the notes box and did not say so.
 *
 * `setNotes(text)` replaces whatever was in the box. The flow that loses work to
 * that is the one the screen itself recommends — `photoHint` sends a student
 * with notes on paper from the notes tab to the photo tab — so somebody who
 * pastes half a lecture and then photographs the diagram loses the paste, with
 * no sign it was ever there and no undo, because a textarea has no undo across
 * a programmatic write.
 *
 * And /api/extract-image returns any photo it read 40 characters out of, while
 * NOTES_MIN_CHARS is 200. Between those two numbers the file is "read" and the
 * pack cannot be built: a nearly empty box, a dead Generate button, and one
 * line of explanation asking for more characters — advice for a paste, given to
 * somebody whose material is on paper in front of them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { NOTES_MIN_CHARS, tooLittleMaterial } from "../lib/notes-limits";
import en from "../lib/i18n/dictionaries/en";

const UPLOAD = withoutComments(src("app/upload/page.tsx"));
const ROUTES = ["image", "pdf", "doc"].map(
  (k) => [k, withoutComments(src(`app/api/extract-${k}/route.ts`))] as const,
);

/** The body of the named function on /upload, braces balanced. */
function body(name: string): string {
  const at = UPLOAD.indexOf(`async function ${name}(`);
  assert.ok(at > 0, `${name} moved`);
  return block(UPLOAD, UPLOAD.indexOf("{", at));
}

const FROM_FILES = body("runExtractFromFiles");
const FROM_YOUTUBE = body("runExtractFromYoutube");
const PATHS: [string, string][] = [
  ["the file tab", FROM_FILES],
  ["the YouTube tab", FROM_YOUTUBE],
];

test("neither button promises the pack it does not make", () => {
  assert.equal(UPLOAD.includes("extractGenerate"), false, "the old label is still wired up");
  assert.equal((UPLOAD.match(/t\("upload\.extractText"\)/g) ?? []).length, 2, "both buttons say what happens");
  // The label is the fix, so the label is what is checked: a string that says
  // "generate" or "pack" is the same promise in different words.
  const label = en.upload.extractText.toLowerCase();
  for (const word of ["generate", "pack"]) {
    assert.equal(label.includes(word), false, `the label still says "${word}": ${en.upload.extractText}`);
  }
  // And the press really does still stop at the text. If either path ever
  // calls the generator, this file is describing a flow that no longer exists.
  for (const [where, fn] of PATHS) {
    assert.equal(/handleGenerate|runGenerate|\/api\/generate/.test(fn), false, `${where} generates after all`);
    assert.match(fn, /setMode\("text"\);/, `${where} does not hand over to the notes box`);
  }
});

test("an extraction keeps what it wrote over", () => {
  for (const [where, fn] of PATHS) {
    const kept = fn.indexOf("setReplacedNotes(");
    const wrote = fn.indexOf("setNotes(r.data.text)");
    assert.ok(kept > 0, `${where} does not keep the notes it replaces`);
    assert.ok(kept < wrote, `${where} reads the box after overwriting it`);
    // The live box, not the one the closure captured when the button was
    // pressed: this runs after an upload, and the tab row stays clickable.
    assert.match(fn, /setReplacedNotes\(notesRef\.current\.trim\(\) \? notesRef\.current : null\);/);
  }
  // An empty box is null and not "", so no undo is offered for nothing — and
  // the ref is a mirror of the state rather than a second copy of the notes.
  assert.match(UPLOAD, /const notesRef = useRef\(notes\);/);
  assert.match(UPLOAD, /useEffect\(\(\) => \{ notesRef\.current = notes; \}, \[notes\]\);/);
});

test("the way back is a press, and it is withdrawn once it would cost something", () => {
  const at = UPLOAD.indexOf("{replacedNotes !== null && (");
  assert.ok(at > 0, "the undo is not drawn");
  const offer = UPLOAD.slice(at, at + 600);
  assert.match(offer, /onClick=\{\(\) => \{ setNotes\(replacedNotes\);/, "the undo does not restore the notes");
  assert.match(offer, /setReplacedNotes\(null\);/, "the undo can be pressed twice");
  // The two claims the old text invalidates: how much of the file was read,
  // and whether there was enough of it.
  assert.match(offer, /setThinExtract\(false\);/);
  assert.match(offer, /setCutShortAt\(null\);/);
  assert.match(offer, /t\("upload\.restoreNotes"\)/);
  // Typing is the other way the offer stops being safe: restoring over it
  // would be the same silent loss, pointed the other way.
  assert.match(
    UPLOAD,
    /onChange=\{\(e\) => \{ setNotes\(e\.target\.value\); setReplacedNotes\(null\); \}\}/,
    "typing in the box leaves the undo armed",
  );
});

test("the gap between what a route returns and what a pack needs is still open", () => {
  // Why the notice exists at all. Every extract route lets forty characters
  // through; the screen needs two hundred. If a route's floor ever rises to
  // meet the screen's, the dead end closes at the source and the branch below
  // stops being reachable from that file type.
  for (const [kind, code] of ROUTES) {
    // Non-greedy through the argument: extract-doc measures
    // `materialChars(text.trim())`, and a `[^)]*` stops at the first `)` of
    // `trim()` and finds no floor at all — a scan that passes by not looking.
    const floor = code.match(/materialChars\([\s\S]*?\) < (\d+)/);
    assert.ok(floor, `the ${kind} route's floor moved`);
    assert.ok(
      Number(floor[1]) < NOTES_MIN_CHARS,
      `the ${kind} route refuses below ${floor[1]}, which is not under ${NOTES_MIN_CHARS}`,
    );
  }
  // And the transcript route has no floor on its text at all, which is the
  // case an empty box comes from — see `tooLittleMaterial`.
  assert.equal(tooLittleMaterial(""), true, "an extraction that returned nothing reads as fine");
  assert.equal(tooLittleMaterial("   \n "), true, "whitespace reads as material");
  assert.equal(tooLittleMaterial("x".repeat(NOTES_MIN_CHARS - 1)), true);
  assert.equal(tooLittleMaterial("x".repeat(NOTES_MIN_CHARS)), false, "the floor itself is enough");
  // Not `!canGenerate`: a paste over the ceiling is a different sentence.
  assert.equal(tooLittleMaterial("x".repeat(90_000)), false, "too much reads as too little");
});

test("a file that came back too thin is what gets blamed, not the box", () => {
  for (const [where, fn] of PATHS) {
    assert.match(fn, /setThinExtract\(false\);/, `${where} carries the last file's verdict into this one`);
    assert.match(
      fn,
      /setThinExtract\(tooLittleMaterial\(r\.data\.text\)\);/,
      `${where} does not measure what came back`,
    );
    const cleared = fn.indexOf("setThinExtract(false)");
    assert.ok(cleared < fn.indexOf("setThinExtract(tooLittleMaterial"), `${where} clears the verdict after setting it`);
  }

  const at = UPLOAD.indexOf("{thinExtract && tooLittleMaterial(notes) && (");
  assert.ok(at > 0, "the notice is not tied to the box still being short");
  const notice = UPLOAD.slice(at, at + 600);
  assert.match(notice, /t\("uploads\.tooLittleText"\)/);
  // Amber and `status`, like `partial` above it: the extraction did not fail
  // and there is nothing to retry. An alert would announce a working read as a
  // crash — see the note on the quota box further down that screen.
  assert.match(notice, /role="status"/);
  assert.match(notice, /#F59E0B/);
  assert.equal(notice.includes('role="alert"'), false);
});

test("the sentence sends them somewhere the hint cannot", () => {
  // `needMore` counts characters, which is the only instruction a paste needs
  // and the wrong one for a photograph. This one has to name the file and say
  // what to do with it, or it is the same dead end in a different colour.
  const said = en.uploads.tooLittleText.toLowerCase();
  assert.match(said, /file/, "the sentence does not say what came back thin");
  assert.equal(/\{count\}|\{min\}/.test(en.uploads.tooLittleText), false, "a number is the hint's job, not this one");
  assert.ok(said.length > 60, "the sentence is too short to carry a way out");
});
