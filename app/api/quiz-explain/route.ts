import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { languageInstruction } from "@/lib/i18n/content-language";

export async function POST(req: Request) {
  const { errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const { question, chosenAnswer, correctAnswer, flashcards, language } = await req.json();

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 200,
      system: `You are a study tutor explaining why a student got a quiz question wrong. Be brief (2-3 sentences max), warm, and specific. Reference the actual content from their notes. Don't start with "I" or repeat the question back. Just explain clearly and move on.${languageInstruction(language) ? `\n\n${languageInstruction(language)}` : ""}`,
      messages: [
        {
          role: "user",
          content: `Question: ${question}
Student chose: "${chosenAnswer}"
Correct answer: "${correctAnswer}"

Their study notes for context:
${flashcards.slice(0, 10).map((f: { question: string; answer: string }) => `Q: ${f.question} | A: ${f.answer}`).join("\n")}

Briefly explain why their answer was wrong and why the correct answer is right.`,
        },
      ],
    }),
  });

  const data = await response.json();
  const explanation = data.content?.[0]?.text ?? "";
  return NextResponse.json({ explanation });
}
