import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, enforcePlanFeature, refundRateLimit } from "@/lib/rate-limit";
import { checkText, MAX_TOPICS_CHARS } from "@/lib/input-limits";
import {
  aiUpstreamFailure,
  aiEmptyResponse,
  aiNotConfigured,
  unreadableBody,
  anthropicFetch,
  AI_DEADLINE_MS,
  AI_MODEL,
} from "@/lib/ai-error";
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import { displayText, objectFields } from "@/lib/model-json";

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

  const response = await anthropicFetch("deepdive", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: AI_MODEL,
      max_tokens: outputTokens(2000, language),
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
  }, AI_DEADLINE_MS);

  // The fallback below only rescues a bad parse. Without this the route reads
  // content[0].text off an error body and throws before reaching it.
  if (!response.ok) {
    await refundRateLimit(user.id, "deepdive");
    return aiUpstreamFailure("deepdive", response);
  }

  const data = await response.json();
  const text = displayText(data.content?.[0]?.text);
  if (!text) {
    await refundRateLimit(user.id, "deepdive");
    return aiEmptyResponse("deepdive");
  }

  // The client saves whatever comes back to the deepdives table and renders it.
  // `JSON.parse` output used to be forwarded wholesale, so a `content` that
  // arrived as an object was written to the database and then crashed the
  // article view — on every visit, not just the first.
  const fallbackTitle = `Deep dive: ${title}`;
  try {
    const clean = text.replace(/```json|```/g, "").trim();
    const parsed = objectFields(JSON.parse(clean));
    const content = displayText(parsed?.content);
    if (content) {
      return NextResponse.json({
        title: displayText(parsed?.title) ?? fallbackTitle,
        content,
      });
    }
  } catch {
    // Not JSON. The prose below is still the article the student paid for.
  }

  // The model wrote the piece but not the wrapper. `text` is a string that
  // passed the empty check above, so it's readable as-is.
  return NextResponse.json({ title: fallbackTitle, content: text });
}