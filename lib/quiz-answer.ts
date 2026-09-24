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
import { hitCeiling, objectFields, proseText } from "./model-json";
import { coerceQuizQuestions, type QuizQuestion } from "./quiz-shape";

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
 * The reply as JSON, reading a quotation mark inside a string as text when the
 * reply doesn't parse any other way.
 *
 * In Chinese the model quotes a term with a straight `"` and doesn't escape it:
 * `"德国的"空白支票"对七月危机…"`. That closes the string in the middle of the
 * question, so the whole quiz failed to parse and the student was told the
 * generation didn't work — on all four runs of a Chinese translation of the
 * ww1 test deck, under four versions of the prompt, although the deck itself
 * writes “空白支票” and “双刃剑” with curly marks. The version that told it to
 * quote with “ ” got `"` all the same. Read this way, the four come back with
 * 11, 10, 10 and 10 questions. Japanese quotes with 「」 and never hit it.
 *
 * Only a reply `JSON.parse` has already refused is read this way, so nothing
 * that parsed before can read differently now. A quote followed by a comma, a
 * colon or a closing bracket, whitespace aside, is taken to close its string,
 * as it would in valid JSON; any other is a character of the text. A quoted
 * term that is itself followed by one of those is misread as the end of its
 * string, and that either leaves the reply as unparseable as it was or splits
 * an option in two, and `coerceQuizQuestion` drops a question with five
 * options.
 */
function parseReply(clean: string): unknown {
  try {
    return JSON.parse(clean);
  } catch {
    return JSON.parse(escapeStrayQuotes(clean));
  }
}

function escapeStrayQuotes(json: string): string {
  let out = "";
  let inString = false;
  for (let i = 0; i < json.length; i++) {
    const c = json[i];
    if (inString && c === "\\") {
      // An escape the model did write, kept whole so its quote isn't read again.
      out += c + (json[i + 1] ?? "");
      i++;
    } else if (c !== '"') {
      out += c;
    } else if (!inString) {
      inString = true;
      out += c;
    } else {
      let j = i + 1;
      while (j < json.length && /\s/.test(json[j])) j++;
      if (/[,:\]}]/.test(json[j] ?? "")) {
        inString = false;
        out += c;
      } else {
        out += '\\"';
      }
    }
  }
  return out;
}

/** The questions the model wrote, or why there are none to show. */
export function readQuizAnswer(data: unknown): QuizAnswer {
  // Every text block, not `content[0]` — see `proseText`. The questions arrive
  // as one JSON wrapper, so this is the same reading for the case that happens
  // and a working one for the case where a block precedes it.
  const text = proseText(data);
  if (text) {
    try {
      const clean = text.replace(/```json|```/g, "").trim();
      // `objectFields` rather than `.questions` off the parse: `JSON.parse` is
      // happy to answer `null` or `7`, and reading a field off those is a
      // second throw arriving at a catch written for the first one.
      const questions = coerceQuizQuestions(objectFields(parseReply(clean))?.questions);
      // Asked before the stop reason, not after. A wrapper that parsed is a
      // wrapper that closed, so the questions inside it are whole even in the
      // freak case where the ceiling fell on the last brace — and refusing a
      // finished quiz over what the API says about room is the same failure
      // pointing the other way.
      if (questions.length > 0) return { ok: true, questions };
    } catch {
      // Not JSON. Which of the two endings below decides is the whole point.
    }
  }

  // Nothing usable came out, and if the model says it ran out of room, that is
  // why. Every real ceiling hit lands here: the object it cut can't parse, and
  // an answer cut before its first word has no object to parse at all.
  if (hitCeiling(data)) return { ok: false, reason: "truncated" };

  return { ok: false, reason: "unusable" };
}
