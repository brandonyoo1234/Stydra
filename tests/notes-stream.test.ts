/**
 * What /notes does with a pack while it is still arriving, and with half of one
 * when it stops arriving.
 *
 * This screen has streamed from /api/generate for as long as it has been able
 * to — it sends the longest material in the app and the non-streaming path
 * timed out on it — but it streamed into a local and handed the pack to React
 * once, at the end. Two defects fell out of that, and they are the same line of
 * code seen from either side.
 *
 * The student watched a spinner. A fifty-minute lecture takes sixty to a
 * hundred and fifty seconds to turn into a pack, and for all of it this screen
 * said "Generating your pack…" and nothing else — no way to tell a slow
 * generation from a dead one, on a phone, having just recorded something that
 * cannot be recorded again. /upload has shown the cards appearing since it
 * learned to stream. The keys for it are already in all ten locales.
 *
 * And a connection that dropped at card twenty of twenty-four threw all twenty
 * away. The local went out of scope, the catch set a red sentence, and the
 * student was left with nothing — except that /api/generate meters the pack the
 * moment it answers 200, so a free account was down to two for the month, with
 * the third spent on a red box. The route refunds an *empty* pack; it has no
 * way to know the bytes stopped reaching the browser.
 *
 * So: into state as each line lands, and whatever landed is kept, saved, and
 * labelled with a sentence that says the connection went rather than pretending
 * the pack is whole.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { isEmptyPack } from "../lib/pack-shape";
import en from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

// Named one by one, the way tests/i18n.test.ts does: lib/i18n loads the other
// nine lazily so there is no map to iterate, and a locale added to LOCALES
// without a line here fails that file's own count before it reaches this one.
const DICT = { en, de, es, fr, hi, ja, ko, pt, si, zh };

const NOTES = withoutComments(src("app/notes/page.tsx"));

/** The body of the generate function, braces balanced. */
function generateBody(): string {
  const at = NOTES.indexOf("async function runGenerateFromTranscript(");
  assert.ok(at > 0, "the generate function moved");
  return block(NOTES, NOTES.indexOf("{", at));
}
const GENERATE = generateBody();

/** Its `catch (err) {…}`, which is where the half-written pack is decided. */
function catchBody(): string {
  const at = GENERATE.indexOf("} catch (err) {");
  assert.ok(at > 0, "the generate function stopped catching");
  return block(GENERATE, GENERATE.indexOf("{", at + 2));
}
const CATCH = catchBody();

test("the pack reaches the screen as it arrives, not once at the end", () => {
  // The four writes inside `handleItem`. A push that updates the local and not
  // the state is a card the student paid for and cannot see until the stream
  // ends — which is the whole of the old behaviour, one kind at a time.
  const at = GENERATE.indexOf("const handleItem =");
  assert.ok(at > 0, "handleItem moved");
  const handle = block(GENERATE, GENERATE.indexOf("{", GENERATE.indexOf("=>", at)));
  for (const [kind, setter] of [
    ["title", "setTitle"],
    ["steps", "setStudyGuide"],
    ["concepts", "setKeyConcepts"],
    ["cards", "setFlashcards"],
  ]) {
    assert.ok(
      handle.includes(setter),
      `a ${kind} line is accumulated without reaching the screen — ${setter} is not in handleItem`,
    );
  }
  // Copied, not passed. `setFlashcards(acc.cards)` hands React the same array
  // it already holds, so the next render sees an unchanged reference and draws
  // nothing new — the cards would arrive and the screen would still not move.
  for (const field of ["steps", "concepts", "cards"]) {
    assert.match(
      handle,
      new RegExp(`\\[\\.\\.\\.acc\\.${field}\\]`),
      `acc.${field} is handed to React by reference, so the re-render is skipped`,
    );
  }
});

test("what arrived is somewhere the failure can still reach", () => {
  // Declared before the `try`, which is the whole mechanism. Inside it, the
  // catch cannot name it and there is nothing to keep.
  const accAt = GENERATE.indexOf("const acc = {");
  const tryAt = GENERATE.indexOf("try {");
  assert.ok(accAt > 0, "the accumulator moved");
  assert.ok(tryAt > 0, "the try moved");
  assert.ok(
    accAt < tryAt,
    "the accumulator is scoped inside the try again, so a dropped connection takes the cards with it",
  );
});

test("a pack that was cut off is kept rather than thrown away", () => {
  assert.ok(CATCH.includes("isEmptyPack"), "the catch no longer asks whether anything arrived");
  assert.ok(CATCH.includes("savePack("), "the cards that arrived are shown but never saved");
  assert.ok(CATCH.includes("setCutOff(true)"), "nothing tells the student the pack is short");
  // The red sentence still exists, for everything that threw before a single
  // card arrived, and the kept-pack branch has to leave before reaching it.
  const say = CATCH.indexOf("say(userMessage(err");
  assert.ok(say > 0, "the failure sentence is gone entirely");
  assert.ok(
    CATCH.lastIndexOf("return;", say) > CATCH.indexOf("isEmptyPack"),
    "a kept pack falls through to the red failure banner as well",
  );
});

test("the transcript outlives a pack that is only half of one", () => {
  // `keepDraft("")` is how a finished generation says the lecture has been
  // fully used. Half a pack means the rest of it is still only in the draft,
  // and this screen's draft is the only copy of something that happened once.
  assert.ok(
    !CATCH.includes('keepDraft("")'),
    "the cut-off path clears the draft, so the rest of the lecture is gone with it",
  );
  assert.ok(GENERATE.includes('keepDraft("")'), "the finished path stopped clearing the draft");
});

test("the empty-pack rule has one definition on both sides of the failure", () => {
  // The success path refunds and refuses on `isEmptyPack`; the catch keeps on
  // the negation of it. Two hand-written versions of "is this a pack" is how
  // the screen ends up saving something the route already refunded.
  assert.equal((GENERATE.match(/isEmptyPack\(/g) ?? []).length, 2);
  assert.equal(isEmptyPack({ title: "t", study_guide: [], key_concepts: [], flashcards: [] }), true);
  assert.equal(
    isEmptyPack({ title: "t", study_guide: [], key_concepts: [], flashcards: [{ question: "q", answer: "a" }] }),
    false,
    "one card is a pack worth keeping, and the catch keeps what this says is a pack",
  );
});

test("the wait has something in it", () => {
  // The banner, and the transcript view standing down so it is not sitting on
  // top of its own output for two minutes.
  assert.match(NOTES, /\{\(hasResults \|\| generating\) && \(/, "the results view still waits for the end");
  assert.match(NOTES, /\{!hasResults && !generating && \(/, "the record controls still sit over the arriving pack");
  for (const key of ["streamReading", "streamGuide", "streamConcepts", "streamCards", "streamCounts"]) {
    assert.ok(NOTES.includes(`upload.${key}`), `the progress banner lost ${key}`);
    assert.ok(key in en.upload, `upload.${key} is gone from the dictionary`);
  }
});

test("a dropped connection and a model that ran out are different sentences", () => {
  // Both are amber and both sit over a real pack, which is exactly why they
  // are easy to merge — and merging them tells somebody whose train went into
  // a tunnel that the model reached its limit.
  assert.ok("noticeCutOff" in en.notes, "notes.noticeCutOff is gone");
  // Every locale, not just this one: the merge this guards against is a
  // translator deciding two amber boxes about an incomplete pack are one
  // sentence, and that decision is made nine more times after this file.
  for (const [loc, d] of Object.entries(DICT)) {
    assert.notEqual(d.notes.noticeCutOff, d.upload.noticeTruncated, `${loc} says the same thing twice`);
  }
  // And the English one has to name what happened, because it is the source
  // the other nine are written from and the only claim the code makes: the
  // bytes stopped, nothing decided anything. A sentence that reads like
  // `noticeTruncated` is one the other nine will be translated to match.
  assert.match(en.notes.noticeCutOff, /connection/i, "the source sentence stopped saying what went wrong");
  assert.match(NOTES, /\{cutOff && !generating && \(/, "the cut-off notice is not rendered on its own condition");
  assert.match(NOTES, /\{truncated && !generating && \(/, "the truncation notice lost its condition");
});
