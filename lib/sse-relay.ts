/**
 * Turning the provider's SSE stream back into the text the model wrote.
 *
 * Both generation routes do the same thing with an Anthropic stream: pull the
 * `text_delta` payloads out of the event frames and push them at the browser as
 * plain text, so the client parses one format instead of two. That loop was
 * written twice, once in /api/generate and once in /api/try, and it is not the
 * three lines it looks like — an event can be split across chunk boundaries mid
 * frame, `data:` lines arrive interleaved with keepalives, a provider that goes
 * quiet after sending its headers has to be given up on rather than waited for,
 * and an upstream that dies mid-pack can't fail the response, because the 200
 * went out long ago and there is no status left to change. What the caller can
 * still do is say so in the body, and it can only do that if this says whether
 * the model ever finished.
 *
 * Living in a route is also what made it untestable. /api/generate decides,
 * inside this loop, whether the student is charged for the generation — and
 * that decision could be inverted without a single test noticing, because
 * nothing in the suite can reach a `ReadableStream.start` inside a route module
 * that needs auth, a rate limiter and a provider before it will run at all.
 * Here it is a function that takes a reader and returns what happened.
 */
import { readWithStallDeadline } from "@/lib/fetch-deadline";
import { mergeUsage, readUsage, type AnthropicUsage } from "@/lib/ai-usage";
import { hitCeiling } from "@/lib/model-json";
import { createJsonObjectStream } from "@/lib/jsonl-stream";

export type RelayResult = {
  /**
   * Whether any object the caller's `keeps` accepted came through whole.
   *
   * False on a stream that carried bytes but nothing usable, which is a
   * different thing from a stream that carried nothing at all and is the
   * distinction /api/generate bills on. Always false when no `keeps` is given.
   */
  kept: boolean;
  /**
   * The model stopped because it ran out of room rather than because it was
   * finished. Said here and nowhere else: the request succeeded, the last line
   * simply never ends.
   */
  ceiling: boolean;
  /**
   * What the call cost, if the provider said.
   *
   * Returned rather than logged, because this file's whole point is that it is
   * a function which takes a reader and reports what happened — a `console.log`
   * in here would be the one thing about a stream that a test cannot assert on
   * without capturing stdout. The two streaming routes log it; see
   * lib/ai-usage.ts for why anything logs it at all.
   *
   * Null on a stream that carried no usage frame, which is what an upstream
   * that died before `message_start` looks like.
   */
  usage: AnthropicUsage | null;
  /**
   * The model id the provider actually answered with, off `message_start`.
   *
   * Not the one we asked for: an alias like `claude-sonnet-5` resolves to a
   * dated snapshot, and a cost line naming the alias cannot be priced later.
   */
  model: string | null;
  /**
   * The provider said the message was over: `message_stop`, its last frame.
   *
   * The only thing that tells a finished answer from one whose upstream died.
   * An `error` event, a dropped socket and a stall all end the relay the same
   * way a finished answer does, with whatever arrived and nothing thrown, so
   * without this a caller reads a pack that stopped at card nine as a pack that
   * had nine cards. A `max_tokens` stop still ends in `message_stop`, which is
   * why that case is `ceiling` and not this.
   *
   * Also false when the relay hung up itself because `emit` threw: the model
   * never got the chance to finish, and that is the caller's reader going, not
   * the provider — see `emit` on `relayTextDeltas`.
   */
  finished: boolean;
  /**
   * The `error.type` of an `error` event the provider sent after the 200 —
   * `overloaded_error` is its documented way to fail a stream that has started.
   *
   * The type only, for the operator's log. The message beside it is the
   * provider's sentence about our account and is not ours to pass on.
   */
  upstreamError: string | null;
  /**
   * How many objects the model wrote that nobody can read — lib/jsonl-stream's
   * `unreadable`, over the whole stream. 0 when no `keeps` is given, since
   * then nothing is parsed. An object left open by a cut is not one of them:
   * that is `ceiling` or `finished`, and the route says so in the body.
   *
   * Unlike `usage` this is also logged here, one `console.error` line when it
   * is above 0. Every other loss in a pack is said to the student or the
   * operator somewhere; this one was said nowhere, and both routes read their
   * packs through this function, so it is the one place that sees every
   * stream. The line holds the count and the model id and nothing the model
   * wrote.
   */
  unreadable: number;
};

/**
 * Read an Anthropic SSE stream to its end, handing each text delta to `emit`.
 *
 * Never throws. An upstream that errors or stalls ends the relay with whatever
 * arrived before it — the caller's response status went out before the first
 * token, so the only honest thing left is to stop, and every caller closes its
 * stream on the way out regardless. `finished` is how the caller tells that
 * ending from the model's own.
 *
 * @param emit hands each piece of text on to the caller's own stream. A throw
 *   out of it is that stream saying it has been cancelled — `enqueue` on a
 *   response whose reader went away — and it ends the relay the way a dead
 *   upstream does, except that this end is ours: the provider's body is
 *   cancelled, which aborts the request, so the model stops writing a pack
 *   nobody will see and we stop paying for the output. It used to be swallowed
 *   with the keepalives, and the loop read the provider to its last token for
 *   a socket that had gone. Not rethrown, and `finished` stays false, so a
 *   caller that decides anything on the ending has to know its own write threw
 *   — both routes record that in the `emit` they pass.
 * @param keeps decides whether a complete JSONL object the model emitted is one
 *   that counts. Given one, the relay parses what it re-emits with the same
 *   brace scanner the browser will run over it, which is the only way for a
 *   route to know what the screen is going to keep. `keeps` stops being asked
 *   at the first accepted object, since the answer can't change after that;
 *   the scan goes on to the end, because `unreadable` is about the whole pack.
 */
export async function relayTextDeltas(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  emit: (text: string) => void,
  keeps?: (obj: unknown) => boolean,
): Promise<RelayResult> {
  const decoder = new TextDecoder();
  let sseBuf = "";
  let kept = false;
  let ceiling = false;
  let usage: AnthropicUsage | null = null;
  let model: string | null = null;
  let finished = false;
  let upstreamError: string | null = null;
  const scan = keeps
    ? createJsonObjectStream((obj) => {
        if (!kept && keeps(obj)) kept = true;
      })
    : null;
  // Set when `emit` threw, and what takes the relay out of both loops: the rest
  // of this chunk's lines are as undeliverable as the next chunk.
  let gone = false;

  try {
    for (;;) {
      // A provider that goes quiet after handing over its headers is the one
      // hang a headers-only deadline deliberately doesn't cover.
      const { done, value } = await readWithStallDeadline(reader);
      if (done) break;
      sseBuf += decoder.decode(value, { stream: true });
      // Anthropic SSE: each event is "event: ...\ndata: {...}\n\n". Process
      // complete lines; keep the trailing partial in the buffer.
      const lines = sseBuf.split("\n");
      sseBuf = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const evt = JSON.parse(payload);
          if (
            evt.type === "content_block_delta" &&
            evt.delta?.type === "text_delta" &&
            typeof evt.delta.text === "string"
          ) {
            try {
              emit(evt.delta.text);
            } catch {
              // Nobody left to send to. Hung up on the provider here, rather
              // than left to a stall clock or to a request signal the runtime
              // may never fire; a cancel that itself fails has nothing left to
              // tell us.
              gone = true;
              void reader.cancel().catch(() => {});
              break;
            }
            scan?.push(evt.delta.text);
          } else if (evt.type === "message_delta") {
            if (hitCeiling(evt.delta)) ceiling = true;
            // `message_delta` restates `output_tokens` as the answer grows, so
            // the last one seen is the true total — `mergeUsage` lets it win
            // without erasing the input counts `message_start` carried.
            usage = mergeUsage(usage, readUsage(evt));
          } else if (evt.type === "message_start") {
            // The only frame that carries input and cache counts, and the only
            // one that names the snapshot the alias resolved to.
            usage = mergeUsage(usage, readUsage(evt.message));
            if (typeof evt.message?.model === "string") model = evt.message.model;
          } else if (evt.type === "message_stop") {
            finished = true;
          } else if (evt.type === "error") {
            // An error frame with no type is still an error frame.
            upstreamError = typeof evt.error?.type === "string" ? evt.error.type : "error";
          }
        } catch {
          // ignore non-JSON keepalive lines
        }
      }
      if (gone) break;
    }
  } catch {
    // Upstream error or stall. Report what arrived, and that it didn't finish —
    // `finished` is still false. The caller closes.
  }

  // Flushed, not just pushed. A candidate whose string never closed swallows
  // everything behind it until the stream ends, and lib/jsonl-stream only steps
  // over it and rescans on the final pass — which is where a card that did
  // arrive, and that the browser is about to render, gets found. The screen
  // flushes before it decides; a route that didn't would refund a pack the
  // student is holding. Told whether the stream was cut, so the object a cut
  // leaves open is not counted as unreadable on top of being reported as cut.
  scan?.flush({ cutOff: ceiling || !finished });

  const unreadable = scan?.unreadable ?? 0;
  if (unreadable > 0) {
    console.error(
      `[sse-relay] ${unreadable} object${unreadable === 1 ? "" : "s"} in a ${model ?? "model"} stream could not be read and were not shown`,
    );
  }

  return { kept, ceiling, usage, model, finished, upstreamError, unreadable };
}
