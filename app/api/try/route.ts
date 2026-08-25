/**
 * PUBLIC, UNAUTHENTICATED demo generation for the /try landing funnel.
 *
 * This is the only route in the app that spends Anthropic tokens without a
 * signed-in user, so it is deliberately the most constrained one:
 *   - Haiku (not Sonnet) — the paid product still generates better packs.
 *   - Title + 6 flashcards only, small max_tokens, input truncated.
 *   - ONE demo per IP ever, AND a global daily ceiling, so a script can't
 *     drain the API budget. Requires db/anon-try.sql. After signup the demo
 *     pack counts toward the free plan's quota — see claimAnonPack.
 *   - It FAILS CLOSED. Every other route in this app fails open so a limiter
 *     hiccup never blocks a paying customer; here the opposite is correct —
 *     an unmetered public AI endpoint is a billing incident waiting to happen.
 *
 * The attempt is logged BEFORE the model call, so a crash mid-generation still
 * counts — otherwise the cap is trivially bypassed by hanging up early. But it
 * is refunded on the paths where we know for certain nothing was spent: a
 * rejected body, a missing key, an upstream that refused the request. Those
 * cost Anthropic nothing, so charging a visitor's one demo for them only ever
 * burns a real person's demo. There's no exploit in it either — to move the
 * counter back you have to make requests that cost us nothing to begin with.
 */
import { anthropicFetch, AI_DEADLINE_MS, AI_MODEL } from "@/lib/ai-error";
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import { claimDemo, clientIp, hashIp, refundDemo } from "@/lib/anon-quota";
import { anonIdentity, capIdForLog } from "@/lib/anon-cookie";
import { adminClient } from "@/lib/supabase-admin";
import { TRY_MAX_CHARS, demoTooShort } from "@/lib/demo-limits";
import { relayTextDeltas } from "@/lib/sse-relay";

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
  // The hourly ceiling on one address wears the global sentence, not the
  // per-visitor one. The person it catches is usually behind the same carrier
  // NAT as whoever is bursting, and telling them they have already used a demo
  // they have never seen is the sentence this whole change exists to stop
  // showing. "A limit was reached" is true and does not accuse them of
  // anything. Which limit it actually was is in funnel_events; see
  // `logRefusal` below.
  if (claim.status === "global_limit" || claim.status === "ip_velocity") {
    return Response.json(
      {
        error: "The free demo has hit today's limit. Create a free account to keep going — it's still free.",
        code: "demo_day_global",
      },
      { status: 429 },
    );
  }
  if (claim.status === "ip_limit") {
    // No `vars`: the cap is exactly one and the sentence is built on the
    // singular, in all ten languages. See ANON_PACKS_PER_IP.
    return Response.json(
      {
        error: "You've already used your free demo pack. Create a free account to keep building — it's still free, no card needed.",
        code: "demo_ip_used",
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

/**
 * The refusal, in our own table, with which refusal it was.
 *
 * The browser logs its own `demo_refused` event from /try, and that row
 * carries the JS-readable `stydra_anon` id. This one carries a hash of the
 * HttpOnly cap cookie, which is the identity the refusal was actually decided
 * on — the two are deliberately different ids (lib/anon-cookie.ts), and the
 * reason both rows exist is that only this one can answer "is the cap turning
 * paid clicks away, and whose?".
 *
 * **Fail-soft, inside a route that fails closed.** That inversion is on
 * purpose and it is narrow: this runs after the refusal has already been
 * decided and it cannot change it. Nothing here is allowed to throw, take
 * long, or stand between a visitor and the sentence they are about to read.
 */
const REFUSAL_CODE: Record<string, string> = {
  global_limit: "demo_day_global",
  ip_limit: "demo_ip_used",
  ip_velocity: "demo_ip_velocity",
  unavailable: "demo_unavailable",
};

async function logRefusal(status: string, capId: string | null): Promise<void> {
  try {
    const db = adminClient("try-refusal");
    if (!db) return;
    const { error } = await db.from("funnel_events").insert({
      event: "demo_refused",
      path: "/try",
      anon_id: capIdForLog(capId),
      refusal_code: REFUSAL_CODE[status] ?? status,
    });
    if (error) console.error("[try] refusal not logged:", error.code, error.message);
  } catch (error) {
    console.error("[try] refusal not logged:", error);
  }
}

/** Attach the freshly minted cap cookie, when there is one to attach. */
function withCookie(response: Response, setCookie: string | null): Response {
  if (setCookie) response.headers.append("set-cookie", setCookie);
  return response;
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
    if (demoTooShort(raw)) {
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

  // The cap's identity, minted here if the visitor arrived without one. With
  // ANON_COOKIE_SECRET unset this is `{ id: null, setCookie: null }`, nothing
  // below it changes, and no Set-Cookie is written — the same route as before.
  const identity = anonIdentity(request);

  const claim = await claimDemo(hashIp(clientIp(request)), identity.id);
  if (claim.status !== "ok") {
    // Awaited, because the alternative on this runtime is a write that never
    // happens: the instance can be frozen the moment the response is returned.
    // It cannot fail the request — see logRefusal.
    await logRefusal(claim.status, identity.id);
    // The cookie rides even on a refusal. A visitor refused by the global
    // ceiling who comes back an hour later should be the same visitor, not a
    // new one holding a fresh lifetime allowance.
    return withCookie(refuse(claim), identity.setCookie);
  }

  try {
    const langInstruction = languageInstruction(language);

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      await refundDemo(claim.attemptId);
      return withCookie(Response.json(
        { error: "The demo is temporarily unavailable.", code: "demo_unavailable" },
        { status: 503 },
      ), identity.setCookie);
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
      return withCookie(Response.json(
        { error: "Generation failed — please try again.", code: "ai_unavailable" },
        { status: 502 },
      ), identity.setCookie);
    }

    // Re-emit the model's JSONL text deltas as a plain stream, mirroring
    // /api/generate's streaming contract so the client parser is identical.
    const upstream = anthropicRes.body.getReader();
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        // No `keeps`, deliberately, and no refund after it: the line above says
        // a demo that starts and then dies stays counted. The quota here is an
        // abuse ceiling on an unauthenticated route paid for out of the API
        // budget, and "refund me when the output was empty" is the lever an
        // abuser pulls. /api/generate is the opposite case — a signed-in
        // student's monthly pack — and passes its rule in.
        await relayTextDeltas(upstream, (text) => controller.enqueue(encoder.encode(text)));
        controller.close();
      },
    });

    return withCookie(new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    }), identity.setCookie);
  } catch (error) {
    // Reached before the stream is handed back, so nothing was generated.
    console.error("[try]", error);
    await refundDemo(claim.attemptId);
    return withCookie(Response.json(
      { error: "Something went wrong — please try again.", code: "server_error" },
      { status: 500 }
    ), identity.setCookie);
  }
}
