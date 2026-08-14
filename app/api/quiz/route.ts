import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit } from "@/lib/rate-limit";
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
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import { proseText } from "@/lib/model-json";
import { coerceQuizQuestions } from "@/lib/quiz-shape";

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // Checked before the limiter logs a usage row: a quiz we refuse to build
  // never reached the model, so it shouldn't count against the month.
  let body;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("quiz");
  }
  const { flashcards, language } = body;

  // `flashcards` arrives as one pre-joined block of text, not an array.
  const oversize = checkText(flashcards, MAX_PACK_TEXT_CHARS, "flashcards");
  if (oversize) return oversize;
  // Read rather than taken: the deck below it is capped and this was not. See
  // coerceTitle in lib/pack-shape.ts.
  const title = coerceTitle(body.title, "");
  const langNote = languageInstruction(language);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("quiz");

  // Counted from here, because the count must move before the model call.
  const limited = await enforceRateLimit(req, user.id, "quiz");
  if (limited) return limited;

  const system = `You are an expert exam writer. You craft multiple-choice questions that measure real understanding — the kind a sharp professor writes, not a trivia bot.

RULES YOU MUST FOLLOW:
1. The correct answer MUST be factually accurate and directly supported by the provided flashcard content. Verify it before including it.
2. Distractors (wrong options) must be PLAUSIBLE — built from the most common student misconceptions, look-alike terms, or half-right reasoning. A student who didn't study should find them tempting; a student who understood the material should rule them out. Never use obviously silly or throwaway options.
3. Mix question types: some direct recall, but the majority should test application, cause/effect, comparison ("which best explains…", "what would happen if…", "which is the exception"). Avoid two questions that test the same fact.
4. Keep each option roughly the same length and style so the answer isn't given away by formatting.
5. Spread correct answers across all four positions (0, 1, 2, 3) — no single position appears more than 3 times across the 10 questions.
6. Return ONLY valid JSON — no markdown, no explanation, nothing else.

OUTPUT FORMAT:
{"questions":[{"question":"Question text?","options":["Option A","Option B","Option C","Option D"],"correct":2}]}

The "correct" field is the 0-based index of the correct option in the options array.${langNote ? `\n\n${langNote}` : ""}`;

  // `flashcards` is already a string — `checkText` above returns 400 for
  // anything else — so `JSON.stringify` here was encoding it a second time.
  // The deck arrived at the model as one quoted line with every newline spelled
  // `\n` and every quotation mark inside a card spelled `\"`:
  //
  //   "Q: What is the \"Krebs cycle\"?\nA: The stage after glycolysis.\n\nQ: …
  //
  // rather than as the block of cards the client actually joined. The `null, 2`
  // is the tell — an indent argument does nothing to a string, and was written
  // for the array this field looks like and isn't. It cost tokens on every
  // quiz, and every quiz in the app is written from this one prompt.
  const userMessage = `Write exactly 10 multiple-choice questions covering the breadth of this material on "${title}". Test understanding, not just memorization.\n\nSOURCE FLASHCARDS:\n${flashcards}`;

  // Wrapped from the model call down, because everything below this point runs
  // after the quiz has been counted. The inner try covers a model that answered
  // with something other than JSON; this one covers the read that has to happen
  // before there is anything to parse. See tests/escaped-throw.test.ts.
  try {
    const response = await anthropicFetch("quiz", {
      method: "POST",
      signal: req.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: outputTokens(3000, language),
        system,
        messages: [{ role: "user", content: userMessage }],
      }),
    }, AI_DEADLINE_MS);

    // The fallback below only rescues a bad parse. Without this the route reads
    // content[0].text off an error body and throws before reaching it.
    if (!response.ok) {
      await refundRateLimit(user.id, "quiz");
      return aiUpstreamFailure("quiz", response);
    }

    const data = await response.json();
    // Every text block, not `content[0]` — see `proseText`. The questions arrive
    // as one JSON wrapper, so this is the same reading for the case that happens
    // and a working one for the case where a block precedes it.
    const text = proseText(data);
    if (!text) {
      await refundRateLimit(user.id, "quiz");
      return aiEmptyResponse("quiz");
    }

    try {
      const clean = text.replace(/```json|```/g, "").trim();
      const questions = coerceQuizQuestions(JSON.parse(clean).questions);

      // Was: a 200 with `{ questions: [] }`, which the quiz screen shows as
      // "couldn't generate" — accurate, but the attempt had already been
      // counted against a cap the student can hit. Nothing generated, nothing
      // charged.
      if (questions.length === 0) {
        await refundRateLimit(user.id, "quiz");
        return aiEmptyResponse("quiz");
      }

      return NextResponse.json({ questions });
    } catch {
      // The model answered with something that isn't JSON at all.
      await refundRateLimit(user.id, "quiz");
      return aiEmptyResponse("quiz");
    }
  } catch (err) {
    console.error("[quiz]", err);
    await refundRateLimit(user.id, "quiz");
    return NextResponse.json(
      { error: "Server error", code: "server_error" },
      { status: 500 }
    );
  }
}
