/**
 * Reading JSON that a language model wrote.
 *
 * Every AI route in this app asks for a precise shape and almost always gets
 * it. The routes were written against that "almost", and each one that took a
 * field straight from `JSON.parse` and handed it to the client was one odd
 * generation away from putting a non-string where React expects text — which
 * is not a bad render, it's a thrown error that takes the screen down.
 *
 * These are the three primitives that decision needs. Nothing here throws;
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
