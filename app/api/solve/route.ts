import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { boardAllowance, enforceRateLimit, enforceSolveQuota, logBoard, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { mayHaveBilled } from "@/lib/ai-billed";
import { contentLanguageName, languageInstruction, outputTokens } from "@/lib/i18n/content-language";
import { MAX_IMAGE_BYTES } from "@/lib/vision-extract";
import {
  aiUpstreamFailure,
  aiEmptyResponse,
  aiNotConfigured,
  unreadableBody,
  anthropicFetch,
  AI_DEADLINE_MS,
  AI_MODEL,
} from "@/lib/ai-error";
import { readProse } from "@/lib/model-json";
import { normalizeImageMime } from "@/lib/image-mime";
import { megabytes, overImageBudget } from "@/lib/upload-limits";
import { BOARD_EXTRA_TOKENS, BOARD_RULE, boardLog, gateBoard, takeBoard, type BoardFields } from "@/lib/whiteboard/reply";
import { EVERYDAY_WORDS, MATH_FORMAT, plainTextRule } from "@/lib/voice-rules";

/** Same cap, same reason as /api/extract-image: the number goes to the browser
 *  unformatted so the reader's language decides how it's written. */
const MAX_IMAGE_MB = megabytes(MAX_IMAGE_BYTES, "down");

/**
 * How the hint and the working are written, said to both calls.
 *
 * `MATH_FORMAT` used to be defined here and is lib/voice-rules.ts now, because
 * the tutor needs the same sentence. The line beside it is new. The solution
 * was asked to "be thorough but clear" and to "use numbered steps", and said
 * nothing about anything else, which is the request a model answers with
 * `### Step 1`, a bolded term in every step and a `---` before the answer.
 * The screen prints all of it as text, a line at a time (app/solve/page.tsx).
 *
 * Numbered steps are not on the banned list: they are what a worked solution
 * is. The solution's own lines say how to number them.
 */
const PLAIN = `${plainTextRule(", no horizontal rules")} ${EVERYDAY_WORDS}`;

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // Everything we can reject ourselves goes first. A free account gets five
  // solves a month, and refusing a photo for its format shouldn't cost one.
  let parsed: { imageBase64?: unknown; mimeType?: unknown; language?: unknown; board?: unknown } | null;
  try {
    parsed = await req.json();
  } catch {
    return unreadableBody("solve");
  }
  // A body of literal `null` parses fine, so the `catch` above never runs and
  // the destructure below throws a bare 500 instead of the `{ error, code }`
  // envelope. Its own statement, not folded into the `await`, so this route is
  // still seen by tests/input-limits.test.ts. See app/api/chat/route.ts.
  parsed ??= {};
  const { imageBase64, mimeType, language } = parsed;
  // The whiteboard (w67), on the solution only: the literal `true` adds one
  // rule and some room for the board's line. See lib/whiteboard/reply.ts.
  const board = parsed.board === true;
  const langNote = languageInstruction(language);
  // The name on its own, for the one sentence that has to say which half of the
  // labelled format stays English. That sentence used to end "in Sinhala", from
  // when the app had two languages; the other seven have shipped since, and
  // each of them was getting a prompt that named their language and then named
  // Sinhala.
  const langName = contentLanguageName(language);

  // Validate before sending to Anthropic
  if (!imageBase64 || typeof imageBase64 !== "string") {
    return NextResponse.json({ error: "No image data received.", code: "no_image" }, { status: 400 });
  }
  // The client resizes before uploading, but this route is reachable with a
  // JWT and curl — and an oversized image is the most expensive single thing
  // anyone can send us, since vision tokens scale with pixel count.
  //
  // Asked of lib/upload-limits.ts rather than measured here, because /solve now
  // asks the same question of the same bytes before it offers to send them, and
  // two comparisons drift. The one it replaces was `imageBase64.length >
  // MAX_IMAGE_BYTES * 1.37` — character count against a byte cap, with the 4/3
  // inflation applied to the wrong side — so the ceiling this enforced sat 2.75%
  // above the one the sentence below quotes.
  const over = overImageBudget(imageBase64);
  if (over) {
    return NextResponse.json(
      {
        error: `That photo is too large. Keep it under ${MAX_IMAGE_MB} MB — a normal phone photo of one page is well within that.`,
        code: "photo_too_large",
        vars: { limit: MAX_IMAGE_MB },
      },
      { status: 413 },
    );
  }
  // Normalised rather than matched, and the normalised form is what gets
  // forwarded below: the spelling a file arrives with is not always one the API
  // knows, and re-sending it verbatim is how `image/jpg` fails as an unknown
  // format. See lib/image-mime.ts.
  const mediaType = normalizeImageMime(mimeType);
  if (!mediaType) {
    // Given a length before it is quoted back. A MIME type is a short token by
    // definition, so anything longer than one is not a format name — it is
    // whatever the request put in that field, and this refusal prints it twice:
    // once into the log sentence and once into `vars`, which is what the
    // student's own language renders. Both were unbounded, on a route whose
    // other two fields are capped to the byte.
    const shown = String(mimeType ?? "").trim().slice(0, 60) || "unknown";
    return NextResponse.json(
      {
        error: `Unsupported image format: ${shown}. Please use JPG, PNG, GIF or WebP.`,
        code: "unsupported_image",
        vars: { format: shown },
      },
      { status: 400 },
    );
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("solve");

  // Plan quota first — enforceRateLimit logs the usage row this counts.
  const quotaExceeded = await enforceSolveQuota(req, user.id);
  if (quotaExceeded) return quotaExceeded;

  // Past here the solve is counted, because the count has to move before the
  // model call or concurrent requests both read a stale one. Every exit below
  // hands it back.
  const limited = await enforceRateLimit(req, user.id, "solve");
  if (limited) return limited;
  let billed = false;
  try {
    // Who may see the whole board, read while the model writes. Never
    // rejects, and only awaited when a valid board came back.
    const allowance = board ? boardAllowance(req, user.id) : null;
    const headers = {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    };

    const imageBlock = {
      type: "image",
      source: {
        type: "base64",
        media_type: mediaType,
        data: imageBase64,
      },
    };

    // Both calls at once. They read the same photo and neither reads the
    // other's reply, but the hint was awaited, and checked, before the solution
    // was sent — and the screen gets both in one response — so a student looked
    // at a spinner for the hint's whole run and then the solution's before
    // seeing a word of either. Side by side, the wait is the slower of the two,
    // and the worst case is one AI_DEADLINE_MS instead of two.
    //
    // anthropicFetch never throws — a timeout or a dropped connection comes
    // back as a 504 Response — so neither call can reject this Promise.all and
    // leave the other running with nobody to read it. Each still carries
    // `req.signal`, so a student who leaves stops both.
    const [hintResponse, solutionResponse] = await Promise.all([
      anthropicFetch("solve/hint", {
        method: "POST",
        signal: req.signal,
        headers,
        body: JSON.stringify({
          model: AI_MODEL,
          max_tokens: outputTokens(1000, language),
          messages: [
            {
              role: "user",
              content: [
                imageBlock,
                {
                  type: "text",
                  text: `You are a study assistant helping a student learn. Look at this problem or question in the image.

First, identify what subject and type of problem this is.
Then give ONE helpful hint that guides the student toward the answer WITHOUT giving away the answer.
The hint should make them think, not just copy.
${PLAIN}
${MATH_FORMAT}

Respond in this exact format:
SUBJECT: [subject name]
PROBLEM: [one sentence describing what the problem is asking]
HINT: [your hint: one or two sentences that guide their thinking]${langNote ? `\n\n${langNote} Keep the labels "SUBJECT:", "PROBLEM:", "HINT:" in English exactly (they are parsed by the app), but write the text after each label in ${langName}.` : ""}`,
                },
              ],
            },
          ],
        }),
      }, AI_DEADLINE_MS),
      anthropicFetch("solve/solution", {
        method: "POST",
        signal: req.signal,
        headers,
        body: JSON.stringify({
          model: AI_MODEL,
          max_tokens: outputTokens(board ? 2000 + BOARD_EXTRA_TOKENS : 2000, language),
          messages: [
            {
              role: "user",
              content: [
                imageBlock,
                {
                  type: "text",
                  text: `You are a study assistant. Solve this problem completely, one step at a time, the way you would work it through beside a friend.

Show your full working. Explain each step so the student understands WHY, not just WHAT the answer is.
Number the steps 1., 2., 3., one step to a line. Start at step 1 with no introduction.
${board ? "The final answer is the last line of the solution; the BOARD line, when there is one, comes after it." : "The last line is the final answer on its own, with nothing after it."}
${PLAIN}
${MATH_FORMAT}${board ? `\n\n${BOARD_RULE("solve")}` : ""}${langNote ? `\n\n${langNote}` : ""}`,
                },
              ],
            },
          ],
        }),
      }, AI_DEADLINE_MS),
    ]);

    // Both calls were already sent by the time either is read, so every exit
    // below has paid for both — including a failed hint, which used to return
    // before the solution was asked for and now has bought the solution call
    // too: the photo a second time and up to its output ceiling, on the order
    // of a cent, and only when our upstream has already failed. We eat them.
    // The student sees an error and no hint, so they got nothing — charging
    // them for our upstream's bad half-hour is the wrong end of that trade.
    //
    // The hint is still read first, so a request where both failed answers with
    // the hint's code, as it always did, and is handed back once, because it
    // returns there.
    //
    // Handed back by voiding rather than refunding as soon as either call may
    // have been billed — it answered, or it timed out with the answer possibly
    // written. The student gets the attempt back either way; a void leaves it
    // on the burst and fair-use meters, because a photo that makes the model
    // write something useless writes it again on every retry. So a refused
    // hint beside a solution the provider wrote in full is voided too: the
    // solution was paid for. Only a request where neither call produced
    // anything is refunded outright. See lib/ai-billed.ts.
    billed = mayHaveBilled(hintResponse) || mayHaveBilled(solutionResponse);
    if (!hintResponse.ok) {
      if (billed) await voidRateLimit(user.id, "solve");
      else await refundRateLimit(user.id, "solve");
      return aiUpstreamFailure("solve/hint", hintResponse);
    }

    const hint = readProse(await hintResponse.json());
    const hintText = hint.text;
    if (!hintText) {
      await voidRateLimit(user.id, "solve");
      return aiEmptyResponse("solve/hint");
    }

    if (!solutionResponse.ok) {
      await voidRateLimit(user.id, "solve");
      return aiUpstreamFailure("solve/solution", solutionResponse);
    }

    const solutionPayload: unknown = await solutionResponse.json();
    const read = readProse(solutionPayload);
    // The board's line comes off before anything reads the solution, so a
    // student never sees its JSON. See `takeBoard` in lib/whiteboard/reply.ts.
    const solution = board ? takeBoard(read.text, read.truncated) : { ...read, checked: null };
    const solutionText = solution.text;
    if (!solutionText) {
      await voidRateLimit(user.id, "solve");
      return aiEmptyResponse("solve/solution");
    }

    // Two flags for two calls, not one for both. They are two requests against
    // two ceilings, and the screen shows them in two places — the solution sits
    // behind a "See solution" button. One flag would put the note under
    // whichever half is on screen, which for a cut solution means a complete
    // hint labelled as stopping partway through.
    //
    // The solution is where this actually bites: it is asked for full working
    // and a final answer, and a ceiling hit takes the final answer — the one
    // line the student came for.
    let drawn: BoardFields | null = null;
    if (solution.checked && allowance) {
      drawn = await gateBoard(solution.checked, allowance, () => logBoard(req, user.id));
      console.info("[board]", boardLog("solve", solutionPayload, solution.checked, drawn));
    }
    return NextResponse.json({
      hint: hintText,
      solution: solutionText,
      hintTruncated: hint.truncated,
      solutionTruncated: solution.truncated,
      ...drawn,
    });
  } catch (err) {
    console.error("[solve] unexpected error:", err);
    if (billed) await voidRateLimit(user.id, "solve");
    else await refundRateLimit(user.id, "solve");
    return NextResponse.json(
      { error: "Unexpected server error. Please try again.", code: "server_error" },
      { status: 500 },
    );
  }
}
