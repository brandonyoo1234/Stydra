import { formatNumber } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/config";
import { normalizeImageMime } from "@/lib/image-mime";
import { MAX_IMAGE_BYTES } from "@/lib/vision-limits";
import { uploadFileKind, type PickedFile } from "@/lib/upload-file-kind";

/**
 * The real ceiling on anything the browser POSTs to an /api route.
 *
 * Vercel Functions reject a request body over 4.5 MB at the platform edge with
 * a 413 (FUNCTION_PAYLOAD_TOO_LARGE), and that rejection is an HTML page, not
 * JSON. The route function never runs — so no amount of care inside
 * /api/extract-pdf can turn it into a useful message. The only place a student
 * can be told anything helpful is here, in the browser, before the upload
 * starts.
 *
 * That platform limit had been invisible in development, where the dev server
 * happily accepts a 30 MB body. In production it meant a normal 12 MB lecture
 * PDF uploaded for thirty seconds and then failed with a JSON parse error.
 *
 * `megabytes` and `formatMb` at the bottom are the other half of the file's
 * job — turning a byte count into something a person reads — and the routes
 * import the first of them. That is deliberate: the rule for which way a size
 * rounds belongs in one place whether the number ends up in a page or in an
 * error payload.
 *
 * The server-side caps in lib/input-limits.ts are deliberately left where they
 * are. They're larger than this, which now reads oddly, but they're the
 * backstop for a request that didn't come from our own upload form — and if
 * this app is ever deployed somewhere without a 4.5 MB edge limit, they're the
 * ones that still apply.
 *
 * MAX_IMAGE_BYTES is the exception, and it is why `overUploadLimit` has two
 * rules rather than one. At 3.5 MB it is *smaller* than the cap this file
 * quotes, so it is not a backstop at all: it is a refusal a student can walk
 * into from our own picker, having been shown 4.2 MB and their file's size
 * side by side. Any future per-file cap under MAX_UPLOAD_BYTES belongs here for
 * the same reason — tests/picker-caps.test.ts reads the extraction routes and
 * fails if one appears that this file has never heard of.
 *
 * A single PDF goes past this cap altogether, and not by raising anything the
 * server enforces. A lecture exported from slides with its images in easily
 * runs to 10 or 20 MB and carries a few hundred KB of text, and
 * /api/extract-pdf only wanted the text. So a PDF over this cap is not sent at
 * all: /upload reads its text layer in the browser (lib/pdf-in-browser.ts, with
 * the route's own parser) and the wire never sees the file. `readInBrowser` is
 * that decision, and MAX_PDF_UPLOAD_BYTES is the ceiling it has instead.
 *
 * A single PowerPoint or Word file goes past it the same way and for the same
 * reason — the megabytes are its pictures — but by a different road, because
 * its parser only exists on the server. The browser repacks it without the
 * pictures (lib/office-slim.ts) and what goes on the wire is the small file.
 */

/** Vercel's documented request-body limit. */
const PLATFORM_LIMIT_BYTES = 4.5 * 1024 * 1024;

/**
 * What we actually allow through the form. Under the platform limit by enough
 * to cover multipart overhead — boundaries, filenames and field headers all
 * ride along with the file bytes, and being refused at the edge for a file the
 * form just said was fine is the exact failure this module exists to prevent.
 */
export const MAX_UPLOAD_BYTES = PLATFORM_LIMIT_BYTES - 256 * 1024;

/**
 * Ceiling on one PDF, however it is read.
 *
 * /api/extract-pdf checks it against `file.size` BEFORE the body is buffered.
 * It used to check a size only on its scanned-PDF branch, which is reached
 * after `arrayBuffer()` and a full unpdf parse have already happened — so an
 * arbitrarily large upload was read into memory and parsed before anything
 * looked at how big it was. Generous on purpose: a scanned lecture course
 * legitimately runs to tens of megabytes, and the vision path caps itself far
 * lower anyway.
 *
 * It lived in lib/input-limits.ts as a number that "never applies to an upload
 * from our own form", because the edge refused anything near it first. That
 * stopped being true when a big PDF stopped being uploaded: the picker now
 * holds a PDF it will read in the browser to this, so the browser is never
 * asked to parse a file the route would have refused, and the number moved
 * here so a client component can read it. lib/input-limits.ts re-exports it.
 */
export const MAX_PDF_UPLOAD_BYTES = 40 * 1024 * 1024;

/**
 * One document on its own — the only selection the browser can get the text
 * out of without sending the file as it stands.
 *
 * On its own because both ways of doing it work on one file: a PDF's text
 * layer is read here, and an Office file is repacked here without its pictures
 * and the small copy is sent (lib/office-slim.ts). Photos have neither — the
 * picture is the content — and /upload never holds two documents at once
 * anyway (see lib/picked-files.ts), so anything else still goes over the wire
 * whole.
 */
function oneDocument(files: readonly PickedFile[]): boolean {
  if (files.length !== 1) return false;
  const kind = uploadFileKind(files);
  return kind === "pdf" || kind === "office";
}

/**
 * Whether /upload handles this selection itself instead of POSTing it whole.
 *
 * Only a document the wire cannot carry. A PDF that fits still goes to the
 * route, because the route can do the thing the browser can't: a scan with no
 * text layer is transcribed there by the vision model. Reading every PDF
 * locally would take that away from exactly the files small enough to have it.
 * An Office file that fits goes as it is for a plainer reason — there is
 * nothing to gain from repacking a file that was already going to arrive.
 */
export function readInBrowser(files: readonly File[]): boolean {
  return oneDocument(files) && files[0].size > MAX_UPLOAD_BYTES;
}

/** Total bytes a multi-file selection will put on the wire. */
export function totalBytes(files: File[]): number {
  return files.reduce((n, f) => n + f.size, 0);
}

/**
 * Bytes as a number of megabytes, rounded to one decimal.
 *
 * A number, not a string, because the server is a caller too and it has no idea
 * who is reading. An /api route names a failure with a `code` and hands the
 * browser the numbers to fill the sentence in — see lib/api-response.ts — and
 * `interpolate` in lib/i18n prints a var in the reader's own digits and decimal
 * mark only while it is still a number. Four routes used to build "3.5 MB" here
 * and send that, which translated the sentence and not the number inside it: a
 * fully German message with an English decimal point in the middle of it.
 *
 * `round` is not cosmetic. Rounding both numbers to nearest produced "that file
 * is 4.3 MB and the cap is 4.3 MB" for a file one byte over — the app refusing
 * something it had just said was allowed. Sizes round up and caps round down,
 * so the two can never print equal, and a student who trims to the stated cap
 * is always under the real one.
 */
export function megabytes(bytes: number, round: "up" | "down" | "near" = "near"): number {
  const fn = round === "up" ? Math.ceil : round === "down" ? Math.floor : Math.round;
  return fn((bytes / 1024 / 1024) * 10) / 10;
}

/** "4.2 MB" — one decimal, because whole megabytes round a 4.6 MB file to "5 MB". */
export function formatMb(
  locale: Locale,
  bytes: number,
  round: "up" | "down" | "near" = "near",
): string {
  // `toFixed` writes a full stop whatever the reader's language. Most of Europe
  // writes 4,2 MB, and a decimal point reads there the way a thousands
  // separator reads here.
  return `${formatNumber(locale, megabytes(bytes, round), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} MB`;
}

/**
 * The size under a picked file's name: "25 KB", "<1 KB", or `formatMb`'s
 * "4.2 MB" from a tenth of a megabyte up.
 *
 * A label and nothing else. `formatMb` rounds to a tenth of a megabyte, which
 * is right for a sentence about a 4 MB cap and prints "0.0 MB" for a one-page
 * PDF, a short .docx and any photo once it has been redrawn — under the name of
 * a file the student has just picked, that reads as a file with nothing in it.
 * Limits and refusals stay on `formatMb`: they compare two numbers and need
 * them in one unit. "KB" is written the same in every locale, as "MB" is.
 */
export function formatFileSize(locale: Locale, bytes: number): string {
  if (bytes < 1024) return "<1 KB";
  // 0.1 MB is where one decimal of a megabyte stops rounding to nothing.
  if (bytes < 0.1 * 1024 * 1024) return `${formatNumber(locale, Math.round(bytes / 1024), { maximumFractionDigits: 0 })} KB`;
  return formatMb(locale, bytes);
}

/**
 * Why a selection can't be sent, or null when it can.
 *
 * Two rules, because there are two ways to be refused and they have different
 * answers. `total` is this file's own cap — everything on the wire at once
 * against the platform limit — and the way out of it is to send fewer files.
 * `file` is a single photo over MAX_IMAGE_BYTES, and the way out of *that* is
 * to retake or shrink that one photo; sending fewer changes nothing, because
 * the route measures each image on its own.
 *
 * The per-file rule is answered first for exactly that reason. Five 4 MB photos
 * break both rules, and "send fewer at a time" would be advice that cannot
 * work — the sixth attempt with one photo would be refused too.
 *
 * The name comes back with it because the message has to be actionable: a
 * student who picked five photos needs to know which one to retake, and the
 * screen only ever shows the total.
 *
 * `total` is measured against MAX_PDF_UPLOAD_BYTES rather than the wire cap for
 * a single PDF, because that is the selection `readInBrowser` keeps off the
 * wire. It used to be refused here at 4.2 MB with advice to split it, which
 * sent a student with an ordinary 12 MB slide export off to find a PDF editor
 * to do what the browser can do without uploading anything at all. A single
 * Office file has the same ceiling: what goes on the wire is its slimmed copy,
 * which lib/office-slim.ts holds to the wire cap itself once the pictures are
 * out, so the picker only has to stop a file too big to be a document at all.
 *
 * Callers still do the wording, because the copy differs between one document
 * and a batch of photos and all three sentences have to be translatable.
 */
export type OverUploadLimit =
  | { kind: "total"; size: string; limit: string }
  | { kind: "file"; name: string; size: string; limit: string };

export function overUploadLimit(files: File[], locale: Locale): OverUploadLimit | null {
  for (const f of files) {
    // Images only: MAX_IMAGE_BYTES is the vision API's own ceiling, and the
    // per-file caps on the PDF and Office routes are both far above
    // MAX_UPLOAD_BYTES, so a document that gets past the total can't be
    // refused for its own size — and a PDF read in the browser is held to the
    // route's own ceiling by the total below. `normalizeImageMime` rather than
    // `type.startsWith("image/")` because the OS reports `image/jpg` and
    // `image/jpeg; charset=…` for ordinary photos — the same reason /upload
    // stopped matching on the raw type.
    if (normalizeImageMime(f.type) === null || f.size <= MAX_IMAGE_BYTES) continue;
    return {
      kind: "file",
      name: f.name,
      size: formatMb(locale, f.size, "up"),
      limit: formatMb(locale, MAX_IMAGE_BYTES, "down"),
    };
  }
  const total = totalBytes(files);
  const cap = oneDocument(files) ? MAX_PDF_UPLOAD_BYTES : MAX_UPLOAD_BYTES;
  if (total <= cap) return null;
  return {
    kind: "total",
    size: formatMb(locale, total, "up"),
    limit: formatMb(locale, cap, "down"),
  };
}

/**
 * The bytes a base64 payload decodes to.
 *
 * Exact, because it is compared against a cap. Base64 writes three bytes as
 * four characters and pads the last group with `=`, so the character count is
 * 4/3 of the size *rounded up to the next group* — and the two `=` on a payload
 * whose length isn't a multiple of three stand for bytes that are not there.
 * Scaling the character count by a constant is what this replaces: /api/solve
 * compared `imageBase64.length` against `MAX_IMAGE_BYTES * 1.37`, which is the
 * ratio the wrong way round with a rounding allowance folded into it, and it
 * put the real ceiling 2.75% above the number the refusal quoted.
 *
 * Unpadded base64 decodes correctly too — `Math.floor` on a partial group
 * counts exactly the whole bytes it carries — because nothing here gets to
 * assume every encoder pads.
 */
export function base64Bytes(base64: string): number {
  const len = base64.length;
  if (len === 0) return 0;
  let pad = 0;
  if (base64.charCodeAt(len - 1) === 0x3d) pad++;
  if (len > 1 && base64.charCodeAt(len - 2) === 0x3d) pad++;
  return Math.floor((len * 3) / 4) - pad;
}

/** A photo's own bytes against MAX_IMAGE_BYTES, or null when it fits. */
export type OverImageBudget = { size: number; limit: number };

/**
 * Whether the encoded photo we are holding is one the vision path will refuse.
 *
 * The other half of `overUploadLimit` for the one screen that doesn't send a
 * file. /solve redraws the photo through a canvas before it uploads — it
 * downscales to 1600px and re-encodes — so the picked file's size answers a
 * question nobody is asking: a 6 MB phone photo becomes a 300 KB JPEG and goes
 * through, and a 900 KB PNG screenshot of a page becomes a 5 MB PNG and does
 * not. Measuring `file.size` there would refuse the first and pass the second,
 * which is both halves of the same bug at once.
 *
 * So this measures what actually goes on the wire, and both ends ask it: the
 * browser before it offers to send, and the route on a request that didn't come
 * from the browser at all. One boundary, so a photo cannot be accepted by the
 * screen and refused by the route.
 */
export function overImageBudget(base64: string): OverImageBudget | null {
  const size = base64Bytes(base64);
  return size > MAX_IMAGE_BYTES ? { size, limit: MAX_IMAGE_BYTES } : null;
}
