import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit } from "@/lib/rate-limit";

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const limited = await enforceRateLimit(req, user.id, "quiz");
  if (limited) return limited;

  const { flashcards, title } = await req.json();

  const system = `You are a quiz generator. Your job is to create accurate multiple choice questions from flashcard content.

RULES YOU MUST FOLLOW:
1. The correct answer MUST be factually accurate and directly supported by the flashcard content provided. Double-check it before including it.
2. Wrong answers must be plausible but clearly incorrect to someone who studied the material.
3. Spread correct answers across all four positions (0, 1, 2, 3) — no position should appear more than 3 times across 10 questions.
4. Return ONLY valid JSON — no markdown, no explanation, nothing else.

OUTPUT FORMAT:
{"questions":[{"question":"Question text?","options":["Option A","Option B","Option C","Option D"],"correct":2}]}

The "correct" field is the 0-based index of the correct option in the options array.`;

  const userMessage = `Generate exactly 10 multiple choice questions based on these flashcards about "${title}":\n\n${JSON.stringify(flashcards, null, 2)}`;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 2000,
      system,
      messages: [{ role: "user", content: userMessage }],
    }),
  });

  const data = await response.json();
  const text = data.content[0].text;

  try {
    const clean = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(clean);

    // Validate each question has 4 options and a valid correct index
    const validated = {
      questions: (parsed.questions ?? []).filter(
        (q: { question: string; options: string[]; correct: number }) =>
          q.options?.length === 4 &&
          typeof q.correct === "number" &&
          q.correct >= 0 &&
          q.correct <= 3
      ),
    };

    return NextResponse.json(validated);
  } catch {
    return NextResponse.json({ questions: [] });
  }
}
