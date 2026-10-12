import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { mayHaveBilled } from "@/lib/ai-billed";
import { checkText, MAX_MESSAGE_CHARS, MAX_CARD_TEXT_CHARS } from "@/lib/input-limits";
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import {
  aiNotConfigured,
  unreadableBody,
  anthropicFetch,
  AI_DEADLINE_MS,
  AI_MODEL,
} from "@/lib/ai-error";
import { readGrade } from "@/lib/grade-answer";
import { clipText, GRADE_FIELD_CHARS } from "@/lib/card-context";

// Grades a student's free-recall (typed-from-memory) answer against the card's
// model answer. Rewards understanding over exact wording — the core of active
// recall practice. Cheap + fast on Haiku (one call per card).
export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // Checked before the limiter logs a usage row: an answer we refuse to grade
  // never reached the model, so it shouldn't count against the month.
  let body;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("grade");
  }
  // A body of literal `null` parses fine, so the `catch` above never runs and
  // the destructure below throws a bare 500 instead of the `{ error, code }`
  // envelope. Its own statement, not folded into the `await`, so this route is
  // still seen by tests/input-limits.test.ts. See app/api/chat/route.ts.
  body ??= {};
  const { question, correctAnswer, userAnswer, language } = body;

  const badAnswer = checkText(userAnswer, MAX_MESSAGE_CHARS, "answer");
  if (badAnswer) return badAnswer;
  const badQuestion = checkText(question, MAX_CARD_TEXT_CHARS, "question");
  if (badQuestion) return badQuestion;
  const badCorrect = checkText(correctAnswer, MAX_CARD_TEXT_CHARS, "correct answer");
  if (badCorrect) return badCorrect;

  const langNote = languageInstruction(language);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("grade");

  // Counted from here, because the count must move before the model call.
  const limited = await enforceRateLimit(req, user.id, "grade");
  if (limited) return limited;

  const system = `You grade a student's free-recall answer against the correct answer for a flashcard. Reward UNDERSTANDING, not exact wording — if they captured the key idea, it's correct even when phrased differently or missing minor trivia.

Return ONLY JSON, nothing else: {"verdict":"correct"|"partial"|"incorrect","feedback":"..."}
- "correct": they got the core concept right (wording may differ).
- "partial": right idea but missing a key piece, or one notable error.
- "incorrect": wrong, off-topic, or they said they don't know.
"feedback": ONE warm, specific sentence addressed to the student as "you". If wrong/partial, name exactly what was missing or off. If correct, affirm the key point they nailed. No preamble, no repeating the question. Plain text only: no markdown, no asterisks or bold, and no dashes used as punctuation. Keep the "verdict" value in English (correct/partial/incorrect); it is a machine key.${langNote ? `\n\n${langNote} This applies to the "feedback" text.` : ""}`;

  // The card's two sides at the size a grade needs them: the caps above are
  // what this route will read at all, 4,000 a side. The student's own answer is
  // what is being graded and goes whole.
  const userMessage = `Flashcard question: ${clipText(question, GRADE_FIELD_CHARS)}
Correct answer: ${clipText(correctAnswer, GRADE_FIELD_CHARS)}
Student's answer: ${userAnswer}

Grade the student's answer.`;

  let billed = false;
  try {
    const response = await anthropicFetch("grade", {
      method: "POST",
      signal: req.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: outputTokens(250, language),
        system,
        messages: [{ role: "user", content: userMessage }],
      }),
    }, AI_DEADLINE_MS);

    // Whether the provider may have charged us for this call: it answered, or
    // it timed out with the answer possibly written. Past this line every
    // ending that hands the attempt back voids it rather than refunding it —
    // the tokens are gone, and a refund would take the attempt off the burst
    // and fair-use meters too. See lib/ai-billed.ts.
    billed = mayHaveBilled(response);

    // No `!response.ok` branch on purpose: the fallback below is the same
    // answer either way, and a student mid-session is better served by
    // "self-check this one" than by an error. The refund isn't optional
    // though — an upstream failure got them nothing.
    if (!response.ok) {
      console.error(`[grade] anthropic ${response.status}`);
      if (billed) await voidRateLimit(user.id, "grade");
      else await refundRateLimit(user.id, "grade");
      return selfCheck();
    }

    // One of the three or nothing — see lib/grade-answer.ts. This used to fall
    // back to "partial", which is a grade, and the screen spends grades: it
    // tallies them and writes them into the card's schedule. A reply we
    // couldn't read is not a student who was almost right.
    const grade = readGrade(await response.json());
    if (!grade) {
      console.error("[grade] the model's verdict wasn't one of the three");
      await voidRateLimit(user.id, "grade");
      return selfCheck();
    }
    return NextResponse.json(grade);
  } catch {
    if (billed) await voidRateLimit(user.id, "grade");
    else await refundRateLimit(user.id, "grade");
    return selfCheck();
  }
}

/**
 * Never block studying on a grading hiccup — let the student self-check.
 *
 * No sentence, on purpose. This used to send one, in English, and it is the
 * likeliest thing this route ever says: it covers every upstream failure and
 * every model reply we can't parse. The screen has that sentence already
 * (`pack.gradeFailed`) in all nine languages, and uses it for the two failures
 * that never reach here — so writing an English one here meant the common case
 * was the untranslated one. The words belong to the screen; this route only
 * knows it has nothing to add.
 *
 * `verdict: null` because it has no verdict, which sounds obvious and wasn't:
 * this sent "partial" for years, and the screen believed it — amber badge,
 * counted in the session tally, written into the card's spaced-repetition
 * schedule as `medium`. A student whose recall was perfect and whose grading
 * request timed out was told they were almost right and had the card
 * rescheduled to prove it.
 */
function selfCheck() {
  return NextResponse.json({ verdict: null, feedback: "" });
}
