import { NextResponse } from "next/server";

export async function POST(req: Request) {
  const { imageBase64, mimeType } = await req.json();

  const hintResponse = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-opus-4-20250514",
      max_tokens: 1000,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: mimeType,
                data: imageBase64,
              },
            },
            {
              type: "text",
              text: `You are a study assistant helping a student learn. Look at this problem or question in the image.

First, identify what subject and type of problem this is.
Then give ONE helpful hint that guides the student toward the answer WITHOUT giving away the answer.
The hint should make them think, not just copy.

Respond in this exact format:
SUBJECT: [subject name]
PROBLEM: [one sentence describing what the problem is asking]
HINT: [your hint - be encouraging and guide their thinking]`,
            },
          ],
        },
      ],
    }),
  });

  const hintData = await hintResponse.json();
  const hintText = hintData.content[0].text;

  const solutionResponse = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-opus-4-20250514",
      max_tokens: 2000,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: {
                type: "base64",
                media_type: mimeType,
                data: imageBase64,
              },
            },
            {
              type: "text",
              text: `You are a study assistant. Solve this problem completely with clear step-by-step explanation.
              
Show your full working. Explain each step clearly so the student understands WHY, not just WHAT the answer is.
Be thorough but clear. Use numbered steps.
End with the final answer clearly stated.`,
            },
          ],
        },
      ],
    }),
  });

  const solutionData = await solutionResponse.json();
  const solutionText = solutionData.content[0].text;

  return NextResponse.json({
    hint: hintText,
    solution: solutionText,
  });
}