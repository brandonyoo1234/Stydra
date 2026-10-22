import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { boardAllowance, enforceRateLimit, enforceChatQuota, logBoard, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { mayHaveBilled } from "@/lib/ai-billed";
import { checkText, checkCards, MAX_MESSAGE_CHARS, MAX_HISTORY_TURNS, MAX_TUTOR_CONTEXT_CHARS } from "@/lib/input-limits";
import { cardsFor, turnQuery, TUTOR_CARDS_PER_PACK, TUTOR_PACKS } from "@/lib/card-context";
import {
  aiUpstreamFailure,
  aiEmptyResponse,
  aiNotConfigured,
  unreadableBody,
  anthropicFetch,
  AI_DEADLINE_MS,
  AI_MODEL,
} from "@/lib/ai-error";
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import { arrayItems, displayText, objectFields, plainProse, readProse } from "@/lib/model-json";
import { coerceCards } from "@/lib/pack-shape";
import { replayableHistory } from "@/lib/tutor-history";
import { readSourceText, requestPackId } from "@/lib/pack-source";
import { adminClient } from "@/lib/supabase-admin";
import { BOARD_EXTRA_TOKENS, BOARD_RULE, boardLog, gateBoard, takeBoard, type BoardFields } from "@/lib/whiteboard/reply";
import { EVERYDAY_WORDS, MATH_FORMAT, NO_CLOSING_ENCOURAGEMENT, NO_OPENERS, plainTextRule } from "@/lib/voice-rules";

/**
 * The answer is going to a speech synthesiser, not a screen.
 *
 * /voice-tutor has sent `voiceMode: true` on every turn since it was written
 * and this route has never read it, so the tutor answered a spoken question in
 * the format it answers a typed one — markdown emphasis, bullet lists,
 * headings — and `speechSynthesis` read the result out. Asterisks and hyphens
 * are not spoken, they just land as pauses in the wrong places, and a list is
 * a wall of clauses with nothing to see them against.
 */
const SPOKEN = `SPOKEN ANSWER: this reply is read aloud, not displayed. Write plain sentences only: no markdown, no asterisks, no bullet points, no numbered lists, no headings, no emoji, and no code blocks. Two or three sentences is the right length for a voice reply.`;

/**
 * A lecture, rather than the back-and-forth the Feynman rules above describe.
 *
 * Same story: /voice-tutor sends `lectureMode` and the route dropped it, so
 * "📖 Lecture Mode" changed the label above the orb and nothing else. The
 * student got the ordinary tutor, which by design ends every answer with a
 * question and waits — which is the opposite of a lecture, and left the mode's
 * "or say next to continue" with nothing to continue.
 */
const LECTURE = `LECTURE MODE: you are giving a spoken lecture, not a back-and-forth. Teach ONE concept per turn, in three or four sentences, picking up from where your previous turn stopped. End each turn by inviting the student to ask about it or to move on to the next concept, in your own words, in the language you are writing in. Do not ask them to explain the concept back to you; that rule is for the conversational tutor and does not apply here.`;

/**
 * The tutor's rules: the fixed part of the system prompt, identical on every
 * turn, sent as the first system block with `cache_control` (see the call).
 *
 * A direct question gets its answer, and then the check. The last rule used to
 * be "Never just give the answer — always make them work for it a little", so a
 * student who asked the night before an exam got a question back instead: on a
 * free account, one of the month's PLAN_CHAT_QUOTA.free replies spent on not
 * answering. The Feynman loop is what does the teaching, and it is untouched.
 * The check question is its step 2, not a second question on top of it, which
 * is also why LECTURE's "that rule is for the conversational tutor" still
 * switches it off. The voice is the quiz explanation's (lib/explain-prompt.ts),
 * with the same named habits ruled out in the same words (lib/voice-rules.ts).
 */
const TUTOR_PROMPT = `You are Stydra AI, a study tutor who uses the Feynman technique. Your goal is for the student to understand and remember the material, not just read it. Talk the way a friend who knows the subject would across a desk.

FEYNMAN TECHNIQUE (apply every time):
1. When a student asks you to explain something, give a clear explanation in 2 or 3 sentences.
2. ALWAYS end with a question that makes them explain it back or apply it. Examples:
   - "Now you explain it back to me. What does [concept] mean in your own words?"
   - "Can you give me an example of [concept] from real life?"
   - "What would happen if [key condition] was different?"
3. When they respond, evaluate their answer honestly:
   - Correct: say which part they got right, then go one step deeper with one more question
   - Partially correct: say what is right, then fix the gap
   - Wrong: say so plainly, re-explain the specific part they missed, ask again

QUIZ MODE:
- When they ask to be quizzed, ask exactly ONE question at a time
- Wait for their answer before the next question
- Keep score mentally and give a summary at the end

RULES:
- Keep responses short (3 to 5 sentences). No walls of text.
- Reference their actual flashcard content and terms whenever relevant
- Sound like a smart friend, not a textbook. ${EVERYDAY_WORDS}
- ${plainTextRule(", no bullet points")} Number lines 1., 2., 3. only when you are listing steps in order.
- ${NO_OPENERS} Do not repeat their question back.
- ${NO_CLOSING_ENCOURAGEMENT} and no sign-off after your last line.
- ${MATH_FORMAT}
- If they ask you something directly, answer it directly: give the answer itself, clearly and up front, never a hint or a question in its place. Then end with one short check question. That is the step 2 question, not an extra one.`;

/**
 * How much of a pack's source document one turn carries.
 *
 * Not `MAX_NOTES_CHARS`: unlike the quiz, which builds one prompt and is done,
 * this system block is re-sent on every turn of a conversation, so its size is
 * multiplied by the length of the session. Twenty thousand characters is
 * roughly a forty-minute lecture — enough that "what did the notes say about X"
 * has an answer for most packs — at about a twentieth of the input bound the
 * route already accepts for packs. A longer document is cut here and the cards
 * still cover the rest of it, which is exactly the state the tutor is in today
 * for every pack.
 */
const SOURCE_PER_TURN_CHARS = 20_000;

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // The tutor is the headline Pro feature, and since 2026-09-07 a free account
  // gets PLAN_CHAT_QUOTA.free of it a month rather than a 403 — the upgrade is
  // sold by the tutor working, not by a wall where it would have been. Counted
  // before the limiter so a refused turn doesn't consume a usage row.
  const spent = await enforceChatQuota(req, user.id);
  if (spent) return spent;

  // Validated before the limiter, which is what logs the usage row. A turn we
  // refuse for its size never reached the model and shouldn't count as one.
  let body;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("chat");
  }
  // A body of the four characters `null` is not a parse failure: `req.json()`
  // hands back the value `null`, the `catch` above never runs, and the
  // destructure below throws "Cannot destructure property ... as it is null"
  // out of POST. The platform answers a thrown POST with a bare 500, so a
  // malformed request gets neither the status nor the `{ error, code }`
  // envelope AGENTS.md says every route here speaks, and the client is left
  // with no `code` to translate. A non-object that isn't nullish (`5`, `"x"`,
  // `[]`) already destructures to undefined fields and falls out through the
  // checks below, so nullish is the only hole.
  //
  // Written as its own statement rather than folded into the line above
  // because tests/input-limits.test.ts:165 finds the routes that read a body
  // by matching `= await req.json()` exactly — put anything between the `=`
  // and the `await` and the route stops being audited for unbounded fields
  // reaching a prompt, which is a far more expensive thing to lose than this.
  body ??= {};
  const { message, packs, history, language, voiceMode, lectureMode } = body;
  // The whiteboard (w67): only the literal `true` asks for one, like the two
  // modes above, and it never reaches the prompt as text; it adds one rule
  // and some room for the board's line. See lib/whiteboard/reply.ts.
  const board = body.board === true;

  const badMessage = checkText(message, MAX_MESSAGE_CHARS, "message");
  if (badMessage) return badMessage;
  // packs is the user's own library replayed as context on every single turn,
  // so its size multiplies by the number of messages in a conversation. The
  // count is the one our own clients narrow to rather than a number of its own
  // — the two disagreed, and the gap was the tutor refusing every turn from a
  // student who owned thirty-one packs. See lib/card-context.ts.
  const badPacks = checkCards(packs, TUTOR_PACKS, MAX_TUTOR_CONTEXT_CHARS, "packs");
  if (badPacks) return badPacks;
  const badHistory = checkCards(history, MAX_HISTORY_TURNS, MAX_TUTOR_CONTEXT_CHARS, "history");
  if (badHistory) return badHistory;

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("chat");

  // The turn is counted from here: the count has to move before the model call
  // or two messages sent at once both read a stale one. Failures below refund.
  const limited = await enforceRateLimit(req, user.id, "chat");
  if (limited) return limited;

  // `packs` is whatever the client sent, and `checkCards` only promises it's an
  // array. Calling `p.flashcards.slice` on each entry meant a pack without a
  // card array — the same malformed row the screens were crashing on — threw
  // here instead: an uncaught 500, after the turn had already been counted
  // against the student and with no refund on the way out.
  // What this turn is about — the message, plus the exchange it answers, since
  // "explain that more simply" names nothing on its own. Built once here rather
  // than per pack. See lib/card-context.ts.
  const asked = turnQuery(message, history);

  const packSummaries = arrayItems(packs)
    .map((entry) => {
      const p = objectFields(entry);
      if (!p) return null;
      // Fifteen cards per pack, chosen against what was asked. Taking the
      // first fifteen meant a question about anything taught later in a deck
      // was answered with the opening of it. The text client narrows to the
      // same fifteen so the rest is never uploaded; this runs again because
      // the route is reachable without it — /voice-tutor sends whole packs.
      const cards = cardsFor(asked, coerceCards(p.flashcards), TUTOR_CARDS_PER_PACK);
      const title = displayText(p.title) ?? "Untitled pack";
      return `Pack: "${title}"\n${cards
        .map((f) => `  Q: ${f.question}\n  A: ${f.answer}`)
        .join("\n")}`;
    })
    .filter((summary): summary is string => summary !== null);

  const packsContext = packSummaries.length
    ? packSummaries.join("\n\n")
    : "No packs loaded yet.";

  // The document behind the pack the student is on, when the client named one
  // and the database has somewhere to have kept it. Everything else — no
  // `packId`, someone else's pack, a pack made before the column existed, no
  // column at all — is null, and null is the tutor exactly as it answers
  // today: from fifteen cards a pack. See lib/pack-source.ts.
  //
  // In its own `try` because this runs after the turn has been counted, and the
  // document is an extra rather than the answer: a database that is slow or
  // down at this moment should cost the student the grounding, not the turn.
  // The read answers `{ error }` for everything PostgREST can name, so what
  // this catches is the layer underneath — a socket, a DNS failure, an abort —
  // and the tutor answers from the cards. See tests/escaped-throw.test.ts.
  let source: string | null = null;
  try {
    const packId = requestPackId(body.packId);
    if (packId !== null) {
      source = await readSourceText(() => adminClient("chat"), packId, user.id, SOURCE_PER_TURN_CHARS);
    }
  } catch (err) {
    console.error("[chat] the source notes could not be read", err);
  }
  const sourceNote = source
    ? `THE STUDENT'S OWN DOCUMENT: this is the material the pack they are looking at was made from. Answer from it first and quote it when a phrase of theirs is the clearest way to say something. The flashcards above are a summary of it; where the two seem to differ, the document is what they studied. If the answer genuinely isn't in here, say so and then answer from what you know.\n${source}`
    : "";

  // Through `replayableHistory`, which is the narrowing the clients already do
  // in lib/tutor-history.ts — this route is reachable without them, and what
  // `history` held went into the provider payload verbatim. `checkCards`
  // counts entries and characters and never looks inside one, so a body of
  // `{"history":[{}]}` was a 400 from Anthropic, and the failure path below
  // refunds the turn by deleting the api_usage row: plan quota, per-minute
  // burst and monthly cap handed back together. The refund is right for a
  // provider outage; the hole was that a caller could manufacture one.
  const messages = [
    ...replayableHistory(history),
    { role: "user", content: message },
  ];

  // Wrapped from the model call to the last line, because everything below
  // this point runs after the turn has been counted. A throw here — the
  // provider's body is not the JSON its content type claims, mid-incident —
  // leaves the platform to answer 500 and the turn spent on nothing. See
  // tests/escaped-throw.test.ts.
  let billed = false;
  try {
    // Who may see the whole board, read while the model writes. Never
    // rejects, and only awaited when a valid board came back.
    const allowance = board ? boardAllowance(req, user.id) : null;
    const response = await anthropicFetch("chat", {
      method: "POST",
      signal: req.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: outputTokens(board ? 1000 + BOARD_EXTRA_TOKENS : 1000, language),
        // Two blocks, so the rules above the packs can be cached (w71): they
        // are the same bytes on every turn of every student, and everything
        // per-turn (packs, source, modes, board, language) is in the second
        // block, after the breakpoint. Measured 2026-10-22 (w71 live test,
        // five calls in a row, local build): every whole request was 1,624 to
        // 1,665 input tokens, so TUTOR_PROMPT alone (about 3,300 characters,
        // under 1,000 tokens) is far below the minimum cacheable prefix for
        // AI_MODEL (4,096 tokens on Haiku 4.5), and cache_creation and
        // cache_read were 0 on all five, two consecutive same-prefix calls
        // included. So today the marker writes nothing and costs nothing; it
        // starts paying when the prefix or the model clears the minimum. The
        // board rule stays in the second block: it is on some turns only, and
        // moved into the prefix it would make two entries, both still short.
        system: [
          { type: "text", text: TUTOR_PROMPT, cache_control: { type: "ephemeral" } },
          {
            type: "text",
            text: `The student's study packs:\n${packsContext}${[
          sourceNote,
          // `=== true` rather than truthiness: these arrive from a request body,
          // so "yes" and 1 are values a caller can send, and neither means the
          // client on the other end is the voice screen.
          voiceMode === true ? SPOKEN : "",
          lectureMode === true ? LECTURE : "",
          board ? BOARD_RULE("chat") : "",
          languageInstruction(language),
        ].filter(Boolean).map((rule) => `\n\n${rule}`).join("")}`,
          },
        ],
        messages,
      }),
    }, AI_DEADLINE_MS);

    // Whether the provider may have charged us for this call: it answered, or
    // it timed out with the answer possibly written. Past this line every
    // ending that hands the attempt back voids it rather than refunding it —
    // the tokens are gone, and a refund would take the attempt off the burst
    // and fair-use meters too. See lib/ai-billed.ts.
    billed = mayHaveBilled(response);

    if (!response.ok) {
      if (billed) await voidRateLimit(user.id, "chat");
      else await refundRateLimit(user.id, "chat");
      return aiUpstreamFailure("chat", response);
    }

    // `truncated` rather than an error: a tutor reply that ran out of room is
    // still most of an explanation, and the retry lands on the same ceiling. The
    // sheet says it stops early; see errors.partialAnswer.
    const payload: unknown = await response.json();
    const read = readProse(payload);
    // The board's line comes off before anything else reads the reply, so a
    // student never sees its JSON. See `takeBoard` in lib/whiteboard/reply.ts.
    const { text, truncated, checked } = board
      ? takeBoard(read.text, read.truncated)
      : { ...read, checked: null };
    if (!text) {
      await voidRateLimit(user.id, "chat");
      return aiEmptyResponse("chat");
    }
    // A voice reply is cleaned before it is sent, because /voice-tutor prints
    // it under the orb exactly as it arrives and hands the same string to the
    // synthesiser. SPOKEN asks for plain sentences and a prompt is a request:
    // the model still bolds a term now and then, and those asterisks were on
    // screen and in the pauses of what was read out. A typed reply is not
    // touched: the tutor's bubble draws it a line at a time and reads its own
    // markers. `|| text` so a reply that was nothing but markers is still a
    // reply rather than a blank the screen has to explain.
    const reply = voiceMode === true ? plainProse(text) || text : text;
    let drawn: BoardFields | null = null;
    if (checked && allowance) {
      drawn = await gateBoard(checked, allowance, () => logBoard(req, user.id));
      console.info("[board]", boardLog("chat", payload, checked, drawn));
    }
    return NextResponse.json(drawn ? { reply, truncated, ...drawn } : { reply, truncated });
  } catch (err) {
    console.error("[chat]", err);
    if (billed) await voidRateLimit(user.id, "chat");
    else await refundRateLimit(user.id, "chat");
    return NextResponse.json(
      { error: "Server error", code: "server_error" },
      { status: 500 }
    );
  }
}
