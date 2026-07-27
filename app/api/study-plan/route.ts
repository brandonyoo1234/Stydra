import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit } from "@/lib/rate-limit";
import { checkCards, MAX_PACK_TEXT_CHARS } from "@/lib/input-limits";
import { languageInstruction } from "@/lib/i18n/content-language";

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const limited = await enforceRateLimit(req, user.id, "study-plan");
  if (limited) return limited;

  try {
    const { packTitle, examDate, daysLeft, totalCards, hardCount, mediumCount, easyCount, unstudied, flashcards, language } =
      await req.json();

    const oversize = checkCards(flashcards, 200, MAX_PACK_TEXT_CHARS, "flashcards");
    if (oversize) return oversize;

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY!,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 1200,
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
${(flashcards as { question: string }[])
  .slice(0, 10)
  .map((f, i) => `${i + 1}. ${f.question}`)
  .join("\n")}

Write a ${Math.min(daysLeft, 7)}-day study plan. Prioritise the ${hardCount} hard cards and ${unstudied} unstudied cards.
Be specific about which types of cards to focus on each day and how long to study.`,
          },
        ],
      }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      return NextResponse.json(
        { error: (err as { error?: { message?: string } })?.error?.message ?? "AI error" },
        { status: 500 },
      );
    }

    const data = await response.json();
    const plan: string = data.content?.[0]?.text ?? "";
    return NextResponse.json({ plan });
  } catch (err) {
    console.error("[study-plan]", err);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
