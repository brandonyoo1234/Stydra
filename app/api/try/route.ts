/**
 * PUBLIC, UNAUTHENTICATED demo generation for the /try landing funnel.
 *
 * This is the only route in the app that spends Anthropic tokens without a
 * signed-in user, so it is deliberately the most constrained one:
 *   - The pack generator's own model (AI_GENERATE_MODEL), so the demo shows
 *     the cards the product actually writes. It was Haiku, which made the page
 *     the adverts buy a showcase for the cheap output. Timed 2026-09-18 on a
 *     170-word paste, one streamed call each: Haiku first card 2.0s / six in
 *     4.6s; Sonnet 3.5s / six in 8.6s — inside the 15s the page can afford,
 *     about a cent for a typical English demo (two to three in Sinhala), and
 *     at most about seven cents (see the max_tokens cap below).
 *   - Title + 6 flashcards only, small max_tokens, input truncated.
 *   - ONE demo per visitor ever, hourly and daily ceilings per IP, AND a
 *     global daily ceiling, so a script can't drain the API budget. Requires
 *     db/anon-try.sql. After signup the demo is never charged against the
 *     free plan's packs — see claimAnonPack.
 *   - It FAILS CLOSED, as the signed-in model routes now do too (see
 *     `usageUnavailable` in lib/rate-limit.ts) — an unmetered public AI
 *     endpoint is a billing incident waiting to happen.
 *
 * The attempt is logged BEFORE the model call, so a crash mid-generation still
 * counts — otherwise the cap is trivially bypassed by hanging up early. But it
 * is refunded on the paths where we know for certain nothing was spent: a
 * rejected body, a missing key, an upstream that refused the request. Those
 * cost Anthropic nothing, so charging a visitor's one demo for them only ever
 * burns a real person's demo. There's no exploit in it either — to move the
 * counter back you have to make requests that cost us nothing to begin with.
 *
 * A call that never came back is not one of those. `anthropicFetch` reports a
 * deadline, and a caller who hung up, as a 504, and neither says whether the
 * provider wrote the answer we stopped waiting for — while hanging up is
 * something any script can do on every request. That attempt is released, as
 * below, never refunded: `mayHaveBilled` in lib/ai-billed.ts is the fork, the
 * one /api/generate and /api/try/photo already stand on.
 *
 * A stream that opened and then delivered no card is the one case that is
 * neither: it cost tokens, so it cannot be refunded, and it gave the visitor
 * nothing, so charging their one lifetime demo for it means the retry they are
 * invited to make is answered with "you have already used your free demo
 * pack". That one is *released* rather than refunded — `releaseDemo` in
 * lib/anon-quota.ts drops the row out of the lifetime count and leaves it in
 * both spend ceilings. See the stream below.
 *
 * Delivered, not written. Those came apart once: the release was decided on
 * what the relay had emitted, which is true of a card handed to a socket that
 * had already gone — the exact webview suspension the release was written for,
 * arriving one card too late to be caught.
 *
 * Finished, not closed. A provider that runs out of capacity after the 200
 * ends the stream the way a finished pack does, so four cards used to arrive
 * on /try as the whole demo, spent. The route now says so with STOPPED_LINE,
 * the page answers it as it answers a dropped connection — "please try again
 * in a moment" under the cards that did arrive — and the demo is released so
 * that invitation is one the cap will honour. See `stopped` below.
 */
import { anthropicFetch, AI_DEADLINE_MS, AI_GENERATE_MODEL } from "@/lib/ai-error";
import { mayHaveBilled } from "@/lib/ai-billed";
import { aiPaused, aiPausedResponse } from "@/lib/ai-budget";
import { coerceLocale, languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import { claimDemo, clientIp, hashIp, refundDemo, releaseDemo } from "@/lib/anon-quota";
import { anonIdentity, capIdForLog } from "@/lib/anon-cookie";
import { adminClient } from "@/lib/supabase-admin";
import { requestConsent } from "@/lib/request-consent";
import { TRY_MAX_CHARS, demoExcerpt, demoTooShort } from "@/lib/demo-limits";
import { checkTopic } from "@/lib/input-limits";
import {
  TOPIC_IS_THE_MATERIAL,
  TOPIC_LEVEL,
  TOPIC_NO_COUNTERFACTUALS,
  TOPIC_ON_THE_TOPIC,
  TOPIC_TEXTBOOK_FACTS,
  TOPIC_TRUE_AS_WORDED,
  TOPIC_UNCLEAR,
  TOPIC_WHY_AND_HOW,
} from "@/lib/topic-grounding";
import { relayTextDeltas } from "@/lib/sse-relay";
import { logAnthropicUsage } from "@/lib/ai-usage";
import { STOPPED_LINE, isKeptItem } from "@/lib/pack-stream";
import { matchSampleNotes, samplePackLocale } from "@/lib/sample-match";
import type { Locale } from "@/lib/i18n/config";
import { demoPack } from "@/lib/demo-pack";

const DEMO_SYSTEM = `You are an elite study coach. From the student's source material, produce a SHORT demo study pack: a title and exactly 6 flashcards.

Card quality bar:
- Each card tests exactly ONE idea. Never staple two concepts together.
- One question, one answer: never ask two things in one card ("What is X, and why…?"), and a fill-in-the-blank card has exactly one ___. No two cards ask for the same answer.
- Favour understanding over rote recall: "why", "how", "what happens if", "how does X differ from Y".
- Answers are self-contained and correct — 1-2 sentences, no hedging, no "see above".
- Spread the cards across the WHOLE material, not just the opening lines.
- A long document arrives as an excerpt: its opening, a slice from the middle and its ending, joined by a line reading [...]. Where you see that line, material has been cut out. Build cards only from what is actually in front of you, never from what you think the gap contained, and never mention the cut.
- Every answer, and any reason you add to it, is stated in the material or follows directly from it. Add no outside facts, names, dates or motives, even true ones. Build the "why" and "how" cards on the causes and contrasts the material itself gives.
- If the material is short, thin or off-topic, still build the best honest pack you can: ask about what is there from different angles rather than repeating a card or reaching past it.

Language: unless a language requirement follows below, write the title, questions and answers in the language the source material is written in. Notes in Spanish get a Spanish pack; do not switch to English on your own.

Emit the pack as newline-delimited JSON (JSONL): exactly ONE complete single-line JSON object per line and NOTHING else — no array brackets, no markdown fences, no commentary, no blank lines.

Emit in EXACTLY this order:
1. {"t":"title","title":"Short clean topic name (2-5 words)"}
2. Then 6 of: {"t":"card","question":"A single specific retrieval question?","answer":"A tight correct answer."}

Do not pretty-print. Start streaming immediately with the title line.`;

/**
 * The three lines of DEMO_SYSTEM that are about pasted notes, by how each one
 * starts: the `[...]` excerpt line, the grounding line ("Add no outside
 * facts"), and what to do with thin material.
 *
 * A visitor who typed a topic has no notes, and the grounding line would tell
 * the model to build six cards out of the few words it was given. So a topic
 * press swaps exactly these three for DEMO_TOPIC_RULES and keeps every other
 * line of the prompt word for word. The card quality bar, the language pin and
 * the stream contract are the same for both, because it is the same demo.
 */
const NOTES_ONLY_LINES = [
  "- A long document arrives as an excerpt:",
  "- Every answer, and any reason you add to it,",
  "- If the material is short, thin or off-topic,",
];

/**
 * What a topic press is told in their place: /api/generate's topic rules, read
 * from lib/topic-grounding.ts so the two routes cannot drift apart on them.
 * Every sentence but two is shared, and both of those are about study steps,
 * which a demo does not have. /api/generate names a broad topic's core "in the
 * first study step", so the last bullet here says it for six cards.
 *
 * TOPIC_TRUE_AS_WORDED rides the textbook-facts bullet. It came here first,
 * after the demo's first live World War I pack opened on the alliance myth,
 * and /api/generate took it after a live check of its own. That pack has a
 * study guide as well, and the myth moved into it, so the paying route also
 * reads TOPIC_TRUE_IN_STEPS. A demo is cards only and does not. Their
 * docblocks have the runs on both routes.
 *
 * The first bullet also says what "the material" means from here on. That is
 * what keeps the lines around this block true without rewriting them: "the
 * student's source material", "the WHOLE material" and "the language the
 * source material is written in" all now mean the topic.
 */
const DEMO_TOPIC_RULES = [
  `- ${TOPIC_IS_THE_MATERIAL} ${TOPIC_LEVEL}`,
  `- ${TOPIC_TEXTBOOK_FACTS} ${TOPIC_TRUE_AS_WORDED}`,
  `- ${TOPIC_ON_THE_TOPIC}`,
  `- ${TOPIC_NO_COUNTERFACTUALS} ${TOPIC_WHY_AND_HOW}`,
  `- If the topic is too broad for six cards, cover its core. ${TOPIC_UNCLEAR}`,
];

/**
 * A system prompt with its notes-only lines swapped for the topic rules, and
 * the notes-only lines it could not find.
 *
 * It never throws. It used to, at load, when the three lines were not where it
 * expected them, so that a rewording would fail every test that imports this
 * file. But this file is the notes demo too: a throw at load took down every
 * press, notes included, on the page every advert pays for, over a prompt the
 * notes press never reads. So:
 *
 *   - every line that starts like a notes-only line is dropped, wherever it
 *     sits, and the topic rules go where the first of them was. With the
 *     three together, as they are, that is the swap in place and nothing else;
 *   - with none of them found, the rules go under the last bullet, so a topic
 *     press still hears them;
 *   - `missing` names each line it did not find. The route says so in the log
 *     at load, and tests/try-topic-copy.test.ts fails on it, which is where a
 *     rewording is caught now: in a test, not in front of a visitor.
 *
 * A reworded line it cannot recognise stays in the topic prompt — that is the
 * degraded case, and the test above is what keeps it from shipping.
 */
export function forATopic(system: string): { text: string; missing: string[] } {
  const lines = system.split("\n");
  const notesOnly = (line: string) => NOTES_ONLY_LINES.some((start) => line.startsWith(start));
  const missing = NOTES_ONLY_LINES.filter((start) => !lines.some((line) => line.startsWith(start)));
  // Every line before the first notes-only one is kept, so its index is the
  // same in `kept`.
  const first = lines.findIndex(notesOnly);
  const kept = lines.filter((line) => !notesOnly(line));
  const lastBullet = kept.findLastIndex((line) => line.startsWith("- "));
  const at = first >= 0 ? first : lastBullet >= 0 ? lastBullet + 1 : kept.length;
  return { text: [...kept.slice(0, at), ...DEMO_TOPIC_RULES, ...kept.slice(at)].join("\n"), missing };
}

const DEMO_TOPIC = forATopic(DEMO_SYSTEM);
if (DEMO_TOPIC.missing.length > 0) {
  console.error(
    `[api/try] the topic prompt was built without finding ${DEMO_TOPIC.missing.length} of DEMO_SYSTEM's notes-only lines; notes presses are unaffected`,
  );
}
const DEMO_TOPIC_SYSTEM = DEMO_TOPIC.text;

/**
 * What a demo is built from. The notes are given as the route hands them to
 * the model, which is after `demoExcerpt`; a topic is given trimmed. Never
 * both: the route has refused that before it gets here.
 */
export type TryInput =
  | { notes: string; topic?: undefined; language: unknown }
  | { topic: string; notes?: undefined; language: unknown };

/**
 * The request body /api/try sends to the provider, as the exact string.
 *
 * It is a pure function for the same reason `buildGenerateRequest` is: the
 * tests read the bytes production sends without standing up the route, and
 * the live quality check sends this body rather than a copy of the prompt.
 *
 * A topic changes two things and nothing else. The three notes-only lines of
 * the system prompt are swapped, and the user turn says the student has no
 * notes, the way /api/generate's topic turn does. The model, the budget, the
 * stream, the language instruction and the six-card contract are the same as
 * a notes press. The topic reaches the model as typed, with no escaping the
 * notes path doesn't have either.
 */
export function buildTryRequest(input: TryInput): string {
  const { language } = input;
  const langInstruction = languageInstruction(language);
  return JSON.stringify({
    model: AI_GENERATE_MODEL,
    // Capped because `language` comes from an anonymous body: uncapped, 'si'
    // allows 5,070 tokens (~$0.10 a demo with the heaviest input the excerpt
    // lets through, ~$51/day at 500). A real six-card Sinhala demo measured
    // 1,015 tokens on the sample notes and 1,456 on a 7,500-character
    // English lecture (2026-09-25), so 3,000 is 2x headroom over the longer
    // and bounds the ceiling at ~$0.07. Only si and hi are affected.
    max_tokens: Math.min(outputTokens(1300, language), 3000),
    stream: true,
    system: [
      {
        type: "text",
        // Written out twice rather than chosen into a variable first, so both
        // forms show the order: the language requirement comes last in each.
        text: input.topic === undefined
          ? `${DEMO_SYSTEM}${langInstruction ? `\n\n${langInstruction}` : ""}`
          : `${DEMO_TOPIC_SYSTEM}${langInstruction ? `\n\n${langInstruction}` : ""}`,
        // Inert, and kept anyway. DEMO_SYSTEM is 2,091 characters, which
        // the provider counts as 519 tokens, and 609 with a language
        // instruction appended (measured 2026-09-24), against a
        // 1,024-token minimum cacheable prefix, so there is no entry here
        // to read. Unlike /api/generate's block, which a non-English pack
        // now takes past the line, this one is not close to it. It is left
        // in place because a marker on a prompt too short to cache costs
        // nothing, and because the prompt is the thing likely to grow.
        // What nobody should do is budget a saving from it: `cache_read`
        // on this route's `[usage]` line is what would show one, and see
        // lib/ai-usage.ts for why that field is on the line at all.
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [
      input.topic === undefined
        ? {
            role: "user",
            content: `Build the demo study pack from this source material.\n\nSOURCE MATERIAL:\n${input.notes}`,
          }
        : {
            role: "user",
            content: `Build the demo study pack for this topic.\n\nThe student has no notes; they are studying this topic.\n\nTOPIC:\n${input.topic}`,
          },
    ],
  });
}

/**
 * The most bytes a demo request may declare before it is read at all.
 *
 * `TRY_MAX_CHARS` is the ceiling on what the model sees, and `demoExcerpt` in
 * `POST` enforces it — but that runs after `request.json()`, by which
 * point the whole body has been buffered and parsed, however large it was. A
 * multi-megabyte paste, or a script posting one in a loop, costs this function
 * memory and time before it costs the sender so much as a refused demo. The
 * `content-length` header is the one thing readable before any of that, so it
 * is checked first, and an oversized body is refused for the price of a
 * header.
 *
 * The bound is generous on purpose. It is not the character cap in bytes; it
 * is the point past which a body has stopped being notes. Up to it the excerpt
 * keeps doing what it does today — a long paste is sampled down to what the
 * demo reads — and nothing a student pastes out of a document comes near it.
 * Past it, the 413 wears `payload_too_large`, which the client already knows
 * how to say in every locale.
 *
 * A missing or unreadable header is not treated as oversized. Every browser
 * sends one for a string body, the platform's own request-body limit still
 * stands behind this, and refusing on absence would refuse nothing that
 * matters and possibly someone who does.
 */
const MAX_BODY_BYTES = TRY_MAX_CHARS * 32;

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
  // The daily one on the address is worn the same way, for the same reason.
  if (claim.status === "global_limit" || claim.status === "ip_velocity" || claim.status === "ip_daily") {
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
  ip_daily: "demo_ip_daily",
  unavailable: "demo_unavailable",
};

async function logRefusal(status: string, capId: string | null, request: Request): Promise<void> {
  try {
    const refusalCode = REFUSAL_CODE[status] ?? status;
    // The row carries a hash of the cap cookie, which is one browser's for as
    // long as it keeps the cookie. /privacy says the event log records nothing
    // for a visitor who has not agreed, and the browser's own events are held
    // to that by /api/events; this row is written here, where no client code
    // can decline to send it, so the same question is asked of the same three
    // things the request itself carries. See lib/request-consent.ts.
    //
    // Without consent the refusal is still worth knowing about: caps that turn
    // everybody away are an outage. So it goes to the server log as the code
    // alone, with no cap id and no address, which says that it happened and
    // nothing about to whom.
    if (requestConsent(request) !== "granted") {
      console.warn("[try] demo refused, not logged without consent:", refusalCode);
      return;
    }
    const db = adminClient("try-refusal");
    if (!db) return;
    const { error } = await db.from("funnel_events").insert({
      event: "demo_refused",
      path: "/try",
      anon_id: capIdForLog(capId),
      refusal_code: refusalCode,
    });
    if (error) console.error("[try] refusal not logged:", error.code, error.message);
  } catch (error) {
    console.error("[try] refusal not logged:", error);
  }
}

/** How many cards a demo is — DEMO_SYSTEM's "exactly 6", and the page's DEMO_CARDS. */
const SAMPLE_CARDS = 6;

/**
 * The demo for the sample notes, without the model: the title line and six
 * card lines of the pack lib/demo-packs already holds for those paragraphs, in
 * the JSONL the page reads a real run in (see `emit` in the stream below).
 *
 * The page answers its own "Use sample notes" button from the same pack and
 * never calls this route for it. What reaches here is the same text arriving
 * another way — pasted with a phone's line breaks, copied from another
 * locale's page, sent by a bundle older than the page's matcher — and each of
 * those was a full generation of paragraphs we wrote, answered by a deck we
 * already had. It spends nothing, so it claims nothing: no demo row, no cap
 * cookie, and the visitor's one demo is still theirs for their own notes.
 *
 * In the language the model would have written: see samplePackLocale.
 */
export async function samplePackBody(notesLocale: Locale, pageLanguage: unknown): Promise<string> {
  const pack = await demoPack(samplePackLocale(notesLocale, coerceLocale(pageLanguage)));
  const lines = [
    JSON.stringify({ t: "title", title: pack.title }),
    ...pack.flashcards
      .slice(0, SAMPLE_CARDS)
      .map((card) => JSON.stringify({ t: "card", question: card.question, answer: card.answer })),
  ];
  return lines.join("\n") + "\n";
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
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return Response.json(
      { error: "That is far more than the demo reads. Paste a shorter section.", code: "payload_too_large" },
      { status: 413 },
    );
  }
  let input: TryInput;
  try {
    const body = await request.json();
    const raw = body?.notes;
    const topic = body?.topic;
    // Notes or a topic, under the rule /api/generate holds: a body carrying
    // both is refused, not picked from, before a demo is spent on it. The page
    // never sends both, so only a script meets this, and it is a 400 like
    // every other body this route won't build from. A body with neither falls
    // through to the notes check, which already says there was nothing to read.
    if (raw !== undefined && topic !== undefined) {
      return Response.json(
        { error: "Send notes or a topic, not both.", code: "bad_request" },
        { status: 400 },
      );
    }
    if (topic !== undefined) {
      // The signed-in route's own check, so a topic /try takes is a topic
      // /upload takes: 2 to 200 characters once trimmed, refused with
      // `topic_length` and both bounds. There is no excerpt, because the
      // ceiling is 200 characters.
      const unfit = checkTopic(topic);
      if (unfit) return unfit;
      input = { topic: String(topic).trim(), language: body?.language };
    } else {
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
      // The sample notes, however they were pasted, are answered from the
      // pack we already hold — before the cap, because nothing is spent.
      // Exact after normalisation and confirmed against the real text, so a
      // one-word change is the visitor's own notes and goes on to the model.
      const sampleLocale = await matchSampleNotes(raw);
      if (sampleLocale) {
        return new Response(await samplePackBody(sampleLocale, body?.language), {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
          },
        });
      }
      // Not `raw.slice(0, TRY_MAX_CHARS)`: a head-only cut made the prompt's
      // "spread the cards across the WHOLE material" a lie about the input, and
      // the visitor read the result as the product ignoring their material. See
      // demoExcerpt in lib/demo-limits.ts, and the [...] line in DEMO_SYSTEM
      // above, which is what stops the model narrating across the gap.
      input = { notes: demoExcerpt(raw), language: body?.language };
    }
  } catch {
    return Response.json(
      { error: "Paste some notes first.", code: "demo_empty" },
      { status: 400 },
    );
  }

  // The owner's switch (lib/ai-budget.ts), after everything that costs nothing
  // has been answered and before the visitor's one demo is claimed: a paused
  // demo spends no attempt and asks no model.
  if (aiPaused()) return aiPausedResponse("api/try");

  // The cap's identity, minted here if the visitor arrived without one. With
  // ANON_COOKIE_SECRET unset this is `{ id: null, setCookie: null }`, nothing
  // below it changes, and no Set-Cookie is written — the same route as before.
  const identity = anonIdentity(request);

  const claim = await claimDemo(hashIp(clientIp(request)), identity.id);
  if (claim.status !== "ok") {
    // Awaited, because the alternative on this runtime is a write that never
    // happens: the instance can be frozen the moment the response is returned.
    // It cannot fail the request — see logRefusal.
    await logRefusal(claim.status, identity.id, request);
    // The cookie rides even on a refusal. A visitor refused by the global
    // ceiling who comes back an hour later should be the same visitor, not a
    // new one holding a fresh lifetime allowance.
    return withCookie(refuse(claim), identity.setCookie);
  }

  // Whether the provider has been sent this request. Read by the catch.
  let asked = false;

  try {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      await refundDemo(claim.attemptId);
      return withCookie(Response.json(
        { error: "The demo is temporarily unavailable.", code: "demo_unavailable" },
        { status: 503 },
      ), identity.setCookie);
    }

    asked = true;
    const anthropicRes = await anthropicFetch("try", {
      method: "POST",
      signal: request.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: buildTryRequest(input),
      // Always streams, so the deadline only has to cover reaching the model.
      // A visitor who has waited 45 seconds on a public demo without seeing a
      // single character has already left; getting their demo back is the point.
    }, AI_DEADLINE_MS, { until: "headers" });

    // No stream to hand back, and two different reasons for it.
    //
    // Upstream refused before generating — an expired key, an overload, a
    // request it would not take: no tokens billed, so no demo spent, and the
    // row is deleted.
    //
    // Or the call never came back (504), or it came back 2xx with no body to
    // read. The provider may have written and billed that answer, and a caller
    // produces the first at will by dropping the socket, so deleting the row
    // made this an unmetered model call: neither the hourly nor the daily
    // ceiling on the address ever saw it, nor the day's global one. Released
    // instead — the visitor's id comes off the row so their own retry is not
    // refused as "demo used", and the row stays on every spend ceiling.
    //
    // A stream that starts and then dies is a third case and is settled below.
    if (!anthropicRes.ok || !anthropicRes.body) {
      // The handback comes first, so a body that is slow to arrive can never
      // cost the visitor their demo. Then the body goes in the log line with
      // the status. On 2026-09-24 production AI was down for about five hours,
      // and all this line recorded was `400`. The reason, an empty credit
      // balance, was in the body, and the body was never logged. Nothing after
      // this branch reads the body, and what the visitor gets back is unchanged.
      const billed = mayHaveBilled(anthropicRes);
      if (billed) {
        await releaseDemo(claim.attemptId, identity.id);
      } else {
        await refundDemo(claim.attemptId);
      }
      const detail = await anthropicRes.text().catch(() => "<unreadable body>");
      console.error("[try] anthropic refused:", anthropicRes.status, detail.slice(0, 500),
        billed ? "(attempt kept: the call may have been billed)" : "(attempt refunded)");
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
        /**
         * Whether the response stream was cancelled while there was still pack
         * to send — the visitor's end of the socket going away.
         *
         * `kept` below is the other half of the question and cannot answer this
         * one: it is computed from the text handed to `emit`, so what it proves
         * is that we *wrote* a usable card, not that anybody received it. The
         * case the release exists for is named in lib/anon-quota.ts — "iOS
         * suspended the backgrounded Instagram webview mid-flight" — and it is
         * only caught by `kept` when the suspension beats the first card. One
         * card in, and the demo was spent on a pack that went nowhere.
         *
         * `enqueue` throwing is the runtime saying the stream has been
         * cancelled, which is the one thing here that is evidence rather than
         * inference. Recorded and rethrown, and the rethrow is what stops the
         * spend: the relay takes a throwing `emit` as the end of its read loop
         * and cancels the provider's body, so the model stops writing a demo
         * nobody will see. Until the relay did that, this sentence claimed it
         * and the throw was swallowed with the keepalives — the rest of the
         * pack was read, and paid for, into a socket that had gone.
         *
         * Deliberately NOT `request.signal.aborted`. That is also true of a
         * visitor who received the whole pack and then closed the tab, so
         * releasing on it would be a demo anyone can have as many times as they
         * like — read the stream, hang up, repeat. This flag can only be set
         * while text we had not sent yet was going nowhere.
         */
        let lost = false;
        // The status line went out at 200 before a token arrived, so this is
        // the only place left that knows whether the visitor got a pack. What
        // counts as one is the screen's definition, not the socket's:
        // `isKeptItem` is the same predicate /api/generate hands the relay,
        // and it accepts exactly what the browser's `coerceCard` will keep —
        // so `kept` is false on precisely the streams the page answers with
        // "that didn't work, please try again".
        const { kept, finished, upstreamError, usage, model } = await relayTextDeltas(
          upstream,
          (text) => {
            try {
              controller.enqueue(encoder.encode(text));
            } catch (error) {
              lost = true;
              throw error;
            }
          },
          isKeptItem,
        );
        // What the demo cost, once, on the way out. The whole economics of this
        // route is one assumption — how much a stranger pastes — and this is
        // the only place that ever knows. lib/ai-usage.ts has the rest.
        logAnthropicUsage("try", model, usage);
        /**
         * The provider stopped before the model did — an error event after the
         * 200, a dropped socket, a stall — while the visitor was still reading.
         *
         * Closing here with nothing said is what showed four cards as the
         * finished demo. Said in-band, as /api/generate says it, for the
         * reasons at STOPPED_LINE: erroring the stream would drop the last
         * cards it had queued.
         *
         * Neither half of the "still reading" is decoration. `lost` means the
         * relay stopped because our own write threw, so the provider never got
         * the chance to finish; that is the visitor going, and it is released
         * on its own term below. `request.signal` is what cut the provider off
         * when they closed the tab, and without it here a visitor who reads
         * five cards and hangs up would have their demo back every time — the
         * lever the note on `lost` refuses. A provider running out of capacity
         * is not something a visitor can cause, and hanging up is.
         */
        const stopped = !finished && !lost && !request.signal.aborted;
        if (stopped) {
          // The type only, never the sentence beside it — see `upstreamError`.
          console.error("[try] the stream ended before message_stop:", upstreamError ?? "no error event");
          try {
            controller.enqueue(encoder.encode(STOPPED_LINE));
          } catch {
            // Cancelled since the relay's last write. Nobody left to tell, and
            // the release below doesn't wait on this line having arrived.
          }
        }
        // Released, not refunded, and the difference is the whole of the old
        // objection here. "Refund me when the output was empty" *is* the lever
        // an abuser pulls, because a refund deletes the row and the row is
        // also both spend ceilings. This clears the lifetime identity off it
        // and nothing else: the visitor may try again, while the hourly
        // and daily per-IP ceilings and the global daily ceiling still count
        // the tokens this attempt spent. A script looping on empty output gets
        // its demo back and still runs out of road at IP_PER_HOUR.
        //
        // Awaited before the close, not after it: this runtime can freeze the
        // instance the moment the response ends, and a write that never lands
        // leaves the visitor holding the refusal this exists to prevent. It
        // costs the failure path one round trip and the success path nothing.
        //
        // Three ways to have not got the pack, and the same answer to all of
        // them: the model never wrote one, it wrote one into a connection that
        // had already gone, or the provider stopped it partway and the page is
        // about to say "please try again" under what did arrive. Releasing on
        // the second and third costs no more than releasing on the first —
        // `releaseDemo` clears the lifetime identity and leaves the row, so the
        // hourly per-IP ceiling and the global daily ceiling still count every
        // token this attempt spent.
        if (!kept || lost || stopped) await releaseDemo(claim.attemptId, identity.id);
        try {
          controller.close();
        } catch {
          // Already cancelled — that is what `lost` is. Nothing to close, and
          // nobody left to tell about it.
        }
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
    // Reached before the stream is handed back, so the visitor got nothing.
    // Whether anything was *spent* turns on which side of the provider call
    // the throw came from: before it, nothing was, and the attempt goes back
    // whole; after it, a request went out that may have been answered and
    // billed, so the row stays on the ceilings and only the visitor's own
    // retry is given back. `anthropicFetch` reports its own failures as a
    // status rather than throwing, so the second half is a throw on the way
    // from a provider answer to the stream — rare, and never free.
    console.error("[try]", error);
    if (asked) {
      await releaseDemo(claim.attemptId, identity.id);
    } else {
      await refundDemo(claim.attemptId);
    }
    return withCookie(Response.json(
      { error: "Something went wrong — please try again.", code: "server_error" },
      { status: 500 }
    ), identity.setCookie);
  }
}
