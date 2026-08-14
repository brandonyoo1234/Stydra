/**
 * How much the vision path can be handed at once, in a module the browser can
 * read.
 *
 * These two numbers used to live in lib/vision-extract.ts, which is the file
 * that calls Anthropic — and which imports lib/ai-error.ts, and that imports
 * `next/server`. So the one cap /upload's file picker has to respect was the
 * one cap /upload could not read without pulling a server runtime into the
 * bundle. This is the same wall MAX_NOTES_CHARS hit and the same answer: the
 * constant moves to a leaf module, and lib/vision-extract re-exports it so
 * every route that already imported it from there still does. One number,
 * rather than a copy in the browser that has to agree with the server's
 * forever.
 *
 * What the copy's absence cost: a 3.8 MB photo off a phone is under the 4.2 MB
 * the form quotes and over the 3.5 MB /api/extract-image enforces, so the
 * picker showed it, named its size approvingly, uploaded it over mobile data,
 * and only then answered "keep photos under 3.5 MB" — a cap the screen had
 * never mentioned and had in fact contradicted. Twelve-megapixel phones land in
 * that window all day.
 */

/**
 * The Anthropic API rejects images over 5 MB base64-encoded. Base64 inflates by
 * ~4/3, so cap the raw bytes below that with room to spare.
 *
 * Below MAX_UPLOAD_BYTES, which is what makes it the browser's business —
 * see the note there about which server caps are backstops and which are not.
 */
export const MAX_IMAGE_BYTES = 3.5 * 1024 * 1024;

/**
 * Scanned PDFs go over the wire whole. Keeping this modest also keeps the page
 * count (and therefore the token bill) sane.
 *
 * Above MAX_UPLOAD_BYTES, so no upload the form accepts can reach it: it is a
 * backstop for a request that didn't come from our own picker.
 */
export const MAX_PDF_BYTES = 8 * 1024 * 1024;
