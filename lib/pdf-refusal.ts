/**
 * The two ways a PDF fails to open that no second attempt can change.
 *
 * `unpdf` is pdf.js, and pdf.js throws errors with a `name` of its own. Two of
 * them are verdicts on the file rather than on the read: a password nobody
 * typed, and bytes that are not a PDF at all (a renamed .zip, a download that
 * stopped at zero bytes, a file with no catalog). Both the route and the
 * browser read used to treat every throw alike — the route as a scan to send
 * to the vision model, the browser as a file too large — and both answers sent
 * the student to do something that could not work.
 *
 * Anything else stays unnamed here on purpose. A text layer can break in ways
 * a model shown the pages reads straight past, and those keep the path they
 * had. The names are pinned against the parser itself in
 * tests/extract-pdf-locked.test.ts, so an upgrade that renames one fails there.
 *
 * Shared by app/api/extract-pdf/route.ts and lib/pdf-in-browser.ts, so it
 * imports nothing: the second of those is shipped to the browser.
 */
export type PdfRefusal = "pdf_locked" | "pdf_invalid";

export function pdfRefusal(err: unknown): PdfRefusal | null {
  if (err === null || typeof err !== "object") return null;
  const name = (err as { name?: unknown }).name;
  if (name === "PasswordException") return "pdf_locked";
  if (name === "InvalidPDFException") return "pdf_invalid";
  return null;
}
