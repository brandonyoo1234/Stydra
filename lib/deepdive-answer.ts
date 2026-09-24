/**
 * Reading what the model sent back for a deep dive.
 *
 * The article is a Pro feature with a monthly count, and whatever this returns
 * is what /deepdive writes to the `deepdives` table — so a bad reading isn't a
 * bad render, it's a bad row, rendered again on every later visit with the
 * month's count already spent.
 *
 * Three ways an answer can be no answer, and they have to be told apart here
 * because nothing downstream can. `content[0].text` empty is the obvious one.
 * `stop_reason: "max_tokens"` is the quiet one: the article lives inside a
 * single JSON string, so a ceiling hit leaves a wrapper that never closes and
 * `JSON.parse` throws — indistinguishable, from the catch block, from a model
 * that answered in prose instead of JSON. And a wrapper that parses but yields
 * nothing readable is the third: an empty one, or a `content` that arrived as an
 * object.
 *
 * The prose case is real and worth keeping — models do sometimes write the piece
 * and skip the envelope, and that piece is the article the student paid for. But
 * "not JSON, so it must be prose" is what put `{"title":"…","content":"The
 * Calvin cycle is` on a student's screen permanently, which is why the last two
 * endings below are told apart by whether what's left still looks like JSON.
 */

import { displayText, hitCeiling, objectFields, parseModelJson, proseText } from "./model-json";

export type DeepDiveAnswer =
  | { ok: true; title: string; content: string }
  | {
      ok: false;
      /**
       * `truncated` is the only one the student can act on — a narrower topic
       * fits — so it is the only one that earns its own message. The other two
       * are "that didn't work, try again", which is both true and all there is
       * to say.
       */
      reason: "empty" | "truncated" | "unreadable";
    };

/**
 * The opening of the envelope this route asks for, wherever it sits in the reply.
 *
 * Matched against the reply rather than anchored to its start, because the shape
 * is the same whether the model led with it or led with "Sure — here you go:".
 */
const ENVELOPE = /\{\s*"(title|content)"\s*:/;

/**
 * @param fallbackTitle used when the model wrote an article but no title for it.
 */
export function readDeepDive(data: unknown, fallbackTitle: string): DeepDiveAnswer {
  // Every text block, not `content[0]` — see `proseText`. A JSON wrapper arrives
  // as one block, so the shared reading is the same reading for the case that
  // matters here and a working one for the case that isn't.
  const text = proseText(data);
  if (!text) return { ok: false, reason: "empty" };

  const clean = text.replace(/```json|```/g, "").trim();
  // The wrapper is cut out by its braces rather than parsed where it sits. A
  // model told to return "ONLY the article in this exact JSON format" writes a
  // sentence in front of it often enough that lib/grade-answer.ts already does
  // this to the same model — and here the whole reply failing to parse was not a
  // retry, it was the prose ending below handing the envelope's own source back
  // as the article. `end > start` because a closing brace ahead of the opening
  // one bounds nothing.
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  let parsed: Record<string, unknown> | null = null;
  try {
    // `parseModelJson`, because a Chinese article quotes its terms with a bare
    // `"` and one of those used to fail the whole piece as unreadable — one of
    // the two Chinese articles measured. A cut article gets only the strict
    // reading, so it still can't parse and is still reported as cut.
    parsed = objectFields(
      parseModelJson(start !== -1 && end > start ? clean.slice(start, end + 1) : clean, {
        cutOff: hitCeiling(data),
      }),
    );
  } catch {
    // Not JSON — one of the three endings below.
  }

  // Checked before the stop reason, not after. A wrapper that parsed is a
  // wrapper that closed, and a closed wrapper holds a closed string — so the
  // article is whole even in the freak case where the ceiling fell on the last
  // brace, and there is no reason to throw it away over what the API says.
  const content = displayText(parsed?.content);
  if (content) {
    return { ok: true, title: displayText(parsed?.title) ?? fallbackTitle, content };
  }

  // Which leaves nothing usable — and if the model says it ran out of room,
  // that is why. Every real ceiling hit arrives here: the wrapper it cut can't
  // parse, and prose it cut has no wrapper to parse in the first place.
  if (hitCeiling(data)) return { ok: false, reason: "truncated" };

  // Still shaped like the wrapper we asked for, so it is a broken wrapper rather
  // than an article. Handing the source on is what this function exists to stop.
  //
  // Three ways of being that shape, because the reply is no longer assumed to be
  // the wrapper and nothing else. `parsed` is an envelope that opened and closed
  // and held no article — an empty one, or one whose `content` was a field we
  // can't render. The brace at position zero is the reply that opened a wrapper
  // it never closed. And `ENVELOPE` is the same wrapper sitting behind an
  // introductory sentence, which is where the bug lived: one line of greeting
  // moved the brace off position zero, the only check there was looked only
  // there, and a broken envelope came back as prose — so the article the student
  // paid a month's count for was saved, permanently, as
  // `Sure — here's your deep dive:\n{"title":"The empty set is not…`.
  //
  // The keys named are the two this route's own prompt asks for, so they are the
  // same two words whichever of the ten languages the article is written in —
  // and naming them is what lets a real article about `{1, 2, 3}` through.
  if (parsed !== null || clean.startsWith("{") || ENVELOPE.test(clean)) {
    return { ok: false, reason: "unreadable" };
  }

  // The model wrote the piece but not the envelope. `text` passed the check at
  // the top, so it's a real string; it keeps its fences, because stripping them
  // is a JSON step and this isn't JSON.
  return { ok: true, title: fallbackTitle, content: text };
}
