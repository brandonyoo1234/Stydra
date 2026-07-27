import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { extractDocx, extractPptx, officeKind, ArchiveTooLargeError } from "@/lib/office-text";
import { MAX_NOTES_CHARS } from "@/lib/input-limits";

// Purely local parsing (ZIP + XML), no model call — so there's nothing to rate
// limit here beyond the auth check and a size cap. Note that the upload cap
// bounds the compressed bytes only; lib/office-text.ts caps what they may
// inflate to, which is the number that actually costs us memory.
const MAX_BYTES = 25 * 1024 * 1024;

/**
 * Ceiling on the text we hand back.
 *
 * Deliberately several times MAX_NOTES_CHARS rather than equal to it: the
 * extracted text lands in an editable textarea, and someone with a
 * 90k-character deck should get the chance to trim it down to a pack rather
 * than be told no at upload time. Past this, though, the textarea itself stops
 * being usable and splitting the file is the only real answer, so say so here
 * instead of after another round trip.
 */
const MAX_EXTRACTED_CHARS = MAX_NOTES_CHARS * 5;

export async function POST(req: Request) {
  const { errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: `That file is too large. Keep it under ${MAX_BYTES / 1024 / 1024} MB.` },
        { status: 400 },
      );
    }

    const kind = officeKind(file.type, file.name);
    if (!kind) {
      return NextResponse.json(
        { error: "Unsupported file. Upload a .pptx or .docx (older .ppt/.doc files aren't supported — re-save them from PowerPoint or Word)." },
        { status: 400 },
      );
    }

    const buf = Buffer.from(await file.arrayBuffer());

    let text: string;
    try {
      text = kind === "docx" ? extractDocx(buf) : extractPptx(buf);
    } catch (err) {
      if (err instanceof ArchiveTooLargeError) {
        return NextResponse.json(
          { error: "That file unpacks to far more data than a study pack can use. If it's a real document rather than a corrupt one, split it into smaller files." },
          { status: 413 },
        );
      }
      console.error(`[extract-doc] ${kind} parse failed:`, err);
      return NextResponse.json(
        { error: "We couldn't read that file. If it was renamed from an older .ppt or .doc, open it and re-save as .pptx or .docx." },
        { status: 400 },
      );
    }

    if (text.length > MAX_EXTRACTED_CHARS) {
      return NextResponse.json(
        {
          error: `That file has about ${Math.ceil(text.length / 1000)}k characters of text in it — too much for one study pack. Split it into a few smaller files (a chapter or a lecture each) and you'll get better cards anyway.`,
        },
        { status: 413 },
      );
    }

    if (text.trim().length < 40) {
      return NextResponse.json(
        { error: "There's almost no text in that file — if the slides are mostly images, screenshot them and upload as photos instead." },
        { status: 400 },
      );
    }

    return NextResponse.json({ text });
  } catch (error) {
    console.error("[extract-doc]", error);
    return NextResponse.json({ error: "Failed to read that document" }, { status: 500 });
  }
}
