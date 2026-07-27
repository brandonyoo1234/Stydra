import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, enforceSolveQuota } from "@/lib/rate-limit";
import { languageInstruction } from "@/lib/i18n/content-language";
import { MAX_IMAGE_BYTES } from "@/lib/vision-extract";

const SUPPORTED_MIME = ["image/jpeg", "image/png", "image/gif", "image/webp"];

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // Plan quota first — enforceRateLimit logs the usage row this counts.
  const quotaExceeded = await enforceSolveQuota(req, user.id);
  if (quotaExceeded) return quotaExceeded;

  const limited = await enforceRateLimit(req, user.id, "solve");
  if (limited) return limited;
  try {
    const { imageBase64, mimeType, language } = await req.json();
    const langNote = languageInstruction(language);

    // Validate before sending to Anthropic
    if (!imageBase64 || typeof imageBase64 !== "string") {
      return NextResponse.json({ error: "No image data received." }, { status: 400 });
    }
    // The client resizes before uploading, but this route is reachable with a
    // JWT and curl — and an oversized image is the most expensive single thing
    // anyone can send us, since vision tokens scale with pixel count. Base64 is
    // 4/3 the size of the bytes it encodes, hence the ratio.
    if (imageBase64.length > MAX_IMAGE_BYTES * 1.37) {
      return NextResponse.json(
        {
          error: `That photo is too large. Keep it under ${(MAX_IMAGE_BYTES / 1024 / 1024).toFixed(1)} MB — a normal phone photo of one page is well within that.`,
          code: "photo_too_large",
          vars: { limit: `${(MAX_IMAGE_BYTES / 1024 / 1024).toFixed(1)} MB` },
        },
        { status: 413 },
      );
    }
    if (!SUPPORTED_MIME.includes(mimeType)) {
      return NextResponse.json(
        {
          error: `Unsupported image format: ${mimeType}. Please use JPG, PNG, or WebP.`,
          code: "unsupported_image",
          vars: { format: String(mimeType || "unknown") },
        },
        { status: 400 },
      );
    }

    const headers = {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    };

    const imageBlock = {
      type: "image",
      source: {
        type: "base64",
        media_type: mimeType,
        data: imageBase64,
      },
    };

    // --- Hint call ---
    const hintResponse = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 1000,
        messages: [
          {
            role: "user",
            content: [
              imageBlock,
              {
                type: "text",
                text: `You are a study assistant helping a student learn. Look at this problem or question in the image.

First, identify what subject and type of problem this is.
Then give ONE helpful hint that guides the student toward the answer WITHOUT giving away the answer.
The hint should make them think, not just copy.

Respond in this exact format:
SUBJECT: [subject name]
PROBLEM: [one sentence describing what the problem is asking]
HINT: [your hint - be encouraging and guide their thinking]${langNote ? `\n\n${langNote} Keep the labels "SUBJECT:", "PROBLEM:", "HINT:" in English exactly (they are parsed by the app), but write the text after each label in Sinhala.` : ""}`,
              },
            ],
          },
        ],
      }),
    });

    if (!hintResponse.ok) {
      const err = await hintResponse.json().catch(() => ({}));
      const msg = (err as { error?: { message?: string } })?.error?.message ?? `API error ${hintResponse.status}`;
      return NextResponse.json({ error: msg }, { status: 500 });
    }

    const hintData = await hintResponse.json();
    if (!hintData.content?.[0]?.text) {
      return NextResponse.json({ error: "No response from AI. Please try again." }, { status: 500 });
    }
    const hintText: string = hintData.content[0].text;

    // --- Solution call ---
    const solutionResponse = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 2000,
        messages: [
          {
            role: "user",
            content: [
              imageBlock,
              {
                type: "text",
                text: `You are a study assistant. Solve this problem completely with clear step-by-step explanation.

Show your full working. Explain each step clearly so the student understands WHY, not just WHAT the answer is.
Be thorough but clear. Use numbered steps.
End with the final answer clearly stated.${langNote ? `\n\n${langNote}` : ""}`,
              },
            ],
          },
        ],
      }),
    });

    if (!solutionResponse.ok) {
      const err = await solutionResponse.json().catch(() => ({}));
      const msg = (err as { error?: { message?: string } })?.error?.message ?? `API error ${solutionResponse.status}`;
      return NextResponse.json({ error: msg }, { status: 500 });
    }

    const solutionData = await solutionResponse.json();
    if (!solutionData.content?.[0]?.text) {
      return NextResponse.json({ error: "No solution returned. Please try again." }, { status: 500 });
    }
    const solutionText: string = solutionData.content[0].text;

    return NextResponse.json({ hint: hintText, solution: solutionText });
  } catch (err) {
    console.error("[solve] unexpected error:", err);
    return NextResponse.json(
      { error: "Unexpected server error. Please try again." },
      { status: 500 },
    );
  }
}
