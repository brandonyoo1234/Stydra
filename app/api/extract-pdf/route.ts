import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { extractText } from "unpdf";
import { MAX_PDF_BYTES, VisionError, transcribeScannedPdf, visionBilled } from "@/lib/vision-extract";
import { type Prose } from "@/lib/model-json";
import { MAX_PDF_UPLOAD_BYTES, fitExtracted } from "@/lib/input-limits";
import { megabytes } from "@/lib/upload-limits";
import { materialChars } from "@/lib/i18n/format";
import { pdfRefusal, type PdfRefusal } from "@/lib/pdf-refusal";

// A PDF exported from slides can legitimately be text-light, but under this
// much text across the whole document it's a scan (or an image-only export) and
// the text layer is useless. Measured in material, not code units — otherwise a
// perfectly good Chinese text layer is called a scan and the student pays for a
// vision call per page to be told the PDF has no selectable text.
const MIN_USEFUL_CHARS = 200;

/** The scan cap as the message states it, rounded down, and a number so the
 *  browser writes it in the reader's digits. See lib/upload-limits.ts. */
const MAX_SCAN_MB = megabytes(MAX_PDF_BYTES, "down");

/**
 * A file nobody can read, said as what it is. Both are answered before the
 * limiter and the vision call: the model cannot open a locked PDF or a .zip
 * either, so sending it cost the student an attempt and us a read for a 502
 * that said "try again" about a file trying again could never fix.
 */
function unreadable(code: PdfRefusal) {
  const error =
    code === "pdf_locked"
      ? "This PDF is password-protected. Open it, print or export it to a new PDF without the password, and upload that."
      : "This file isn't a readable PDF. It may be empty or damaged. Download or export it again, then upload it.";
  return NextResponse.json({ error, code }, { status: 400 });
}

/**
 * Whether a failed scan read is one the provider answered and nobody could
 * use, as opposed to one it refused, failed, or never came back from.
 *
 * The two were one sentence: "This PDF has no selectable text and we couldn't
 * read it as images. Please try again, or paste the text directly." That is a
 * fair thing to say about an answer that arrived and was unusable. It is not
 * what happened when the provider was out of credit, overloaded, erroring or
 * unreachable, and a student with scanned slides was told during an outage
 * that the file was the problem and to retype it. /api/extract-image has
 * always called the same failure `ai_unavailable`.
 *
 * The transcriber's error carries whether the read may have been billed and
 * not the status, and "may have been billed" is true of a timeout as well. So
 * the one case that stays the file's is told by the message
 * lib/vision-extract.ts writes for a 2xx it could not read. Anything else,
 * including an error that is not the transcriber's at all, is an outage: if
 * that wording ever moves, the mistake is "try again in a moment" about a file,
 * not "retype it" about an outage, and tests/extract-pdf-outage.test.ts fails.
 */
function answeredUnusable(err: unknown): boolean {
  return err instanceof VisionError && err.billed && err.message.startsWith("unreadable ");
}

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // See extract-image: the outer catch must not refund an attempt the limiter
  // never logged, or it takes back an unrelated one from earlier.
  let metered = false;
  // Whether the vision call may have been charged for — see extract-image.
  let billed = false;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File;

    if (!file) {
      return NextResponse.json({ error: "No file provided", code: "no_file" }, { status: 400 });
    }
    // Before arrayBuffer(), not after: the only other size check on this route
    // guards the vision branch, which is reached once the whole upload has
    // already been buffered and handed to unpdf.
    if (file.size > MAX_PDF_UPLOAD_BYTES) {
      // Rounded up, so the number never reads as smaller than the cap it just
      // failed — "that PDF is 40 MB, the limit is 40 MB" is not an explanation.
      const sizeMb = megabytes(file.size, "up");
      return NextResponse.json(
        {
          error: `That PDF is ${sizeMb} MB — too large to read in one go. Split it by chapter, or upload the pages you're actually studying.`,
          code: "pdf_too_large",
          vars: { size: sizeMb },
        },
        { status: 413 },
      );
    }

    // A download that never finished. Nothing to buffer, parse or show a model.
    if (file.size === 0) return unreadable("pdf_invalid");

    const buffer = await file.arrayBuffer();
    // `unpdf` hands the bytes it is given to pdf.js, which transfers them: the
    // buffer comes back detached, zero bytes long, and unusable. The scan
    // fallback below reads the same file, so every scanned PDF reached
    // `Buffer.from` on a detached buffer and answered 500 before the model was
    // ever asked, and the size check ahead of it compared zero with the cap.
    // So the text layer reads a copy — taken only for a file small enough for
    // the fallback to want, which is at most MAX_PDF_BYTES of extra memory —
    // and the size is the file's own.
    const scannable = file.size <= MAX_PDF_BYTES;
    const forTextLayer = scannable ? buffer.slice(0) : buffer;

    let text = "";
    try {
      const extracted = await extractText(new Uint8Array(forTextLayer), { mergePages: true });
      text = (extracted.text ?? "").trim();
    } catch (err) {
      // The parser is sure about two failures, and neither is a scan: the file
      // wants a password, or it is not a PDF inside. Those are told so here,
      // ahead of the limiter. See lib/pdf-refusal.ts.
      const refusal = pdfRefusal(err);
      if (refusal) return unreadable(refusal);
      // Any other broken text layer: vision may still read the pages.
      text = "";
    }

    if (materialChars(text) >= MIN_USEFUL_CHARS) {
      // A textbook's worth of text is cut to the ceiling and flagged, not
      // refused: /upload says the read was cut short, as it does for a PDF it
      // read in the browser. See fitExtracted.
      return NextResponse.json(fitExtracted(text));
    }

    // --- Scanned PDF fallback: read the pages with vision. ---
    // Costs roughly one vision call per page, so it's rate-limited and only
    // reached when the free text-layer path produced nothing usable.
    if (!scannable) {
      return NextResponse.json(
        {
          error: `This PDF has no selectable text, so we'd need to read it as images — but it's too large for that. Keep scans under ${MAX_SCAN_MB} MB, or upload the pages as photos.`,
          code: "pdf_scan_too_large",
          vars: { limit: MAX_SCAN_MB },
        },
        { status: 400 },
      );
    }

    const limited = await enforceRateLimit(req, user.id, "extract");
    if (limited) return limited;
    metered = true;

    const base64 = Buffer.from(buffer).toString("base64");
    let vision: Prose = { text: "", truncated: false };
    try {
      vision = await transcribeScannedPdf(base64, req.signal);
      billed = true;
    } catch (err) {
      console.error("[extract-pdf] vision fallback failed:", err);
      // Nothing was transcribed. Whether anything was owed depends on how it
      // failed: a refusal cost nothing and the whole attempt comes back; a
      // timeout or an unreadable answer may have been a scan read page by page
      // and charged for, so it leaves the student's meter and stays on the
      // burst cap and the fair-use ceiling.
      billed = visionBilled(err);
      if (billed) await voidRateLimit(user.id, "extract");
      else await refundRateLimit(user.id, "extract");
      if (answeredUnusable(err)) {
        return NextResponse.json(
          {
            error:
              "This PDF has no selectable text and we couldn't read it as images. Please try again, or paste the text directly.",
            code: "pdf_unreadable",
          },
          { status: 502 },
        );
      }
      // An outage, said as one. The sentence and the code are extract-image's,
      // and nothing the provider wrote goes into either.
      return NextResponse.json(
        {
          error: "We couldn't read that PDF just now. Try again in a moment.",
          code: "ai_unavailable",
        },
        { status: 502 },
      );
    }

    if (materialChars(vision.text) < 40) {
      // Keep whatever the text layer gave us over nothing at all.
      if (text.length > 0) return NextResponse.json({ text, scanned: true });
      return NextResponse.json(
        {
          error:
            "We couldn't find any readable text in that PDF. If it's a scan, try a clearer copy or paste the text directly.",
          code: "pdf_no_text",
        },
        { status: 400 },
      );
    }

    // `truncated` when the model ran out of tokens before it ran out of pages.
    // The transcription is still worth having — it is most of a lecture — so
    // this answers 200 and lets /upload say what's missing, rather than
    // refusing a read the student has already been charged for.
    return NextResponse.json({ text: vision.text, scanned: true, truncated: vision.truncated });
  } catch (error) {
    console.error(error);
    // `billed` is only ever set past the limiter, so it implies `metered`.
    if (billed) await voidRateLimit(user.id, "extract");
    else if (metered) await refundRateLimit(user.id, "extract");
    return NextResponse.json(
      { error: "Failed to extract PDF text", code: "server_error" },
      { status: 500 }
    );
  }
}
