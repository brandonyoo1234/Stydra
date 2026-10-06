import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, enforcePlanFeature, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { mayHaveBilled } from "@/lib/ai-billed";
import { checkText, MAX_TOPICS_CHARS } from "@/lib/input-limits";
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
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import { readDeepDive } from "@/lib/deepdive-answer";
import { deepDiveFallbackTitle } from "@/lib/deepdive-title";
import { EVERYDAY_WORDS, MATH_FORMAT, plainTextRule } from "@/lib/voice-rules";

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const gated = await enforcePlanFeature(req, user.id, "deepdive");
  if (gated) return gated;

  // Checked before the limiter logs a usage row — a request we refuse never
  // reached the model, so it shouldn't count against the month.
  let body;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("deepdive");
  }
  // A body of literal `null` parses fine, so the `catch` above never runs and
  // the destructure below throws a bare 500 instead of the `{ error, code }`
  // envelope. Its own statement, not folded into the `await`, so this route is
  // still seen by tests/input-limits.test.ts. See app/api/chat/route.ts.
  body ??= {};
  const { topics, language } = body;

  const oversize = checkText(topics, MAX_TOPICS_CHARS, "topics");
  if (oversize) return oversize;
  // Read rather than taken: the topics beside it are capped and this was not.
  // See coerceTitle in lib/pack-shape.ts.
  const title = coerceTitle(body.title, "");

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("deepdive");

  const langNote = languageInstruction(language);

  // Counted from here, because the count must move before the model call.
  const limited = await enforceRateLimit(req, user.id, "deepdive");
  if (limited) return limited;

  // Wrapped from the model call to the last line, because everything below
  // this point runs after the article has been counted against the month. A
  // throw here — the provider's body is not the JSON its content type claims,
  // mid-incident — leaves the platform to answer 500 and the count spent on
  // nothing. See tests/escaped-throw.test.ts.
  let billed = false;
  try {
    const response = await anthropicFetch("deepdive", {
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
            // No persona and no opening trick. This used to start "You are a
            // brilliant teacher", ask for an opening "hook" and a "punchy"
            // takeaway, and was written with dashes itself: the request a
            // model answers with a rhetorical question, a bolded **Key
            // takeaway:** and a dash in every other sentence. The voice asked
            // for is the quiz explanation's, in the same words
            // (lib/voice-rules.ts), at the length of an article.
            content: `Write a deep-dive article about "${title}" covering these topics: ${topics}. Explain it the way you would to a friend who missed the lecture.

The article must:
- Start with the idea itself in the first sentence, with no warm-up
- Build understanding step by step: explain the WHY and HOW, the underlying mechanism, not just definitions
- Use at least one concrete example, analogy, or worked scenario that makes an abstract idea click
- Call out the one or two things students most commonly get wrong about this topic
- Run about 500 to 750 words, in paragraphs separated by blank lines
- End with the one thing to remember, said in a sentence or two

How "content" should read:
- ${plainTextRule(", no lists")} Paragraphs only.
- ${EVERYDAY_WORDS}
- ${MATH_FORMAT}

Return ONLY the article in this exact JSON format, nothing else:
{
  "title": "A short title that says what the article explains",
  "content": "The full article text with paragraphs separated by \\n\\n"
}${langNote ? `\n\n${langNote}` : ""}`,
          },
        ],
      }),
    }, AI_DEADLINE_MS);

    // Whether the provider may have charged us for this call: it answered, or
    // it timed out with the answer possibly written. Past this line every
    // ending that hands the attempt back voids it rather than refunding it —
    // the tokens are gone, and a refund would take the attempt off the burst
    // and fair-use meters too. See lib/ai-billed.ts.
    billed = mayHaveBilled(response);

    // The fallback below only rescues a bad parse. Without this the route reads
    // content[0].text off an error body and throws before reaching it.
    if (!response.ok) {
      if (billed) await voidRateLimit(user.id, "deepdive");
      else await refundRateLimit(user.id, "deepdive");
      return aiUpstreamFailure("deepdive", response);
    }

    // Whatever comes out of here is what the client saves to the `deepdives`
    // table and renders from then on, so every way of not having an article is
    // answered rather than forwarded. See lib/deepdive-answer.ts.
    // The heading a model that skipped the envelope leaves this route to
    // supply. In the language the article above was ordered in, because the
    // browser writes it into `deepdives` and it is read back from there
    // forever. See lib/deepdive-title.ts.
    const answer = readDeepDive(await response.json(), await deepDiveFallbackTitle(language, title));
    if (!answer.ok) {
      // Nothing to keep in any of the three cases — half an article isn't one —
      // so the month's count goes back before anything else.
      await voidRateLimit(user.id, "deepdive");
      if (answer.reason === "truncated") {
        console.error("[deepdive] the article hit max_tokens before it closed");
        return NextResponse.json(
          { error: "The article was cut off before it finished.", code: "answer_truncated" },
          { status: 502 },
        );
      }
      if (answer.reason === "unreadable") {
        console.error("[deepdive] nothing readable came out of the JSON the model wrote");
      }
      return aiEmptyResponse("deepdive");
    }

    return NextResponse.json({ title: answer.title, content: answer.content });
  } catch (err) {
    console.error("[deepdive]", err);
    if (billed) await voidRateLimit(user.id, "deepdive");
    else await refundRateLimit(user.id, "deepdive");
    return NextResponse.json(
      { error: "Server error", code: "server_error" },
      { status: 500 }
    );
  }
}