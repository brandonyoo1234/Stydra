import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit } from "@/lib/rate-limit";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

export async function POST(req: Request) {
  // Verify auth — userId comes from the verified token, never from the body
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const userId = user.id;

  const limited = await enforceRateLimit(req, userId, "podcast");
  if (limited) return limited;

  const { notes, title } = await req.json();

  // Check monthly podcast usage
  const thisMonth = new Date();
  thisMonth.setDate(1);
  thisMonth.setHours(0, 0, 0, 0);

  const { data: usageData } = await supabase
    .from("podcast_usage")
    .select("id")
    .eq("user_id", userId)
    .gte("created_at", thisMonth.toISOString());

  const usageCount = usageData?.length ?? 0;

  if (usageCount >= 7) {
    return NextResponse.json(
      { error: "You've used all 7 podcast recaps for this month. Resets on the 1st!" },
      { status: 403 }
    );
  }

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

  const scriptData = await scriptResponse.json();
  const script = scriptData.content[0].text;

  // Convert to speech with ElevenLabs
  const voiceId = "nPczCjzI2devNBz1zQrb";
  const ttsResponse = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": process.env.ELEVENLABS_API_KEY!,
      },
      body: JSON.stringify({
        text: script,
        model_id: "eleven_turbo_v2_5",
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.75,
          style: 0.3,
          use_speaker_boost: true,
        },
      }),
    }
  );

  if (!ttsResponse.ok) {
    const err = await ttsResponse.text();
    return NextResponse.json({ error: "ElevenLabs error: " + err }, { status: 500 });
  }

  // Log usage
  await supabase.from("podcast_usage").insert({ user_id: userId });

  const audioBuffer = await ttsResponse.arrayBuffer();
  const base64Audio = Buffer.from(audioBuffer).toString("base64");

  return NextResponse.json({ script, audio: base64Audio });
}