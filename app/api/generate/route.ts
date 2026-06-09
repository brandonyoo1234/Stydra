import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, enforceGenerateQuota } from "@/lib/rate-limit";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth(request);
  if (errorResponse) return errorResponse;

  // Plan quota (free 3 / pro 10 / max unlimited) — counts generations, so
  // deleting packs can't reset it. Must run before enforceRateLimit logs usage.
  const quotaExceeded = await enforceGenerateQuota(request, user.id);
  if (quotaExceeded) return quotaExceeded;

  const limited = await enforceRateLimit(request, user.id, "generate");
  if (limited) return limited;

  try {
    const body = await request.json();
    const notes = body?.notes;

    if (typeof notes !== "string" || notes.trim().length === 0) {
      return Response.json({ error: "Notes are required" }, { status: 400 });
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      return Response.json(
        { error: "Anthropic API key is not configured" },
        { status: 500 }
      );
    }

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 4096,
        messages: [
          {
            role: "user",
            content: `You are a study assistant. Given the following notes, generate a complete study pack with three sections.

Return ONLY a JSON object in this exact format, nothing else:
{
  "title": "Short clean topic name (e.g. 'French Revolution', 'Cell Biology')",
  "study_guide": [
    {
      "step": 1,
      "heading": "Step heading",
      "content": "Clear explanation of this step or concept in 2-3 sentences"
    }
  ],
  "key_concepts": [
    {
      "term": "Term or concept name",
      "definition": "Clear, concise definition"
    }
  ],
  "flashcards": [
    {
      "question": "Question",
      "answer": "Answer"
    }
  ]
}

Rules:
- study_guide: 5-8 steps breaking down the topic clearly and logically
- key_concepts: 6-10 important terms with definitions
- flashcards: 12-20 HIGH-QUALITY cards. Each card must:
  • Test ONE concept only — never combine two ideas in one card
  • Ask WHY or HOW, not just WHAT (e.g. "Why does X cause Y?" not "What is X?")
  • Have a concise answer — one or two sentences maximum
  • Use clear, plain language a student can understand
  • Cover different aspects of the topic (don't repeat similar questions)
  • Avoid vague questions like "What is important about X?" — be specific
- All content should be clear, precise, and student friendly

Notes:
${notes}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return Response.json(
        { error: "Failed to generate", details: errorText },
        { status: response.status }
      );
    }

    const data = await response.json();
    const content = data.content?.[0]?.text;

    if (typeof content !== "string") {
      return Response.json(
        { error: "Unexpected response from Anthropic API" },
        { status: 500 }
      );
    }

    const clean = content.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(clean);

    return Response.json({
      title: parsed.title ?? "Study Pack",
      study_guide: parsed.study_guide ?? [],
      key_concepts: parsed.key_concepts ?? [],
      flashcards: parsed.flashcards ?? [],
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Something went wrong";
    return Response.json({ error: message }, { status: 500 });
  }
}