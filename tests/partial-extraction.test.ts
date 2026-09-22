/**
 * The warning about a half-read file, left standing over somebody else's text.
 *
 * When an extraction stops before the file does, /upload puts an amber line
 * above the notes box: we could only read part of that. It matters — the text
 * below ends mid-sentence, which is indistinguishable from a page break, and
 * nothing else on the screen hints that pages are missing. Its own comment says
 * it stays "until something replaces them".
 *
 * Nothing made that true. It was a sentence in state, cleared by the two
 * extractions and by picking a new file, and the box underneath is a textarea.
 * The obvious response to "we could only read part of that" is to select all
 * and paste the notes you typed yourself — and the warning stayed, now a claim
 * about text the extraction never saw. Empty the box and it warned about
 * nothing. Paste a different subject and it warned about that.
 *
 * Two changes, one shape. The flag is the *ending* the extraction produced
 * rather than a finished sentence, so the warning holds exactly while the box
 * still ends where the extraction stopped; and the sentence is drawn at render,
 * so it follows a language change like `truncated` beside it rather than being
 * frozen in whatever language it was raised in.
 *
 * What that buys, in the order a student meets it: fix a typo in the middle of
 * forty pages and the warning stands. Type the missing pages in yourself and it
 * goes, because you finished it. Replace the lot and it goes. Empty the box and
 * it goes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { TAIL_CHARS, cutShortTail, isStillCutShort } from "../lib/extraction-tail";

const UPLOAD = withoutComments(src("app/upload/page.tsx"));

const LECTURE =
  "Chapter 1. The mitochondrion is the site of oxidative phosphorylation, where the proton " +
  "gradient across the inner membrane drives ATP synthase. The chapter continues past the point " +
  "the model stopped reading and ends mid-sen";

test("the warning stands over the text it was raised about", () => {
  const tail = cutShortTail(LECTURE);
  assert.ok(isStillCutShort(tail, LECTURE), "the warning went away over its own extraction");
});

test("pasting your own notes over it takes the warning away", () => {
  // The case the whole unit is about. Nothing here is the extraction's, so
  // nothing here was cut short.
  const tail = cutShortTail(LECTURE);
  assert.equal(isStillCutShort(tail, "My own typed notes on the mitochondrion, complete."), false);
});

test("emptying the box takes the warning away", () => {
  assert.equal(isStillCutShort(cutShortTail(LECTURE), ""), false);
});

test("typing the missing pages in yourself takes the warning away", () => {
  // The student did the thing the warning asked for. It has stopped being true,
  // and a warning that can't be answered is one students learn to read past.
  const finished = LECTURE + "tence — which is where I picked it up by hand, and here is the rest of it.";
  assert.equal(isStillCutShort(cutShortTail(LECTURE), finished), false);
});

test("fixing a typo up the page leaves the warning alone", () => {
  // The other direction, and the reason this isn't just cleared on keystroke:
  // an edit anywhere but the very end still leaves a document with its pages
  // missing, and that is the fact the student needs at generate time.
  const fixed = LECTURE.replace("mitochondrion", "mitochondrion (sic)");
  assert.notEqual(fixed, LECTURE);
  assert.ok(isStillCutShort(cutShortTail(LECTURE), fixed), "one corrected word threw the warning away");
});

test("an extraction that produced nothing has nothing to warn about", () => {
  // An empty tail would match every box in existence, including the empty one,
  // so blank comes back as null rather than as "".
  for (const empty of ["", "   ", "\n\t "]) {
    assert.equal(cutShortTail(empty), null, JSON.stringify(empty));
  }
  assert.equal(isStillCutShort(null, "anything at all"), false);
  assert.equal(isStillCutShort(null, ""), false);
});

test("a short extraction is watched whole", () => {
  // Shorter than the tail: `slice(-n)` gives back the lot, which is right —
  // there is no ending to isolate from the rest of it.
  assert.equal(cutShortTail("Half a line."), "Half a line.");
  assert.equal(cutShortTail(LECTURE)?.length, TAIL_CHARS);
});

test("the screen derives the warning rather than storing it", () => {
  assert.match(
    UPLOAD,
    /const cutShort = isStillCutShort\(cutShortAt, notes\);/,
    "the partial-extraction warning is stored again, so it can outlive the notes",
  );
  // The sentence at render, not at the moment the flag arrived: `truncated`
  // in the same file carries the same note about following a language change.
  assert.match(UPLOAD, /<p role="status"[^>]*>\{t\("uploads\.partial"\)\}<\/p>/);
  assert.doesNotMatch(UPLOAD, /setCutShortAt\(t\(/, "the warning is a stored sentence again");
});

test("the notes box has no handler quietly deciding the warning is over", () => {
  // The tempting shortcut was clearing it in `onChange`, which throws the
  // warning away on the first corrected word — the reading above says why that
  // is the wrong direction. The predicate is the only thing that decides.
  const start = UPLOAD.indexOf('<textarea id="upload-notes"');
  assert.notEqual(start, -1, "the notes box moved or vanished");
  const box = UPLOAD.slice(start, UPLOAD.indexOf("/>", start));
  assert.match(box, /onChange=\{\(e\) => \{?\s*setNotes\(e\.target\.value\);?/,
    "the notes box stopped writing the box it is the box for");
  // Named rather than pinned to the whole handler. The handler is allowed to
  // grow — `setReplacedNotes(null)` withdrawing the undo button on the first
  // keystroke lives there, and it is about a different piece of state — but
  // none of the three warnings on this screen may be *stored* closed by a
  // keystroke, which is the rule this file exists for. Each of them is derived
  // at render from what is in the box, so typing already clears the ones that
  // typing should clear.
  for (const setter of ["setCutShortAt", "setThinExtract", "setTruncated"]) {
    assert.ok(!box.includes(setter), `the notes box decides ${setter} on a keystroke`);
  }
});
