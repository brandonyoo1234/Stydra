/**
 * The sentence a student reads while /upload is reading their file has to be
 * about their file.
 *
 * The file tab takes a PDF, a PowerPoint deck, a Word document, or photos of
 * handwritten notes. The line beside its spinner was chosen by which *tab* was
 * open — `mode === "pdf"` — and that is the same value for all four, so a
 * student who uploaded slides was told "Reading your PDF…" about a PDF they had
 * not given us, and a student who uploaded photos was told two things at once:
 * the drop zone said "Reading your photos" while the spinner under it said
 * "Reading your PDF…", about one upload, at one moment.
 *
 * The rule, and not the four cases: whatever this screen says while it reads a
 * selection may only name a format that selection actually has. So the check is
 * run over a corpus built from the app's own lists — every name and every
 * reported type this picker can be handed, crossed — and over all ten
 * languages, with the format vocabulary read off lib/image-mime.ts and
 * lib/upload-file-kind.ts rather than written down here. A fifth format, a
 * sixth sentence, or an eleventh dictionary is covered the day it lands.
 *
 * The second half is the shape that made it possible: a sentence about the
 * upload written out under the "we are reading" guard is a sentence chosen by
 * something other than the upload, whatever it happens to say today.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { LOCALES } from "../lib/i18n/config";
import { isDictionaryLoaded, loadDictionary, translate } from "../lib/i18n";
import { IMAGE_LABEL, IMAGE_MIME, normalizeImageMime } from "../lib/image-mime";
import {
  OFFICE_EXTS,
  PDF_MIME,
  READING_STATUS,
  isDoc,
  readingStatusKey,
  uploadFileKind,
  type PickedFile,
} from "../lib/upload-file-kind";
import { src, guardsAt } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * Every format name this screen has, as a student would see it spelled.
 *
 * Read off the modules that own the formats, so the vocabulary grows with the
 * app. Format names are the one part of these sentences that is not translated
 * — "PDF" is "PDF" in all ten dictionaries — which is what makes one list
 * enough to read every language's sentence with.
 */
const PDF_LABEL = PDF_MIME.split("/")[1].toUpperCase();
const VOCABULARY = [PDF_LABEL, ...OFFICE_EXTS, ...IMAGE_MIME.map((m) => IMAGE_LABEL[m])];

/** Which of those a sentence names, in any language. */
function formatsNamed(sentence: string): string[] {
  const lower = sentence.toLowerCase();
  return VOCABULARY.filter((name) => lower.includes(name.toLowerCase()));
}

/**
 * Which of those a file honestly is — by what it says it is, and by what it is
 * called. Both are the file's own, so naming either is not a lie; naming
 * anything else is.
 */
function formatsOwned(f: PickedFile): Set<string> {
  const owned = new Set<string>();
  const image = normalizeImageMime(f.type);
  if (image) owned.add(IMAGE_LABEL[image]);
  if (f.type === PDF_MIME) owned.add(PDF_LABEL);
  const ext = /\.([a-z0-9]+)$/i.exec(f.name)?.[1].toLowerCase();
  for (const name of VOCABULARY) if (name.toLowerCase() === ext) owned.add(name);
  return owned;
}

/**
 * Selections the file tab can end up holding.
 *
 * Names and reported types crossed rather than paired, because the pairing is
 * exactly what a browser does not guarantee: Windows reports "" for a .pptx,
 * many providers report `application/octet-stream` for anything they don't
 * recognise, and a camera roll hands over `IMG_0001` with no extension at all.
 *
 * The whole cross product, including the selections the picker's own gate turns
 * away: the rule is about what a sentence may name, and a file this screen
 * cannot place is exactly the file it knows least about. `ACCEPTED` is the part
 * a student can reach the reading state with, and is what the coverage below is
 * measured against.
 */
const NAMES = [
  ...[".pdf", ...OFFICE_EXTS.map((e) => `.${e}`)].map((ext) => `lecture-week-3${ext}`),
  "IMG_0001",
  "scan.bin",
];
const REPORTED = [
  "",
  "application/octet-stream",
  PDF_MIME,
  ...IMAGE_MIME,
  "image/jpg",
  "image/jpeg; charset=binary",
  "IMAGE/PNG",
];
const CORPUS: PickedFile[] = NAMES.flatMap((name) => REPORTED.map((type) => ({ name, type })));
const ACCEPTED = CORPUS.filter((f) => isDoc(f) || normalizeImageMime(f.type) !== null);

test("the corpus is every kind of thing the file tab accepts, not a sample of it", () => {
  // The sweep below is a "nothing lies" assertion, and an empty corpus — or one
  // that happens to hold only PDFs — satisfies it in silence.
  const kinds = new Set(ACCEPTED.map((f) => uploadFileKind([f])));
  assert.deepEqual([...kinds].sort(), ["office", "pdf", "photos"], "the corpus is missing a kind of upload");
  assert.ok(CORPUS.length > ACCEPTED.length, "nothing in the corpus is a file this screen turns away");
  for (const ext of OFFICE_EXTS) {
    assert.ok(
      ACCEPTED.some((f) => f.name.toLowerCase().endsWith(`.${ext}`) && uploadFileKind([f]) === "office"),
      `no .${ext} in the corpus — an Office format the picker offers goes unread`,
    );
  }
  for (const mime of IMAGE_MIME) {
    assert.ok(
      ACCEPTED.some((f) => normalizeImageMime(f.type) === mime && uploadFileKind([f]) === "photos"),
      `no ${mime} in the corpus — a photo format the picker offers goes unread`,
    );
  }
  // Nothing the picker takes is a thing this screen has no answer for: a
  // selection the gate accepts and the kind can't name is a spinner with no
  // sentence beside it.
  for (const f of ACCEPTED) {
    assert.notEqual(uploadFileKind([f]), null, `"${f.name}" (${f.type || "no type"}) is accepted and then unnamed`);
  }
});

test("the format detector reads a name where there is one and invents none where there isn't", () => {
  // The positive half of the sweep's tool, on known text, because a detector
  // that found nothing anywhere would pass the sweep over any sentence at all.
  assert.deepEqual(formatsNamed("Reading your PDF..."), [PDF_LABEL]);
  assert.deepEqual(formatsNamed("Reading your material…"), []);
  assert.deepEqual(formatsNamed(""), []);
  assert.ok(VOCABULARY.length >= 6, `only ${VOCABULARY.length} format names found — the lists stopped being read`);
  for (const ext of OFFICE_EXTS) assert.ok(VOCABULARY.includes(ext), `${ext} is offered and unnameable`);
});

test("what the screen says while it reads a file never names a format that file isn't", async () => {
  let checked = 0;
  for (const locale of LOCALES) {
    // The reader's own dictionary, in memory, the way the screen has it. Ten
    // unloaded locales are ten English sentences, and a sweep that read those
    // would be one language claiming to be ten.
    await loadDictionary(locale);
    assert.ok(isDictionaryLoaded(locale), `${locale}: dictionary never loaded — this locale was read in English`);
    for (const f of CORPUS) {
      const key = readingStatusKey([f]);
      const sentence = translate(locale, key);
      // `translate` falls back to the raw key, so this is a student reading
      // "upload.readingPdf" beside a spinner.
      assert.notEqual(sentence, key, `${locale}: "${key}" has no sentence in any dictionary`);
      const owned = formatsOwned(f);
      for (const named of formatsNamed(sentence)) {
        assert.ok(
          owned.has(named),
          `${locale}: "${f.name}" (${f.type || "no reported type"}) is read under "${sentence}", ` +
            `which names ${named} — the student handed over ${[...owned].join(", ") || "none of these"}`,
        );
      }
      checked++;
    }
  }
  assert.ok(checked >= LOCALES.length * 20, `only ${checked} sentence/file pairs were read — the sweep went blind`);
});

test("the reading line on /upload is chosen by the file and not by the tab", () => {
  const page = withoutComments(src("app/upload/page.tsx"));
  assert.ok(
    page.includes("readingStatusKey(docFiles)"),
    "app/upload/page.tsx no longer asks the selection what it is being read",
  );
  // The third spelling of the same question, and the one that drew the icon:
  // a mime prefix answers yes for formats the vision API refuses and no for the
  // `image/jpg` a great many phones report. One question, one answer.
  assert.ok(
    !/type\.startsWith\(["']image\//.test(page),
    "app/upload/page.tsx asks what a file is by mime prefix again — ask uploadFileKind",
  );

  const status = new Set(Object.values(READING_STATUS));
  let underExtracting = 0;
  for (const m of page.matchAll(/\bt\(\s*["']([\w.]+)["']/g)) {
    if (!guardsAt(page, m.index).some((g) => /\bextracting\b/.test(g))) continue;
    underExtracting++;
    assert.ok(
      !status.has(m[1]),
      `app/upload/page.tsx writes "${m[1]}" out under "we are reading" — a sentence about the upload ` +
        "picked by something that never looked at it",
    );
  }
  assert.ok(underExtracting > 0, "nothing was found under an `extracting` guard — the guard walker went blind");
});
