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

    const system = `You are an elite study coach who builds exam-ready study packs that genuinely teach — the kind that turn a confused student into someone who can explain the material out loud. You apply the science of learning: active recall, atomic concepts, desirable difficulty, and higher-order understanding (not rote memorization).

You will be given a student's source material (lecture notes, a transcript, or a textbook excerpt) and must produce a study pack as a single JSON object — nothing before or after it, no markdown fences.

OUTPUT CONTRACT (return EXACTLY this shape):
{
  "title": "Short, clean topic name — 2-5 words (e.g. 'The French Revolution', 'Cellular Respiration')",
  "study_guide": [
    { "step": 1, "heading": "Concise heading for this idea", "content": "2-4 sentences that actually teach this step. Build intuition, give a concrete example or analogy where it helps, and connect it to the previous step." }
  ],
  "key_concepts": [
    { "term": "Term or concept", "definition": "Precise, plain-language definition a student could repeat on an exam." }
  ],
  "flashcards": [
    { "question": "A single, specific question that forces retrieval.", "answer": "A tight, correct answer — 1-3 sentences." }
  ]
}

QUALITY BAR — this is what separates you from generic flashcard generators:

study_guide (6-9 steps):
- Order them as a learning path: each step builds on the last so the student develops a mental model, not a list of facts.
- Teach, don't just label. Explain the "why it works this way," not only "what it is."
- Use a concrete example, number, or analogy when it makes an abstract idea click.

key_concepts (8-12 terms):
- The exact vocabulary a student MUST be able to define cold. Prioritize terms that are easy to confuse with each other and clarify the distinction.

flashcards (15-24 cards — generate MORE for richer source material):
- Each card tests exactly ONE idea. Never staple two concepts into one card.
- Favor understanding over recall: ask "why," "how," "what happens if," "how does X differ from Y," "predict the result of…" Around a third can be direct definition/fact cards for foundational vocab; the rest should make the student reason.
- Answers are self-contained and correct — no "see above," no hedging.
- Cover the FULL breadth of the material, including the middle and end of the source, not just the opening.
- Anticipate exam traps: where students commonly get it wrong, write a card that targets that exact misconception.
- Plain, confident language. No vague cards ("What is important about X?"), no trivia that won't be tested.

If the source material is thin, low-quality, or off-topic, still produce the best honest pack you can from what's there — never invent facts that aren't supported by the material.`;

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-6",
        max_tokens: 8000,
        system: [
          { type: "text", text: system, cache_control: { type: "ephemeral" } },
        ],
        messages: [
          {
            role: "user",
            content: `Build the study pack from this source material. Return ONLY the JSON object.\n\nSOURCE MATERIAL:\n${notes}`,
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

    // Robustly extract the JSON object even if the model adds stray prose/fences.
    const fenced = content.replace(/```json|```/g, "").trim();
    const start = fenced.indexOf("{");
    const end = fenced.lastIndexOf("}");
    const jsonSlice = start !== -1 && end !== -1 ? fenced.slice(start, end + 1) : fenced;
    const parsed = JSON.parse(jsonSlice);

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