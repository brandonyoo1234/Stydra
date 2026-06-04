type Flashcard = {
  question: string;
  answer: string;
};

function parseFlashcards(text: string): Flashcard[] {
  const jsonMatch = text.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error("No JSON array found in response");
  }

  const parsed: unknown = JSON.parse(jsonMatch[0]);
  if (!Array.isArray(parsed)) {
    throw new Error("Response is not a JSON array");
  }

  return parsed.map((item, index) => {
    if (
      typeof item !== "object" ||
      item === null ||
      typeof (item as Flashcard).question !== "string" ||
      typeof (item as Flashcard).answer !== "string"
    ) {
      throw new Error(`Invalid flashcard at index ${index}`);
    }
    return {
      question: (item as Flashcard).question,
      answer: (item as Flashcard).answer,
    };
  });
}

export async function POST(request: Request) {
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
        { status: 500 },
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
            content: `Generate exactly 8 flashcards from the following study notes. Return only a JSON array of objects with "question" and "answer" string fields. No markdown, no explanation.

Notes:
${notes}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return Response.json(
        { error: "Failed to generate flashcards", details: errorText },
        { status: response.status },
      );
    }

    const data = await response.json();
    const content = data.content?.[0]?.text;

    if (typeof content !== "string") {
      return Response.json(
        { error: "Unexpected response from Anthropic API" },
        { status: 500 },
      );
    }

    const flashcards = parseFlashcards(content);
    return Response.json({ flashcards });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Something went wrong";
    return Response.json({ error: message }, { status: 500 });
  }
}
