import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { mayHaveBilled } from "@/lib/ai-billed";
import { checkText, checkCards, MAX_CARD_TEXT_CHARS, MAX_PACK_TEXT_CHARS } from "@/lib/input-limits";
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
import { plainProse, readProse } from "@/lib/model-json";
import { EXPLAIN_ASK, explainSystemPrompt } from "@/lib/explain-prompt";
import { coerceCards } from "@/lib/pack-shape";
import { cardsFor, clipCard, clipText, EXPLAIN_CARDS, EXPLAIN_FIELD_CHARS } from "@/lib/card-context";

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // Checked before the limiter logs a usage row. One call per wrong answer is
  // the point of this feature, so the cap is generous — but an explanation we
  // refuse to attempt still shouldn't eat one.
  let body;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("quiz-explain");
  }
  // A body of literal `null` parses fine, so the `catch` above never runs and
  // the destructure below throws a bare 500 instead of the `{ error, code }`
  // envelope. Its own statement, not folded into the `await`, so this route is
  // still seen by tests/input-limits.test.ts. See app/api/chat/route.ts.
  body ??= {};
  const { question, chosenAnswer, correctAnswer, flashcards, language } = body;

  const badQuestion = checkText(question, MAX_CARD_TEXT_CHARS, "question");
  if (badQuestion) return badQuestion;
  // Both answers are options off a quiz question, so they are the same size of
  // thing as the question and get the same cap. They were the two fields on
  // this route with no ceiling at all — and unlike a title they are not
  // decoration: they are quoted into the prompt AND they are two thirds of the
  // query the ranking below runs, so an unbounded one costs tokens twice.
  const badChosen = checkText(chosenAnswer, MAX_CARD_TEXT_CHARS, "chosen answer");
  if (badChosen) return badChosen;
  const badCorrect = checkText(correctAnswer, MAX_CARD_TEXT_CHARS, "correct answer");
  if (badCorrect) return badCorrect;
  // Deliberately far above what the quiz screen sends, which is EXPLAIN_CARDS
  // exactly. Unlike the tutor's pack count — where the client's number and the
  // route's cap were one concept written down twice — these are two: how many
  // cards ground an explanation, and how large a body this route will read at
  // all. The gap is headroom for a tab that was already open when a deploy
  // changed the first number, and it is a cap on a caller that isn't us.
  const badCards = checkCards(flashcards, 200, MAX_PACK_TEXT_CHARS, "flashcards");
  if (badCards) return badCards;
  // checkCards allows the field to be absent, and the prompt below used to call
  // .slice on it regardless — so omitting it threw an uncaught 500 after the
  // explanation had already been counted against the student's monthly cap.
  const cards = coerceCards(flashcards);
  // Chosen against what the student got wrong — the question and both
  // answers — rather than by where they sit in the deck. See
  // lib/card-context.ts; a question with nothing in common with any card
  // still gets the first ten, which is what this line used to always do.
  //
  // Ranked on the whole of every card and of the question, then clipped: the
  // caps above are what this route will read, not what a 200-token explanation
  // needs in front of it. Ten cards at those caps were 52,000 characters of
  // prompt. An ordinary card and question are far inside the clips and go to
  // the model exactly as they came. See `clipCard`.
  const context = cardsFor(`${question} ${correctAnswer} ${chosenAnswer}`, cards, EXPLAIN_CARDS).map((card) =>
    clipCard(card),
  );
  const asked = clipText(question, EXPLAIN_FIELD_CHARS);
  const chosen = clipText(chosenAnswer, EXPLAIN_FIELD_CHARS);
  const correct = clipText(correctAnswer, EXPLAIN_FIELD_CHARS);

  const langNote = languageInstruction(language);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("quiz-explain");

  // Counted from here, because the count must move before the model call.
  const limited = await enforceRateLimit(req, user.id, "quiz-explain");
  if (limited) return limited;

  // Wrapped from the model call to the last line, because everything below
  // this point runs after the explanation has been counted. A throw here — the
  // provider's body is not the JSON its content type claims, mid-incident —
  // leaves the platform to answer 500 and the attempt spent on nothing. See
  // tests/escaped-throw.test.ts.
  let billed = false;
  try {
    const response = await anthropicFetch("quiz-explain", {
      method: "POST",
      signal: req.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: outputTokens(200, language),
        // Cards, and called cards. These were labelled "their study notes", so
        // the model was invited to write "as your notes say…" about text it
        // had never seen: this route is handed EXPLAIN_CARDS cards and nothing
        // else, and the notes are not kept once the pack is made
        // (lib/pack-source.ts). It may quote the cards; it may not cite notes.
        //
        // The voice and the shape are lib/explain-prompt.ts: a friend who knows
        // the subject, plain text, the point first.
        system: explainSystemPrompt(langNote),
        messages: [
          {
            role: "user",
            content: `Question: ${asked}
Student chose: "${chosen}"
Correct answer: "${correct}"

Flashcards from their study pack, for context:
${context.map((f) => `Q: ${f.question} | A: ${f.answer}`).join("\n")}

${EXPLAIN_ASK}`,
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

    // Without this check an upstream failure returns 200 with an empty string,
    // and the quiz silently shows no explanation at all — the user reads that as
    // the feature being broken rather than as something to retry.
    if (!response.ok) {
      if (billed) await voidRateLimit(user.id, "quiz-explain");
      else await refundRateLimit(user.id, "quiz-explain");
      return aiUpstreamFailure("quiz-explain", response);
    }

    // The tightest ceiling in the app: 200 tokens for "2-3 sentences max". A
    // model that writes five hits it, and what the student reads is an
    // explanation of their wrong answer that stops mid-word.
    //
    // `plainProse` because the quiz draws this as text: a `**bold**` the model
    // wrote anyway would reach the student as four asterisks.
    const prose = readProse(await response.json());
    const explanation = plainProse(prose.text);
    const truncated = prose.truncated;
    if (!explanation) {
      await voidRateLimit(user.id, "quiz-explain");
      return aiEmptyResponse("quiz-explain");
    }
    return NextResponse.json({ explanation, truncated });
  } catch (err) {
    console.error("[quiz-explain]", err);
    if (billed) await voidRateLimit(user.id, "quiz-explain");
    else await refundRateLimit(user.id, "quiz-explain");
    return NextResponse.json(
      { error: "Server error", code: "server_error" },
      { status: 500 }
    );
  }
}
