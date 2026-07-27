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
import { createClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { languageInstruction } from "@/lib/i18n/content-language";

const MAX_INPUT_CHARS = 6000;
const PER_IP_PER_DAY = 3;
const GLOBAL_PER_DAY = 200;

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

/** First hop in x-forwarded-for is the real client on Vercel. */
function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function hashIp(ip: string): string {
  // Salted so the table never holds a reversible IP. The salt is stable per
  // deployment; ANON_IP_SALT is optional but recommended.
  const salt = process.env.ANON_IP_SALT ?? "stydra-anon-try";
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

type LimitResult = { ok: true; attemptId: number | null } | { ok: false; response: Response };

async function checkAndLogQuota(request: Request): Promise<LimitResult> {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;

  // Fail closed: with no way to meter, we don't spend.
  if (!serviceKey || !url) {
    // Every visitor to the top of the funnel now sees "temporarily
    // unavailable". Say why in the log — this one is a missing environment
    // variable, which looks identical from the outside to a missing table.
    console.error(
      "[try] no metering credentials — demo disabled:",
      !url ? "NEXT_PUBLIC_SUPABASE_URL" : "SUPABASE_SERVICE_ROLE_KEY",
      "is not set",
    );
    return {
      ok: false,
      response: Response.json(
        { error: "The demo is temporarily unavailable. Create a free account to build a pack." },
        { status: 503 },
      ),
    };
  }

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const ipHash = hashIp(clientIp(request));

  try {
    const [{ count: ipCount, error: ipErr }, { count: globalCount, error: globalErr }] =
      await Promise.all([
        supabase
          .from("anon_try_usage")
          .select("id", { count: "exact", head: true })
          .eq("ip_hash", ipHash)
          .gte("created_at", dayAgo),
        supabase
          .from("anon_try_usage")
          .select("id", { count: "exact", head: true })
          .gte("created_at", dayAgo),
      ]);

    if (ipErr || globalErr) throw ipErr ?? globalErr;

    if ((globalCount ?? 0) >= GLOBAL_PER_DAY) {
      return {
        ok: false,
        response: Response.json(
          { error: "The free demo has hit today's limit. Create a free account to keep going — it's still free." },
          { status: 429 },
        ),
      };
    }

    if ((ipCount ?? 0) >= PER_IP_PER_DAY) {
      return {
        ok: false,
        response: Response.json(
          {
            error: `You've used all ${PER_IP_PER_DAY} free demo packs for today. Create a free account to build more — no card needed.`,
            limitReached: true,
          },
          { status: 429 },
        ),
      };
    }

    // Log before spending, so a crash mid-generation still counts the attempt.
    // This row is the only thing that moves either counter, and supabase-js
    // returns { error } rather than throwing — so an unchecked insert that
    // failed would leave the demo uncapped for this IP and globally, on the one
    // endpoint that spends tokens with no account behind it. Throw to the catch
    // below and refuse, the same as an unreadable count.
    const { data: logged, error: logErr } = await supabase
      .from("anon_try_usage")
      .insert({ ip_hash: ipHash })
      .select("id");
    if (logErr) throw logErr;
    // The id is what makes a refund possible. If the insert somehow came back
    // without one the attempt still counted — that's the safe direction.
    const id = logged?.[0]?.id;
    return { ok: true, attemptId: typeof id === "number" ? id : null };
  } catch (error) {
    // The other way the whole funnel goes dark, and the one that used to be
    // completely silent: no anon_try_usage table (db/anon-try.sql never run),
    // a policy change, Supabase down. Failing closed is right, failing closed
    // without a word is how it stays broken.
    console.error("[try] metering unavailable — demo disabled:", error);
    return {
      ok: false,
      response: Response.json(
        { error: "The demo is temporarily unavailable. Create a free account to build a pack." },
        { status: 503 },
      ),
    };
  }
}

/** Give back an attempt that provably spent nothing. Best effort. */
async function refund(attemptId: number | null): Promise<void> {
  if (attemptId === null) return;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceKey || !url) return;

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await supabase.from("anon_try_usage").delete().eq("id", attemptId);
  // Failing to refund is not a failure of the request — the visitor still gets
  // their error message, just with one demo fewer. Worth knowing about, though:
  // silently it would look like the cap counting attempts nobody made.
  if (error) console.error("[try] couldn't refund attempt", attemptId, error);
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
      return Response.json({ error: "Paste some notes first." }, { status: 400 });
    }
    if (raw.trim().length < 80) {
      return Response.json(
        { error: "Add a bit more material — a paragraph or two works best." },
        { status: 400 },
      );
    }
    notes = raw.slice(0, MAX_INPUT_CHARS);
    language = body?.language;
  } catch {
    return Response.json({ error: "Paste some notes first." }, { status: 400 });
  }

  const quota = await checkAndLogQuota(request);
  if (!quota.ok) return quota.response;

  try {
    const langInstruction = languageInstruction(language);

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      await refund(quota.attemptId);
      return Response.json({ error: "The demo is temporarily unavailable." }, { status: 503 });
    }

    const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 1300,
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
    });

    // Upstream refused before generating: no tokens billed, so no demo spent.
    // A stream that starts and then dies is a different case and stays counted.
    if (!anthropicRes.ok || !anthropicRes.body) {
      console.error("[try] anthropic refused:", anthropicRes.status);
      await refund(quota.attemptId);
      return Response.json({ error: "Generation failed — please try again." }, { status: 502 });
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
            const { done, value } = await upstream.read();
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
    await refund(quota.attemptId);
    return Response.json(
      { error: "Something went wrong — please try again.", code: "server_error" },
      { status: 500 }
    );
  }
}
