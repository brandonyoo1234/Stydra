import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit } from "@/lib/rate-limit";
import { checkCards, MAX_PACK_TEXT_CHARS } from "@/lib/input-limits";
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

  // Checked before the limiter logs a usage row. Nobody legitimately plans 60
  // exams a month, but a plan we refuse to build shouldn't count as one of them.
  let body;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("study-plan");
  }
  const { packTitle, examDate, daysLeft, totalCards, hardCount, mediumCount, easyCount, unstudied, flashcards, language } =
    body;

  const oversize = checkCards(flashcards, 200, MAX_PACK_TEXT_CHARS, "flashcards");
  if (oversize) return oversize;
  // checkCards allows the field to be absent; the prompt below reads the
  // question off every card and would throw on one that isn't a card.
  const cards = coerceCards(flashcards);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("study-plan");

  // Counted from here, because the count must move before the model call.
  const limited = await enforceRateLimit(req, user.id, "study-plan");
  if (limited) return limited;

  try {

    const response = await anthropicFetch("study-plan", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: outputTokens(1200, language),
        system: `You are a study coach. Create a practical, specific day-by-day study plan.
Be direct and actionable. No filler. Each day should have clear tasks.
Format each day as: "Day N — [Date label]: [2-3 concrete tasks]"
End with a short motivational note (1 sentence).${languageInstruction(language) ? `\n\n${languageInstruction(language)}` : ""}`,
        messages: [
          {
            role: "user",
            content: `Create a study plan for: "${packTitle}"

Exam date: ${examDate} (${daysLeft} days away)
Total flashcards: ${totalCards}
Progress breakdown:
- Hard (need work): ${hardCount} cards
- Medium (getting there): ${mediumCount} cards
- Easy (know well): ${easyCount} cards
- Not yet studied: ${unstudied} cards

Sample flashcard topics:
${cards
  .slice(0, 10)
  .map((f, i) => `${i + 1}. ${f.question}`)
  .join("\n")}

Write a ${Math.min(daysLeft, 7)}-day study plan. Prioritise the ${hardCount} hard cards and ${unstudied} unstudied cards.
Be specific about which types of cards to focus on each day and how long to study.`,
          },
        ],
      }),
    }, AI_DEADLINE_MS);

    if (!response.ok) {
      await refundRateLimit(user.id, "study-plan");
      return aiUpstreamFailure("study-plan", response);
    }

    // A plan that ran out of room ends on day 4 of 7 and reads like a plan.
    // Kept — the days it did write are the days that matter most — with the
    // screen saying it stops early.
    const { text: plan, truncated } = readProse(await response.json());
    if (!plan) {
      await refundRateLimit(user.id, "study-plan");
      return aiEmptyResponse("study-plan");
    }
    return NextResponse.json({ plan, truncated });
  } catch (err) {
    console.error("[study-plan]", err);
    await refundRateLimit(user.id, "study-plan");
    return NextResponse.json(
      { error: "Server error", code: "server_error" },
      { status: 500 }
    );
  }
}
