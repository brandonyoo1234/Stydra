import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { MAX_IMAGE_BYTES, transcribeImage, visionBilled } from "@/lib/vision-extract";
import { normalizeImageMime, type ImageMime } from "@/lib/image-mime";
import { megabytes } from "@/lib/upload-limits";
import { materialChars } from "@/lib/i18n/format";

/** The photo cap as the message states it — a number, so it reaches the student
 *  in their own digits and decimal mark. See lib/upload-limits.ts. */
const MAX_IMAGE_MB = megabytes(MAX_IMAGE_BYTES, "down");

/**
 * Photo → study text. This is the path most students actually have: their notes
 * are handwritten in a notebook, or the lecture slides only exist as a photo of
 * the projector. Without it, "upload your notes" quietly means "retype them".
 */
export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // Set once the limiter has logged a usage row. The outer catch has to know,
  // or a throw from before the limiter would refund an attempt that was never
  // made — clawing back some earlier upload's instead.
  let metered = false;
  // Whether any vision call so far may have been charged for: one that came
  // back, or one that never did (lib/ai-billed.ts). It decides which of the
  // two handbacks a request that delivered nothing gets — `refundRateLimit`
  // deletes the row and is honest only when every call was refused;
  // `voidRateLimit` takes the read off the student's monthly meter and leaves
  // it on the burst cap and the fair-use ceiling, where the spend belongs.
  let billed = false;

  try {
    const formData = await req.formData();
    const files = formData.getAll("file").filter((f): f is File => f instanceof File);

    if (files.length === 0) {
      return NextResponse.json({ error: "No image provided", code: "no_image" }, { status: 400 });
    }
    // One vision call per page is the cost model, so cap how many pages a
    // single request can queue up.
    if (files.length > 5) {
      return NextResponse.json(
        { error: "Up to 5 photos at a time, please.", code: "too_many_photos", vars: { max: 5 } },
        { status: 400 },
      );
    }

    // Collected with the media type resolved, so the value checked here is the
    // same one sent below rather than the raw `file.type` it was derived from.
    const images: { file: File; mediaType: ImageMime }[] = [];
    for (const file of files) {
      const mediaType = normalizeImageMime(file.type);
      if (!mediaType) {
        return NextResponse.json(
          {
            error: `Unsupported image format: ${file.type || "unknown"}. Please use JPG, PNG, GIF or WebP.`,
            code: "unsupported_image",
            vars: { format: file.type || "unknown" },
          },
          { status: 400 },
        );
      }
      if (file.size > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          {
            error: `"${file.name}" is too large. Keep photos under ${MAX_IMAGE_MB} MB.`,
            code: "file_too_large",
            vars: { name: file.name, limit: MAX_IMAGE_MB },
          },
          { status: 400 },
        );
      }
      images.push({ file, mediaType });
    }

    const limited = await enforceRateLimit(req, user.id, "extract");
    if (limited) return limited;
    metered = true;

    // Sequential, not Promise.all: a burst of parallel vision calls is what
    // trips Anthropic's own rate limit, and there are at most 5 here.
    const parts: string[] = [];
    let readable = 0;
    // One photo of a densely written page can outrun the token ceiling on its
    // own, and the student would never know: the transcription just stops. If
    // any of the five did, the whole answer is partial.
    let truncated = false;
    for (const { file, mediaType } of images) {
      const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
      try {
        const { text, truncated: cut } = await transcribeImage(base64, mediaType, req.signal);
        billed = true;
        readable++;
        if (cut) truncated = true;
        if (text) parts.push(text);
      } catch (err) {
        console.error("[extract-image] transcription failed:", err);
        billed ||= visionBilled(err);
      }
    }

    // Every call threw: an outage, not a bad photo. The two used to be the same
    // 400 — "try better lighting" for something no lighting would have fixed,
    // charged for. A photo the model did read but couldn't make out still
    // counts, because reading it is what cost the tokens.
    //
    // Refunded only when every one of them was refused. A timeout is not a
    // refusal — the provider may have read the page we stopped waiting for —
    // and five photos that each time out were five reads off every meter.
    if (readable === 0) {
      if (billed) await voidRateLimit(user.id, "extract");
      else await refundRateLimit(user.id, "extract");
      return NextResponse.json(
        {
          error: "We couldn't read that photo just now. Try again in a moment.",
          code: "ai_unavailable",
        },
        { status: 502 },
      );
    }

    const text = parts.join("\n\n").trim();
    // Counted as material, not as code units: forty code units of Chinese is
    // most of a paragraph. See materialChars.
    if (materialChars(text) < 40) {
      return NextResponse.json(
        {
          error:
            "We couldn't read enough text from that photo. Try better lighting, or get closer to the page.",
          code: "photo_unreadable",
        },
        { status: 400 },
      );
    }

    return NextResponse.json({ text, truncated });
  } catch (error) {
    console.error("[extract-image]", error);
    // `billed` is only ever set past the limiter, so it implies `metered`.
    if (billed) await voidRateLimit(user.id, "extract");
    else if (metered) await refundRateLimit(user.id, "extract");
    return NextResponse.json(
      { error: "Failed to read that image", code: "server_error" },
      { status: 500 }
    );
  }
}
