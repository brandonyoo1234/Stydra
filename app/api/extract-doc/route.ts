import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { extractDocx, extractPptx, officeKind, ArchiveTooLargeError } from "@/lib/office-text";
import { fitExtracted } from "@/lib/input-limits";
import { megabytes } from "@/lib/upload-limits";
import { materialChars } from "@/lib/i18n/format";
import { enforceRateLimit } from "@/lib/rate-limit";

// Purely local parsing (ZIP + XML), no model call — so the cap here is about
// function time rather than tokens, and is correspondingly generous. Note that
// the upload cap bounds the compressed bytes only; lib/office-text.ts caps what
// they may inflate to, which is the number that actually costs us memory.
const MAX_BYTES = 25 * 1024 * 1024;

/** The same cap as the message states it: rounded down so it never claims to
 *  allow more than the check does, and a number so the browser prints it in the
 *  reader's own digits rather than ours. See lib/upload-limits.ts. */
const MAX_MB = megabytes(MAX_BYTES, "down");

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "No file provided", code: "no_file" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        {
          error: `That file is too large. Keep it under ${MAX_MB} MB.`,
          code: "file_too_large",
          vars: { name: file.name, limit: MAX_MB },
        },
        { status: 400 },
      );
    }

    const kind = officeKind(file.type, file.name);
    if (!kind) {
      return NextResponse.json(
        {
          error:
            "Unsupported file. Upload a .pptx or .docx (older .ppt/.doc files aren't supported — re-save them from PowerPoint or Word).",
          code: "unsupported_doc",
        },
        { status: 400 },
      );
    }

    // After every check, before the parse. This route spends no tokens — the
    // cap is a burst guard on function time — so what's worth not counting is a
    // request that never got as far as unzipping anything.
    const limited = await enforceRateLimit(req, user.id, "doc");
    if (limited) return limited;

    const buf = Buffer.from(await file.arrayBuffer());

    let text: string;
    try {
      text = kind === "docx" ? extractDocx(buf) : extractPptx(buf);
    } catch (err) {
      if (err instanceof ArchiveTooLargeError) {
        return NextResponse.json(
          {
            error:
              "That file unpacks to far more data than a study pack can use. If it's a real document rather than a corrupt one, split it into smaller files.",
            code: "doc_too_complex",
          },
          { status: 413 },
        );
      }
      console.error(`[extract-doc] ${kind} parse failed:`, err);
      return NextResponse.json(
        {
          error:
            "We couldn't read that file. If it was renamed from an older .ppt or .doc, open it and re-save as .pptx or .docx.",
          code: "doc_unreadable",
        },
        { status: 400 },
      );
    }

    if (materialChars(text.trim()) < 40) {
      return NextResponse.json(
        {
          error:
            "There's almost no text in that file — if the slides are mostly images, screenshot them and upload as photos instead.",
          code: "doc_no_text",
        },
        { status: 400 },
      );
    }

    // A whole course reader is cut to the ceiling and flagged, not refused:
    // /upload says the read was cut short. See fitExtracted.
    return NextResponse.json(fitExtracted(text));
  } catch (error) {
    console.error("[extract-doc]", error);
    return NextResponse.json(
      { error: "Failed to read that document", code: "server_error" },
      { status: 500 }
    );
  }
}
