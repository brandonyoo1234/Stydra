import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const { message, packs } = await req.json();

  const packsContext = packs
    .map((p: { title: string; flashcards: { question: string; answer: string }[] }) =>
      `Pack: ${p.title}\nKey concepts: ${p.flashcards
        .slice(0, 10)
        .map((f) => `Q: ${f.question} A: ${f.answer}`)
        .join(" | ")}`
    )
    .join("\n\n");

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
      system: `You are Stydra AI, a smart study assistant. You have access to the user's study packs and can answer questions about their material, help them understand concepts, quiz them, or explain things in simpler terms.

Here are the user's study packs:
${packsContext}

Be concise, friendly and helpful. If the question is about their study material, reference it directly. If they ask to be quizzed, ask them one question at a time.`,
      messages: [{ role: "user", content: message }],
    }),
  });

  const data = await response.json();
  const text = data.content[0].text;
  return NextResponse.json({ reply: text });
}