/**
 * What to do about a file /upload cannot read, when its name says what it is.
 *
 * Every refused pick used to get one sentence, "Unsupported file", and a list
 * of the formats that would have worked. For most refused files there is a
 * known way from the one to the other, and the student holding the file is the
 * person least likely to know it: a .hwp is the default document in a Korean
 * school and Hangul saves it as a PDF in two taps; a HEIC is what an iPhone
 * hands over through Files or AirDrop; a .ppt or .doc opens in the program that
 * made it and saves as the newer format.
 *
 * The key of the sentence that says so, or null for a file there is nothing
 * particular to say about — the caller falls back to the general line. By
 * extension alone: a browser reports no type at all for most of these.
 */
export type UnsupportedHintKey =
  | "uploads.unsupportedHwp"
  | "uploads.unsupportedHeic"
  | "uploads.unsupportedOldOffice"
  | "uploads.unsupportedExportPdf";

const HINTS: Record<string, UnsupportedHintKey> = {
  hwp: "uploads.unsupportedHwp",
  hwpx: "uploads.unsupportedHwp",
  heic: "uploads.unsupportedHeic",
  heif: "uploads.unsupportedHeic",
  ppt: "uploads.unsupportedOldOffice",
  doc: "uploads.unsupportedOldOffice",
  xls: "uploads.unsupportedExportPdf",
  xlsx: "uploads.unsupportedExportPdf",
  csv: "uploads.unsupportedExportPdf",
  pages: "uploads.unsupportedExportPdf",
  key: "uploads.unsupportedExportPdf",
  numbers: "uploads.unsupportedExportPdf",
  odt: "uploads.unsupportedExportPdf",
  odp: "uploads.unsupportedExportPdf",
};

export function unsupportedHintKey(fileName: string): UnsupportedHintKey | null {
  const dot = fileName.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = fileName.slice(dot + 1).trim().toLowerCase();
  // `Object.hasOwn`, so a file called "x.constructor" is not answered with
  // something off Object.prototype.
  return Object.hasOwn(HINTS, ext) ? HINTS[ext] : null;
}

/** The first file in a refused selection that has a way forward, if any does. */
export function unsupportedHintFor(files: readonly { name: string }[]): UnsupportedHintKey | null {
  for (const f of files) {
    const key = unsupportedHintKey(f.name);
    if (key) return key;
  }
  return null;
}
