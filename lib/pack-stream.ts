/**
 * The lines in a generated pack's stream that aren't part of the pack.
 *
 * /api/generate streams JSONL: one object per line, title then steps then
 * cards then concepts, and the client renders each as it lands. Nothing in that
 * stream says how it ended, because a stream that ends is just a stream that
 * ended — which is fine when the model finished, and silent when it didn't. A
 * `max_tokens` stop leaves the last line unterminated, lib/jsonl-stream drops
 * it, and /upload saves the short pack as a finished one having spent the
 * student's monthly generation on it.
 *
 * So the route appends one of these. Each is deliberately a normal item, not a
 * side-channel: the client already has a parser, a switch on `t`, and a habit
 * of ignoring shapes it doesn't know, so an announcement shaped like everything
 * else costs nothing to send and nothing to skip on an older client.
 *
 * Here rather than in the route because three places have to agree on it — the
 * route that writes it, the screen that reads it, and the test that checks the
 * client's parser can still find it behind a half-written card.
 */
import { coerceCard, coerceStep } from "@/lib/pack-shape";

export const TRUNCATED_T = "truncated";

/**
 * The announcement as it goes on the wire.
 *
 * The leading newline is what makes this safe to append to whatever the ceiling
 * cut in half. It isn't what makes it *survive* that — the client scans for
 * balanced braces, not lines, so a dangling `{"t":"card","question":"What is`
 * ahead of it swallows the braces either way. What recovers it is
 * lib/jsonl-stream's salvage: a candidate that never closes is stepped over and
 * the buffer rescanned, so the announcement is found on the second pass. That
 * behaviour is not incidental — it is the whole subject of its docblock, and
 * the reason a stray brace in the model's prose no longer costs a student their
 * pack. tests/pack-truncated.test.ts pins it against the shapes a real cut-off
 * pack ends in, because this is the one line whose loss silently reinstates the
 * bug it exists to report.
 */
export const TRUNCATED_LINE = `\n{"t":"${TRUNCATED_T}"}\n`;

export const STOPPED_T = "stopped";

/**
 * The other way a pack ends early: the provider went away before the model
 * said it was done — an `overloaded_error` event after the 200, a dropped
 * socket, a stall. Not a ceiling, so not the line above, and not something the
 * student should be told is a finished pack either, which is what a stream that
 * simply closed used to say.
 *
 * The route closes gracefully after it, and the screens treat it as the same
 * thing a read that threw is: the pack that arrived is kept, and the student is
 * offered the rest again. Sent as a line rather than by erroring the response,
 * because an errored stream drops whatever it had queued and not yet sent — the
 * last lines to arrive, the concepts and the cards before them — and because
 * whether a proxy passes an error on as a broken body is not something this
 * app gets to decide.
 *
 * Appended the same way and recovered the same way as TRUNCATED_LINE, so the
 * same wreckage tests hold it.
 */
export const STOPPED_LINE = `\n{"t":"${STOPPED_T}"}\n`;

/**
 * Whether this item is one the student ends up with a pack because of.
 *
 * The billing rule and the keeping rule, written once. /api/generate spends one
 * of a free account's three monthly packs the moment it accepts the request and
 * refunds it if the generation came to nothing — and "came to nothing" was
 * measured, until now, as "not one byte reached the browser". The screen reading
 * that stream measures something else entirely: it throws away the whole attempt
 * unless a step or a card arrived, because a title and a list of terms is what a
 * badly truncated response looks like, not a pack (see `isEmptyPack`).
 *
 * Between those two definitions sat a real and ordinary outcome — the model
 * names the pack, then hits its ceiling, or the provider drops the connection
 * partway through the first card. Bytes arrived, so the route kept the charge.
 * No step and no card arrived, so the screen said generation failed. The
 * student is told it didn't work and is down to two packs for the month.
 *
 * Concepts deliberately don't count, on the same reasoning `isEmptyPack` gives:
 * terms with no cards and no guide is the shape of a truncation. Neither does
 * the title, and neither do the two announcements above — a pack cut short is
 * still a pack the student keeps, and stays billed, but an announcement is the
 * route talking, not the model.
 */
export function isKeptItem(parsed: unknown): boolean {
  const o = parsed as { t?: unknown } | null;
  if (!o || typeof o !== "object") return false;
  if (o.t === "step") return coerceStep(o, 0) !== null;
  if (o.t === "card") return coerceCard(o) !== null;
  return false;
}
