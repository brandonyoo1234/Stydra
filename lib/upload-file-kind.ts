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
import { normalizeImageMime } from "./image-mime";

/** The Office formats this screen takes, in the one place that lists them. */
export const OFFICE_EXTS = ["pptx", "docx"] as const;

// Browsers are inconsistent about the MIME type they report for Office files
// (Windows especially often sends ""), so match on the extension too.
const OFFICE_EXT = new RegExp(`\\.(${OFFICE_EXTS.join("|")})$`, "i");

/** What a PDF says it is. */
export const PDF_MIME = "application/pdf";

/**
 * Just enough of a `File` to answer any of this — a name and a reported type.
 *
 * Not `File` itself, so the rule can be asked of a selection in a test without
 * a DOM to build one in.
 */
export type PickedFile = Pick<File, "name" | "type">;

/** The three things the file tab can be holding. */
export type UploadFileKind = "pdf" | "office" | "photos";

export function isDoc(f: PickedFile): boolean {
  return f.type === PDF_MIME || OFFICE_EXT.test(f.name);
}

/**
 * What this selection is, or null when it is nothing this screen handles.
 *
 * Read off the first file because a selection is never mixed: `acceptFiles`
 * refuses documents and photos together, and keeps only the first document.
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
  if (first.type === PDF_MIME) return "pdf";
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
