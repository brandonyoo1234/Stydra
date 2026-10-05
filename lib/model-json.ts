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
 * and whether there was more of it than there was room. Nothing here throws but
 * `parseModelJson`, which stands in for `JSON.parse` and throws where it would;
 * every other function answers "what, if anything, of this is usable".
 */

import { stripEmphasis } from "./markdown-inline";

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

/**
 * JSON a model wrote, read the way `JSON.parse` reads it — and, only when that
 * refuses, read once more with a quotation mark inside a string taken as text.
 *
 * In Chinese the model quotes a term with a straight `"` and doesn't escape it:
 * `"content":"经济学的一切问题都源于"稀缺性"：…"`. That closes the string in
 * the middle of the sentence, and the strict parse throws the whole object
 * away. Measured on production's prompts with claude-sonnet-4-6, a Chinese pack
 * the model wrote with 8 steps, 11 terms and 26 cards reached the student's
 * screen as 1, 9 and 17; the signed-out demo wrote 6 cards and showed 1, and on
 * the next run 0, and the server voided it as a generation that produced
 * nothing. The source notes quote with “ ” and the model writes `"` anyway, and
 * a prompt rule asking for “ ” didn't stop it on the quiz. Japanese quotes with
 * 「」, and Korean and Sinhala escaped theirs, in every reply measured.
 *
 * Nothing that parses is read any differently: the second reading runs only on
 * text `JSON.parse` has already refused. In it, a quote followed by a comma, a
 * colon or a closing bracket, whitespace aside, closes its string, as it would
 * in valid JSON; any other quote inside a string is a character of the text.
 * The quote marks stay where the model put them, as the words the student
 * reads. A quoted term that is itself followed by one of those four characters
 * is misread as the end of its string, which leaves the text as unparseable as
 * it was — the refusal stands, and the caller loses that one item, as it did
 * before this existed. Fullwidth `，` and `：` are text, and they are what
 * Chinese writes.
 *
 * Throws what `JSON.parse` threw when neither reading works, so a caller's
 * `catch` still means "not JSON" and nothing else.
 *
 * @param opts.cutOff the model ran out of room before it finished — pass
 *   `hitCeiling` of the response. That text is only ever read strictly. The
 *   second reading moves where strings end, and in text that stops in the
 *   middle of one it can find an early end that the model never wrote: an
 *   article cut after `写成 {"a"}` reads as a closed envelope whose content is
 *   `写成 {"a`. Half an answer passed off as a whole one is the failure every
 *   reader of `stop_reason` in this file exists to prevent, so a cut reply
 *   stays exactly as unreadable as it was and is reported as cut.
 */
export function parseModelJson(text: string, opts: { cutOff?: boolean } = {}): unknown {
  try {
    return JSON.parse(text);
  } catch (refused) {
    if (opts.cutOff) throw refused;
    const repaired = escapeStrayQuotes(text);
    // No quote to reread, so there is no second reading — the refusal stands.
    if (repaired === text) throw refused;
    try {
      return JSON.parse(repaired);
    } catch {
      throw refused;
    }
  }
}

/** Every quote inside a string that doesn't end it, escaped. See `parseModelJson`. */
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

/**
 * A model's prose with the markdown taken off, for a screen that draws it as
 * plain text.
 *
 * `/api/quiz-explain` asks for plain sentences and mostly gets them. When it
 * does not, the quiz page has no renderer to hide that: the student read
 * `**consistent use**—just like retinol` with the four asterisks on screen and
 * a dash joining two thoughts. The prompt is the first line of defence and
 * this is the second, because a prompt is a request.
 *
 * What it takes off is only what cannot be content in a sentence: emphasis
 * markers around something (`stripEmphasis`, so `3 * 4` keeps its operator),
 * backticks, and a heading or bullet marker at the start of a line. A dash
 * between words becomes a comma, which is what it was standing in for; a dash
 * between digits is a range or a minus and stays.
 *
 * And one pair `stripEmphasis` leaves on purpose. It will not close a run on a
 * marker with a letter straight after it, which is what keeps `2**3 and 4**5`
 * two powers. But Korean and Japanese put the particle straight after the
 * word, so a bolded term there is always `**전자전달계**를` and never came off.
 * In a sentence of prose (this is never run over a line of working) a pair
 * that opens clear of a letter or digit and closes against a letter is bold.
 */
const BOLD_BEFORE_A_PARTICLE = /(?<![\p{L}\p{N}*])\*\*(?=[^\s*])([^*]*?[^\s*])\*\*(?=\p{L})/gu;

export function plainProse(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      stripEmphasis(line.replace(/^\s*(?:#{1,6}\s+|[-•*]\s+)/, ""))
        .replace(BOLD_BEFORE_A_PARTICLE, "$1")
        .replace(/`+/g, "")
        .replace(/(?<=\S)\s*(?:—|\s–\s|\s--\s)\s*(?=\S)/g, ", ")
        .replace(/\s*—\s*$/, "")
        .replace(/ {2,}/g, " ")
        .replace(/ ,/g, ",")
        .trim(),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
