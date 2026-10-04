/**
 * Every file a student picked is either read or named.
 *
 * /upload's file tab reads one document, or up to five photos. A selection is
 * whatever the student dragged in: a folder, a multi-select, a phone's share
 * sheet. The screen used to keep what it could use and say nothing about the
 * rest — three decks became one, and a file of a kind it cannot read vanished
 * outright as long as something readable came with it.
 *
 * Both are the same defect: the screen acted on a selection the student did not
 * make and drew a true sentence about it. Three decks in, one file name on the
 * drop zone, a pack generated from a third of the material, and nothing on the
 * screen ever mentioning the other two — found out at the exam.
 *
 * The rule this pins is the total one, and it is a property rather than a list:
 * for ANY selection the sort accepts, the files it chose and the files it named
 * as ignored are together exactly the files that were picked — each one once,
 * none invented. That is what makes "the screen names what it leaves out" a
 * sentence with teeth: a file missing from both lists is a file that
 * disappeared without a word, and the property forbids one existing.
 *
 * The reasons are pinned to what they claim, too. "extra" says *this screen
 * reads that many at a time*, so it may only ever be the same kind as what was
 * chosen: a second document beside a document, or a photo past the limit
 * beside photos. "kind" says *this screen cannot read that at all*, so it may
 * only be a file that is neither document nor photo. Getting those backwards is
 * a sentence about the wrong file — it would send a student off to upload a
 * .txt "separately", which will fail the same way.
 *
 * And the two whole-selection refusals stay refusals, matched to the exact
 * condition each names rather than to whichever one the checks happen to reach
 * first: a mixed drag, and a selection with nothing readable in it. A third,
 * more photos than the route takes, used to refuse the whole selection; since
 * w34 the first five are read and the rest are named as extras, like the second
 * and third deck in a drag always were.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { sortPicked, ignoredFor, type PickedOutcome } from "../lib/picked-files";
import { isDoc, isTextNotes, type PickedFile } from "../lib/upload-file-kind";
import { normalizeImageMime } from "../lib/image-mime";
import { isDictionaryLoaded, loadDictionary, LOCALES, translate } from "../lib/i18n";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");

const MAX_PHOTOS = 5;

/** Deterministic, so a corpus failure is a corpus failure and not a coin. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/**
 * The shapes a real picker hands over, including the awkward ones.
 *
 * The empty `type` entries are not padding: a machine with no PDF reader
 * installed reports "" for an ordinary lecture handout, Windows regularly
 * reports "" for .pptx, and a drag out of an application often supplies no type
 * at all. `image/jpg` and a charset suffix are what phones actually send.
 */
const SHAPES: { file: PickedFile; kind: "doc" | "photo" | "notes" | "neither" }[] = [
  { file: { name: "week1.pdf", type: "application/pdf" }, kind: "doc" },
  { file: { name: "handout.pdf", type: "" }, kind: "doc" },
  { file: { name: "lecture.pptx", type: "" }, kind: "doc" },
  { file: { name: "seminar.PPTX", type: "application/vnd.ms-powerpoint" }, kind: "doc" },
  { file: { name: "essay.docx", type: "" }, kind: "doc" },
  { file: { name: "page1.jpg", type: "image/jpeg" }, kind: "photo" },
  { file: { name: "page2.jpg", type: "image/jpg" }, kind: "photo" },
  { file: { name: "board.png", type: "image/png; charset=binary" }, kind: "photo" },
  { file: { name: "scan.webp", type: "image/webp" }, kind: "photo" },
  // Read into the notes box by /upload before this sort (w40), so beside a
  // document or photos they are one kind too many.
  { file: { name: "notes.txt", type: "text/plain" }, kind: "notes" },
  { file: { name: "Cells.md", type: "" }, kind: "notes" },
  { file: { name: "syllabus.pages", type: "" }, kind: "neither" },
  { file: { name: "deck.key", type: "application/x-iwork-keynote-sffkey" }, kind: "neither" },
  { file: { name: "old.ppt", type: "application/vnd.ms-powerpoint" }, kind: "neither" },
  { file: { name: "clip.mp4", type: "video/mp4" }, kind: "neither" },
  { file: { name: "diagram.svg", type: "image/svg+xml" }, kind: "neither" },
];

/**
 * The shapes' own claim about each file, checked against the modules that
 * decide it — so a corpus that quietly stops producing documents, or a
 * `normalizeImageMime` that changes its mind about `image/svg+xml`, is a
 * failure here rather than a corpus that agrees with everything.
 */
test("the corpus knows what each of its files is", () => {
  for (const { file, kind } of SHAPES) {
    const doc = isDoc(file);
    const photo = !doc && normalizeImageMime(file.type) !== null;
    const actual = doc ? "doc" : photo ? "photo" : isTextNotes(file) ? "notes" : "neither";
    assert.equal(actual, kind, `${file.name} is ${actual}, corpus says ${kind}`);
  }
});

/** A picked file, unique by identity so the accounting can't be fooled by a name. */
type Picked = PickedFile & { at: number };

/**
 * A selection, sometimes photo-heavy on purpose.
 *
 * A uniform draw over the shapes almost never gets past five photos in one
 * selection, so the photos-past-the-limit case would have been asserted about a
 * case the corpus never built — which is how a guard passes for free. A camera
 * roll multi-select is the ordinary way it is reached in real use, so the
 * corpus builds one.
 */
function selection(next: () => number): Picked[] {
  const cameraRoll = next() < 0.25;
  const photos = SHAPES.filter((s) => s.kind === "photo");
  const others = SHAPES.filter((s) => s.kind !== "photo");
  const n = cameraRoll ? 3 + Math.floor(next() * 7) : 1 + Math.floor(next() * 7);
  const picked: Picked[] = [];
  for (let at = 0; at < n; at++) {
    // A camera roll is mostly photos, with the odd screenshot-of-something-else
    // in it — enough of them to reach the cap, not so uniform that nothing else
    // ever lands beside them.
    const pool = cameraRoll ? (next() < 0.85 ? photos : others) : SHAPES;
    const shape = pool[Math.floor(next() * pool.length)];
    picked.push({ ...shape.file, at });
  }
  return picked;
}

const kindOf = (f: PickedFile) =>
  isDoc(f) ? "doc" : normalizeImageMime(f.type) !== null ? "photo" : isTextNotes(f) ? "notes" : "neither";

test("a file the student picked is either read or named, never dropped in silence", () => {
  const next = rng(20260818);

  let accepted = 0;
  let withExtra = 0;
  let withKind = 0;
  let withExtraPhotos = 0;
  const refused = { mixed: 0, textWithFile: 0, unsupported: 0 };

  for (let i = 0; i < 400; i++) {
    const picked = selection(next);
    const out = sortPicked(picked, MAX_PHOTOS) as PickedOutcome<Picked>;
    assert.notEqual(out, null, "a non-empty selection is an outcome");

    const docs = picked.filter((f) => kindOf(f) === "doc");
    const photos = picked.filter((f) => kindOf(f) === "photo");
    const notes = picked.filter((f) => kindOf(f) === "notes");

    if (!out.ok) {
      refused[out.reason]++;
      // Each refusal is matched to the condition it names, not to whichever
      // check happened to fire — "up to 5 photos" about a mixed drag would be
      // an answer to a question the student didn't ask.
      if (out.reason === "mixed") {
        // "mixed" is the sentence about a document *and photos*, so both are
        // in the drag — a notes file beside one of them has its own reason.
        assert.ok(docs.length > 0 && photos.length > 0, `deck ${i}: mixed without a document and a photo`);
      } else if (out.reason === "textWithFile") {
        assert.ok(notes.length > 0 && docs.length + photos.length > 0, `deck ${i}: textWithFile without notes beside a file`);
        assert.ok(docs.length === 0 || photos.length === 0, `deck ${i}: a document with photos told only about the notes`);
      } else {
        assert.equal(out.reason, "unsupported", `deck ${i}: refused for ${String(out.reason)}`);
        assert.equal(docs.length + photos.length, 0, `deck ${i}: unsupported with something readable`);
      }
      continue;
    }
    accepted++;

    // The whole property: chosen + ignored is exactly what was picked, each
    // file once, nothing invented.
    const seen = [...out.chosen, ...out.ignored.map((g) => g.file)];
    assert.deepEqual(
      seen.map((f) => f.at).sort((a, b) => a - b),
      picked.map((f) => f.at),
      `deck ${i}: the sort did not account for every file`,
    );
    assert.equal(new Set(seen.map((f) => f.at)).size, seen.length, `deck ${i}: a file came back twice`);

    // What was chosen is one readable thing, in the quantity the routes take.
    assert.ok(out.chosen.length > 0, `deck ${i}: accepted and read nothing`);
    const chosenKinds = new Set(out.chosen.map(kindOf));
    assert.equal(chosenKinds.size, 1, `deck ${i}: chose two kinds at once`);
    if (chosenKinds.has("doc")) {
      assert.equal(out.chosen.length, 1, `deck ${i}: chose ${out.chosen.length} documents`);
      assert.equal(out.chosen[0].at, docs[0].at, `deck ${i}: chose a document other than the first`);
    } else {
      // The first photos picked, as many as the route takes — never a later
      // photo in place of an earlier one.
      assert.deepEqual(
        out.chosen.map((f) => f.at),
        photos.slice(0, MAX_PHOTOS).map((f) => f.at),
        `deck ${i}: chose other than the first ${MAX_PHOTOS} photos`,
      );
    }

    // Each reason is about the file it is attached to.
    const extra = ignoredFor(out.ignored, "extra");
    const kind = ignoredFor(out.ignored, "kind");
    if (extra.length > 0) withExtra++;
    if (kind.length > 0) withKind++;
    for (const f of extra) {
      assert.ok(chosenKinds.has(kindOf(f)), `deck ${i}: ${f.name} called an extra beside a selection of another kind`);
    }
    if (chosenKinds.has("photo")) {
      if (extra.length > 0) withExtraPhotos++;
      assert.deepEqual(
        extra.map((f) => f.at),
        photos.slice(MAX_PHOTOS).map((f) => f.at),
        `deck ${i}: a photo past the limit went unnamed`,
      );
    }
    for (const f of kind) {
      assert.equal(kindOf(f), "neither", `deck ${i}: ${f.name} called unreadable`);
    }
    // And every unreadable file present is named — the case that used to be
    // silent whenever something readable came with it.
    assert.deepEqual(
      kind.map((f) => f.at),
      picked.filter((f) => kindOf(f) === "neither").map((f) => f.at),
      `deck ${i}: an unreadable file went unnamed`,
    );
    // Named in the order the picker showed them, not in sorted order.
    assert.deepEqual(
      out.ignored.map((g) => g.file.at),
      [...out.ignored.map((g) => g.file.at)].sort((a, b) => a - b),
      `deck ${i}: named the ignored files out of order`,
    );
  }

  // The corpus has to actually contain the shapes the assertions above are
  // about, or every one of them passes for free.
  assert.ok(accepted >= 100, `only ${accepted} selections were accepted`);
  assert.ok(withExtra >= 25, `only ${withExtra} selections had a second document`);
  assert.ok(withKind >= 25, `only ${withKind} selections carried an unreadable file`);
  assert.ok(refused.mixed >= 25, `only ${refused.mixed} mixed refusals`);
  assert.ok(refused.textWithFile >= 10, `only ${refused.textWithFile} notes-beside-a-file refusals`);
  assert.ok(refused.unsupported >= 5, `only ${refused.unsupported} unsupported refusals`);
  assert.ok(withExtraPhotos >= 3, `only ${withExtraPhotos} selections went past the photo limit`);
});

test("seven pages photographed at once: the first five are read and the other two are named", () => {
  const picked = Array.from({ length: 7 }, (_, i) => ({ name: `page${i + 1}.jpg`, type: "image/jpeg" }));
  const out = sortPicked(picked, MAX_PHOTOS);
  assert.ok(out !== null && out.ok, "seven photos were refused whole");
  assert.deepEqual(out.chosen.map((f) => f.name), ["page1.jpg", "page2.jpg", "page3.jpg", "page4.jpg", "page5.jpg"]);
  assert.deepEqual(ignoredFor(out.ignored, "extra").map((f) => f.name), ["page6.jpg", "page7.jpg"]);
  assert.deepEqual(ignoredFor(out.ignored, "kind"), []);
  assert.deepEqual([...out.chosen, ...out.ignored.map((g) => g.file)], picked, "a page went missing");
});

test("three weeks of slides dropped at once says which two aren't being read", () => {
  const picked = [
    { name: "week1.pptx", type: "" },
    { name: "week2.pptx", type: "" },
    { name: "week3.pptx", type: "" },
  ];
  const out = sortPicked(picked, MAX_PHOTOS);
  assert.ok(out !== null && out.ok);
  assert.deepEqual(out.chosen.map((f) => f.name), ["week1.pptx"]);
  assert.deepEqual(ignoredFor(out.ignored, "extra").map((f) => f.name), ["week2.pptx", "week3.pptx"]);
  assert.deepEqual(ignoredFor(out.ignored, "kind"), []);
});

test("a file this screen can't read is named whether or not something readable came with it", () => {
  const alone = sortPicked([{ name: "syllabus.pages", type: "" }], MAX_PHOTOS);
  assert.ok(alone !== null && !alone.ok);
  assert.equal(alone.reason, "unsupported");

  const together = sortPicked(
    [{ name: "page1.jpg", type: "image/jpeg" }, { name: "syllabus.pages", type: "" }],
    MAX_PHOTOS,
  );
  assert.ok(together !== null && together.ok);
  assert.deepEqual(together.chosen.map((f) => f.name), ["page1.jpg"]);
  assert.deepEqual(ignoredFor(together.ignored, "kind").map((f) => f.name), ["syllabus.pages"]);
});

test("a drag carrying no files at all leaves the screen as it was", () => {
  assert.equal(sortPicked([], MAX_PHOTOS), null);
});

/**
 * A notes file picked beside a document or photos (w43).
 *
 * It is read into the notes box on its own, so the drag is refused. It used to
 * be refused as "mixed", whose sentence — "Upload one document, or photos — not
 * both at once" — is about photos: a student who dragged lecture.pdf and
 * notes.md had picked no photo, and was left to guess the notes go alone.
 */
test("a .txt or .md beside a document or photos is refused for being notes, not for photos", () => {
  const md = { name: "notes.md", type: "" };
  const txt = { name: "notes.txt", type: "text/plain" };
  const pdf = { name: "lecture.pdf", type: "application/pdf" };
  const deck = { name: "deck.pptx", type: "" };
  const photo = { name: "page1.jpg", type: "image/jpeg" };
  for (const picked of [[md, pdf], [pdf, txt], [txt, deck], [md, photo], [photo, photo, txt]]) {
    const out = sortPicked(picked, MAX_PHOTOS);
    assert.ok(out !== null && !out.ok, `${picked.map((f) => f.name).join(" + ")} was accepted`);
    assert.equal(out.reason, "textWithFile", `${picked.map((f) => f.name).join(" + ")}`);
  }
  // A document with photos is still "mixed", notes or no notes: that sentence
  // is the true one, and the photos are the first thing to take out.
  for (const picked of [[pdf, photo], [md, pdf, photo]]) {
    const out = sortPicked(picked, MAX_PHOTOS);
    assert.ok(out !== null && !out.ok);
    assert.equal(out.reason, "mixed");
  }
  // Notes beside something unreadable is still nothing this sort can read.
  const rtf = sortPicked([md, { name: "x.rtf", type: "" }], MAX_PHOTOS);
  assert.ok(rtf !== null && !rtf.ok);
  assert.equal(rtf.reason, "unsupported");
});

test("/upload answers each refusal with its own sentence", () => {
  const page = readFileSync(join(ROOT, "app/upload/page.tsx"), "utf8");
  const at = page.indexOf("const sorted = sortPicked(picked, MAX_PHOTOS)");
  assert.ok(at >= 0, "/upload no longer sorts with sortPicked");
  const branch = page.slice(at, page.indexOf("return;", page.indexOf("if (!sorted.ok)", at)));
  assert.match(branch, /sorted\.reason === "mixed"\s*\?\s*t\("uploads\.mixedTypes"\)/);
  assert.match(branch, /sorted\.reason === "textWithFile"\s*\?\s*t\("uploads\.textAlone"\)/,
    "a notes file beside a document is not told uploads.textAlone");
});

test("every language names .txt and .md where /upload says what it takes", async () => {
  for (const locale of LOCALES) {
    // `translate` answers in English for a locale whose dictionary is not in
    // memory, which would check en ten times over.
    await loadDictionary(locale);
    assert.ok(isDictionaryLoaded(locale), `${locale}'s dictionary did not load`);
    const kind = translate(locale, "uploads.ignoredKind", { names: "data.xlsx" });
    const alone = translate(locale, "uploads.textAlone");
    for (const [key, text] of [["ignoredKind", kind], ["textAlone", alone]] as const) {
      assert.ok(text.includes(".txt") && text.includes(".md"), `${locale} uploads.${key} leaves out .txt or .md: ${text}`);
    }
    assert.ok(kind.includes("data.xlsx"), `${locale} uploads.ignoredKind lost {names}`);
  }
});
