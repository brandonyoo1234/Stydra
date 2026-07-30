/**
 * Reading what a language model sent back.
 *
 * Every AI route in this app asks for a precise shape and almost always gets
 * it. The routes were written against that "almost", and each one that took a
 * field straight from `JSON.parse` and handed it to the client was one odd
 * generation away from putting a non-string where React expects text — which
 * is not a bad render, it's a thrown error that takes the screen down.
 *
 * These are the primitives that decision needs, plus the two facts about a
 * Messages response that no route can work out for itself: where the text is,
 * and whether there was more of it than there was room. Nothing here throws;
 * every function answers "what, if anything, of this is usable".
 */

/**
 * A non-empty string safe to render, or null.
 *
 * Numbers survive because a model answering `1859` is answering correctly.
 * Objects, arrays, booleans and null don't: there is no rendering of them that
 * helps anybody, and `String({})` would put "[object Object]" in front of a
 * student, which is worse than the field being absent.
 */
export function displayText(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** The value's own properties, or null when it isn't a plain object. */
export function objectFields(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/** The value as an array — an empty one when it isn't a list at all. */
export function arrayItems(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Did the model stop because it ran out of room rather than out of answer?
 *
 * The failure this exists to catch is the quietest one the API has. Nothing
 * about the response says it is unfinished — the status is 200, `content` is
 * there, and what's in it reads like a whole answer right up to the word it
 * stops on. Only `stop_reason` distinguishes "the model finished" from "the
 * model was cut off", and a route that doesn't read it hands a student half a
 * transcription, half an article, or half a pack, and charges them for it.
 *
 * Takes the whole response body or a streamed `message_delta`'s `delta`, since
 * the field sits at the top of both.
 */
export function hitCeiling(value: unknown): boolean {
  return objectFields(value)?.stop_reason === "max_tokens";
}

/**
 * The text of a Messages response: every text block, joined.
 *
 * `data.content[0].text` is what each reader of this API wrote independently,
 * and it is right until it isn't. The API answers with a *list* of blocks, and
 * the first one is only reliably the prose while nothing else is switched on.
 * Turn on extended thinking, or a server tool, and the answer moves down the
 * list — the route reads a thinking block, finds no `.text` on it, and reports
 * an empty reply for a call that came back complete and was billed for.
 *
 * The type is what makes a block part of the answer, not the presence of a
 * `text` field. That is the stricter of the two rules and the right one: a
 * block the API adds later — a citation, a tool result, the model's own
 * working — would otherwise be spliced into the middle of a student's notes.
 *
 * Blocks whose text isn't renderable drop out rather than joining as
 * "undefined" or "[object Object]", because `displayText` decides that here
 * exactly as it does for every other field.
 */
export function proseText(value: unknown): string {
  return arrayItems(objectFields(value)?.content)
    .map((b) => (objectFields(b)?.type === "text" ? displayText(objectFields(b)?.text) : null))
    .filter((t): t is string => t !== null)
    .join("\n")
    .trim();
}

/** A model's prose, and whether there was more of it than there was room. */
export type Prose = { text: string; truncated: boolean };

/**
 * Both halves of a prose answer, read independently.
 *
 * Independently because they are independent: a reply can be empty and
 * truncated (the ceiling fell before the first word), or full and truncated
 * (the usual case), and a caller that infers one from the other gets the wrong
 * answer in both. Every route that asks a model for prose wants exactly this
 * pair — the words to show, and whether to say they stop early.
 */
export function readProse(value: unknown): Prose {
  return { text: proseText(value), truncated: hitCeiling(value) };
}
