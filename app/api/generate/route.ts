import { requireAuth } from "@/lib/auth-api";
import {
  enforceRateLimit,
  enforceGenerateQuota,
  refundRateLimit,
  voidRateLimit,
  callerPlan,
  isFirstFreePack,
} from "@/lib/rate-limit";
import { cardTarget, PLAN_CARDS } from "@/lib/plan";
import { checkText, checkTopic, MAX_NOTES_CHARS } from "@/lib/input-limits";
import { claimAnonPack } from "@/lib/anon-quota";
import { existingAnonId } from "@/lib/anon-cookie";
import { coerceLocale, languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import type { Locale } from "@/lib/i18n/config";
import { matchSampleNotes, samplePackLocale } from "@/lib/sample-match";
import { demoPack } from "@/lib/demo-pack";
import {
  TOPIC_IS_THE_MATERIAL,
  TOPIC_LEVEL,
  TOPIC_NO_COUNTERFACTUALS,
  TOPIC_ON_THE_TOPIC,
  TOPIC_TEXTBOOK_FACTS,
  TOPIC_TRUE_AS_WORDED,
  TOPIC_TRUE_IN_STEPS,
  TOPIC_UNCLEAR,
  TOPIC_WHY_AND_HOW,
} from "@/lib/topic-grounding";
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
import { UNTITLED_PACK } from "@/lib/pack-name";
import { hitCeiling, parseModelJson, proseText } from "@/lib/model-json";
import { STOPPED_LINE, STOPPED_T, TRUNCATED_LINE, TRUNCATED_T, isKeptItem } from "@/lib/pack-stream";
import { relayTextDeltas } from "@/lib/sse-relay";
import { createCardRepairStream, repairCards } from "@/lib/card-repair";
import { logAnthropicUsage } from "@/lib/ai-usage";
import { mayHaveBilled } from "@/lib/ai-billed";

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
- Each card asks exactly ONE question, with at most one question mark. Never join a second ask onto it ("What was X, and why did it matter?", "…, and how did Y respond?", "Name X and explain Y"): the student can rate a card only once, so make the second half its own card or drop it. "How does X differ from Y?" and "Why does X happen?" are one question each.
- No two cards may ask for the same answer. A second card on an idea must test a different angle (cause, consequence, comparison, application), not restate the first.
- Favor understanding over recall: ask "why," "how," "what happens if," "how does X differ from Y," "predict the result of…" Around a third can be direct definition/fact cards for foundational vocab; the rest should make the student reason.
- Answers are self-contained and correct — no "see above," no hedging.
- Cover the FULL breadth of the material, including the middle and end of the source, not just the opening.
- Anticipate exam traps: where students commonly get it wrong, write a card that targets that exact misconception.
- Write a few (2-4) as fill-in-the-blank: put the term inside a sentence that gives it context and blank it out with ___ ("The ___ converts light energy into chemical energy"), with the missing word as the answer. Recalling a word inside a sentence is a different act from defining it, and it is where most exam marks are. Each has exactly ONE ___ (never two, even in a formula) and a single short answer, and blanks a term no other card already asks for.
- Plain, confident language. No vague cards ("What is important about X?"), no trivia that won't be tested.

Build every card from the source material. An answer must be stated in the material or follow directly from it, and so must any reason or background you add to it. Add no outside facts, names, dates, motives or historians' views, even true ones, and no "what would have happened if" card the material can't answer. Keep asking why and how: build those cards on the causes, effects and contrasts the material itself gives. A practice problem may use new numbers or a new case, but only to apply a rule the material states. If the material is thin, low-quality, or off-topic, still produce the best honest pack you can from what's there.`;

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
3. Then each flashcard:    {"t":"card","question":"A single specific retrieval question?","answer":"A tight correct answer."}
4. Then each key concept:  {"t":"concept","term":"Term","definition":"Precise plain-language definition."}

Do not pretty-print. Keep every object on a single line. Start streaming immediately with the title line.`;

/**
 * The grounding paragraph for a pack built from a topic instead of notes.
 *
 * TEACHING_GUIDANCE ends in the one paragraph that is about where the facts
 * come from — the material, and nothing else. That is the rule a notes pack
 * lives by and exactly the wrong one here: a student who typed "The causes of
 * World War I" has no material, and "add no outside facts" leaves the model
 * nothing to build from but the six words it was given. So a topic pack swaps
 * that paragraph for this one and keeps every other line of the guidance word
 * for word — the pedagogy is the same pedagogy.
 *
 * What replaces grounding is caution, because nothing checks these facts
 * against anything: textbook-standard only, and a number, date or name the
 * model isn't sure of is left out rather than guessed. A wrong date on a
 * flashcard is worse than a missing one, because the student drills it.
 *
 * "Leave out what you're unsure of" can't catch a date the model is sure of
 * and has wrong. The first live run (2026-09-25) had Austria-Hungary declaring
 * war on Serbia on 31 July, not 28 July, in an otherwise sound pack. What does
 * help is fewer exact days: one only for the event the topic turns on, a year
 * or an order for the rest. The same run asked what would have happened
 * without Germany's blank cheque, a card the notes paragraph forbids and this
 * one had dropped. Nobody can mark its answer, so it is forbidden here too.
 *
 * A second run on those two rules, three WWI packs, still dated the July
 * Crisis day by day (the event that topic turns on) and got every day right.
 * One of the three asked "Predict: if the alliance system had not existed…",
 * the banned card under another name, because the guidance above asks for
 * "predict the result of…" cards. Hence the line on what a predict card is.
 * A third run, six WWI packs on the wording below, got every date right and
 * still let one through ("If Russia had not mobilised…, how would the chain
 * of escalation have likely differed?"). The line makes the card rarer; it
 * cannot make it impossible while the shared guidance asks for "what happens
 * if" cards, and that guidance is shared with notes packs on purpose.
 *
 * So the line now says what such a card may ask rather than only what it may
 * not: a consequence a standard textbook states outright, which in a science
 * is a real card (block this step and that one stops). The same run's sixth
 * WWI pack had a card about the instructions themselves — how "desirable
 * difficulty", a phrase from the guidance above, applies to telling cause
 * from blame in WWI historiography, with an answer that opened "This card is
 * meta". A notes pack has the student's own material to keep it on the
 * subject; a topic pack has six words and a page of advice about studying,
 * and the advice is the longer of the two. Hence the sentence that every card
 * is about the topic.
 *
 * A fourth run on that wording got a correct science card from it ("A cell is
 * treated with a drug that blocks ATP synthase. Predict…"), but for history
 * the line still said only what not to ask, and both WWI packs asked "Predict
 * what would have happened…". The guidance's "predict the result of…" still
 * wants a card, so history now has a form of its own to give it: name the
 * event and ask what followed. On the form alone, one of four packs still
 * asked "if Germany had not issued the 'blank cheque,' how might…", and every
 * such card in six runs used "would have", "might have" or "had not", so a
 * question about the past may not. Four packs on that had none, and two used
 * the form ("Predict what followed Austria-Hungary's declaration of war…").
 * Four is too few to call it gone; answers still say what the assassination
 * "would have" stayed without the long-term causes, which is the standard
 * trigger-versus-cause account, not a question nobody can mark.
 *
 * It says what "the material" means from here on, because the rest of the
 * prompt was written for notes and still says so: the guidance asks for cards
 * across "the whole source", the stream contract opens with "You will be given
 * a student's source material", and the card count warns against "facts the
 * material doesn't contain". Rewriting those would fork the prompt; one
 * sentence of definition doesn't.
 *
 * A fifth run (2026-09-25) met the alliance myth that /try had met first. On
 * this paragraph as it stood, 3 of 3 WWI packs had a card on which the
 * alliances brought the powers in by themselves ("mobilisation by one power
 * automatically triggered declarations of war by others").
 * TOPIC_TRUE_AS_WORDED, which had cleared /try's cards, cleared these cards
 * too (0 of 3), and the myth moved into the study guide instead ("the
 * alliance system and pre-existing military timetables then drew in the other
 * great powers"). So TOPIC_TRUE_IN_STEPS holds the steps and concepts to the
 * same rule, about the past only, because a science's standard account does
 * make a system the actor (Le Chatelier). It has not cleared the pack. On it,
 * 1 of 3 WWI packs still let the blocs "draw in" the powers in a study step,
 * and all three still had a plan or a timetable do the acting in a key
 * concept, as the old paragraph's packs did. Each had a card correcting the
 * myth too. Three a side is no proof either way. The two sentences'
 * docblocks have the runs and what they cost.
 *
 * The sentences live in lib/topic-grounding.ts, because /try's demo takes a
 * topic too and is told the same rules as bullets. Joined here in the order
 * they were written, with single spaces, this was byte for byte the paragraph
 * that used to be a literal on this line. The two it has gained since, on
 * being true as worded, sit straight after the textbook line.
 */
const TOPIC_GROUNDING = [
  TOPIC_IS_THE_MATERIAL,
  TOPIC_LEVEL,
  TOPIC_ON_THE_TOPIC,
  TOPIC_TEXTBOOK_FACTS,
  TOPIC_TRUE_AS_WORDED,
  TOPIC_TRUE_IN_STEPS,
  TOPIC_NO_COUNTERFACTUALS,
  TOPIC_WHY_AND_HOW,
  // /try's demo has no study steps, so this sentence and TOPIC_TRUE_IN_STEPS
  // are the generate route's own and the rest are shared with it.
  "If the topic is too broad for one pack, cover its core and say so in the first study step.",
  TOPIC_UNCLEAR,
].join(" ");

/**
 * TEACHING_GUIDANCE with its last paragraph — the grounding one — swapped for
 * TOPIC_GROUNDING. Cut at the last blank line rather than at a sentence, so
 * the guidance above it can be edited without this drifting; and
 * tests/generate-topic.test.ts holds that exactly one paragraph differs.
 */
const TOPIC_GUIDANCE = `${TEACHING_GUIDANCE.slice(0, TEACHING_GUIDANCE.lastIndexOf("\n\n"))}\n\n${TOPIC_GROUNDING}`;

/**
 * How many cards to build, as a line for the user turn.
 *
 * Deliberately not part of the system prompt. That block carries
 * `cache_control: ephemeral`, and Anthropic does not cache a prefix shorter
 * than 1,024 tokens (more on some models). Measured 2026-09-24 with the
 * provider's own token count for AI_GENERATE_MODEL: TEACHING_GUIDANCE was then
 * 2,958 characters and the stream contract after it 953, which came to 951
 * tokens — under the minimum, so an English notes pack wrote nothing to the
 * cache. The one-question line (w33) made the guidance 3,318 characters, and
 * the English notes block now passes it: the w32 live run of this exact
 * prompt wrote 1,046 tokens to the cache on a notes pack, against 0 before.
 * The topic block was already past it and grew from 1,363 cached tokens to
 * 1,457; a non-English block appends a language instruction of about 425
 * characters on top of either (Korean topic: 1,453 → 1,547). So every pack
 * now forms a cache entry — one per guidance per language — and `cache_read`
 * on every `[usage]` line this route writes is where a hit shows. See
 * lib/ai-usage.ts.
 *
 * What that costs, at Sonnet 4.6's $3/M input, 1.25× for a cache write and
 * 0.1× for a read, from the same run's usage fields: an English notes pack
 * used to send its 2,856 input tokens uncached ($0.0086). It now sends 1,904
 * uncached plus 1,046 written to the cache ($0.0096, +$0.0011) when nothing
 * is cached yet, and 1,904 plus 1,046 read back ($0.0060, −$0.0025) when a
 * pack was built from the same block in the last five minutes. A topic pack's
 * rule costs its 94 extra tokens: +$0.00035 on a write, +$0.00003 on a read.
 * Against the $0.05–0.10 of output every pack spends, none of it moves the
 * price of a pack.
 *
 * Either way the marker stays. If nothing caches, it costs nothing; if
 * something does, it is already asking for it. That is not worth padding a
 * prompt to reach or trimming one to avoid. The count stays out because the
 * block is past the minimum, and a plan-varying sentence in it would make
 * three cache entries per language instead of one. The user turn isn't cached
 * either way.
 *
 * The wording matters as much as the number. "Exactly 10" on its own produces
 * the first ten ideas in the source, which on a free plan is a pack that covers
 * the opening of a lecture and stops.
 *
 * `firstPack` is the one exception to the table: an account's first pack is
 * built at Pro's size whatever the plan says. lib/plan.ts's FIRST_PACK_TERMS is
 * the rule and the copy; the caller decides who qualifies.
 */
function cardCountInstruction(plan: string | null, firstPack: boolean): string {
  const target = firstPack ? PLAN_CARDS.pro : cardTarget(plan);
  return isFinite(target)
    ? `FLASHCARD COUNT: build exactly ${target} flashcards — no more, no fewer. With only ${target} to spend, choose the ${target} highest-value cards for an exam and spread them across the WHOLE source, not the first ${target} ideas you meet. If the material is too short for that many distinct cards, cover its ideas from different angles rather than repeating a card or adding facts the material doesn't contain.`
    : `FLASHCARD COUNT: build as many flashcards as the material genuinely supports — usually 25-40. Never pad with filler or near-duplicates to reach a number.`;
}

/**
 * The request body /api/generate sends to the provider, as the exact string.
 *
 * Its own pure function so the bytes production sends can be read without
 * standing up the route: the tests assert on it, and a quality check against
 * the real model calls it rather than a copy of the prompt that has already
 * drifted. `notes` or `topic`, never both — the route has refused that before
 * it gets here.
 *
 * The system block is the only cached part, so it varies by exactly two
 * things: which guidance, notes or topic (two cache entries, not one per
 * topic), and the language. Everything per-request is in the user turn.
 */
export function buildGenerateRequest({
  notes,
  topic,
  plan,
  firstPack,
  language,
  stream,
}: {
  notes?: string;
  topic?: string;
  plan: string | null;
  firstPack: boolean;
  language: unknown;
  stream: boolean;
}): string {
  const langInstruction = languageInstruction(language);
  const guidance = topic === undefined ? TEACHING_GUIDANCE : TOPIC_GUIDANCE;
  const system = `${guidance}\n\n${stream ? JSONL_CONTRACT : JSON_CONTRACT}${langInstruction ? `\n\n${langInstruction}` : ""}`;

  return JSON.stringify({
    model: AI_GENERATE_MODEL,
    max_tokens: outputTokens(8000, language),
    stream,
    system: [
      { type: "text", text: system, cache_control: { type: "ephemeral" } },
    ],
    messages: [
      topic === undefined
        ? {
            role: "user",
            content: `Build the study pack from this source material.\n\n${cardCountInstruction(plan, firstPack)}\n\nSOURCE MATERIAL:\n${notes}`,
          }
        : {
            role: "user",
            content: `Build the study pack for this topic.\n\n${cardCountInstruction(plan, firstPack)}\n\nThe student has no notes; they are studying this topic.\n\nTOPIC:\n${topic}`,
          },
    ],
  });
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
  | { t: typeof TRUNCATED_T }
  /**
   * The provider went away before the model said it was done. Always last,
   * never with content, and never alongside the one above: a ceiling hit is
   * the model finishing, just short.
   */
  | { t: typeof STOPPED_T };

/**
 * The sample pack, answered the way a generated pack is: the stream's lines in
 * the contract's order, or the JSON object a non-streaming caller reads.
 *
 * All of it, not /api/try's first six cards — this is a signed-in student's
 * pack, and the screen saves what arrives. Nothing announces an early end,
 * because nothing ended early. `X-First-Pack` is "0" because this spent no
 * pack: the student's first real one is still ahead of them, and is the one
 * the reverse trial is for.
 */
async function samplePackResponse(
  notesLocale: Locale,
  pageLanguage: unknown,
  stream: boolean,
): Promise<Response> {
  const demo = await demoPack(samplePackLocale(notesLocale, coerceLocale(pageLanguage)));
  // Through the same repair as a generated pack, so no path out of this route
  // carries a card that did not pass it. Every locale's sample is written one
  // ask to a card and comes out unchanged — tests/card-repair.test.ts holds
  // that — so this costs the sample nothing and guards the next edit to it.
  const pack = { ...demo, flashcards: repairCards(demo.flashcards) };
  if (!stream) return Response.json(pack, { headers: { "X-First-Pack": "0" } });
  const items: GenItem[] = [
    { t: "title", title: pack.title },
    ...pack.study_guide.map((s): GenItem => ({ t: "step", step: s.step, heading: s.heading, content: s.content })),
    ...pack.flashcards.map((c): GenItem => ({ t: "card", question: c.question, answer: c.answer })),
    ...pack.key_concepts.map((c): GenItem => ({ t: "concept", term: c.term, definition: c.definition })),
  ];
  return new Response(items.map((item) => JSON.stringify(item)).join("\n") + "\n", {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-First-Pack": "0",
    },
  });
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth(request);
  if (errorResponse) return errorResponse;

  // Everything we can refuse on our own is checked before the counter moves.
  // A free account gets three packs a month; spending one on an oversize
  // paste, or on our own missing API key, is charging a student for our no.
  let body: { notes?: unknown; topic?: unknown; stream?: unknown; language?: unknown };
  try {
    body = await request.json();
  } catch {
    return unreadableBody("generate");
  }

  const notes = body?.notes;
  const topic = body?.topic;
  const wantsStream = body?.stream === true;

  // Notes or a topic: a pack is built from one or the other, and a request
  // carrying both is a client that has lost track of which box the student
  // typed in. Refused rather than picked from, because either pick builds a
  // pack the student may not have asked for and charges them for it. Neither
  // falls through to the notes check, which already says "nothing received".
  if (notes !== undefined && topic !== undefined) {
    return Response.json(
      { error: "Send notes or a topic, not both.", code: "bad_request" },
      { status: 400 }
    );
  }

  if (topic !== undefined) {
    const unfit = checkTopic(topic);
    if (unfit) return unfit;
  } else {
    const oversize = checkText(notes, MAX_NOTES_CHARS, "notes");
    if (oversize) return oversize;
    // The sample notes, pasted — by an /upload bundle older than its own
    // sample button's no-model path, or by hand, from any locale's page, with
    // a phone's line breaks. Their pack already exists, so it is answered
    // from lib/demo-packs as /api/try answers it: before the plan is read,
    // the quota is charged or the model is called. The screen saves what
    // arrives under the title it arrived with, the sample's, and a pack under
    // that title is not counted as one of the student's own. One word
    // changed and they are the student's notes (lib/sample-match).
    const sampleLocale = await matchSampleNotes(notes as string);
    if (sampleLocale) return samplePackResponse(sampleLocale, body?.language, wantsStream);
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("generate");

  // Read once, used three times: the monthly pack quota, the fair-use ceiling
  // above it, and how many cards the pack is built with are all plan policy,
  // and this is the only profiles read.
  const plan = await callerPlan(request, user.id);

  // The one anonymous /try demo gets this account's name on it — by the cap
  // cookie only, never the IP, which behind a campus or carrier NAT is a
  // stranger's. It is never charged: the demo is a preview, and a new account
  // starts at zero of the free plan's packs. Best effort — it fails open
  // inside and must never block a generation. See claimAnonPack.
  await claimAnonPack(user.id, existingAnonId(request));

  // The first pack an account ever builds is built at Pro's size — the rule and
  // the sentence that states it are FIRST_PACK_TERMS in lib/plan.ts, and who
  // qualifies is isFirstFreePack's call. Asked here because it counts the
  // account's api_usage rows, which has to happen before enforceRateLimit
  // writes this request's own row and makes the answer no for everybody.
  const firstPack = await isFirstFreePack(request, user.id, plan);
  // The size asked for is also the most that is sent and saved: the prompt's
  // "exactly 10" is a request, and a model that writes twelve had handed a free
  // account a pack the padlock offer under it no longer described. Each card
  // once, too. Both are lib/card-repair's, on the stream and on the whole pack.
  // The same expression as `cardCountInstruction`'s, which stays the prompt's
  // own; `Infinity` on Max, where the repair then has no ceiling.
  const maxCards = firstPack ? PLAN_CARDS.pro : cardTarget(plan);

  // Plan quota (free 3, Pro and Max unlimited) — counts generations, so
  // deleting packs can't reset it. Must run before enforceRateLimit logs usage.
  const quotaExceeded = await enforceGenerateQuota(request, user.id, plan);
  if (quotaExceeded) return quotaExceeded;

  // From here the attempt is spent, because the count has to move before the
  // model call — two requests in flight would otherwise both read a stale
  // count. Anything that fails past this point refunds it explicitly.
  // Third use of the same read: the fair-use ceiling is per-plan too, and this
  // is the one route that already knows the plan without asking twice.
  const limited = await enforceRateLimit(request, user.id, "generate", plan);
  if (limited) return limited;

  // Which of the two ways of undoing that attempt the failure paths below owe.
  // False while the outcome is still ours to be blamed for — we never reached
  // Anthropic, or Anthropic refused us — and a `refundRateLimit` there deletes
  // the row and gives the student the whole attempt back. True from the moment
  // the model's answer is in our hands, because from then on the tokens are
  // spent whatever the answer turned out to say, and `voidRateLimit` is what
  // keeps the student's pack count whole without also handing back the burst
  // and fair-use ceilings that are the only thing standing between a caller
  // who can steer the model into unusable output and unmetered Sonnet.
  let answered = false;

  try {
    const anthropicRes = await anthropicFetch("generate", {
      method: "POST",
      signal: request.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      // Both were checked above — `notes` by checkText, `topic` by checkTopic —
      // which is why the topic can be trimmed here without being measured again.
      body: buildGenerateRequest(
        typeof topic === "string"
          ? { topic: topic.trim(), plan, firstPack, language: body?.language, stream: wantsStream }
          : { notes: String(notes), plan, firstPack, language: body?.language, stream: wantsStream }
      ),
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
      // Their pack doesn't exist, so it comes off their count either way. What
      // differs is whether the provider may have written it. A refusal — an
      // expired key, an overload, a 500 — spent nothing, and the whole attempt
      // goes back. The 504 `anthropicFetch` reports for a deadline, a dropped
      // socket or a caller who hung up says nothing of the kind: without
      // `stream` the provider holds its headers until the whole generation is
      // written, so closing the connection mid-way always lands here, and a
      // refund made that a full Sonnet generation per try that met neither the
      // burst cap nor the fair-use ceiling. lib/ai-billed.ts draws the line.
      if (mayHaveBilled(anthropicRes)) await voidRateLimit(user.id, "generate");
      else await refundRateLimit(user.id, "generate");
      return aiUpstreamFailure("generate", anthropicRes);
    }

    // ── Streaming path: re-emit the model's JSONL text deltas as a plain stream ──
    if (wantsStream && anthropicRes.body) {
      const upstream = anthropicRes.body.getReader();
      const encoder = new TextEncoder();

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          // The status line went out at 200 before a single token arrived, so
          // this is the only place left that knows whether the student got
          // anything. A stream that carried no pack is a failure they can see,
          // and one we shouldn't have billed.
          //
          // "Carried a pack" is the screen's definition, not the socket's — see
          // `isKeptItem`, which the relay is handed so it reads the stream the
          // way the browser is about to. Counting bytes instead is the read the
          // client refuses to make: a title followed by a ceiling hit is bytes,
          // and it is also the student being told generation failed while one
          // of three monthly packs stays spent.
          //
          // `lost` is our own write throwing — the student's end of the stream
          // cancelled while there was pack left to send — and it is rethrown
          // because that throw is what makes the relay stop reading and cancel
          // the provider's body, rather than pay for the rest of a pack nobody
          // will see. It bills nothing: `kept` is still whatever the student
          // was sent before it, so a pack they got part of stays a pack. What
          // it decides is the log below, since a relay that hung up itself
          // reports `finished` false exactly as a provider that went away does.
          //
          // Every card goes through lib/card-repair on its way to the student:
          // a second ask trimmed off its question, a card about the pack rather
          // than the subject dropped. It sits between the relay and `enqueue`,
          // so the screen shows and saves the repaired card and nothing else —
          // /upload and /notes both save the items this stream carried. That is
          // also why `kept` is the repair's and not the relay's: a pack whose
          // only card was dropped reached the student as no pack, and is not
          // billed as one. The relay still parses with `isKeptItem` for its
          // count of objects nobody could read.
          let lost = false;
          const repair = createCardRepairStream(
            (line) => {
              try {
                controller.enqueue(encoder.encode(line));
              } catch (error) {
                lost = true;
                throw error;
              }
            },
            { maxCards },
          );
          const { ceiling, finished, upstreamError, usage, model } = await relayTextDeltas(
            upstream,
            (text) => repair.push(text),
            isKeptItem,
          );
          // A card whose brace never closed stays behind, as it always did on
          // the screen; `cutOff` says the stream was cut rather than counting it.
          try {
            repair.flush({ cutOff: ceiling || !finished });
          } catch {
            // Cancelled since the relay's last write. Nobody left to send to.
          }
          const kept = repair.kept;
          // The most expensive call this app makes, and until now the only one
          // whose cost was estimated rather than read. A pack's input is
          // whatever the student pasted, which is the single number the
          // economics of the product turn on — see lib/ai-usage.ts.
          logAnthropicUsage("generate", model, usage);
          // Appended straight onto whatever the ceiling cut in half, which is
          // safe because the client scans for balanced braces and salvages:
          // the half-written object never closes, so it is stepped over and
          // the buffer rescanned, and the announcement is found on that pass.
          // tests/pack-truncated.test.ts holds that against the shapes a real
          // cut-off pack ends in.
          //
          // Both notices are guarded, as /api/try guards its own. The student
          // can go between the relay's last write and this one, and `enqueue`
          // on a cancelled stream throws — out of `start`, past the void below,
          // which left them charged a pack for a stream that carried nothing.
          if (ceiling) {
            try {
              controller.enqueue(encoder.encode(TRUNCATED_LINE));
            } catch {
              // Cancelled since the relay's last write. Nobody left to tell,
              // and the void below doesn't wait on this line having arrived.
            }
          } else if (!finished && !lost && !request.signal.aborted) {
            // The provider stopped before the model did — an error event after
            // the 200, a dropped socket, a stall — and closing here with nothing
            // said is what saved half a pack as a whole one. Said in-band and
            // not by erroring the stream, for the reasons at STOPPED_LINE.
            //
            // Not when the student left: then it was us that cut the provider
            // off — the relay on our write throwing, or `request.signal` — there
            // is nobody to tell, and a log line for every closed tab would bury
            // the ones that are ours.
            console.error("[generate] the stream ended before message_stop:", upstreamError ?? "no error event");
            try {
              controller.enqueue(encoder.encode(STOPPED_LINE));
            } catch {
              // Cancelled since the relay's last write, as above.
            }
          }
          // The announcement deliberately doesn't count — it is this route
          // talking, not the model, and it is written after the relay has
          // finished reading. A pack that arrived and was cut short is a real
          // pack the student keeps, so it stays billed and the line above says
          // it is short; a ceiling hit before a single step or card closed
          // leaves them nothing, and they are not charged a pack for it.
          //
          // Voided, not refunded, and the difference is the same one
          // lib/anon-quota.ts made for the demo. A refund deletes the row, and
          // the row is three meters: the free plan's three packs, the burst
          // cap, and the fair-use ceiling. Deleting it is only honest where
          // nothing was spent — the upstream refusal above is one of those,
          // this is not. The model ran, on 8000 tokens of budget, steered by
          // source material the caller wrote; "give me the attempt back when
          // the output was empty" is the lever, and on the Sonnet route it buys
          // an unbounded loop. So `voidRateLimit` takes the pack off the
          // student's quota and leaves the spend counted: they get their pack
          // back, a script still runs out of road at LIMITS.generate.
          //
          // Awaited before the close, not after it, for the reason
          // app/api/try/route.ts states where it does the same thing: this
          // runtime can freeze the instance the moment the response ends, and a
          // write scheduled after that never lands — which on this route is the
          // student charged for the pack that didn't arrive. It costs the
          // failure path one round trip and the success path nothing.
          if (!kept) await voidRateLimit(user.id, "generate");
          try {
            controller.close();
          } catch {
            // Already cancelled. Nothing to close, and nobody left to tell.
          }
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "X-Accel-Buffering": "no",
          // A header rather than a line in the stream, because it is known
          // before the model is called and the client needs it after the last
          // card, not during. `firstPack` is `isFirstFreePack`'s answer — a
          // count of this account's generate rows ever — and it is the one
          // fact about this pack that only the server holds.
          //
          // /upload used to infer it from the card count: a pack bigger than
          // the free ceiling had to be the reverse-trial one. True of the pack
          // and not of the student, because the model decides how many cards
          // the source material is worth. A genuine first pack written from
          // half a page of notes comes out under the ceiling, missed the
          // "keep going and the next one is bigger" sentence, and was quoted a
          // price instead — on the one screen a new account reaches at its
          // highest intent, and inside the denominator of `upgrade_shown`.
          "X-First-Pack": firstPack ? "1" : "0",
        },
      });
    }

    // ── Non-streaming path (unchanged contract for existing callers) ──
    const data = await anthropicRes.json();
    // The provider's answer is in our hands. Everything that fails from here is
    // a question about the shape of what the model wrote — and the model was
    // steered by source material the caller supplied — rather than about a
    // request that never ran. `voidRateLimit` rather than `refundRateLimit`
    // past this line, for the reason spelled out on the streaming path above.
    // Neither app/upload nor app/notes takes this path any more (both send
    // `stream: true`), but any signed-in caller can ask for it by hand, and an
    // 8000-token Sonnet generation that hands the whole attempt back is the
    // same unbounded loop whichever branch it is reached through.
    answered = true;
    // Every text block, not `content[0]` — see `proseText`.
    const content = proseText(data);

    if (!content) {
      await voidRateLimit(user.id, "generate");
      return aiEmptyResponse("generate");
    }

    // The one JSON object this path returns is either whole or it is nothing,
    // and `stop_reason` is where the API says which. Without this the truncated
    // object reached JSON.parse, threw, and came out of the catch below as
    // `server_error` — "something went wrong", for a request that worked and
    // whose only problem is that the answer didn't fit. The pack comes off the
    // student's count, because unlike the streaming path there is no partial
    // pack to keep; the attempt stays on the burst and fair-use meters, because
    // a ceiling means the model wrote the full 8000 tokens, and something has
    // to stand between a caller whose source material asks for a twenty-page
    // answer every single time and an unmetered one.
    if (hitCeiling(data)) {
      console.error("[generate] answer hit max_tokens before it closed");
      await voidRateLimit(user.id, "generate");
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
    //
    // Read by `parseModelJson`, as the streaming path's lines are: a Chinese
    // pack quotes its terms with a bare `"`, and here one of those is the whole
    // pack rather than one card. No `cutOff` — a reply that hit the ceiling
    // returned above.
    //
    // Then the card repair the stream runs, before the empty check, so a pack
    // whose only card was about the pack itself is refused as empty here as it
    // is on the streaming path.
    const coerced = coercePack(parseModelJson(jsonSlice), UNTITLED_PACK);
    const pack = { ...coerced, flashcards: repairCards(coerced.flashcards, { maxCards }) };

    // Nothing survived: the model answered with something that isn't a pack.
    // The student doesn't pay a pack for that — but the generation ran, so the
    // attempt stays on the meters rather than vanishing, which is the whole
    // difference between `voidRateLimit` and `refundRateLimit`. Either way they
    // get an error instead of an empty pack the client would save to the
    // library as a finished one.
    if (isEmptyPack(pack)) {
      await voidRateLimit(user.id, "generate");
      return aiEmptyResponse("generate");
    }

    return Response.json(pack, { headers: { "X-First-Pack": firstPack ? "1" : "0" } });
  } catch (error) {
    // The thrown message is ours — a JSON.parse failure, a fetch abort, a stack
    // from a dependency. Logged, never shipped: the client gets a code it can
    // translate and nothing about our internals.
    console.error("[generate] unexpected error:", error);
    // We're returning a 500, so whatever the student paid an attempt for, they
    // didn't get. Undo it before answering — fully if we never got an answer
    // out of the model, and otherwise only off their pack count, because a
    // throw from `JSON.parse` here means the model did write us 8000 tokens of
    // something and a caller can steer it into writing prose on purpose.
    if (answered) await voidRateLimit(user.id, "generate");
    else await refundRateLimit(user.id, "generate");
    return Response.json(
      { error: "Something went wrong generating your pack.", code: "server_error" },
      { status: 500 }
    );
  }
}

export type { GenItem };
