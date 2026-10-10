/**
 * Reading what the model sent back for a quiz.
 *
 * /api/quiz asks for ten multiple-choice questions inside one JSON object and
 * gets it almost always. The interesting part is the "almost", and the reason
 * this reading has a signature of its own is that two of its endings look
 * identical from inside a `catch`.
 *
 * The ten questions are a single object, so a `max_tokens` stop leaves an array
 * that never closes and `JSON.parse` throws on it — exactly as it throws for a
 * model that answered in prose instead of JSON. The route caught both and said
 * the same thing about both: `ai_empty`, "The AI came back empty. Try that once
 * more — it usually works on a second go." The AI had not come back empty; it
 * had written eight of the ten questions. And the advice was the one thing that
 * could not work, because the same deck against the same ceiling gets cut in
 * the same place every time — so the student presses Generate again, waits
 * again, and is told the same sentence for as long as they are willing to.
 *
 * `stop_reason` is the only place the API says which of the two happened, and
 * `hitCeiling` is the only way to ask. See lib/deepdive-answer.ts, which is the
 * same three lines around the same problem for an article, and app/api/generate
 * for a pack.
 */
import { arrayItems, hitCeiling, objectFields, parseModelJson, proseText } from "./model-json";
import { coerceQuizQuestions, uniqueQuizQuestions, type QuizQuestion } from "./quiz-shape";

/**
 * How many questions /api/quiz asks the model for, and so the most it hands
 * on. The prompt says the number in words of its own ("Write exactly 10");
 * tests/quiz-answer-wrapped.test.ts fails when the two stop agreeing.
 */
export const QUIZ_QUESTION_COUNT = 10;

/**
 * The fewest questions that are still a quiz.
 *
 * Under it the reply is refused, which the route voids: one question that
 * happened to survive the shape check was being counted against the month and
 * scored 1/1. Five, because half a quiz is a short quiz and a student can
 * still learn where they stand from it; less than half is the model having
 * failed at the thing it was asked for.
 */
export const QUIZ_QUESTION_FLOOR = 5;

export type QuizAnswer =
  | { ok: true; questions: QuizQuestion[] }
  | {
      ok: false;
      /**
       * Two, because the student can act on exactly one of them. `truncated`
       * has advice in it — a smaller deck fits — and `unusable` is "that didn't
       * work, try again", which is both true and all there is to say about a
       * model that answered with something that isn't a quiz. A third name for
       * a reply with no text at all would be a distinction the route couldn't
       * spend and the student would never see.
       */
      reason: "truncated" | "unusable";
    };

/**
 * Every stretch of the reply that could be the quiz, likeliest first.
 *
 * The model is told to answer with one JSON object and sometimes says a
 * sentence first, or adds a note after, or both around a fenced block — and a
 * reply holding all ten questions was thrown away for it. So after the whole
 * text, the object is cut out by its braces, as lib/grade-answer.ts and
 * lib/deepdive-answer.ts do, and then a bare list by its brackets. `end >
 * start` because a last brace before the first one bounds nothing.
 */
function candidates(clean: string): string[] {
  const out = [clean];
  for (const [open, close] of [["{", "}"], ["[", "]"]]) {
    const start = clean.indexOf(open);
    const end = clean.lastIndexOf(close);
    if (start !== -1 && end > start && end - start + 1 < clean.length) {
      out.push(clean.slice(start, end + 1));
    }
  }
  return out;
}

/**
 * The fewest questions that are a quiz for a pack of this many cards.
 *
 * `QUIZ_QUESTION_FLOOR` is a floor for a pack that could have filled a quiz. A
 * pack of two cards that honestly yields three questions has not fallen short
 * of anything, and refusing it is "try again" for a deck that gives the same
 * few every time, on the first day, when a pack is smallest. So the floor
 * follows the cards up to five and stays there, and is never below one: no
 * questions is not a quiz for any pack.
 */
export function quizFloor(cards: number): number {
  return Math.max(1, Math.min(QUIZ_QUESTION_FLOOR, cards));
}

/**
 * `quizFloor` for the block of cards /api/quiz is sent, which is text.
 *
 * One `Q: ` line is one card: that is how `quizSource` in lib/quiz-source.ts
 * writes them. A card with such a line inside its own text counts high, which
 * only moves the floor back toward five. A block with no such line was not
 * written that way and says nothing about how many cards it holds, so it gets
 * no floor of its own: `undefined`, which `readQuizAnswer` reads as its usual
 * one.
 */
export function quizFloorForSource(flashcards: unknown): number | undefined {
  if (typeof flashcards !== "string") return undefined;
  const cards = flashcards.match(/^Q: /gm)?.length ?? 0;
  return cards > 0 ? quizFloor(cards) : undefined;
}

/**
 * The questions the model wrote, or why there are none to show.
 *
 * @param asked how many questions the model was asked for. No more than that
 *   are handed back.
 * @param floor the fewest that are a quiz. Left out, it is half of `asked`
 *   and never more than `QUIZ_QUESTION_FLOOR`; /api/quiz passes `quizFloor`
 *   of the pack's cards.
 */
export function readQuizAnswer(
  data: unknown,
  asked: number = QUIZ_QUESTION_COUNT,
  floor: number = Math.min(QUIZ_QUESTION_FLOOR, Math.ceil(asked / 2)),
): QuizAnswer {
  // Every text block, not `content[0]` — see `proseText`. The questions arrive
  // as one JSON wrapper, so this is the same reading for the case that happens
  // and a working one for the case where a block precedes it.
  const text = proseText(data);
  if (text) {
    const clean = text.replace(/```json|```/g, "").trim();
    for (const candidate of candidates(clean)) {
      try {
        // Read by `parseModelJson`, because in Chinese the model quotes a term
        // with a bare `"` — `"德国的"空白支票"对七月危机…"` — and on a Chinese
        // translation of the ww1 test deck that failed the whole quiz on all
        // four runs; read this way they came back with 11, 10, 10 and 10
        // questions. A reply cut at the ceiling gets only the strict reading,
        // so it can't come back as a shorter quiz that looks finished — and
        // that holds for the cut-out stretches too: half an object has no
        // brace that closes it, so the strict parse refuses every slice of it.
        const parsed = parseModelJson(candidate, { cutOff: hitCeiling(data) });
        // A list where the wrapper was asked for is still the ten questions.
        // Otherwise `objectFields` rather than `.questions` off the parse:
        // `JSON.parse` is happy to answer `null` or `7`, and reading a field
        // off those is a second throw arriving at a catch written for the
        // first one.
        const written = coerceQuizQuestions(
          Array.isArray(parsed) ? arrayItems(parsed) : objectFields(parsed)?.questions,
        );
        if (written.length === 0) continue;
        // Repeats out first, so the cap counts different questions. Then cut
        // to what was asked for rather than refused: a real run came back with
        // 11, and the eleventh is no reason to lose the ten.
        const questions = uniqueQuizQuestions(written).slice(0, Math.max(1, asked));
        // Asked before the stop reason, not after. A wrapper that parsed is a
        // wrapper that closed, so the questions inside it are whole even in
        // the freak case where the ceiling fell on the last brace — and
        // refusing a finished quiz over what the API says about room is the
        // same failure pointing the other way.
        if (questions.length >= floor) {
          return { ok: true, questions };
        }
        // Questions were found and there were too few of them. A later, wider
        // or narrower cut of the same text holds no others.
        break;
      } catch {
        // Not JSON. Which of the two endings below decides is the whole point.
      }
    }
  }

  // Nothing usable came out, and if the model says it ran out of room, that is
  // why. Every real ceiling hit lands here: the object it cut can't parse, and
  // an answer cut before its first word has no object to parse at all.
  if (hitCeiling(data)) return { ok: false, reason: "truncated" };

  return { ok: false, reason: "unusable" };
}
