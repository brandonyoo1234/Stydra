import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { extractText } from "unpdf";
import { MAX_PDF_BYTES, transcribeScannedPdf, visionBilled } from "@/lib/vision-extract";
import { type Prose } from "@/lib/model-json";
import { MAX_PDF_UPLOAD_BYTES, fitExtracted } from "@/lib/input-limits";
import { megabytes } from "@/lib/upload-limits";
import { materialChars } from "@/lib/i18n/format";

// A PDF exported from slides can legitimately be text-light, but under this
// much text across the whole document it's a scan (or an image-only export) and
// the text layer is useless. Measured in material, not code units — otherwise a
// perfectly good Chinese text layer is called a scan and the student pays for a
// vision call per page to be told the PDF has no selectable text.
const MIN_USEFUL_CHARS = 200;

/** The scan cap as the message states it, rounded down, and a number so the
 *  browser writes it in the reader's digits. See lib/upload-limits.ts. */
const MAX_SCAN_MB = megabytes(MAX_PDF_BYTES, "down");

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
    } catch {
      // Malformed or encrypted text layer — vision may still read the pages.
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
      return NextResponse.json(
        {
          error:
            "This PDF has no selectable text and we couldn't read it as images. Please try again, or paste the text directly.",
          code: "pdf_unreadable",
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
