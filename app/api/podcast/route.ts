export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import {
  enforceRateLimit,
  enforcePlanFeature,
  enforcePodcastQuota,
  refundRateLimit,
} from "@/lib/rate-limit";
import { checkText, MAX_PACK_TEXT_CHARS } from "@/lib/input-limits";
import { aiUpstreamFailure, aiEmptyResponse } from "@/lib/ai-error";

export async function POST(req: Request) {
  // Verify auth — userId comes from the verified token, never from the body
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const userId = user.id;

  const gated = await enforcePlanFeature(req, userId, "podcast");
  if (gated) return gated;

  // Everything we can refuse ourselves runs before the counter moves. Seven
  // recaps a month is the cap even on Max, so a body we were never going to
  // send shouldn't take one of them.
  let body: { notes?: unknown; title?: unknown };
  try {
    body = await req.json();
  } catch {
    // Was unguarded: a malformed body threw here, after the recap had been
    // counted, and reached the student as an unhandled 500.
    return NextResponse.json(
      {
        error: "That request wasn't readable. Try again.",
        code: "bad_request",
      },
      { status: 400 },
    );
  }
  const { notes, title } = body;

  const oversize = checkText(notes, MAX_PACK_TEXT_CHARS, "notes");
  if (oversize) return oversize;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "Audio recaps are not configured.", code: "server_error" },
      { status: 500 },
    );
  }

  // Before enforceRateLimit, which is what logs the row this counts.
  const overQuota = await enforcePodcastQuota(req, userId);
  if (overQuota) return overQuota;

  // The recap is counted from here — the count must move before the model call
  // or two requests both read a stale one — so every failure below refunds it.
  const limited = await enforceRateLimit(req, userId, "podcast");
  if (limited) return limited;

  try {
    // Generate script with Claude
    const scriptResponse = await fetch(
      "https://api.anthropic.com/v1/messages",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: "claude-haiku-4-5-20251001",
          max_tokens: 2000,
          messages: [
            {
              role: "user",
              content: `You are a podcast host creating a fun, engaging audio-style recap of study material.

Based on these notes about "${title}", write a 2-3 minute podcast-style recap script.

Rules:
- Write it as if you are speaking out loud to a student
- Be conversational, energetic and encouraging
- Cover all the key points in a natural flowing way
- No bullet points or headers — pure flowing speech
- Start with "Hey there, welcome back to Stydra. Today we're breaking down ${title}."
- End with "That's your quick recap. Now go ace that exam!"
- Keep it under 400 words

Notes:
${notes}`,
            },
          ],
        }),
      },
    );

    // Without these the route reads content[0].text off an error body and throws
    // a TypeError, so an expired key or a busy upstream reached the student as a
    // 500 with a stack instead of something to act on.
    if (!scriptResponse.ok) {
      await refundRateLimit(userId, "podcast");
      return aiUpstreamFailure("podcast", scriptResponse);
    }

    const scriptData = await scriptResponse.json();
    const script = scriptData.content?.[0]?.text ?? "";
    if (!script) {
      await refundRateLimit(userId, "podcast");
      return aiEmptyResponse("podcast");
    }

    // The script is read aloud client-side with the browser's free speech engine
    // (no TTS cost). Premium human voice (ElevenLabs) is planned — see the page.
    return NextResponse.json({ script });
  } catch (error) {
    console.error("[podcast] unexpected error:", error);
    await refundRateLimit(userId, "podcast");
    return NextResponse.json(
      {
        error: "Something went wrong building your recap.",
        code: "server_error",
      },
      { status: 500 },
    );
  }
}
