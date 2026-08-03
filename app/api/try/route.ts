/**
 * PUBLIC, UNAUTHENTICATED demo generation for the /try landing funnel.
 *
 * This is the only route in the app that spends Anthropic tokens without a
 * signed-in user, so it is deliberately the most constrained one:
 *   - Haiku (not Sonnet) — the paid product still generates better packs.
 *   - Title + 6 flashcards only, small max_tokens, input truncated.
 *   - Per-IP daily cap AND a global daily ceiling, so a script can't drain the
 *     API budget. Requires db/anon-try.sql.
 *   - It FAILS CLOSED. Every other route in this app fails open so a limiter
 *     hiccup never blocks a paying customer; here the opposite is correct —
 *     an unmetered public AI endpoint is a billing incident waiting to happen.
 *
 * The attempt is logged BEFORE the model call, so a crash mid-generation still
 * counts — otherwise the cap is trivially bypassed by hanging up early. But it
 * is refunded on the paths where we know for certain nothing was spent: a
 * rejected body, a missing key, an upstream that refused the request. Those
 * cost Anthropic nothing, so charging a visitor's 1-of-3 for them only ever
 * burns a real person's demo. There's no exploit in it either — to move the
 * counter back you have to make requests that cost us nothing to begin with.
 */
import { anthropicFetch, AI_DEADLINE_MS, AI_MODEL } from "@/lib/ai-error";
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import {
  claimDemo,
  clientIp,
  hashIp,
  refundDemo,
  PER_IP_PER_DAY,
} from "@/lib/anon-quota";
import { TRY_MAX_CHARS, TRY_MIN_CHARS } from "@/lib/demo-limits";
import { readWithStallDeadline } from "@/lib/fetch-deadline";

const DEMO_SYSTEM = `You are an elite study coach. From the student's source material, produce a SHORT demo study pack: a title and exactly 6 flashcards.

Card quality bar:
- Each card tests exactly ONE idea. Never staple two concepts together.
- Favour understanding over rote recall: "why", "how", "what happens if", "how does X differ from Y".
- Answers are self-contained and correct — 1-2 sentences, no hedging, no "see above".
- Spread the cards across the WHOLE material, not just the opening lines.
- If the material is thin or off-topic, still build the best honest pack you can. Never invent facts it doesn't support.

Emit the pack as newline-delimited JSON (JSONL): exactly ONE complete single-line JSON object per line and NOTHING else — no array brackets, no markdown fences, no commentary, no blank lines.

Emit in EXACTLY this order:
1. {"t":"title","title":"Short clean topic name (2-5 words)"}
2. Then 6 of: {"t":"card","question":"A single specific retrieval question?","answer":"A tight correct answer."}

Do not pretty-print. Start streaming immediately with the title line.`;

/**
 * The caps themselves live in lib/anon-quota.ts so they can be tested without a
 * database. What stays here is the wording: which sentence a visitor reads, and
 * which status code it arrives with.
 *
 * Every one carries a `code`. This is the demo — the page exists to convert a
 * stranger who has never seen the product, it ships in nine languages, and
 * until now every way it could refuse someone answered in English. `code` is
 * what lets the browser say it in theirs; the English sentence stays for
 * callers that aren't our UI. See CODE_KEYS in lib/api-response.ts.
 */
function refuse(claim: Exclude<Awaited<ReturnType<typeof claimDemo>>, { status: "ok" }>): Response {
  if (claim.status === "global_limit") {
    return Response.json(
      {
        error: "The free demo has hit today's limit. Create a free account to keep going — it's still free.",
        code: "demo_day_global",
      },
      { status: 429 },
    );
  }
  if (claim.status === "ip_limit") {
    return Response.json(
      {
        error: `You've used all ${PER_IP_PER_DAY} free demo packs for today. Create a free account to build more — no card needed.`,
        code: "demo_day_ip",
        // The number is in the English sentence above and has to survive
        // translation, so it travels separately for the other eight locales.
        vars: { limit: PER_IP_PER_DAY },
      },
      { status: 429 },
    );
  }
  // Unavailable. From the outside a missing table and a missing service key
  // look identical, so the log line in claimDemo is the only way to tell.
  return Response.json(
    {
      error: "The demo is temporarily unavailable. Create a free account to build a pack.",
      code: "demo_unavailable",
    },
    { status: 503 },
  );
}

export async function POST(request: Request) {
  // Validate before metering. A body we're going to reject costs no tokens, so
  // it must not cost a demo either — and doing it in this order means the
  // common rejections need no refund at all.
  let notes: string;
  let language: unknown;
  try {
    const body = await request.json();
    const raw = body?.notes;
    if (typeof raw !== "string" || raw.trim().length === 0) {
      return Response.json(
        { error: "Paste some notes first.", code: "demo_empty" },
        { status: 400 },
      );
    }
    if (raw.trim().length < TRY_MIN_CHARS) {
      return Response.json(
        { error: "Add a bit more material — a paragraph or two works best.", code: "demo_too_short" },
        { status: 400 },
      );
    }
    notes = raw.slice(0, TRY_MAX_CHARS);
    language = body?.language;
  } catch {
    return Response.json(
      { error: "Paste some notes first.", code: "demo_empty" },
      { status: 400 },
    );
  }

  const claim = await claimDemo(hashIp(clientIp(request)));
  if (claim.status !== "ok") return refuse(claim);

  try {
    const langInstruction = languageInstruction(language);

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      await refundDemo(claim.attemptId);
      return Response.json(
        { error: "The demo is temporarily unavailable.", code: "demo_unavailable" },
        { status: 503 },
      );
    }

    const anthropicRes = await anthropicFetch("try", {
      method: "POST",
      signal: request.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: outputTokens(1300, language),
        stream: true,
        system: [
          {
            type: "text",
            text: `${DEMO_SYSTEM}${langInstruction ? `\n\n${langInstruction}` : ""}`,
            cache_control: { type: "ephemeral" },
          },
        ],
        messages: [
          {
            role: "user",
            content: `Build the demo study pack from this source material.\n\nSOURCE MATERIAL:\n${notes}`,
          },
        ],
      }),
      // Always streams, so the deadline only has to cover reaching the model.
      // A visitor who has waited 45 seconds on a public demo without seeing a
      // single character has already left; the refund below is the point.
    }, AI_DEADLINE_MS, { until: "headers" });

    // Upstream refused before generating: no tokens billed, so no demo spent.
    // A stream that starts and then dies is a different case and stays counted.
    if (!anthropicRes.ok || !anthropicRes.body) {
      console.error("[try] anthropic refused:", anthropicRes.status);
      await refundDemo(claim.attemptId);
      return Response.json(
        { error: "Generation failed — please try again.", code: "ai_unavailable" },
        { status: 502 },
      );
    }

    // Re-emit the model's JSONL text deltas as a plain stream, mirroring
    // /api/generate's streaming contract so the client parser is identical.
    const upstream = anthropicRes.body.getReader();
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let sseBuf = "";
        try {
          for (;;) {
            // A provider that goes quiet after handing over its headers is the
            // one hang `until: "headers"` above deliberately doesn't cover.
            const { done, value } = await readWithStallDeadline(upstream);
            if (done) break;
            sseBuf += decoder.decode(value, { stream: true });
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
                }
              } catch {
                // ignore keepalives / non-JSON lines
              }
            }
          }
        } catch {
          // close gracefully — the client treats empty output as a failure
        } finally {
          controller.close();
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
  } catch (error) {
    // Reached before the stream is handed back, so nothing was generated.
    console.error("[try]", error);
    await refundDemo(claim.attemptId);
    return Response.json(
      { error: "Something went wrong — please try again.", code: "server_error" },
      { status: 500 }
    );
  }
}
