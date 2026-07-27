import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit } from "@/lib/rate-limit";
import { IMAGE_MIME, MAX_IMAGE_BYTES, transcribeImage } from "@/lib/vision-extract";

/**
 * Photo → study text. This is the path most students actually have: their notes
 * are handwritten in a notebook, or the lecture slides only exist as a photo of
 * the projector. Without it, "upload your notes" quietly means "retype them".
 */
export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  try {
    const formData = await req.formData();
    const files = formData.getAll("file").filter((f): f is File => f instanceof File);

    if (files.length === 0) {
      return NextResponse.json({ error: "No image provided" }, { status: 400 });
    }
    // One vision call per page is the cost model, so cap how many pages a
    // single request can queue up.
    if (files.length > 5) {
      return NextResponse.json(
        { error: "Up to 5 photos at a time, please.", code: "too_many_photos", vars: { max: 5 } },
        { status: 400 },
      );
    }

    for (const file of files) {
      if (!IMAGE_MIME.includes(file.type as (typeof IMAGE_MIME)[number])) {
        return NextResponse.json(
          {
            error: `Unsupported image format: ${file.type || "unknown"}. Please use JPG, PNG or WebP.`,
            code: "unsupported_image",
            vars: { format: file.type || "unknown" },
          },
          { status: 400 },
        );
      }
      if (file.size > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          {
            error: `"${file.name}" is too large. Keep photos under ${(MAX_IMAGE_BYTES / 1024 / 1024).toFixed(1)} MB.`,
            code: "file_too_large",
            vars: { name: file.name, limit: `${(MAX_IMAGE_BYTES / 1024 / 1024).toFixed(1)} MB` },
          },
          { status: 400 },
        );
      }
    }

    const limited = await enforceRateLimit(req, user.id, "extract");
    if (limited) return limited;

    // Sequential, not Promise.all: a burst of parallel vision calls is what
    // trips Anthropic's own rate limit, and there are at most 5 here.
    const parts: string[] = [];
    for (const file of files) {
      const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
      try {
        const text = await transcribeImage(base64, file.type);
        if (text) parts.push(text);
      } catch (err) {
        console.error("[extract-image] transcription failed:", err);
      }
    }

    const text = parts.join("\n\n").trim();
    if (text.length < 40) {
      return NextResponse.json(
        {
          error:
            "We couldn't read enough text from that photo. Try better lighting, or get closer to the page.",
          code: "photo_unreadable",
        },
        { status: 400 },
      );
    }

    return NextResponse.json({ text });
  } catch (error) {
    console.error("[extract-image]", error);
    return NextResponse.json(
      { error: "Failed to read that image", code: "server_error" },
      { status: 500 }
    );
  }
}
