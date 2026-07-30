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
 * nothing readable is the third: an unescaped quote in the prose, or a `content`
 * that arrived as an object.
 *
 * The prose case is real and worth keeping — models do sometimes write the piece
 * and skip the envelope, and that piece is the article the student paid for. But
 * "not JSON, so it must be prose" is what put `{"title":"…","content":"The
 * Calvin cycle is` on a student's screen permanently, which is why the last two
 * endings below are told apart by whether what's left still looks like JSON.
 */

import { arrayItems, displayText, hitCeiling, objectFields } from "./model-json";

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
 * @param fallbackTitle used when the model wrote an article but no title for it.
 */
export function readDeepDive(data: unknown, fallbackTitle: string): DeepDiveAnswer {
  // Every text block, not `content[0]`: the API answers with a list, and the
  // first entry is only reliably the prose while nothing else is turned on. A
  // JSON wrapper arrives as one block, so this is the same reading for the case
  // that matters and a working one for the case that isn't.
  const text = arrayItems(objectFields(data)?.content)
    .map((b) => (objectFields(b)?.type === "text" ? displayText(objectFields(b)?.text) : null))
    .filter((t): t is string => t !== null)
    .join("\n")
    .trim();
  if (!text) return { ok: false, reason: "empty" };

  const clean = text.replace(/```json|```/g, "").trim();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = objectFields(JSON.parse(clean));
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
  if (clean.startsWith("{")) return { ok: false, reason: "unreadable" };

  // The model wrote the piece but not the envelope. `text` passed the check at
  // the top, so it's a real string; it keeps its fences, because stripping them
  // is a JSON step and this isn't JSON.
  return { ok: true, title: fallbackTitle, content: text };
}
