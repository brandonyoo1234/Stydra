import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit } from "@/lib/rate-limit";
import { checkText, checkCards, MAX_CARD_TEXT_CHARS, MAX_PACK_TEXT_CHARS } from "@/lib/input-limits";
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import {
  aiUpstreamFailure,
  aiEmptyResponse,
  aiNotConfigured,
  unreadableBody,
  anthropicFetch,
  AI_DEADLINE_MS,
  AI_MODEL,
} from "@/lib/ai-error";
import { readProse } from "@/lib/model-json";
import { coerceCards } from "@/lib/pack-shape";

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // Checked before the limiter logs a usage row. One call per wrong answer is
  // the point of this feature, so the cap is generous — but an explanation we
  // refuse to attempt still shouldn't eat one.
  let body;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("quiz-explain");
  }
  const { question, chosenAnswer, correctAnswer, flashcards, language } = body;

  const badQuestion = checkText(question, MAX_CARD_TEXT_CHARS, "question");
  if (badQuestion) return badQuestion;
  const badCards = checkCards(flashcards, 200, MAX_PACK_TEXT_CHARS, "flashcards");
  if (badCards) return badCards;
  // checkCards allows the field to be absent, and the prompt below used to call
  // .slice on it regardless — so omitting it threw an uncaught 500 after the
  // explanation had already been counted against the student's monthly cap.
  const cards = coerceCards(flashcards);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("quiz-explain");

  // Counted from here, because the count must move before the model call.
  const limited = await enforceRateLimit(req, user.id, "quiz-explain");
  if (limited) return limited;

  const response = await anthropicFetch("quiz-explain", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: AI_MODEL,
      max_tokens: outputTokens(200, language),
      system: `You are a study tutor explaining why a student got a quiz question wrong. Be brief (2-3 sentences max), warm, and specific. Reference the actual content from their notes. Don't start with "I" or repeat the question back. Just explain clearly and move on.${languageInstruction(language) ? `\n\n${languageInstruction(language)}` : ""}`,
      messages: [
        {
          role: "user",
          content: `Question: ${question}
Student chose: "${chosenAnswer}"
Correct answer: "${correctAnswer}"

Their study notes for context:
${cards.slice(0, 10).map((f) => `Q: ${f.question} | A: ${f.answer}`).join("\n")}

Briefly explain why their answer was wrong and why the correct answer is right.`,
        },
      ],
    }),
  }, AI_DEADLINE_MS);

  // Without this check an upstream failure returns 200 with an empty string,
  // and the quiz silently shows no explanation at all — the user reads that as
  // the feature being broken rather than as something to retry.
  if (!response.ok) {
    await refundRateLimit(user.id, "quiz-explain");
    return aiUpstreamFailure("quiz-explain", response);
  }

  // The tightest ceiling in the app: 200 tokens for "2-3 sentences max". A
  // model that writes five hits it, and what the student reads is an
  // explanation of their wrong answer that stops mid-word.
  const { text: explanation, truncated } = readProse(await response.json());
  if (!explanation) {
    await refundRateLimit(user.id, "quiz-explain");
    return aiEmptyResponse("quiz-explain");
  }
  return NextResponse.json({ explanation, truncated });
}
