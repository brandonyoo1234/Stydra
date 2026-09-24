import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { ResultCard } from "@/lib/og-card";
import { RESULT_CARD_CACHE, RESULT_CARD_SIZE, resultCardScore } from "@/lib/result-card";

/**
 * The quiz result as a Story-sized PNG: `/api/og/result?s=9&n=10`.
 *
 * Fetched by the quiz results screen ahead of the press, so the image is
 * already a `File` by the time the student taps Share — see `shareResult` in
 * app/quiz/[id]/page.tsx for why nothing can be fetched inside the tap.
 *
 * Public, and has to be: the screen asks for it with a plain fetch, and there
 * is nothing here worth a session. It reads two integers, clamps them (see
 * `resultCardScore`), and draws them — no read, no write, no model, and no
 * free text, so the one thing a stranger can do with it is draw a score out of
 * fifty in our colours. tests/route-auth.test.ts holds it to that.
 *
 * The answer depends on the two numbers alone, so it is cached as immutable;
 * `ImageResponse` would otherwise send `max-age=0, must-revalidate` and render
 * the same picture again for every student who scores the same.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const { score, total } = resultCardScore(params.get("s"), params.get("n"));
  return new ImageResponse(<ResultCard score={score} total={total} />, {
    ...RESULT_CARD_SIZE,
    headers: { "Cache-Control": RESULT_CARD_CACHE },
  });
}
