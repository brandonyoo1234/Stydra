export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import {
  enforceRateLimit,
  enforcePlanFeature,
  enforcePodcastQuota,
  refundRateLimit,
} from "@/lib/rate-limit";
import { checkText, MAX_PACK_TEXT_CHARS } from "@/lib/input-limits";
import { coerceTitle } from "@/lib/pack-shape";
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
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";

export async function POST(req: Request) {
  // Verify auth — userId comes from the verified token, never from the body
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;
  const userId = user.id;

  const gated = await enforcePlanFeature(req, userId, "podcast");
  if (gated) return gated;

  // Everything we can refuse ourselves runs before the counter moves. Seven
  // recaps a month is the cap even on Max, so a body we were never going to
  // send shouldn't take one of them.
  let body: { notes?: unknown; title?: unknown; language?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("podcast");
  }
  // A body of literal `null` parses fine, so the `catch` above never runs and
  // the destructure below throws a bare 500 instead of the `{ error, code }`
  // envelope. Its own statement, not folded into the `await`, so this route is
  // still seen by tests/input-limits.test.ts. See app/api/chat/route.ts.
  body ??= {};
  const { notes, language } = body;

  const oversize = checkText(notes, MAX_PACK_TEXT_CHARS, "notes");
  if (oversize) return oversize;
  // Read rather than taken: the notes beside it are capped and this was not.
  // See coerceTitle in lib/pack-shape.ts.
  const title = coerceTitle(body.title, "");
  const langNote = languageInstruction(language);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("podcast");

  // Before enforceRateLimit, which is what logs the row this counts.
  const overQuota = await enforcePodcastQuota(req, userId);
  if (overQuota) return overQuota;

  // The recap is counted from here — the count must move before the model call
  // or two requests both read a stale one — so every failure below refunds it.
  const limited = await enforceRateLimit(req, userId, "podcast");
  if (limited) return limited;

  try {
    // Generate script with Claude
    const scriptResponse = await anthropicFetch(
      "podcast",
      {
        method: "POST",
        signal: req.signal,
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: AI_MODEL,
          max_tokens: outputTokens(2000, language),
          messages: [
            {
              role: "user",
              content: `You are a podcast host creating a fun, engaging audio-style recap of study material.

Based on these notes about "${title}", write a 2-3 minute podcast-style recap script.

Rules:
- Write it as if you are speaking out loud to a student
- Be conversational, energetic and encouraging
- Cover all the key points in a natural flowing way
- No bullet points or headers — pure flowing speech
- Open by welcoming the listener back to Stydra and naming what you're breaking down today: ${title}
- Close by telling them that's the recap and wishing them luck on the exam
- Keep it under 400 words

Notes:
${notes}${langNote ? `\n\n${langNote}` : ""}`,
            },
          ],
        }),
      },
      AI_DEADLINE_MS,
    );

    // Without these the route reads content[0].text off an error body and throws
    // a TypeError, so an expired key or a busy upstream reached the student as a
    // 500 with a stack instead of something to act on.
    if (!scriptResponse.ok) {
      await refundRateLimit(userId, "podcast");
      return aiUpstreamFailure("podcast", scriptResponse);
    }

    // A script that ran out of room is one the speech engine reads aloud and
    // then simply stops mid-sentence, with no sign-off — which sounds like the
    // audio broke rather than like the script did.
    const { text: script, truncated } = readProse(await scriptResponse.json());
    if (!script) {
      await refundRateLimit(userId, "podcast");
      return aiEmptyResponse("podcast");
    }

    // The script is read aloud client-side with the browser's free speech engine
    // (no TTS cost). Premium human voice (ElevenLabs) is planned — see the page.
    return NextResponse.json({ script, truncated });
  } catch (error) {
    console.error("[podcast] unexpected error:", error);
    await refundRateLimit(userId, "podcast");
    return NextResponse.json(
      {
        error: "Something went wrong building your recap.",
        code: "server_error",
      },
      { status: 500 },
    );
  }
}
