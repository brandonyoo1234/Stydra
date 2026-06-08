import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const limited = await enforceRateLimit(req, user.id, "deepdive");
  if (limited) return limited;

  const { title, topics } = await req.json();

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 1000,
      messages: [
        {
          role: "user",
          content: `You are an expert teacher who explains things simply and clearly. 
          
Write a deep dive article about "${title}" covering these topics: ${topics}.

The article should:
- Be written in plain, engaging language a student can understand
- Go beyond surface level — explain the WHY and HOW, not just the WHAT
- Be split into clear paragraphs separated by blank lines
- Be around 400-600 words
- Start with a compelling hook
- End with a key takeaway

Return ONLY the article in this exact JSON format, nothing else:
{
  "title": "An engaging title for the article",
  "content": "The full article text with paragraphs separated by \\n\\n"
}`,
        },
      ],
    }),
  });

  const data = await response.json();
  const text = data.content[0].text;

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