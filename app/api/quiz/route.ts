import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const { flashcards, title } = await req.json();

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
      messages: [
        {
          role: "user",
          content: `You are a quiz generator. Based on these flashcards about "${title}", generate exactly 10 multiple choice questions.

Each question must have 4 options and one correct answer.

Return ONLY a JSON object in this exact format, nothing else:
{
  "questions": [
    {
      "question": "Question text here?",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct": 0
    }
  ]
}

The "correct" field is the index (0-3) of the correct option.
Make wrong answers plausible but clearly incorrect.
Vary the position of the correct answer.

Flashcards:
${flashcards}`,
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
    return NextResponse.json({ questions: [] });
  }
}