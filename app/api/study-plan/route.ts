import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { mayHaveBilled } from "@/lib/ai-billed";
import { checkCards, requestCount, MAX_PACK_TEXT_CHARS } from "@/lib/input-limits";
import { clipCard, STUDY_PLAN_CARDS } from "@/lib/card-context";
import { languageInstruction, outputTokens } from "@/lib/i18n/content-language";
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
import { plainPlan } from "@/lib/study-plan-text";
import { coerceCards, coerceTitle } from "@/lib/pack-shape";
import { dayKey } from "@/lib/dates";
import { studyPlanDays } from "@/lib/spaced-repetition";

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // Checked before the limiter logs a usage row. Nobody legitimately plans 60
  // exams a month, but a plan we refuse to build shouldn't count as one of them.
  let body;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("study-plan");
  }
  // A body of literal `null` parses fine, so the `catch` above never runs and
  // the destructure below throws a bare 500 instead of the `{ error, code }`
  // envelope. Its own statement, not folded into the `await`, so this route is
  // still seen by tests/input-limits.test.ts. See app/api/chat/route.ts.
  body ??= {};
  const { flashcards, language } = body;

  // Capped at what the plan is built from rather than at a round number well
  // above it. Two hundred here meant a caller could send a whole deck for this
  // to read twelve of, which is what our own screen did — and a cap the sender
  // cannot read is the shape of mistake `STUDY_PLAN_CARDS` exists to close.
  //
  // The prompt below slices to the same constant rather than trusting this
  // line: it should be the right size on its own reading, and a comment inside
  // a template literal is not somewhere the source guards can see.
  const oversize = checkCards(flashcards, STUDY_PLAN_CARDS, MAX_PACK_TEXT_CHARS, "flashcards");
  if (oversize) return oversize;
  // checkCards allows the field to be absent; the prompt below reads the
  // question off every card and would throw on one that isn't a card.
  const cards = coerceCards(flashcards);
  // At the size a plan reads them. Only the question is printed below, and
  // the opening of a question is all a plan is written around: the cap above
  // lets the twelve of them be 40,000 characters between them. An ordinary
  // card is far inside the clip and is printed as it came. See `clipCard`.
  const topics = cards.map((card) => clipCard(card));

  // The other eight fields, read rather than taken. Every one is a name or a
  // `.length` our own screen worked out, which is exactly why they went into
  // the prompt untouched: they look like they cannot be anything else. They
  // can. This route is reachable with a valid JWT and curl, and a field that
  // simply isn't sent arrives as `undefined` — which printed "Total flashcards:
  // undefined" and, on the line that decides what gets written, "Write a
  // NaN-day study plan". That is a generation the student has already been
  // charged for, spent on an instruction the model cannot follow.
  const packTitle = coerceTitle(body.packTitle, "");
  // Through dayKey, the one reader in the app for a stored day, so what reaches
  // the prompt is a date or nothing rather than whatever the body said.
  const examDay = dayKey(body.examDate);
  const totalCards = requestCount(body.totalCards);
  const hardCount = requestCount(body.hardCount);
  const mediumCount = requestCount(body.mediumCount);
  const easyCount = requestCount(body.easyCount);
  const unstudied = requestCount(body.unstudied);
  // Deliberately not recomputed from `examDay`. Whole days until an exam is a
  // question about the student's calendar and this process runs on UTC; the
  // browser answered it at their local midnight, which is the fix in
  // getDaysUntilExam. The number is theirs to send and ours to sanity-check.
  //
  // `count` floors it at zero, and that is the answer for a past exam too. The
  // date stays set after the day goes by and the button stays with it, so
  // `daysLeft` arrived negative and the prompt asked for a "-3-day study plan".
  // Zero days away and a one-day plan is what is actually left to plan.
  const daysLeft = requestCount(body.daysLeft);
  // Through the shared clamp rather than an inline one, because the browser
  // has to reach the same number: it labels a restored plan "day 3 of 7", and
  // the 7 in that sentence is this line's answer, worked out a day earlier and
  // on the other side of the wire. See studyPlanDays.
  const planDays = studyPlanDays(daysLeft);

  const langNote = languageInstruction(language);

  // The buckets below are named as the three rating buttons are — Forgot, Got
  // it, Easy — and glossed by what happened to the card. The field names on the
  // wire are older than those buttons and stay; "Hard" and "Medium" in the
  // prompt had the plan talking about "your Medium cards" to a student who
  // pressed "Got it". See tests/study-plan-labels.test.ts.

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return aiNotConfigured("study-plan");

  // Counted from here, because the count must move before the model call.
  const limited = await enforceRateLimit(req, user.id, "study-plan");
  if (limited) return limited;

  let billed = false;
  try {

    const response = await anthropicFetch("study-plan", {
      method: "POST",
      signal: req.signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: AI_MODEL,
        max_tokens: outputTokens(1200, language),
        system: `You are a study coach writing a day-by-day study plan for one student. Be practical and specific. No filler.
Write plain text only. No markdown: no asterisks, no headings, no bullet points, no numbered lists. Do not use dashes as punctuation: use a comma, a colon or a full stop.
Start each day on its own line as "Day N: [date label]": the word for day and its number first, then a colon, then a short date such as the weekday and the day of the month. Put nothing else on that line.
On the lines under it, write one or two short sentences saying what to do that day, addressed to the student as "you": which cards, and for how long.
Write nothing before Day 1. After the last day, stop: no closing encouragement, no summary and no sign-off.${langNote ? `\n\n${langNote}` : ""}`,
        messages: [
          {
            role: "user",
            content: `Create a study plan for: "${packTitle}"

Exam date: ${examDay || "unspecified"} (${daysLeft} days away)
Total flashcards: ${totalCards}
Progress breakdown:
- Forgot (missed, due again tomorrow): ${hardCount} cards
- Got it (recalled, still climbing): ${mediumCount} cards
- Easy (recalled easily): ${easyCount} cards
- Not yet studied: ${unstudied} cards

The cards to plan around, most in need of work first:
${topics
  .slice(0, STUDY_PLAN_CARDS)
  .map((f, i) => `${i + 1}. ${f.question}`)
  .join("\n")}

Write a ${planDays}-day study plan. Prioritise the ${hardCount} forgotten cards and ${unstudied} unstudied cards.
Be specific about which types of cards to focus on each day and how long to study.`,
          },
        ],
      }),
    }, AI_DEADLINE_MS);

    // Whether the provider may have charged us for this call: it answered, or
    // it timed out with the answer possibly written. Past this line every
    // ending that hands the attempt back voids it rather than refunding it —
    // the tokens are gone, and a refund would take the attempt off the burst
    // and fair-use meters too. See lib/ai-billed.ts.
    billed = mayHaveBilled(response);

    if (!response.ok) {
      if (billed) await voidRateLimit(user.id, "study-plan");
      else await refundRateLimit(user.id, "study-plan");
      return aiUpstreamFailure("study-plan", response);
    }

    // A plan that ran out of room ends on day 4 of 7 and reads like a plan.
    // Kept — the days it did write are the days that matter most — with the
    // screen saying it stops early.
    //
    // The prompt asks for plain text and a colon after the day, and a prompt is
    // a request: plainPlan takes off the markdown and the heading dash a reply
    // came back with anyway, since the pack screen prints the plan as typed.
    const prose = readProse(await response.json());
    const plan = plainPlan(prose.text);
    const truncated = prose.truncated;
    if (!plan) {
      await voidRateLimit(user.id, "study-plan");
      return aiEmptyResponse("study-plan");
    }
    return NextResponse.json({ plan, truncated });
  } catch (err) {
    console.error("[study-plan]", err);
    if (billed) await voidRateLimit(user.id, "study-plan");
    else await refundRateLimit(user.id, "study-plan");
    return NextResponse.json(
      { error: "Server error", code: "server_error" },
      { status: 500 }
    );
  }
}
