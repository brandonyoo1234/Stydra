import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { mayHaveBilled } from "@/lib/ai-billed";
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
import { plainQuizQuestion } from "@/lib/math-plain";
import { QUIZ_QUESTION_COUNT, quizFloorForSource, readQuizAnswer } from "@/lib/quiz-answer";
import { answerLengthRatio, shuffleOptions } from "@/lib/quiz-order";
import { readSourceText, requestPackId } from "@/lib/pack-source";
import { adminClient } from "@/lib/supabase-admin";

/**
 * The least source text worth sending under a heading that calls it the
 * document. Two or three paragraphs; below that the deck is the better
 * evidence, and the notes only mislead.
 */
const GROUNDING_FLOOR_CHARS = 500;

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
  // A body of literal `null` parses fine, so the `catch` above never runs and
  // the destructure below throws a bare 500 instead of the `{ error, code }`
  // envelope. Its own statement, not folded into the `await`, so this route is
  // still seen by tests/input-limits.test.ts. See app/api/chat/route.ts.
  body ??= {};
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

  // Rules 4 and 5 are the length tell. The model used to copy a card's own
  // answer as the right option and write three short guesses beside it, so on
  // three test decks the answer was the longest option in 26 questions of 31,
  // and asking for "similar length" didn't move it. The order of writing did:
  // the answer first, as one short phrase, then each wrong option matched to
  // its word count. That is why the format asks for the answer at index 0 —
  // the route deals the position again below, so asking costs nothing — and
  // why each question carries a `words` field that nothing reads.
  // `coerceQuizQuestion` ignores it, and the number the model puts there is
  // often not the count it then writes; it is there because picking one length
  // before writing any option is what holds all four to it. A run with the
  // field taken out (and the tolerance loosened to two words) went back to the
  // answer longest in 43% of questions. The filler clause is measured too: told
  // only to match counts, the model got there by tacking "always" onto 22% of
  // its wrong options, which a student crosses out as fast as a long answer.
  // See answerLengthRatio in lib/quiz-order.ts for where this stands.
  const system = `You are an expert exam writer. You craft multiple-choice questions that measure real understanding — the kind a sharp professor writes, not a trivia bot.

RULES YOU MUST FOLLOW:
1. The correct answer MUST be factually accurate and directly supported by the provided flashcard content. Verify it before including it.
2. Distractors (wrong options) must be PLAUSIBLE — built from the most common student misconceptions, look-alike terms, or half-right reasoning. A student who didn't study should find them tempting; a student who understood the material should rule them out. Never use obviously silly or throwaway options.
3. Mix question types: some direct recall, but the majority should test application, cause/effect, comparison ("which best explains…", "what would happen if…", "which is the exception"). Avoid two questions that test the same fact.
4. Write the correct answer first, in your own words as one short phrase. Do not copy a flashcard's answer. Then write each wrong option to match it: the same number of words give or take one, in the same grammatical form, with the same amount of detail. Reach that length with real content from the material, never with filler such as a trailing "always" or "completely", and never cut a phrase short to fit. If the correct answer has a qualifier, a second clause or a reason attached, every wrong option has one too. A student must not be able to pick the answer out by its length, its wording or its detail.
5. Every option, the correct one included, is 15 words or fewer. If the correct answer will not fit, cut its detail rather than lengthen the others.
6. Every option must stand on its own. The options are shown in a random order, so never write one that refers to other options by letter or position — no "All of the above", "None of the above" or "Both A and C".
7. Return ONLY valid JSON — no markdown, no explanation, nothing else.

OUTPUT FORMAT:
{"questions":[{"question":"Question text?","words":9,"options":["Correct answer","Wrong option","Wrong option","Wrong option"],"correct":0}]}

Put the correct answer first in "options" and set "correct" to 0; the options are shuffled before a student sees them. "words" is the length you choose for this question's options before writing any of them: the correct answer and every wrong option have that many words, give or take one.${langNote ? `\n\n${langNote}` : ""}`;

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
  //
  // With the source notes in front of it the model is writing about the
  // document rather than about a summary of it, so the notes go first and the
  // cards stay as the floor the quiz has to cover. `MAX_PACK_TEXT_CHARS` is
  // what this route already accepts as a deck, so the two together are held
  // inside the bound the deck alone used to have: no request to the provider
  // gets larger than one that was already allowed.
  //
  // What is left of the bound once the deck has had its share. A deck at the
  // ceiling leaves nothing, and a heading over a few words of a lecture is
  // worse than no heading: the model reads it as the whole document and writes
  // questions about a fragment. So there is a floor, and under it the notes are
  // left out entirely rather than sent as a stub — which is also the state
  // every pack is in today, so `grounding` is `""` and the message below is
  // the same bytes it has always been.
  const room = Math.max(0, MAX_PACK_TEXT_CHARS - flashcards.length);

  // The document the pack was built from, when there is one. Optional at every
  // step: a client that doesn't send `packId`, a pack belonging to someone
  // else, a pack saved before `packs.source_text` existed and a database that
  // still has no such column all arrive here as null, and null is today's
  // behaviour — ten questions written from ten cards. See lib/pack-source.ts.
  //
  // In its own `try` because this runs after the attempt has been counted, and
  // the grounding is an extra rather than the quiz: a database that is slow or
  // down at this moment should cost the student the notes, not the quiz. The
  // read answers `{ error }` for everything PostgREST can name, so what this
  // catches is the layer underneath — a socket, a DNS failure, an abort — and
  // the quiz carries on from the cards. See tests/escaped-throw.test.ts.
  let source: string | null = null;
  try {
    const packId = requestPackId(body.packId);
    if (packId !== null && room >= GROUNDING_FLOOR_CHARS) {
      source = await readSourceText(() => adminClient("quiz"), packId, user.id, room);
    }
  } catch (err) {
    console.error("[quiz] the source notes could not be read", err);
  }

  const grounding = source
    ? `SOURCE NOTES — the document this pack was built from. Write the questions from it, using the flashcards to see what has already been picked out as important. Do not ask about anything the notes do not support.\n${source}\n\n`
    : "";
  const userMessage = `Write exactly 10 multiple-choice questions covering the breadth of this material on "${title}". Test understanding, not just memorization.\n\n${grounding}SOURCE FLASHCARDS:\n${flashcards}`;

  // Wrapped from the model call down, because everything below this point runs
  // after the quiz has been counted: this covers the read that has to happen
  // before there is anything to parse. The parse itself is `readQuizAnswer`,
  // which never throws. See tests/escaped-throw.test.ts.
  let billed = false;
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

    // Whether the provider may have charged us for this call: it answered, or
    // it timed out with the answer possibly written. Past this line every
    // ending that hands the attempt back voids it rather than refunding it —
    // the tokens are gone, and a refund would take the attempt off the burst
    // and fair-use meters too. See lib/ai-billed.ts.
    billed = mayHaveBilled(response);

    // The fallback below only rescues a bad parse. Without this the route reads
    // content[0].text off an error body and throws before reaching it.
    if (!response.ok) {
      if (billed) await voidRateLimit(user.id, "quiz");
      else await refundRateLimit(user.id, "quiz");
      return aiUpstreamFailure("quiz", response);
    }

    // How few questions are still a quiz follows the pack: two cards that
    // yield three questions are a short quiz, not "the AI came back empty".
    // The cards are counted off the block the client sent: see
    // `quizFloorForSource`.
    const answer = readQuizAnswer(
      await response.json(),
      QUIZ_QUESTION_COUNT,
      quizFloorForSource(flashcards),
    );

    // Every ending that hands over no quiz hands the attempt back: it was
    // counted against a cap the student can hit before the model was called,
    // and nothing generated is nothing charged. (It was once a 200 with
    // `{ questions: [] }`, which the quiz screen shows as "couldn't generate"
    // — accurate, and billed.) Voided, not refunded: the student gets the quiz
    // back, and the attempt stays on the burst and fair-use meters, because the
    // model did write us an answer — and a deck that is cut at the ceiling is
    // cut in the same place on every retry.
    if (!answer.ok) {
      await voidRateLimit(user.id, "quiz");
      // The ceiling gets its own sentence because it is the only one the
      // student can do anything about, and because `ai_empty`'s advice — try
      // again, it usually works on a second go — is the one thing that cannot
      // work here: the same deck is cut in the same place every time.
      if (answer.reason === "truncated") {
        console.error("[quiz] answer hit max_tokens before it closed");
        return NextResponse.json(
          { error: "The quiz was cut off before it finished.", code: "answer_truncated" },
          { status: 502 }
        );
      }
      return aiEmptyResponse("quiz");
    }

    // The prompt asks for the answer first only so the wrong options can be
    // written to it; where a student sees it is decided here, because asking
    // the model to spread answers out didn't work: nine of ten at option B.
    // And `correct` is read, not assumed to be 0 — asked for index 0 on 150
    // questions, the model put the answer somewhere else once. Shuffled here,
    // after the questions have been read and checked, and only here — a quiz
    // saved mid-way is read back in the order it was dealt. See
    // lib/quiz-order.ts.
    //
    // The length is logged and not acted on. It is how to see whether rules 4
    // and 5 above still hold on real decks, and a question over some ratio is
    // still a right question: a cut at 1.5 would have taken seven questions of
    // ten under the old prompt, and on this one nothing in sixty measured
    // questions went past 1.13.
    //
    // LaTeX is written out as plain characters before either: the quiz screen
    // draws a question and its options as text, so `\( x^2 \)` would be read
    // with its backslashes. See plainQuizQuestion in lib/math-plain.ts.
    const questions = answer.questions.map((q) => plainQuizQuestion(q));
    console.log(
      `[quiz] answer length over longest wrong option: ${questions.map((q) => answerLengthRatio(q).toFixed(2)).join(" ")}`,
    );
    return NextResponse.json({ questions: questions.map((q) => shuffleOptions(q)) });
  } catch (err) {
    console.error("[quiz]", err);
    if (billed) await voidRateLimit(user.id, "quiz");
    else await refundRateLimit(user.id, "quiz");
    return NextResponse.json(
      { error: "Server error", code: "server_error" },
      { status: 500 }
    );
  }
}
