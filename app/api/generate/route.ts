import { requireAuth } from "@/lib/auth-api";
import {
  enforceRateLimit,
  enforceGenerateQuota,
  refundRateLimit,
  callerPlan,
} from "@/lib/rate-limit";
import { cardTarget } from "@/lib/plan";
import { checkText, MAX_NOTES_CHARS } from "@/lib/input-limits";
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import {
  aiUpstreamFailure,
  aiEmptyResponse,
  aiNotConfigured,
  unreadableBody,
  anthropicFetch,
  AI_GENERATE_DEADLINE_MS,
  AI_GENERATE_MODEL,
} from "@/lib/ai-error";
import { coercePack, isEmptyPack } from "@/lib/pack-shape";
import { readWithStallDeadline } from "@/lib/fetch-deadline";
import { displayText } from "@/lib/model-json";
import { TRUNCATED_LINE, TRUNCATED_T } from "@/lib/pack-stream";

// Shared pedagogy guidance — the part that makes the output actually teach.
const TEACHING_GUIDANCE = `You are an elite study coach who builds exam-ready study packs that genuinely teach — the kind that turn a confused student into someone who can explain the material out loud. You apply the science of learning: active recall, atomic concepts, desirable difficulty, and higher-order understanding (not rote memorization).

QUALITY BAR — this is what separates you from generic flashcard generators:

study_guide (6-9 steps):
- Order them as a learning path: each step builds on the last so the student develops a mental model, not a list of facts.
- Teach, don't just label. Explain the "why it works this way," not only "what it is."
- Use a concrete example, number, or analogy when it makes an abstract idea click.

key_concepts (8-12 terms):
- The exact vocabulary a student MUST be able to define cold. Prioritize terms that are easy to confuse with each other and clarify the distinction.

flashcards (the count is given with the source material — build exactly that many):
- Each card tests exactly ONE idea. Never staple two concepts into one card.
- Favor understanding over recall: ask "why," "how," "what happens if," "how does X differ from Y," "predict the result of…" Around a third can be direct definition/fact cards for foundational vocab; the rest should make the student reason.
- Answers are self-contained and correct — no "see above," no hedging.
- Cover the FULL breadth of the material, including the middle and end of the source, not just the opening.
- Anticipate exam traps: where students commonly get it wrong, write a card that targets that exact misconception.
- Plain, confident language. No vague cards ("What is important about X?"), no trivia that won't be tested.

If the source material is thin, low-quality, or off-topic, still produce the best honest pack you can from what's there — never invent facts that aren't supported by the material.`;

const JSON_CONTRACT = `You will be given a student's source material (lecture notes, a transcript, or a textbook excerpt) and must produce a study pack as a single JSON object — nothing before or after it, no markdown fences.

OUTPUT CONTRACT (return EXACTLY this shape):
{
  "title": "Short, clean topic name — 2-5 words (e.g. 'The French Revolution', 'Cellular Respiration')",
  "study_guide": [
    { "step": 1, "heading": "Concise heading for this idea", "content": "2-4 sentences that actually teach this step." }
  ],
  "key_concepts": [
    { "term": "Term or concept", "definition": "Precise, plain-language definition a student could repeat on an exam." }
  ],
  "flashcards": [
    { "question": "A single, specific question that forces retrieval.", "answer": "A tight, correct answer — 1-3 sentences." }
  ]
}`;

const JSONL_CONTRACT = `You will be given a student's source material (lecture notes, a transcript, or a textbook excerpt).

Emit the study pack as a STREAM of newline-delimited JSON objects (JSONL): exactly ONE complete, single-line JSON object per line, and NOTHING else — no array brackets, no markdown fences, no commentary, no blank lines. Each line must be valid standalone JSON.

Emit the objects in EXACTLY this order:
1. First the title:        {"t":"title","title":"Short clean topic name (2-5 words)"}
2. Then each study step:   {"t":"step","step":1,"heading":"Concise heading","content":"2-4 sentences that teach this step."}
3. Then each key concept:  {"t":"concept","term":"Term","definition":"Precise plain-language definition."}
4. Then each flashcard:    {"t":"card","question":"A single specific retrieval question?","answer":"A tight correct answer."}

Do not pretty-print. Keep every object on a single line. Start streaming immediately with the title line.`;

/**
 * How many cards to build, as a line for the user turn.
 *
 * Deliberately not part of the system prompt. That block carries
 * `cache_control: ephemeral`, and a plan-varying system prompt is three cache
 * entries where there is one today — paid for on every generation, to say one
 * sentence that changes. The user turn isn't cached anyway.
 *
 * The wording matters as much as the number. "Exactly 10" on its own produces
 * the first ten ideas in the source, which on a free plan is a pack that covers
 * the opening of a lecture and stops.
 */
function cardCountInstruction(plan: string | null): string {
  const target = cardTarget(plan);
  return isFinite(target)
    ? `FLASHCARD COUNT: build exactly ${target} flashcards — no more, no fewer. With only ${target} to spend, choose the ${target} highest-value cards for an exam and spread them across the WHOLE source, not the first ${target} ideas you meet.`
    : `FLASHCARD COUNT: build as many flashcards as the material genuinely supports — usually 25-40. Never pad with filler or near-duplicates to reach a number.`;
}

type GenItem =
  | { t: "title"; title: string }
  | { t: "step"; step: number; heading: string; content: string }
  | { t: "concept"; term: string; definition: string }
  | { t: "card"; question: string; answer: string }
  /**
   * The pack is short because the model ran out of room, not because the
   * material did. Always last, and never carries content — the objects before
   * it are a real, usable pack and the student keeps them.
   *
   * Spelled `typeof TRUNCATED_T` rather than the word, so the type and the
   * bytes on the wire can't drift: both come from lib/pack-stream.
   */
  | { t: typeof TRUNCATED_T };

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth(request);
  if (errorResponse) return errorResponse;

  // Everything we can refuse on our own is checked before the counter moves.
  // A free account gets three packs a month; spending one on an oversize
  // paste, or on our own missing API key, is charging a student for our no.
  let body: { notes?: unknown; stream?: unknown; language?: unknown };
  try {
    body = await request.json();
  } catch {
    return unreadableBody("generate");
  }

  const notes = body?.notes;
  const wantsStream = body?.stream === true;
  const langInstruction = languageInstruction(body?.language);

  const oversize = checkText(notes, MAX_NOTES_CHARS, "notes");
  if (oversize) return oversize;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("generate");

  // Read once, used twice: the monthly pack quota and how many cards the pack
  // is built with are both plan policy, and this is the only profiles read.
  const plan = await callerPlan(request, user.id);

  // Plan quota (free 3 / pro 10 / max unlimited) — counts generations, so
  // deleting packs can't reset it. Must run before enforceRateLimit logs usage.
  const quotaExceeded = await enforceGenerateQuota(request, user.id, plan);
  if (quotaExceeded) return quotaExceeded;

  // From here the attempt is spent, because the count has to move before the
  // model call — two requests in flight would otherwise both read a stale
  // count. Anything that fails past this point refunds it explicitly.
  const limited = await enforceRateLimit(request, user.id, "generate");
  if (limited) return limited;

  try {
    const system = `${TEACHING_GUIDANCE}\n\n${wantsStream ? JSONL_CONTRACT : JSON_CONTRACT}${langInstruction ? `\n\n${langInstruction}` : ""}`;

    const anthropicRes = await anthropicFetch("generate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: AI_GENERATE_MODEL,
        max_tokens: outputTokens(8000, body?.language),
        stream: wantsStream,
        system: [
          { type: "text", text: system, cache_control: { type: "ephemeral" } },
        ],
        messages: [
          {
            role: "user",
            content: `Build the study pack from this source material.\n\n${cardCountInstruction(plan)}\n\nSOURCE MATERIAL:\n${notes}`,
          },
        ],
      }),
      // Deadline to the first byte, not to the last one, because the two
      // callers want opposite things from the same route. /upload streams, so
      // the body IS the wait and capping it would cut off a pack mid-write.
      // /notes doesn't, and for a non-streaming request the provider holds the
      // headers back until the whole generation is done — which is why this
      // number is minutes rather than seconds even though it only guards TTFB.
    }, AI_GENERATE_DEADLINE_MS, { until: "headers" });

    // Was: the provider's whole raw body forwarded to the browser under
    // `details`, with the provider's status. Both are ours to keep.
    if (!anthropicRes.ok) {
      // Their pack doesn't exist and no tokens were spent. Not charging for it.
      await refundRateLimit(user.id, "generate");
      return aiUpstreamFailure("generate", anthropicRes);
    }

    // ── Streaming path: re-emit the model's JSONL text deltas as a plain stream ──
    if (wantsStream && anthropicRes.body) {
      const upstream = anthropicRes.body.getReader();
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let sseBuf = "";
          // The status line went out at 200 before a single token arrived, so
          // this is the only place left that knows whether the student got
          // anything. An empty stream is a failure they can see, and one we
          // shouldn't have billed.
          let emitted = false;
          // Why the model stopped. `max_tokens` means the pack is short because
          // it ran out of room, and it says so here and nowhere else: the
          // request succeeds, the last line simply never finishes. The client's
          // brace scanner drops that unterminated line on flush and saves what
          // arrived as a finished pack — short, silent, and one monthly
          // generation spent.
          let stopReason: unknown = null;
          try {
            for (;;) {
              // A provider that goes quiet after handing over its headers is the
              // one hang `until: "headers"` above deliberately doesn't cover.
              const { done, value } = await readWithStallDeadline(upstream);
              if (done) break;
              sseBuf += decoder.decode(value, { stream: true });
              // Anthropic SSE: each event is "event: ...\ndata: {...}\n\n".
              // Process complete lines; keep the trailing partial in the buffer.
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
                    controller.enqueue(encoder.encode(evt.delta.text));
                    emitted = true;
                  } else if (evt.type === "message_delta" && evt.delta?.stop_reason) {
                    stopReason = evt.delta.stop_reason;
                  }
                } catch {
                  // ignore non-JSON keepalive lines
                }
              }
            }
          } catch {
            // upstream error — close gracefully; client treats empty output as failure
          } finally {
            // Appended straight onto whatever the ceiling cut in half, which is
            // safe because the client scans for balanced braces and salvages:
            // the half-written object never closes, so it is stepped over and
            // the buffer rescanned, and the announcement is found on that pass.
            // tests/pack-truncated.test.ts holds that against the shapes a real
            // cut-off pack ends in.
            if (stopReason === "max_tokens") {
              controller.enqueue(encoder.encode(TRUNCATED_LINE));
            }
            controller.close();
            // The announcement deliberately doesn't count as output. A pack
            // that arrived and was cut short is a real pack the student keeps,
            // so it stays billed and the line above says it is short — but a
            // ceiling hit before a single object closed leaves them nothing,
            // and that is still ours to refund.
            if (!emitted) await refundRateLimit(user.id, "generate");
          }
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "X-Accel-Buffering": "no",
        },
      });
    }

    // ── Non-streaming path (unchanged contract for existing callers) ──
    const data = await anthropicRes.json();
    const content = displayText(data.content?.[0]?.text);

    if (content === null) {
      await refundRateLimit(user.id, "generate");
      return aiEmptyResponse("generate");
    }

    // The one JSON object this path returns is either whole or it is nothing,
    // and `stop_reason` is where the API says which. Without this the truncated
    // object reached JSON.parse, threw, and came out of the catch below as
    // `server_error` — "something went wrong", for a request that worked and
    // whose only problem is that the answer didn't fit. Refunded, because
    // unlike the streaming path there is no partial pack to keep.
    if (data?.stop_reason === "max_tokens") {
      console.error("[generate] answer hit max_tokens before it closed");
      await refundRateLimit(user.id, "generate");
      return Response.json(
        { error: "The pack was too long to finish. Try shorter source material.", code: "pack_truncated" },
        { status: 502 },
      );
    }

    // Robustly extract the JSON object even if the model adds stray prose/fences.
    const fenced = content.replace(/```json|```/g, "").trim();
    const start = fenced.indexOf("{");
    const end = fenced.lastIndexOf("}");
    const jsonSlice = start !== -1 && end !== -1 ? fenced.slice(start, end + 1) : fenced;

    // Every field checked before it leaves here. This used to be four `??`
    // fallbacks, which meant a card whose question came back as an object went
    // straight to React and crashed the screen the student was waiting on.
    const pack = coercePack(JSON.parse(jsonSlice), "Study Pack");

    // Nothing survived: the model answered with something that isn't a pack.
    // That's ours, not theirs — refund rather than hand back an empty pack the
    // client would save to the library as a finished one.
    if (isEmptyPack(pack)) {
      await refundRateLimit(user.id, "generate");
      return aiEmptyResponse("generate");
    }

    return Response.json(pack);
  } catch (error) {
    // The thrown message is ours — a JSON.parse failure, a fetch abort, a stack
    // from a dependency. Logged, never shipped: the client gets a code it can
    // translate and nothing about our internals.
    console.error("[generate] unexpected error:", error);
    // We're returning a 500, so whatever the student paid an attempt for, they
    // didn't get. Refund before answering.
    await refundRateLimit(user.id, "generate");
    return Response.json(
      { error: "Something went wrong generating your pack.", code: "server_error" },
      { status: 500 }
    );
  }
}

export type { GenItem };
