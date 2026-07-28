import { formatNumber } from "@/lib/i18n/format";
import type { Locale } from "@/lib/i18n/config";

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
 * The server-side caps in lib/input-limits.ts and lib/vision-extract.ts are
 * deliberately left where they are. They're larger than this, which now reads
 * oddly, but they're the backstop for a request that didn't come from our own
 * upload form — and if this app is ever deployed somewhere without a 4.5 MB
 * edge limit, they're the ones that still apply.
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
 * Null when the selection fits, otherwise the numbers a message needs. Callers
 * do the wording, because the copy differs between one document and a batch of
 * photos and both have to be translatable.
 */
export function overUploadLimit(
  files: File[],
  locale: Locale,
): { size: string; limit: string } | null {
  const total = totalBytes(files);
  if (total <= MAX_UPLOAD_BYTES) return null;
  return {
    size: formatMb(locale, total, "up"),
    limit: formatMb(locale, MAX_UPLOAD_BYTES, "down"),
  };
}
