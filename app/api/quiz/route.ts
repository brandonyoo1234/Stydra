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
import { readQuizAnswer } from "@/lib/quiz-answer";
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

  const system = `You are an expert exam writer. You craft multiple-choice questions that measure real understanding — the kind a sharp professor writes, not a trivia bot.

RULES YOU MUST FOLLOW:
1. The correct answer MUST be factually accurate and directly supported by the provided flashcard content. Verify it before including it.
2. Distractors (wrong options) must be PLAUSIBLE — built from the most common student misconceptions, look-alike terms, or half-right reasoning. A student who didn't study should find them tempting; a student who understood the material should rule them out. Never use obviously silly or throwaway options.
3. Mix question types: some direct recall, but the majority should test application, cause/effect, comparison ("which best explains…", "what would happen if…", "which is the exception"). Avoid two questions that test the same fact.
4. Write every option, the correct one included, in your own words as a phrase of similar length and detail. Do not copy a flashcard's answer. If the correct answer needs detail, give the wrong options the same amount of detail.
5. Every option must stand on its own. The options are shown in a random order, so never write one that refers to other options by letter or position — no "All of the above", "None of the above" or "Both A and C".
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

    const answer = readQuizAnswer(await response.json());

    // Every ending that hands over no quiz hands the attempt back: it was
    // counted against a cap the student can hit before the model was called,
    // and nothing generated is nothing charged. (It was once a 200 with
    // `{ questions: [] }`, which the quiz screen shows as "couldn't generate"
    // — accurate, and billed.)
    if (!answer.ok) {
      await refundRateLimit(user.id, "quiz");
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

    // The prompt no longer asks where the answer goes, because asking didn't
    // work: nine of ten at option B. Shuffled here, after the questions have
    // been read and checked, and only here — a quiz saved mid-way is read back
    // in the order it was dealt. See lib/quiz-order.ts.
    //
    // The length is logged and not acted on. It is how to find out whether
    // rule 4 above holds before anything is dropped for breaking it — a cut at
    // 1.5 would have taken seven questions of ten under the old prompt, and
    // nine on the new one's first run.
    console.log(
      `[quiz] answer length over longest wrong option: ${answer.questions.map((q) => answerLengthRatio(q).toFixed(2)).join(" ")}`,
    );
    return NextResponse.json({ questions: answer.questions.map((q) => shuffleOptions(q)) });
  } catch (err) {
    console.error("[quiz]", err);
    await refundRateLimit(user.id, "quiz");
    return NextResponse.json(
      { error: "Server error", code: "server_error" },
      { status: 500 }
    );
  }
}
