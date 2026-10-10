/**
 * A PDF too big to send, read where it already is.
 *
 * /upload used to refuse any PDF over MAX_UPLOAD_BYTES — about 4.2 MB, the
 * most a request can carry past Vercel's edge — with "split it into smaller
 * files". That is most lecture slides exported to PDF: the images put the file
 * at 10 or 20 MB and the text in it would fit in a text message several times
 * over. The student was sent off to find a PDF splitter, on a phone, to hand us
 * text that /api/extract-pdf would have pulled out of the file in a second.
 *
 * The route's parser is unpdf, and unpdf runs in a browser as well as it runs
 * in a function. So a PDF the wire cannot carry is not put on the wire: its
 * text layer is read here, and what comes back is the answer the route would
 * have given, in the route's shape — `ApiResult<{ text, truncated }>` — so
 * /upload does exactly the same four things with it that it does with the
 * route's. The decision of which PDFs come here is `readInBrowser` in
 * lib/upload-limits.ts; nothing in this file weakens a cap the server holds,
 * because nothing in it reaches the server.
 *
 * What the browser cannot do is the route's other half. A scan has no text
 * layer, and the route reads one with the vision model — which means sending
 * the file, which is the one thing this file is too big for. So where the
 * route would have gone to vision, this says so and names the size a scan has
 * to be under to get there. That is the refusal the student used to get for
 * every big PDF, now reserved for the ones it is true of.
 *
 * A PowerPoint or Word file over the cap arrives here too, because this is the
 * one door /upload has for a selection it will not POST whole, and it is passed
 * straight on: lib/office-slim.ts repacks it without its pictures and sends the
 * small copy to the route. So `readPdfInBrowser` now answers for more than its
 * name says — "the text of one document too big to send".
 */
import type { ApiResult } from "./api-response";
import { materialChars } from "./i18n/format";
import { MAX_EXTRACTED_CHARS } from "./notes-limits";
import { readOfficeSlimmed } from "./office-slim";
import { pdfRefusal } from "./pdf-refusal";
import { uploadFileKind } from "./upload-file-kind";
import { MAX_UPLOAD_BYTES, megabytes } from "./upload-limits";

/**
 * Under this much material, a text layer is a scan's — the route's floor, and
 * the same number, because the question is the same one: is there text here,
 * or only pictures of it. tests/big-pdf-read-in-browser.test.ts holds the two
 * equal. Measured in material rather than code units for the route's reason:
 * a good Chinese text layer is a third as many code units as the English one.
 */
const MIN_USEFUL_CHARS = 200;

/** What /api/extract-pdf answers with, and so what this answers with too. */
export type ExtractedText = { text: string; truncated?: boolean };

/**
 * The text of a PDF read on this device, or the refusal the route would give.
 *
 * `unpdf` is imported on the press rather than with the page. It is the whole
 * of pdf.js — well over a megabyte — and every student who opens /upload would
 * otherwise download it, including the ones pasting notes.
 *
 * `load` is for tests only: a failed download of that chunk cannot be staged
 * once the process has imported unpdf, so a test hands in a loader that fails.
 * /upload passes one argument.
 */
export async function readPdfInBrowser(
  file: File,
  load?: () => Promise<Pick<typeof import("unpdf"), "extractText">>,
): Promise<ApiResult<ExtractedText>> {
  // Not a PDF at all: a deck or a Word file, which has its own way through.
  if (uploadFileKind([file]) === "office") return readOfficeSlimmed(file);

  // The file itself is read outside the catches below: a file that cannot be
  // read at all is not a PDF with no text in it, and it takes the screen's own
  // "couldn't read that file" instead.
  const bytes = new Uint8Array(await file.arrayBuffer());
  const wire = megabytes(MAX_UPLOAD_BYTES, "down");
  // Two tries, because the two failures say different things. This one is the
  // parser not arriving: being fetched on the press means the fetch can fail —
  // a dropped connection, or a deploy that retired the chunk while the tab was
  // open. Nothing has looked at the file yet, so nothing is said about what is
  // in it, whatever the error is called. Uncaught, it escaped to /upload and
  // read as "couldn't read that file".
  let extractText: typeof import("unpdf").extractText;
  try {
    ({ extractText } = load ? await load() : await import("unpdf"));
  } catch {
    // The size refusal, naming the file and the cap: the one thing known about
    // a file nothing has opened is that it is too big to send to the route.
    return { ok: false, status: 413, error: null, code: "file_too_large", vars: { name: file.name, limit: wire }, body: null };
  }

  let text: string;
  try {
    text = (await extractText(bytes, { mergePages: true })).text.trim();
  } catch (err) {
    // The parser read the file and gave its verdict. A password, or bytes that
    // are not a PDF, is the same refusal the route gives, and "too large" would
    // send the student to split a file that asks the splitter for the password
    // too. See lib/pdf-refusal.ts.
    const refusal = pdfRefusal(err);
    if (refusal) return { ok: false, status: 400, error: null, code: refusal, vars: {}, body: null };
    // Malformed some other way, or a browser too old for pdf.js. The route
    // would send this to vision; that needs an upload, and this file is too
    // big for one — a claim about its size, so the sentence is the size one.
    return { ok: false, status: 413, error: null, code: "file_too_large", vars: { name: file.name, limit: wire }, body: null };
  }

  if (materialChars(text) < MIN_USEFUL_CHARS) {
    // The route's own refusal for a scan it cannot transcribe, with the cap
    // that actually stops this one: the wire's, not the vision path's.
    return { ok: false, status: 400, error: null, code: "pdf_scan_too_large", vars: { limit: wire }, body: null };
  }

  // Cut to the ceiling rather than refused at it. The route refuses, because a
  // file it has already been sent can be split and sent again; this one could
  // not be sent in the first place, and "split it" is the advice that sent the
  // student away to begin with. The first MAX_EXTRACTED_CHARS characters are
  // five packs' worth, and `truncated` is what the route says when a read
  // stops early — /upload already turns it into a sentence telling them to
  // upload the rest as a separate file. Whatever lands in the box still has to
  // pass MAX_NOTES_CHARS and the plan's quota before a pack is built from it,
  // exactly like a paste.
  if (text.length <= MAX_EXTRACTED_CHARS) return { ok: true, data: { text } };
  return { ok: true, data: { text: text.slice(0, MAX_EXTRACTED_CHARS), truncated: true } };
}
