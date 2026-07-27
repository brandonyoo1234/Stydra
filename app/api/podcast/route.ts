export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, enforcePlanFeature, enforcePodcastQuota } from "@/lib/rate-limit";
import { checkText, MAX_PACK_TEXT_CHARS } from "@/lib/input-limits";
import { aiUpstreamFailure, aiEmptyResponse } from "@/lib/ai-error";

export async function POST(req: Request) {
  // Verify auth — userId comes from the verified token, never from the body
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const userId = user.id;

  const gated = await enforcePlanFeature(req, userId, "podcast");
  if (gated) return gated;

  // Before enforceRateLimit, which is what logs the row this counts.
  const overQuota = await enforcePodcastQuota(req, userId);
  if (overQuota) return overQuota;

  const limited = await enforceRateLimit(req, userId, "podcast");
  if (limited) return limited;

  const { notes, title } = await req.json();

  const oversize = checkText(notes, MAX_PACK_TEXT_CHARS, "notes");
  if (oversize) return oversize;

  // Generate script with Claude
  const scriptResponse = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 2000,
      messages: [{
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
      }],
    }),
  });

  // Without these the route reads content[0].text off an error body and throws
  // a TypeError, so an expired key or a busy upstream reached the student as a
  // 500 with a stack instead of something to act on.
  if (!scriptResponse.ok) return aiUpstreamFailure("podcast", scriptResponse);

  const scriptData = await scriptResponse.json();
  const script = scriptData.content?.[0]?.text ?? "";
  if (!script) return aiEmptyResponse("podcast");

  // The script is read aloud client-side with the browser's free speech engine
  // (no TTS cost). Premium human voice (ElevenLabs) is planned — see the page.
  return NextResponse.json({ script });
}