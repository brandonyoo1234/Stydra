/**
 * What the student actually handed the file tab, decided once.
 *
 * `/upload`'s file tab takes four different things — a PDF, a PowerPoint deck,
 * a Word document, or up to five photos of handwritten notes — and its own
 * label says so: "Drop a PDF, slides or photos here". Three separate questions
 * were then being asked about that one selection, each in its own spelling, and
 * only one of them was right:
 *
 *  - which extraction route to POST to, by mime and extension (`routeFor`,
 *    which stays in the page because the route paths belong on the screen that
 *    calls them — it asks this file which kind it has and nothing else);
 *  - which icon to draw, by `type.startsWith("image/")`;
 *  - **what to say while it uploads**, by which *tab* was open.
 *
 * The last one is the one that lied. The tab is `mode === "pdf"` whatever is in
 * it, so the line beside the spinner read "Reading your PDF…" for a .pptx and
 * for a .docx — a sentence about a file the student had not given us. For
 * photos it was worse than wrong, it was doubled: the zone printed "Reading
 * your photos — this takes a few seconds longer than text" and the spinner
 * under it said "Reading your PDF…" at the same time, on the same screen, about
 * the same upload.
 *
 * So the kind is answered here, from the file, and everything the screen says
 * or does about the selection is drawn from that one answer. There is one
 * sentence at a time and it is about what was picked.
 *
 * Client-safe on purpose, which is why the office extensions are re-stated here
 * rather than imported from lib/office-text.ts: that module is the parser and
 * pulls in `node:zlib`, so a client component cannot read it without dragging a
 * server runtime into the bundle — the same split lib/notes-limits.ts exists
 * for. What is here is only the naming, not the reading.
 */
import { IMAGE_ACCEPT, normalizeImageMime } from "./image-mime";

/** The Office formats this screen takes, in the one place that lists them. */
export const OFFICE_EXTS = ["pptx", "docx"] as const;

/**
 * Every document extension the file tab offers, PDF included.
 *
 * PDF is in the list because it was in the picker and nowhere else. `.pdf` was
 * written out by hand in /upload's `accept` string, and the only question this
 * file asked about a PDF was whether the browser had said `application/pdf` —
 * so the one format the screen is named after was the one format it recognised
 * by nothing but hearsay. See `uploadFileKind` for what that cost.
 */
export const DOC_EXTS = ["pdf", ...OFFICE_EXTS] as const;

/**
 * Plain-text notes: what a student typed in Notes, Obsidian or a code editor
 * and saved. Not a fourth upload kind — nothing is posted and nothing is
 * extracted. /upload reads the file in the browser and puts its text in the
 * notes box, which is where it was going to end up anyway. Before this the
 * picker greyed these out and a drop was refused as "unsupported" under a
 * sentence listing image formats, for a file that is already the notes.
 */
export const TEXT_EXTS = ["txt", "md", "markdown"] as const;

/** What a browser calls those, when it calls them anything. */
export const TEXT_MIMES = ["text/plain", "text/markdown", "text/x-markdown"] as const;

const TEXT_EXT = new RegExp(`\\.(${TEXT_EXTS.join("|")})$`, "i");

// Browsers are inconsistent about the MIME type they report for these files
// (Windows especially often sends ""), so match on the extension too.
const OFFICE_EXT = new RegExp(`\\.(${OFFICE_EXTS.join("|")})$`, "i");
const PDF_EXT = /\.pdf$/i;

/** What a PDF says it is, when it says anything. */
export const PDF_MIME = "application/pdf";

/**
 * What the file tab's Browse button offers, derived from the lists above.
 *
 * Here rather than in the page because the picker's offer and this file's
 * answer are two halves of one promise, and they were living in two files: the
 * page offered `.pdf` and this one had never heard of it. A picker is a claim
 * that the screen can take what it is showing you — so the list it shows and
 * the list it can place are now the same list, and `tests/picker-places-what-
 * it-offers.test.ts` holds them to it.
 */
export const UPLOAD_ACCEPT = [...DOC_EXTS.map((e) => `.${e}`), ...TEXT_EXTS.map((e) => `.${e}`), IMAGE_ACCEPT].join(",");

/**
 * Just enough of a `File` to answer any of this — a name and a reported type.
 *
 * Not `File` itself, so the rule can be asked of a selection in a test without
 * a DOM to build one in.
 */
export type PickedFile = Pick<File, "name" | "type">;

/**
 * Whether this is a plain-text notes file, to be read into the notes box.
 *
 * By name, whatever the type says (a .md is "" on most machines), or by a text
 * type when the name says nothing. A document never counts, whatever type it
 * arrived with: `notes.pdf` reported as text/plain is still a PDF.
 */
export function isTextNotes(f: PickedFile): boolean {
  if (isDoc(f)) return false;
  if (TEXT_EXT.test(f.name)) return true;
  const type = f.type.split(";")[0].trim().toLowerCase();
  return (TEXT_MIMES as readonly string[]).includes(type);
}

/** The three things the file tab can be holding. */
export type UploadFileKind = "pdf" | "office" | "photos";

/**
 * Whether this is one of the documents, rather than a photo.
 *
 * Asked of the kind rather than spelled out a second time. It was spelled out a
 * second time, and the two spellings disagreed about a PDF the moment the
 * browser reported no type: `acceptFiles` on /upload sorts a selection into
 * documents and photos with this, so a file neither half claims is turned away.
 */
export function isDoc(f: PickedFile): boolean {
  const kind = uploadFileKind([f]);
  return kind === "pdf" || kind === "office";
}

/**
 * What this selection is, or null when it is nothing this screen handles.
 *
 * Read off the first file because a selection is never mixed: `acceptFiles`
 * refuses documents and photos together, and keeps only the first document.
 *
 * A name counts as an answer, for PDFs as much as for the Office formats. It
 * did not, and only the PDF was asked about by media type alone — the one
 * format /upload's own picker names first, the one the /pdf-to-flashcards
 * landing page sends students here holding. `file.type` is whatever the
 * operating system's type database happened to know; a machine with no PDF
 * reader installed reports "" for a perfectly ordinary lecture handout, as does
 * a drag out of an application that supplies no type at all. That file failed
 * this test, failed the photo test after it, and was refused as "unsupported"
 * by a screen that had just offered `.pdf` in its own file dialog — under a
 * sentence listing the image formats to use instead, about a file that is not
 * an image and never claimed to be.
 *
 * `normalizeImageMime` rather than `type.startsWith("image/")`, for the reason
 * lib/image-mime.ts gives: the operating system's type database says
 * `image/jpg` for a great many ordinary photos and appends `; charset=…` to
 * others, and a prefix test also answers yes for formats the vision API will
 * not take. The kind decides which sentence a student reads, so it has to be
 * the same question the picker and the route already ask.
 */
export function uploadFileKind(files: readonly PickedFile[]): UploadFileKind | null {
  const first = files[0];
  if (!first) return null;
  if (first.type === PDF_MIME || PDF_EXT.test(first.name)) return "pdf";
  if (OFFICE_EXT.test(first.name)) return "office";
  return normalizeImageMime(first.type) !== null ? "photos" : null;
}

/**
 * The sentence shown while each kind is being read.
 *
 * Keys rather than text, so the words are still resolved by `t()` at render and
 * still follow a language change — the same reason `truncated` on /upload is a
 * boolean and not a string.
 *
 * Office gets "Reading your material…" rather than a sentence naming
 * PowerPoint or Word. It is the honest sentence already translated into all ten
 * dictionaries — the streaming banner says it while /api/generate reads the
 * same material — and a sentence that names no format cannot name the wrong
 * one. A key of its own would be a warmer sentence and ten translations; this
 * is the part that has to be true.
 */
const READING_STATUS_ANY = "upload.streamReading";

export const READING_STATUS: Readonly<Record<UploadFileKind, string>> = {
  pdf: "upload.readingPdf",
  office: READING_STATUS_ANY,
  photos: "uploads.readingPhotos",
};

/**
 * What to say while this selection is being read.
 *
 * Total, because the line it fills is drawn from `extracting` and not from the
 * selection: there is no state in which the spinner is up and this has no
 * answer, and a blank line beside a spinner is a screen saying nothing about
 * what it is doing.
 */
export function readingStatusKey(files: readonly PickedFile[]): string {
  const kind = uploadFileKind(files);
  return kind === null ? READING_STATUS_ANY : READING_STATUS[kind];
}
