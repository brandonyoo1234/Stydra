import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, enforcePlanFeature, refundRateLimit } from "@/lib/rate-limit";
import { checkText, MAX_TOPICS_CHARS } from "@/lib/input-limits";
import {
  aiUpstreamFailure,
  aiEmptyResponse,
  aiNotConfigured,
  unreadableBody,
} from "@/lib/ai-error";
import { languageInstruction } from "@/lib/i18n/content-language";

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const gated = await enforcePlanFeature(req, user.id, "deepdive");
  if (gated) return gated;

  // Checked before the limiter logs a usage row — a request we refuse never
  // reached the model, so it shouldn't count against the month.
  let body;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("deepdive");
  }
  const { title, topics, language } = body;

  const oversize = checkText(topics, MAX_TOPICS_CHARS, "topics");
  if (oversize) return oversize;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("deepdive");

  const langNote = languageInstruction(language);

  // Counted from here, because the count must move before the model call.
  const limited = await enforceRateLimit(req, user.id, "deepdive");
  if (limited) return limited;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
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
          content: `You are a brilliant teacher — think Richard Feynman crossed with the best YouTube explainer. You make hard ideas feel obvious.

Write a deep-dive article about "${title}" covering these topics: ${topics}.

The article must:
- Open with a hook that creates curiosity or reframes the topic in a surprising way
- Build understanding step by step — explain the WHY and HOW, the underlying mechanism, not just definitions
- Use at least one concrete example, analogy, or worked scenario that makes an abstract idea click
- Call out the one or two things students most commonly get wrong about this topic
- Be written in plain, vivid, engaging language a student actually wants to read
- Run about 500-750 words, split into clear paragraphs separated by blank lines
- End with a punchy "key takeaway" the student will remember

Return ONLY the article in this exact JSON format, nothing else:
{
  "title": "An engaging title for the article",
  "content": "The full article text with paragraphs separated by \\n\\n"
}${langNote ? `\n\n${langNote}` : ""}`,
        },
      ],
    }),
  });

  // The fallback below only rescues a bad parse. Without this the route reads
  // content[0].text off an error body and throws before reaching it.
  if (!response.ok) {
    await refundRateLimit(user.id, "deepdive");
    return aiUpstreamFailure("deepdive", response);
  }

  const data = await response.json();
  const text = data.content?.[0]?.text ?? "";
  if (!text) {
    await refundRateLimit(user.id, "deepdive");
    return aiEmptyResponse("deepdive");
  }

  try {
    const clean = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(clean);
    return NextResponse.json(parsed);
  } catch {
    return NextResponse.json({
      title: `Deep dive: ${title}`,
      content: text,
    });
  }
}