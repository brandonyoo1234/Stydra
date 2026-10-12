/**
 * PUBLIC, UNAUTHENTICATED photo → text for the /try demo.
 *
 * The demo took a paste and nothing else, and the audience the advert delivers
 * is a phone: their notes are a photograph of a page, and the only thing this
 * funnel had to say to them was a sentence explaining that they would have to
 * sign up first. That sentence was honest and it was still the largest leak on
 * the paid path — the click is bought, the visitor is willing, and the product
 * cannot read the one thing they have.
 *
 * Why a second route rather than a branch inside /api/try: that one streams,
 * and a stream cannot carry the `truncated` flag a vision call has to report.
 * `tests/answer-truncated.test.ts` is the rule and it is right — a route that
 * reads an image and silently drops half of it is the defect that test exists
 * for. So this one is not a stream. It answers `{ text, truncated }` as a
 * single `Response.json`, /try puts the text in the box the visitor can see
 * and correct, and the existing streaming demo then runs on it unchanged.
 *
 * Metered like the demo it belongs to, and for the same reason — it spends
 * Anthropic tokens with no account behind it — but on `claimDemoRead` rather
 * than `claimDemo`: reading the photo must not spend the pack the photo is
 * for. See lib/anon-quota.ts.
 */
import { clientIp, claimDemoRead, hashIp, refundDemo } from "@/lib/anon-quota";
import { aiPaused, aiPausedResponse } from "@/lib/ai-budget";
import { MAX_IMAGE_BYTES, transcribeImage, visionBilled } from "@/lib/vision-extract";
import { normalizeImageMime } from "@/lib/image-mime";
import { megabytes } from "@/lib/upload-limits";
import { materialChars } from "@/lib/i18n/format";

/** The photo cap as the message states it — see app/api/extract-image. */
const MAX_IMAGE_MB = megabytes(MAX_IMAGE_BYTES, "down");

/**
 * The most bytes the request may declare before the body is read at all.
 *
 * Same reasoning as MAX_BODY_BYTES in ../route.ts: `formData()` buffers
 * whatever was sent before any check of ours can run. A multipart envelope is
 * a little larger than the file inside it, so this is the file cap plus room
 * for the headers around it rather than the cap exactly — the per-file check
 * below is what enforces the real number, in the units the message says.
 */
const MAX_BODY_BYTES = MAX_IMAGE_BYTES + 64 * 1024;

export async function POST(request: Request) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return Response.json(
      {
        // `photo_too_large`, not `file_too_large`: that one's sentence is
        // "“{name}” is too large", and at this point nothing has been parsed,
        // so there is no name to put in it. `vars` without a `name` left the
        // hole standing, and interpolate() prints an unfilled hole literally —
        // every visitor whose photo was over the cap was told
        // "“{name}” is too large", in all ten languages. This is the same code
        // and the same sentence /api/solve answers with, and it asks for the
        // limit alone. The per-file check further down does have the name and
        // keeps the other code.
        error: `That photo is too large. Keep it under ${MAX_IMAGE_MB} MB — a normal phone photo of one page is well within that.`,
        code: "photo_too_large",
        vars: { limit: MAX_IMAGE_MB },
      },
      { status: 413 },
    );
  }

  // Validated before metering, so a refusal that costs nothing costs nothing.
  let file: File;
  let mediaType: string;
  try {
    const form = await request.formData();
    const picked = form.get("file");
    if (!(picked instanceof File) || picked.size === 0) {
      return Response.json(
        { error: "No photo came through. Take or pick it again and retry.", code: "no_image" },
        { status: 400 },
      );
    }
    const mime = normalizeImageMime(picked.type);
    if (!mime) {
      return Response.json(
        {
          error: `Unsupported image format: ${picked.type || "unknown"}. Please use JPG, PNG, GIF or WebP.`,
          code: "unsupported_image",
          vars: { format: picked.type || "unknown" },
        },
        { status: 400 },
      );
    }
    if (picked.size > MAX_IMAGE_BYTES) {
      return Response.json(
        {
          error: `That photo is too large. Keep it under ${MAX_IMAGE_MB} MB.`,
          code: "file_too_large",
          vars: { name: picked.name, limit: MAX_IMAGE_MB },
        },
        { status: 413 },
      );
    }
    file = picked;
    mediaType = mime;
  } catch {
    return Response.json(
      { error: "No photo came through. Take or pick it again and retry.", code: "no_image" },
      { status: 400 },
    );
  }

  // The owner's switch (lib/ai-budget.ts), before a read is claimed.
  if (aiPaused()) return aiPausedResponse("api/try/photo");

  // One photo per request, so there is no partial-success case to account for:
  // either this read happened or it didn't.
  const claim = await claimDemoRead(hashIp(clientIp(request)));
  if (claim.status === "unavailable") {
    return Response.json(
      {
        error: "The demo is temporarily unavailable. Create a free account to build a pack.",
        code: "demo_unavailable",
      },
      { status: 503 },
    );
  }
  if (claim.status !== "ok") {
    // Both ceilings wear the day's sentence. The person the hourly one catches
    // is usually behind the same carrier NAT as whoever is looping, and has
    // done nothing — see the note on `refuse` in ../route.ts.
    return Response.json(
      {
        error: "The free demo has hit today's limit. Create a free account to keep going — it's still free.",
        code: "demo_day_global",
      },
      { status: 429 },
    );
  }

  if (!process.env.ANTHROPIC_API_KEY) {
    await refundDemo(claim.attemptId);
    return Response.json(
      { error: "The demo is temporarily unavailable.", code: "demo_unavailable" },
      { status: 503 },
    );
  }

  let text: string;
  let truncated: boolean;
  try {
    const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    const prose = await transcribeImage(base64, mediaType, request.signal);
    text = prose.text.trim();
    truncated = prose.truncated;
  } catch (error) {
    // Given back only when the provider refused the call — an overload, a
    // key it would not take — because that is the one ending that provably
    // cost nothing. A call that never came back may have been read and billed
    // all the same, and so was a 2xx whose body would not parse; refunding
    // those deleted the row from the hourly, daily and global ceilings at
    // once, and on a route with no account a script that drops its socket
    // then never meets any of them. The cost of being strict is one of the
    // hour's reads for a visitor whose photo honestly timed out.
    // See VisionError in lib/vision-extract.ts.
    console.error("[try/photo] transcription failed:", error);
    if (!visionBilled(error)) await refundDemo(claim.attemptId);
    return Response.json(
      { error: "We couldn't read that photo just now. Try again in a moment.", code: "ai_unavailable" },
      { status: 502 },
    );
  }

  // Read, and billed for, but there was nothing on the page. Not refunded: the
  // tokens went out. Counted as material rather than as code units — forty
  // code units of Chinese is most of a paragraph. See materialChars.
  if (materialChars(text) < 40) {
    return Response.json(
      {
        error:
          "We couldn't read enough text from that photo. Try better lighting, or get closer to the page.",
        code: "photo_unreadable",
      },
      { status: 400 },
    );
  }

  return Response.json({ text, truncated });
}
