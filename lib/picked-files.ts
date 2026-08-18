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
import { isDoc, type PickedFile } from "./upload-file-kind";
import { normalizeImageMime } from "./image-mime";

/** Why a file the student picked is not going to be read. */
export type IgnoredWhy =
  /** A second (or third) document. This screen reads one at a time. */
  | "extra"
  /** Neither a document nor a photo — nothing this screen can read at all. */
  | "kind";

export type Ignored<F extends PickedFile> = { file: F; why: IgnoredWhy };

/**
 * A selection this screen refuses whole, named by why rather than by sentence.
 *
 * These three were already refusals before this module existed and they stay
 * refusals: nothing is taken, so there is nothing for a notice to sit beside.
 */
export type Refusal = "mixed" | "unsupported" | "tooManyPhotos";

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

  // Checked in this order because each refusal is about a thing the one after
  // it cannot see: a mixed drag has no single kind to count, and a selection
  // with nothing readable in it has no kind at all.
  if (docs.length > 0 && photos.length > 0) return { ok: false, reason: "mixed" };
  if (docs.length === 0 && photos.length === 0) return { ok: false, reason: "unsupported" };
  if (photos.length > maxPhotos) return { ok: false, reason: "tooManyPhotos" };

  // Merging several documents would have to happen server-side; take the first.
  const chosen = docs.length > 0 ? [docs[0]] : photos;
  const keep = new Set<F>(chosen);

  // Walked in the order the student picked them, so the notice names files in
  // the order the picker showed them rather than in the order this sorted them.
  const ignored: Ignored<F>[] = [];
  for (const file of picked) {
    if (keep.has(file)) continue;
    ignored.push({ file, why: isDoc(file) ? "extra" : "kind" });
  }

  return { ok: true, chosen, ignored };
}

/** The files ignored for one reason, in picked order — empty when there are none. */
export function ignoredFor<F extends PickedFile>(
  ignored: readonly Ignored<F>[],
  why: IgnoredWhy,
): F[] {
  return ignored.filter((i) => i.why === why).map((i) => i.file);
}
