/**
 * What /upload's file tab does with the selection a student handed it.
 *
 * The tab takes one document or up to five photos, and the student's selection
 * is whatever they dragged in — a folder, a multi-select, a phone's share
 * sheet. Sorting the two used to happen inline in `acceptFiles`, and it kept
 * exactly what it could use and said nothing about the rest:
 *
 *  - Three lecture decks in one drag became `[docs[0]]`. The zone then drew a
 *    single file name, which is a true sentence about a selection the student
 *    did not make. They picked three weeks of slides, generated a pack out of
 *    one of them, and nothing on the screen ever mentioned the other two.
 *  - A file of a kind this screen cannot read vanished if anything readable
 *    came with it. Dropped on its own it got "Unsupported file. Upload a PDF,
 *    .pptx, .docx, or a photo" — a clear answer. Dropped next to a photo it got
 *    silence, which is the same screen answering the same question two ways
 *    depending on what else was in the drag.
 *
 * So the sort is total here: every file the student picked comes back either
 * chosen or ignored-with-a-reason, and /upload names the ignored ones. The
 * reason travels as a tag rather than a sentence, for the reason `truncated`
 * on /upload is a boolean — a sentence would be frozen in the language it was
 * raised in, and this one is raised while the student is looking at the picker
 * and read after they may have changed languages.
 *
 * Client-safe, like lib/upload-file-kind.ts and for the same reason: this is
 * the naming, not the reading.
 */
import { isDoc, isTextNotes, type PickedFile } from "./upload-file-kind";
import { normalizeImageMime } from "./image-mime";
import { MAX_NOTES_CHARS } from "./notes-limits";

/** Why a file the student picked is not going to be read. */
export type IgnoredWhy =
  /**
   * More than this screen reads at once: a second (or third) document, or a
   * photo past the photo limit. Which of the two is told by the chosen files —
   * an extra is always the same kind as what was chosen.
   */
  | "extra"
  /** Neither a document nor a photo — nothing this screen can read at all. */
  | "kind";

export type Ignored<F extends PickedFile> = { file: F; why: IgnoredWhy };

/**
 * A selection this screen refuses whole, named by why rather than by sentence.
 *
 * "mixed" and "unsupported" were already refusals before this module existed
 * and they stay refusals: nothing is taken, so there is nothing for a notice to
 * sit beside. "textWithFile" is a .txt or .md picked beside a document or
 * photos (w43): the notes file is read on its own, so that drag is refused too,
 * and told so in a sentence of its own.
 *
 * A third, "tooManyPhotos", is gone. Seven pages of a chapter photographed in
 * one go used to be refused whole — "Up to 5 photos at a time" and nothing
 * read — so the student had to pick the selection again, a page at a time,
 * from a camera roll. Now the first five are read and the other two are named
 * as extras, which is the rule three decks in one drag already had: read what
 * the screen can, and say which ones it left.
 */
export type Refusal = "mixed" | "textWithFile" | "unsupported";

export type PickedOutcome<F extends PickedFile> =
  | { ok: false; reason: Refusal }
  | { ok: true; chosen: F[]; ignored: Ignored<F>[] };

/** A photo, in the sense the vision route uses — see lib/image-mime.ts. */
function isPhoto(f: PickedFile): boolean {
  return normalizeImageMime(f.type) !== null && !isDoc(f);
}

/**
 * Sort a selection into what will be read and what will not.
 *
 * Total over the selection on purpose: on any `ok` outcome, `chosen` and the
 * files inside `ignored` together are exactly what was passed in, each file
 * once. That is the property /upload leans on — it names `ignored`, so a file
 * missing from both lists is a file that disappeared without a word, which is
 * the defect this module exists to end.
 *
 * An empty selection is not a refusal. A drag that carries no files at all is
 * the browser telling us nothing happened, and /upload leaves the screen as it
 * was rather than printing an error about it.
 */
export function sortPicked<F extends PickedFile>(
  picked: readonly F[],
  maxPhotos: number,
): PickedOutcome<F> | null {
  if (picked.length === 0) return null;

  const docs = picked.filter((f) => isDoc(f));
  const photos = picked.filter((f) => isPhoto(f));
  const texts = picked.filter((f) => isTextNotes(f));

  // Checked in this order because each refusal is about a thing the one after
  // it cannot see: a mixed drag has no single kind to count, and a selection
  // with nothing readable in it has no kind at all.
  if (docs.length > 0 && photos.length > 0) return { ok: false, reason: "mixed" };
  // A notes file is read into the box (see `textNotesIn`), so beside a
  // document or photos it is one more kind in one drag: refused, not dropped in
  // silence and not "unsupported". Its own reason rather than "mixed", whose
  // sentence is about a document *and photos* — a student who dragged a PDF
  // and notes.md picked no photo, and was told not to mix in one. After the
  // check above, so a drag with all three still hears about the photos first.
  if (texts.length > 0 && docs.length + photos.length > 0) return { ok: false, reason: "textWithFile" };
  if (docs.length === 0 && photos.length === 0) return { ok: false, reason: "unsupported" };

  // Merging several documents would have to happen server-side; take the first.
  // Photos past the limit are the same case in the plural: the first ones
  // picked are read, the rest are named, and the student can add them next —
  // /upload appends a second extraction to the first.
  const chosen = docs.length > 0 ? [docs[0]] : photos.slice(0, maxPhotos);
  const keep = new Set<F>(chosen);

  // Walked in the order the student picked them, so the notice names files in
  // the order the picker showed them rather than in the order this sorted them.
  const ignored: Ignored<F>[] = [];
  for (const file of picked) {
    if (keep.has(file)) continue;
    ignored.push({ file, why: isDoc(file) || isPhoto(file) ? "extra" : "kind" });
  }

  return { ok: true, chosen, ignored };
}

/**
 * The notes file to read into the box, when the selection is notes files and
 * nothing else — the first of them, as a drag of three decks reads the first.
 * Null for anything else, which goes to `sortPicked`.
 */
export function textNotesIn<F extends PickedFile>(picked: readonly F[]): F | null {
  if (picked.length === 0 || !picked.every((f) => isTextNotes(f))) return null;
  return picked[0];
}

/**
 * How much of a notes file /upload reads: enough bytes for the box's whole
 * ceiling in any script (UTF-8 is at most four bytes a character), and no more,
 * so a 2 GB log dropped by mistake is not read into a phone's memory.
 */
export const NOTES_FILE_READ_BYTES = MAX_NOTES_CHARS * 4;

/** The files ignored for one reason, in picked order — empty when there are none. */
export function ignoredFor<F extends PickedFile>(
  ignored: readonly Ignored<F>[],
  why: IgnoredWhy,
): F[] {
  return ignored.filter((i) => i.why === why).map((i) => i.file);
}

/** What tells one picked file from another without reading it. */
export type BatchFile = Pick<File, "name" | "size" | "lastModified">;

/**
 * Whether two selections are the same files: the same names, sizes and
 * modified times, in any order. Two empty selections are not a batch at all.
 *
 * The files stay selected after "Get the text" has read them, and the button
 * stayed live beside them: a second press sent the same files to a metered
 * route again and put the same text in the notes box twice. The browser hands
 * over a new `File` object on every pick, so identity cannot answer this and
 * these three fields can. Order is left out because five photos picked again
 * in another order are still the five pages already read.
 */
export function sameBatch(a: readonly BatchFile[], b: readonly BatchFile[]): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  const key = (f: BatchFile) => JSON.stringify([f.name, f.size, f.lastModified]);
  const left = a.map(key).sort();
  const right = b.map(key).sort();
  return left.every((k, i) => k === right[i]);
}

/** The last selection read, and the text that reading put in the notes box. */
export type ReadBatch<F extends BatchFile = BatchFile> = { files: readonly F[]; text: string };

/**
 * Whether reading `picked` again would only repeat what the notes box holds.
 *
 * The same batch as the one last read, with that reading's text still in the
 * box. A student who cleared the box, or took the extraction back out with
 * "Put my notes back", has asked for the text again, and a different selection
 * is new material: both are read.
 */
export function alreadyRead(
  read: ReadBatch | null,
  picked: readonly BatchFile[],
  notes: string,
): boolean {
  if (read === null || !sameBatch(read.files, picked)) return false;
  const text = read.text.trim();
  return text.length > 0 && notes.includes(text);
}
