/**
 * How long "we could only read part of that file" stays true.
 *
 * The extraction routes answer with `truncated` when the model stopped before
 * the file did, and /upload puts an amber line above the notes box saying so.
 * The line matters: the text below it ends mid-sentence, and nothing else on
 * the screen would ever hint that pages are missing — a student generates a
 * pack out of half a chapter and finds out at the exam.
 *
 * But the box under it is a textarea. Select all, paste your own notes, and the
 * warning stayed — now a claim about somebody's typed notes, or about an empty
 * box, or about a different subject entirely. The warning was raised about text
 * that is no longer there.
 *
 * The rule here is the narrow one that keeps the warning where it belongs. What
 * the notice is *about* is a missing ending, so it holds exactly while the box
 * still ends with the ending the extraction produced. Fix a typo in the middle
 * of forty pages and the warning stands. Type the missing pages in yourself and
 * it goes, which is right — you finished it. Replace the lot, or empty the box,
 * and it goes, which is the case it was written for.
 */

/**
 * How much of the ending counts as the ending.
 *
 * Long enough that ordinary prose doesn't repeat it by accident, short enough
 * that a student correcting the last sentence of a partial extraction is the
 * only edit that clears the warning early — and that student is finishing the
 * text, which is the case the warning is meant to end on.
 */
export const TAIL_CHARS = 120;

/**
 * The ending to watch for, or null when there is nothing to watch.
 *
 * A truncated extraction that produced no usable text has nothing on screen to
 * warn about, and an empty tail would match every box including the empty one —
 * so blank comes back as null rather than as `""`.
 */
export function cutShortTail(text: string): string | null {
  return text.trim() === "" ? null : text.slice(-TAIL_CHARS);
}

/** Does the box still end where the extraction stopped? */
export function isStillCutShort(tail: string | null, notes: string): boolean {
  return tail !== null && notes.endsWith(tail);
}
